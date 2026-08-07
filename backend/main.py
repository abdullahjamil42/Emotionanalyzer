import os
os.environ["USE_TF"] = "0"
os.environ["USE_TORCH"] = "1"

# Restrict threads on cloud instances to fit 512MB RAM
if os.getenv("RENDER") or os.getenv("PORT"):
    os.environ["OMP_NUM_THREADS"] = "1"
    os.environ["MKL_NUM_THREADS"] = "1"
    import torch
    torch.set_num_threads(1)

import logging
import uvicorn
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from routes import analyze

logger = logging.getLogger(__name__)
IS_CLOUD = bool(os.getenv("RENDER") or os.getenv("PORT"))


@asynccontextmanager
async def lifespan(app: FastAPI):
    if not IS_CLOUD:
        logger.info("🚀 Local environment — pre-loading face & voice models for instant inference...")
        try:
            from services import face_emotion_service, voice_emotion_service
            face_emotion_service._get_model()
            face_emotion_service._get_face_cascade()
            voice_emotion_service.get_model()
            voice_emotion_service.get_vad_model()
            logger.info("✅ Local ML models pre-loaded and ready.")
        except Exception as e:
            logger.warning("⚠️ Local model pre-load warning: %s", e)
    else:
        logger.info("☁️ Render cloud environment — lightweight startup enabled to stay under 512MB RAM.")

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
    port = int(os.environ.get("PORT", 8000))
    reload_flag = not IS_CLOUD
    uvicorn.run("main:app", host="0.0.0.0", port=port, reload=reload_flag)
