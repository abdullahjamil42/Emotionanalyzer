import os
import math
import logging
from typing import List, Dict

import cv2
import torch
import torch.nn as nn
import torchvision.transforms as T
import torchvision.models as models
from huggingface_hub import hf_hub_download

logger = logging.getLogger(__name__)

# ── Constants ────────────────────────────────────────────────────────────────
MODEL_REPO   = "AtmanAI/emotion-detection-efficientnet-b2-v1"
MODEL_FILENAME = "emotion-detection-efficientnet-b2-v1.pth"
IMAGE_SIZE   = 260
NUM_CLASSES  = 7
FRAME_INTERVAL_SEC = 1.0          # sample one frame per second

EMOTION_LABELS = [
    "angry", "disgust", "fear", "happy", "neutral", "sad", "surprise"
]

# ── Pre-processing ────────────────────────────────────────────────────────────
_transform = T.Compose([
    T.ToPILImage(),
    T.Resize((IMAGE_SIZE, IMAGE_SIZE)),
    T.ToTensor(),
    T.Normalize(mean=[0.485, 0.456, 0.406],
                std=[0.229, 0.224, 0.225]),
])

# ── Model loading ─────────────────────────────────────────────────────────────

_model = None
_face_cascade = None
_profile_cascade = None
_device = torch.device("cuda" if torch.cuda.is_available() else "cpu")


def _get_face_cascade():
    global _face_cascade
    if _face_cascade is None:
        cascade_path = cv2.data.haarcascades + 'haarcascade_frontalface_default.xml'
        logger.info(f"Loading OpenCV Frontal Face Cascade from: {cascade_path}")
        _face_cascade = cv2.CascadeClassifier(cascade_path)
    return _face_cascade


def _get_profile_cascade():
    global _profile_cascade
    if _profile_cascade is None:
        cascade_path = cv2.data.haarcascades + 'haarcascade_profileface.xml'
        logger.info(f"Loading OpenCV Profile Face Cascade from: {cascade_path}")
        _profile_cascade = cv2.CascadeClassifier(cascade_path)
    return _profile_cascade


def _get_model():
    global _model
    if _model is None:
        logger.info("Downloading / loading AtmanAI Face Model weights from HuggingFace...")
        weights_path = hf_hub_download(
            repo_id=MODEL_REPO,
            filename=MODEL_FILENAME,
        )
        state_dict = torch.load(weights_path, map_location=_device)

        # Recreate exact torchvision EfficientNet-B2 architecture with classification head
        model = models.efficientnet_b2(weights=None)
        model.classifier = nn.Sequential(
            nn.Dropout(p=0.3, inplace=True),
            nn.Linear(1408, NUM_CLASSES)
        )

        model.load_state_dict(state_dict)
        model.to(_device)
        model.eval()
        _model = model
        logger.info("Face emotion model loaded successfully on %s.", _device)
    return _model


# ── Temporal smoothing buffer ─────────────────────────────────────────────────
_ema_scores: Dict[int, Dict[str, float]] = {}   # face_id -> smoothed scores
EMA_ALPHA = 0.4   # weight for new frame vs history (lower = smoother)


def _smooth_scores(face_id: int, new_scores: Dict[str, float]) -> Dict[str, float]:
    """Exponential moving average to smooth per-face emotion scores across frames."""
    global _ema_scores
    if face_id not in _ema_scores:
        _ema_scores[face_id] = new_scores.copy()
    else:
        for k in new_scores:
            _ema_scores[face_id][k] = EMA_ALPHA * new_scores[k] + (1 - EMA_ALPHA) * _ema_scores[face_id].get(k, 0.0)
    return {k: round(v, 4) for k, v in _ema_scores[face_id].items()}


