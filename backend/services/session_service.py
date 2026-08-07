import os
import uuid
import shutil
import json
import logging
from fastapi import UploadFile
from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger("uvicorn")

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")

supabase = None
if SUPABASE_URL and SUPABASE_KEY:
    try:
        from supabase import create_client, Client
        supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)
        logger.info("Successfully initialized Supabase Client.")
    except Exception as e:
        logger.error(f"Failed to initialize Supabase client: {e}")

TEMP_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "temp")
os.makedirs(TEMP_DIR, exist_ok=True)
DB_FILE = os.path.join(TEMP_DIR, "sessions.json")


def _load_db() -> dict:
    if os.path.exists(DB_FILE):
        try:
            with open(DB_FILE, "r") as f:
                return json.load(f)
        except Exception:
            return {}
    return {}


def _save_db(db: dict) -> None:
    try:
        with open(DB_FILE, "w") as f:
            json.dump(db, f, indent=2)
    except Exception:
        pass


sessions_db: dict = _load_db()


def create_session(file: UploadFile) -> tuple[str, str]:
    session_id = str(uuid.uuid4())
    ext = os.path.splitext(file.filename)[1] if file.filename else ".mp4"
    temp_filename = f"{session_id}{ext}"
    temp_filepath = os.path.join(TEMP_DIR, temp_filename)

    with open(temp_filepath, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    record = {
        "session_id": session_id,
        "original_filename": file.filename,
        "temp_filepath": temp_filepath,
        "status": "ingested"
    }
    sessions_db[session_id] = record
    _save_db(sessions_db)

    if supabase:
        try:
            supabase.table("sessions").upsert(record).execute()
        except Exception as e:
            logger.warning(f"Supabase create error: {e}")

    return session_id, temp_filepath


def get_session(session_id: str) -> dict | None:
    # 1. Active / in-memory session (fast path during live recording)
    if session_id in sessions_db:
        return sessions_db[session_id]

    # 2. Historical session from Supabase Cloud DB
    if supabase:
        try:
            res = supabase.table("sessions").select("*").eq("session_id", session_id).execute()
            if res.data and len(res.data) > 0:
                s_data = res.data[0]
                sessions_db[session_id] = s_data
                return s_data
        except Exception as e:
            logger.warning(f"Supabase get error: {e}")

    return None


def update_session(session_id: str, updates: dict) -> None:
    if session_id in sessions_db:
        sessions_db[session_id].update(updates)
        _save_db(sessions_db)

    if supabase:
        try:
            supabase.table("sessions").upsert({"session_id": session_id, **updates}).execute()
        except Exception as e:
            logger.warning(f"Supabase update error: {e}")


def get_all_sessions(user_id: str | None = None) -> list:
    if supabase:
        try:
            # Select summary metadata only — exclude heavy raw frame arrays for instant list loading
            cols = "session_id, user_id, label, original_filename, status, start_time, end_time, duration_seconds, face_emotion_summary, voice_emotion_summary, engagement_score, created_at"
            query = supabase.table("sessions").select(cols)
            if user_id:
                query = query.eq("user_id", user_id)
            res = query.execute()
            if res.data is not None:
                return res.data
        except Exception as e:
            logger.warning(f"Supabase get_all error: {e}")

    # Fallback for in-memory DB: strip heavy frame arrays from list response
    all_sess = list(sessions_db.values())
    filtered = [s for s in all_sess if s.get("user_id") == user_id] if user_id else all_sess
    result = []
    for s in filtered:
        s_copy = dict(s)
        s_copy.pop("face_emotion_frames", None)
        s_copy.pop("voice_emotion_frames", None)
        result.append(s_copy)
    return result
