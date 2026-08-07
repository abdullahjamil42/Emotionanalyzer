import os
import logging
from typing import Optional
from fastapi import APIRouter, UploadFile, File, HTTPException, Query
from pydantic import BaseModel
from models.schemas import (
    AnalyzeResponse,
    FaceEmotionFrame,
    FaceEmotionSummary,
    FaceEmotionResult,
    VoiceEmotionFrame,
    VoiceEmotionSummary,
    VoiceEmotionResult,
)
from services import session_service
from services import face_emotion_service
from services import voice_emotion_service

logger = logging.getLogger(__name__)
router = APIRouter()


@router.post("/analyze", response_model=AnalyzeResponse)
async def analyze_video(file: UploadFile = File(...)):
    """
    Phase 1 + Phase 2 + Phase 3:
      1. Save uploaded video to temp/
      2. Sample video frames + detect facial emotions (EfficientNet-B2)
      3. Extract audio chunks + detect voice tone emotions (SpeechBrain)
    
    NOTE: Whisper speech-to-text transcription and BERT text sentiment
    analysis have been intentionally removed. Only acoustic vocal tone
    and visual facial emotion are analysed.
    """
    if not file.filename:
        raise HTTPException(status_code=400, detail="Filename cannot be empty")

    # ── Phase 1: Ingest & save ───────────────────────────────────────────────
    try:
        session_id, temp_filepath = session_service.create_session(file)
    except Exception as e:
        logger.exception("Failed to ingest video")
        raise HTTPException(status_code=500, detail=f"Failed to ingest video: {str(e)}")

    errors = []
    audio_filepath = os.path.join(session_service.TEMP_DIR, f"{session_id}_audio.wav")

    # ── Phase 2: Frame sampling + face emotion detection ─────────────────────
    face_emotion_result = None
    try:
        frames_raw = face_emotion_service.analyze_video_frames(
            video_path=temp_filepath,
            frame_interval_sec=1.0,
        )
        summary_raw = face_emotion_service.summarize_face_emotions(frames_raw)

        face_emotion_result = FaceEmotionResult(
            frames=[FaceEmotionFrame(**f) for f in frames_raw],
            summary=FaceEmotionSummary(**summary_raw),
        )
        session_service.update_session(session_id, {
            "face_emotion_frames": frames_raw,
            "face_emotion_summary": summary_raw,
        })
    except Exception as e:
        logger.exception("Face emotion analysis failed for session %s", session_id)
        errors.append(f"Face emotion: {str(e)}")
        session_service.update_session(session_id, {"status": "face_emotion_failed"})

    # ── Phase 3: Audio extraction + voice tone emotion detection ─────────────
    # Extract audio from video first (needed for voice model)
    voice_emotion_result = None
    try:
        from services.transcription_service import extract_audio
        extract_audio(temp_filepath, audio_filepath)
    except Exception as e:
        logger.warning("Audio extraction failed for session %s: %s", session_id, e)
        errors.append(f"Audio extraction: {str(e)}")

    try:
        if os.path.exists(audio_filepath):
            v_frames_raw = voice_emotion_service.analyze_audio(
                audio_path=audio_filepath,
                window_duration=3.0,
                step_duration=1.0,
            )
            v_summary_raw = voice_emotion_service.summarize_voice_emotions(v_frames_raw)

            voice_emotion_result = VoiceEmotionResult(
                frames=[VoiceEmotionFrame(**f) for f in v_frames_raw],
                summary=VoiceEmotionSummary(**v_summary_raw),
            )
            session_service.update_session(session_id, {
                "voice_emotion_frames": v_frames_raw,
                "voice_emotion_summary": v_summary_raw,
            })
    except Exception as e:
        logger.exception("Voice emotion analysis failed for session %s", session_id)
        errors.append(f"Voice emotion: {str(e)}")
        session_service.update_session(session_id, {"status": "voice_emotion_failed"})

    # Final status
    session_service.update_session(session_id, {"status": "complete"})

    completed = []
    if face_emotion_result:
        completed.append("face emotion")
    if voice_emotion_result:
        completed.append("voice emotion")

    message = (
        f"Session created. Completed: {', '.join(completed)}."
        if completed else "Session created. All analysis stages failed."
    )

    return AnalyzeResponse(
        session_id=session_id,
        message=message,
        filename=file.filename,
        face_emotion=face_emotion_result,
        voice_emotion=voice_emotion_result,
        error="; ".join(errors) if errors else None,
    )


