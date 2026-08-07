import os
import logging
from faster_whisper import WhisperModel

logger = logging.getLogger(__name__)

# Load the model once at module level so it stays in memory between requests.
# Using "base" for a good speed/accuracy balance on CPU.
# Set device="cuda" and compute_type="float16" if you have a GPU.
_whisper_model: WhisperModel | None = None


def _get_model() -> WhisperModel:
    global _whisper_model
    if _whisper_model is None:
        logger.info("Loading Whisper 'base' model (first-run download if needed)…")
        _whisper_model = WhisperModel("base", device="cpu", compute_type="int8")
        logger.info("Whisper model ready.")
    return _whisper_model


def extract_audio(video_path: str, audio_output_path: str) -> str:
    """
    Extract the audio track from a video file and save it as a WAV.
    Returns the path to the extracted WAV file.
    """
    try:
        from moviepy import VideoFileClip
    except ImportError:
        from moviepy.editor import VideoFileClip

    logger.info(f"Extracting audio from: {video_path}")
    clip = VideoFileClip(video_path)


    if clip.audio is None:
        clip.close()
        raise ValueError("The provided video file has no audio track.")

    clip.audio.write_audiofile(audio_output_path, logger=None)
    clip.close()
    logger.info(f"Audio extracted to: {audio_output_path}")
    return audio_output_path


def transcribe(audio_path: str) -> dict:
    """
    Transcribe audio using faster-whisper.

    Returns:
        {
            "language": str,
            "language_probability": float,
            "segments": [
                {"start": float, "end": float, "text": str}, ...
            ],
            "full_text": str
        }
    """
    model = _get_model()

    logger.info(f"Transcribing: {audio_path}")
    segments_gen, info = model.transcribe(audio_path, beam_size=5)

    segments = []
    for seg in segments_gen:
        segments.append({
            "start": round(seg.start, 2),
            "end": round(seg.end, 2),
            "text": seg.text.strip()
        })

    full_text = " ".join(s["text"] for s in segments)

    return {
        "language": info.language,
        "language_probability": round(info.language_probability, 4),
        "segments": segments,
        "full_text": full_text
    }


def extract_and_transcribe(video_path: str, session_id: str, temp_dir: str) -> dict | None:
    """
    Full pipeline: extract audio from video then transcribe.
    The intermediate WAV is stored in temp_dir.
    Returns the transcription result dict, or None if no audio track exists.
    """
    audio_path = os.path.join(temp_dir, f"{session_id}_audio.wav")
    try:
        extract_audio(video_path, audio_path)
    except ValueError as e:
        logger.warning(f"Skipping transcription for session {session_id}: {e}")
        return None

    result = transcribe(audio_path)
    return result

