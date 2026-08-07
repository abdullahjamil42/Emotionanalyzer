from pydantic import BaseModel
from typing import Optional, List, Dict


# ── Phase 3: Facial Emotion ───────────────────────────────────────────────────

class SingleFaceResult(BaseModel):
    face_id: int
    bounding_box: List[int]  # [x, y, w, h]
    emotion: str
    scores: Dict[str, float]


class FaceEmotionFrame(BaseModel):
    timestamp: float
    emotion: str
    scores: Dict[str, float]
    detected_faces: Optional[List[SingleFaceResult]] = None



class FaceEmotionSummary(BaseModel):
    dominant: Optional[str]
    percentages: Dict[str, float]
    avg_scores: Dict[str, float]
    frames_analyzed: int


class FaceEmotionResult(BaseModel):
    frames: List[FaceEmotionFrame]
    summary: FaceEmotionSummary


# ── Phase 4: Voice Emotion ────────────────────────────────────────────────────

class VoiceEmotionFrame(BaseModel):
    timestamp: float
    emotion: str
    scores: Dict[str, float]


class VoiceEmotionSummary(BaseModel):
    dominant: Optional[str]
    percentages: Dict[str, float]
    avg_scores: Dict[str, float]
    chunks_analyzed: int


class VoiceEmotionResult(BaseModel):
    frames: List[VoiceEmotionFrame]
    summary: VoiceEmotionSummary


# ── Combined Response ─────────────────────────────────────────────────────────

class AnalyzeResponse(BaseModel):
    session_id: str
    message: str
    filename: str
    face_emotion: Optional[FaceEmotionResult] = None
    voice_emotion: Optional[VoiceEmotionResult] = None
    error: Optional[str] = None