@router.get("/session/{session_id}")
async def get_session(session_id: str):
    """Return all stored data for a session by ID."""
    session = session_service.get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    return session


class StartSessionRequest(BaseModel):
    label: Optional[str] = None
    user_id: Optional[str] = "guest"


@router.post("/session/start")
async def start_session(req: Optional[StartSessionRequest] = None):
    """Register a new live recording session in the database."""
    import uuid
    from datetime import datetime, timezone
    session_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    time_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    label = req.label if req and req.label else f"Live Session ({time_str})"
    user_id = req.user_id if req and req.user_id else "guest"
    
    # Local in-memory record (includes frame arrays for accumulation)
    local_record = {
        "session_id": session_id,
        "user_id": user_id,
        "label": label,
        "original_filename": label,
        "status": "recording",
        "start_time": now,
        "face_emotion_frames": [],
        "face_emotion_summary": None,
        "voice_emotion_frames": [],
        "voice_emotion_summary": None
    }
    session_service.sessions_db[session_id] = local_record
    session_service._save_db(session_service.sessions_db)
    
    # Supabase record — maps to existing table schema
    if session_service.supabase:
        try:
            supabase_record = {
                "session_id": session_id,
                "user_id": user_id,
                "label": label,
                "original_filename": label,
                "status": "recording",
                "start_time": now,
                "face_emotion_frames": [],
                "voice_emotion_frames": [],
            }
            session_service.supabase.table("sessions").upsert(supabase_record).execute()
        except Exception as e:
            logger.warning(f"Supabase start_session error: {e}")
            
    return {"session_id": session_id}


@router.post("/session/{session_id}/stop")
async def stop_session(session_id: str):
    """Finalize a live recording session and calculate visual/vocal summaries."""
    from datetime import datetime, timezone
    session = session_service.get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
        
    face_frames = session.get("face_emotion_frames", [])
    voice_frames = session.get("voice_emotion_frames", [])
    
    # Calculate face summary
    if face_frames:
        face_summary = face_emotion_service.summarize_face_emotions(face_frames)
    else:
        face_summary = {
            "dominant": "No Face Detected",
            "percentages": {},
            "avg_scores": {},
            "frames_analyzed": 0
        }
        
    # Calculate voice summary
    if voice_frames:
        voice_summary = voice_emotion_service.summarize_voice_emotions(voice_frames)
    else:
        voice_summary = {
            "dominant": "No Voice Detected",
            "percentages": {},
            "avg_scores": {},
            "chunks_analyzed": 0
        }
    
    now = datetime.now(timezone.utc).isoformat()
    start_time = session.get("start_time")
    duration_seconds = None
    if start_time:
        try:
            from datetime import datetime as dt
            start_dt = dt.fromisoformat(start_time.replace("Z", "+00:00"))
            end_dt = datetime.now(timezone.utc)
            duration_seconds = int((end_dt - start_dt).total_seconds())
        except Exception:
            pass
        
    session.update({
        "status": "complete",
        "end_time": now,
        "duration_seconds": duration_seconds,
        "face_emotion_summary": face_summary,
        "voice_emotion_summary": voice_summary
    })
    session_service._save_db(session_service.sessions_db)
    
    # Persist final summary to Supabase
    if session_service.supabase:
        try:
            session_service.supabase.table("sessions").upsert({
                "session_id": session_id,
                "status": "complete",
                "end_time": now,
                "duration_seconds": duration_seconds,
                "face_emotion_summary": face_summary,
                "voice_emotion_summary": voice_summary,
                "face_emotion_frames": face_frames,
                "voice_emotion_frames": voice_frames,
            }).execute()
        except Exception as e:
            logger.warning(f"Supabase stop_session error: {e}")
    
    return session


