import logging
import os

# Force transformers to use PyTorch only and bypass any broken local TensorFlow DLLs
os.environ["USE_TF"] = "0"
os.environ["USE_TORCH"] = "1"

import torch
import torch.nn as nn
import numpy as np
import librosa
from typing import List, Dict, Any, Optional
from huggingface_hub import hf_hub_download
from transformers import Wav2Vec2Model


logger = logging.getLogger(__name__)

REPO_ID = "abdullahjamil42/QnAce-Voice-Model"
EMOTIONS = ["anger", "fear", "happy", "neutral", "sad", "surprise"]
SAMPLE_RATE = 16000

# ── Model Architecture matching HF QnAce-Voice-Model ─────────────────────────

class AttentionPooling(nn.Module):
    def __init__(self, hidden_size: int = 768):
        super().__init__()
        self.attention = nn.Sequential(
            nn.Linear(hidden_size, hidden_size // 2),
            nn.Tanh(),
            nn.Linear(hidden_size // 2, 1)
        )
    
    def forward(self, x: torch.Tensor) -> torch.Tensor:
        weights = self.attention(x)
        weights = torch.softmax(weights, dim=1)
        pooled = torch.sum(x * weights, dim=1)
        return pooled


class EmotionModel(nn.Module):
    def __init__(self, num_classes: int = 6, dropout: float = 0.3):
        super().__init__()
        self.wav2vec2 = Wav2Vec2Model.from_pretrained("facebook/wav2vec2-base")
        hidden_size = 768
        self.attention_pool = AttentionPooling(hidden_size)
        self.classifier = nn.Sequential(
            nn.Linear(hidden_size, 512),
            nn.LayerNorm(512),
            nn.ReLU(),
            nn.Dropout(dropout),
            nn.Linear(512, 256),
            nn.LayerNorm(256),
            nn.ReLU(),
            nn.Dropout(dropout),
            nn.Linear(256, 128),
            nn.LayerNorm(128),
            nn.ReLU(),
            nn.Dropout(dropout),
            nn.Linear(128, num_classes)
        )
    
    def forward(self, x: torch.Tensor) -> torch.Tensor:
        outputs = self.wav2vec2(x).last_hidden_state
        pooled = self.attention_pool(outputs)
        logits = self.classifier(pooled)
        return logits


_model: Optional[EmotionModel] = None
_device: Optional[torch.device] = None
_vad_model: Optional[Any] = None
_get_speech_timestamps: Optional[Any] = None


def get_model() -> EmotionModel:
    global _model, _device
    if _model is None:
        _device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        logger.info(f"Loading QnAce-Voice-Model on device: {_device}")
        
        # Instantiate model architecture
        model = EmotionModel(num_classes=6, dropout=0.3)
        
        # Download weights from Hugging Face
        bin_path = hf_hub_download(repo_id=REPO_ID, filename="pytorch_model.bin")
        ckpt = torch.load(bin_path, map_location=_device)
        state_dict = ckpt.get("model_state_dict", ckpt) if isinstance(ckpt, dict) else ckpt
        
        model.load_state_dict(state_dict)
        
        model.to(_device)
        model.eval()
        _model = model
        logger.info("Successfully loaded QnAce-Voice-Model")
    return _model


def get_vad_model():
    global _vad_model, _get_speech_timestamps
    if _vad_model is None:
        logger.info("Loading Silero VAD model via torch.hub...")
        model, utils = torch.hub.load(
            repo_or_dir='snakers4/silero-vad',
            model='silero_vad',
            onnx=False,
            trust_repo=True
        )
        _vad_model = model
        _get_speech_timestamps = utils[0]
        logger.info("Silero VAD model ready.")
    return _vad_model, _get_speech_timestamps


def analyze_audio(
    audio_path: str,
    window_duration: float = 3.0,
    step_duration: float = 1.0,
) -> List[Dict[str, Any]]:
    """
    Extract timestamped voice emotion scores across sliding windows.
    """
    if not os.path.exists(audio_path):
        logger.warning(f"Audio file not found: {audio_path}")
        return []

    model = get_model()
    vad_model, get_speech_timestamps = get_vad_model()

    # Load audio at target sample rate (16kHz)
    waveform, sr = librosa.load(audio_path, sr=SAMPLE_RATE)
    total_duration = len(waveform) / SAMPLE_RATE
    logger.info(f"Loaded audio for voice emotion: {total_duration:.2f}s")

    if total_duration < 0.5:
        logger.warning("Audio duration too short for voice emotion analysis")
        return []

    window_samples = int(window_duration * SAMPLE_RATE)
    step_samples = int(step_duration * SAMPLE_RATE)

    frames = []

    # Slide window over audio
    for start_sample in range(0, len(waveform), step_samples):
        end_sample = min(start_sample + window_samples, len(waveform))
        chunk = waveform[start_sample:end_sample]

        # Pad short tail chunks to minimum window size
        if len(chunk) < window_samples:
            chunk = np.pad(chunk, (0, window_samples - len(chunk)))

        timestamp = round(start_sample / SAMPLE_RATE, 2)

        # Check for Voice Activity using Silero VAD
        chunk_tensor = torch.from_numpy(chunk.astype(np.float32))
        speech_timestamps = get_speech_timestamps(chunk_tensor, vad_model, sampling_rate=SAMPLE_RATE)

        if not speech_timestamps:
            # Silence / No Voice Detected in this chunk
            frames.append({
                "timestamp": timestamp,
                "emotion": "No Voice Detected",
                "scores": {e: 0.0 for e in EMOTIONS},
            })
            if end_sample >= len(waveform):
                break
            continue

        # Prepare PyTorch tensor [1, num_samples]
        inputs = torch.FloatTensor(chunk).unsqueeze(0).to(_device)

        with torch.no_grad():
            logits = model(inputs)
            probs = torch.softmax(logits, dim=1).squeeze(0).cpu().numpy()

        scores = {EMOTIONS[i]: round(float(probs[i]), 4) for i in range(len(EMOTIONS))}
        dominant = EMOTIONS[int(np.argmax(probs))]

        frames.append({
            "timestamp": timestamp,
            "emotion": dominant,
            "scores": scores,
        })

        if end_sample >= len(waveform):
            break

    return frames


def summarize_voice_emotions(frames: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Calculate summary metrics (dominant emotion, percentage breakdown, average scores)
    """
    # Filter out "No Voice Detected" chunks
    valid_frames = [f for f in frames if f["emotion"] != "No Voice Detected"]

    if not valid_frames:
        return {
            "dominant": "No Voice Detected",
            "percentages": {},
            "avg_scores": {},
            "chunks_analyzed": len(frames),
        }

    counts = {e: 0 for e in EMOTIONS}
    score_sums = {e: 0.0 for e in EMOTIONS}

    for f in valid_frames:
        counts[f["emotion"]] += 1
        for e in EMOTIONS:
            score_sums[e] += f["scores"].get(e, 0.0)

    total_chunks = len(valid_frames)
    percentages = {e: round((c / total_chunks) * 100, 1) for e, c in counts.items()}
    avg_scores = {e: round(s / total_chunks, 4) for e, s in score_sums.items()}

    dominant_emotion = max(percentages, key=percentages.get) if percentages else "No Voice Detected"

    return {
        "dominant": dominant_emotion,
        "percentages": percentages,
        "avg_scores": avg_scores,
        "chunks_analyzed": len(frames),
    }