# ── Core inference ────────────────────────────────────────────────────────────
def _predict_frame(model, frame_bgr) -> Dict:
    import numpy as np
    cascade = _get_face_cascade()
    profile_cascade = _get_profile_cascade()
    gray = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
    img_h, img_w = frame_bgr.shape[:2]

    # Tier 1: Frontal face detection on standard grayscale (most reliable)
    faces = cascade.detectMultiScale(
        gray,
        scaleFactor=1.1,
        minNeighbors=3,
        minSize=(30, 30)
    )

    # Tier 2: Finer scale search on standard grayscale if Tier 1 missed
    if len(faces) == 0:
        faces = cascade.detectMultiScale(
            gray,
            scaleFactor=1.05,
            minNeighbors=2,
            minSize=(30, 30)
        )

    # Tier 3: Histogram-equalized search for low/uneven lighting
    if len(faces) == 0:
        gray_eq = cv2.equalizeHist(gray)
        faces = cascade.detectMultiScale(
            gray_eq,
            scaleFactor=1.08,
            minNeighbors=2,
            minSize=(30, 30)
        )

    # Tier 4: Profile face detection (head turned)
    if len(faces) == 0:
        profile_left = profile_cascade.detectMultiScale(
            gray, scaleFactor=1.08, minNeighbors=2, minSize=(30, 30)
        )
        gray_flipped = cv2.flip(gray, 1)
        profile_right_flipped = profile_cascade.detectMultiScale(
            gray_flipped, scaleFactor=1.08, minNeighbors=2, minSize=(30, 30)
        )
        w_img = gray.shape[1]
        profile_right = [[w_img - x - w, y, w, h] for (x, y, w, h) in profile_right_flipped]
        combined = list(profile_left) + profile_right
        if len(combined) > 0:
            faces = np.array(combined)

    # Tier 5: Center region fallback for webcam live streams (user in front of camera)
    if len(faces) == 0:
        cw, ch = int(img_w * 0.50), int(img_h * 0.60)
        cx, cy = int((img_w - cw) / 2), int((img_h - ch) / 3)
        faces = np.array([[cx, cy, cw, ch]])
        logger.debug("Center region fallback applied for webcam stream.")

    # Sort left-to-right, cap at 3 faces
    sorted_faces = sorted(faces, key=lambda f: f[0])[:3]
    tracked_faces = [(idx + 1, rect) for idx, rect in enumerate(sorted_faces)]

    detected_faces = []
    for face_id, (x, y, w, h) in tracked_faces:
        try:
            # 15% padding around face for facial context
            pad_w = int(w * 0.15)
            pad_h = int(h * 0.15)
            x1 = max(0, x - pad_w)
            y1 = max(0, y - pad_h)
            x2 = min(img_w, x + w + pad_w)
            y2 = min(img_h, y + h + pad_h)

            face_crop = frame_bgr[y1:y2, x1:x2]
            if face_crop.size == 0 or face_crop.shape[0] < 20 or face_crop.shape[1] < 20:
                continue

            frame_rgb = cv2.cvtColor(face_crop, cv2.COLOR_BGR2RGB)
            tensor = _transform(frame_rgb).unsqueeze(0).to(_device)

            with torch.no_grad():
                logits = model(tensor)
                probs = torch.softmax(logits, dim=1)[0].cpu()

            scores = {EMOTION_LABELS[i]: round(float(probs[i]), 4) for i in range(NUM_CLASSES)}
            top_emotion = max(scores, key=scores.__getitem__)

            detected_faces.append({
                "face_id": face_id,
                "bounding_box": [int(x), int(y), int(w), int(h)],
                "emotion": top_emotion,
                "scores": scores
            })
        except Exception as e:
            logger.warning("Failed to process face ID %d: %s", face_id, e)

    if not detected_faces:
        return {
            "emotion": "No Face Detected",
            "scores": {e: 0.0 for e in EMOTION_LABELS},
            "detected_faces": []
        }

    # Primary face = largest bounding box area
    detected_faces.sort(key=lambda f: f["bounding_box"][2] * f["bounding_box"][3], reverse=True)
    primary = detected_faces[0]
    return {
        "emotion": primary["emotion"],
        "scores": primary["scores"],
        "detected_faces": detected_faces
    }


# ── Public API ────────────────────────────────────────────────────────────────
def analyze_video_frames(
    video_path: str,
    frame_interval_sec: float = FRAME_INTERVAL_SEC,
) -> List[Dict]:
    model = _get_model()
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise ValueError(f"Cannot open video: {video_path}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    frame_step = max(1, int(round(fps * frame_interval_sec)))
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    duration_sec = total_frames / fps if fps else 0

    logger.info(
        "Analysing video: %.1fs @ %.1f fps — sampling every %d frames.",
        duration_sec, fps, frame_step
    )

    results = []
    frame_idx = 0

    while True:
        cap.set(cv2.CAP_PROP_POS_FRAMES, frame_idx)
        ok, frame = cap.read()
        if not ok:
            break

        timestamp = round(frame_idx / fps, 2)
        try:
            pred = _predict_frame(model, frame)
            results.append({"timestamp": timestamp, **pred})
        except Exception as e:
            logger.warning("Frame %d skipped: %s", frame_idx, e)

        frame_idx += frame_step
        if frame_idx >= total_frames and total_frames > 0:
            break

    cap.release()
    logger.info("Face analysis complete — %d frames processed.", len(results))
    return results



def summarize_face_emotions(frame_results: List[Dict]) -> Dict:
    # Filter out "No Face Detected" frames
    valid_frames = [r for r in frame_results if r["emotion"] != "No Face Detected"]

    if not valid_frames:
        return {
            "dominant": "No Face Detected",
            "percentages": {},
            "avg_scores": {},
            "frames_analyzed": len(frame_results)
        }

    count: Dict[str, int] = {e: 0 for e in EMOTION_LABELS}
    avg: Dict[str, float] = {e: 0.0 for e in EMOTION_LABELS}

    for r in valid_frames:
        count[r["emotion"]] += 1
        for e, s in r["scores"].items():
            avg[e] += s

    total = len(valid_frames)
    percentages = {e: round(count[e] / total * 100, 1) for e in EMOTION_LABELS}
    avg_scores   = {e: round(avg[e] / total, 4) for e in EMOTION_LABELS}
    dominant     = max(percentages, key=percentages.__getitem__)

    return {
        "dominant": dominant,
        "percentages": percentages,
        "avg_scores": avg_scores,
        "frames_analyzed": len(frame_results),
    }

