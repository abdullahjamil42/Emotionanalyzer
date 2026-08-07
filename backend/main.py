import os
os.environ["USE_TF"] = "0"
os.environ["USE_TORCH"] = "1"

import logging
import uvicorn
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from routes import analyze

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Pre-warm models at startup so first requests respond instantly."""
    logger.info("🚀 Server starting — pre-loading face emotion model...")
    try:
        from services import face_emotion_service
        face_emotion_service._get_model()
        face_emotion_service._get_face_cascade()
        logger.info("✅ Face emotion model pre-loaded and ready.")
    except Exception as e:
        logger.warning("⚠️  Face model pre-load failed (will load on first request): %s", e)

    logger.info("🚀 Pre-loading voice emotion and VAD models...")
    try:
        from services import voice_emotion_service
        voice_emotion_service.get_model()
        voice_emotion_service.get_vad_model()
        logger.info("✅ Voice emotion model pre-loaded and ready.")
    except Exception as e:
        logger.warning("⚠️  Voice model pre-load failed (will load on first request): %s", e)

    yield
    logger.info("Server shutting down.")


app = FastAPI(title="AI Emotion Analysis Backend", version="1.0.0", lifespan=lifespan)

# Enable CORS for frontend requests
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include routes
app.include_router(analyze.router, tags=["Ingestion"])

@app.get("/")
def read_root():
    return {"message": "AI Emotion Analysis Pipeline API operational"}

if __name__ == "__main__":
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