@router.post("/analyze-frame")
async def analyze_frame(
    file: UploadFile = File(...),
    session_id: Optional[str] = Query(None),
    timestamp: float = Query(0.0)
):
    """
    Real-time Live Frame Emotion Detection:
      1. Accept uploaded frame image bytes
      2. Decode using OpenCV
      3. Run EfficientNet-B2 face emotion inference
      4. Return prediction and scores
    """
    import numpy as np
    import cv2

    try:
        contents = await file.read()
        nparr = np.frombuffer(contents, np.uint8)
        frame = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        if frame is None:
            raise HTTPException(status_code=400, detail="Invalid image format")

        model = face_emotion_service._get_model()
        prediction = face_emotion_service._predict_frame(model, frame)
        
        # If session_id is provided, record this frame in active session memory
        if session_id:
            session = session_service.get_session(session_id)
            if session and session.get("status") == "recording":
                frames = session.get("face_emotion_frames")
                if frames is None:
                    frames = []
                    session["face_emotion_frames"] = frames
                frames.append({
                    "timestamp": timestamp,
                    "emotion": prediction["emotion"],
                    "scores": prediction["scores"]
                })
                session_service._save_db(session_service.sessions_db)
        
        return prediction
    except Exception as e:
        logger.exception("Failed to analyze frame")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/analyze-audio-frame", response_model=VoiceEmotionFrame)
async def analyze_audio_frame(
    file: UploadFile = File(...),
    session_id: Optional[str] = Query(None),
    timestamp: float = Query(0.0)
):
    """
    Real-time Live Audio Emotion Detection:
      1. Accept uploaded audio chunk bytes (WAV format)
      2. Save to temp folder
      3. Run voice emotion inference
      4. Return prediction and scores
    """
    import uuid

    if not file.filename:
        raise HTTPException(status_code=400, detail="Filename cannot be empty")

    temp_path = os.path.join(session_service.TEMP_DIR, f"live_chunk_{uuid.uuid4().hex}.wav")
    try:
        contents = await file.read()
        with open(temp_path, "wb") as f:
            f.write(contents)

        if not os.path.exists(temp_path) or os.path.getsize(temp_path) == 0:
            raise HTTPException(status_code=400, detail="Empty audio file uploaded")

        v_frames = voice_emotion_service.analyze_audio(
            audio_path=temp_path,
            window_duration=3.0,
            step_duration=3.0,
        )

        # Cleanup temp file
        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except Exception as e:
                logger.warning("Failed to remove temp file %s: %s", temp_path, e)

        if not v_frames:
            return VoiceEmotionFrame(
                timestamp=0.0,
                emotion="No Voice Detected",
                scores={e: 0.0 for e in voice_emotion_service.EMOTIONS}
            )

        # Return the last frame prediction
        last_frame = v_frames[-1]
        
        # If session_id is provided, record this audio frame in active session memory
        if session_id:
            session = session_service.get_session(session_id)
            if session and session.get("status") == "recording":
                v_frames_list = session.get("voice_emotion_frames")
                if v_frames_list is None:
                    v_frames_list = []
                    session["voice_emotion_frames"] = v_frames_list
                v_frames_list.append({
                    "timestamp": timestamp,
                    "emotion": last_frame["emotion"],
                    "scores": last_frame["scores"]
                })
                session_service._save_db(session_service.sessions_db)
        
        return VoiceEmotionFrame(
            timestamp=last_frame["timestamp"],
            emotion=last_frame["emotion"],
            scores=last_frame["scores"]
        )

    except Exception as e:
        logger.exception("Failed to analyze audio frame")
        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except Exception:
                pass
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/sessions")
async def get_sessions(user_id: Optional[str] = Query(None)):
    """Return stored sessions in the database, optionally filtered by user_id."""
    return session_service.get_all_sessions(user_id=user_id)
