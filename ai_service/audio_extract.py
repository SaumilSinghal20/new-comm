"""Extract small mono speech audio from a lecture video before transcription.

Groq downsamples to 16 kHz mono anyway, so uploading the raw video wastes
bandwidth and hits the 25 MB free-tier cap. Extracting 16 kHz mono Opus at
24 kbps turns a 30-minute lecture into roughly 5 MB of audio.
Uses the ffmpeg binary shipped with Render's native runtimes; returns None
when ffmpeg is unavailable or extraction fails so callers can fall back.
"""
import logging
import shutil
import subprocess
from pathlib import Path

log = logging.getLogger(__name__)

AUDIO_SUFFIXES = {'.mp3', '.m4a', '.wav', '.flac', '.ogg', '.opus'}
GROQ_FREE_LIMIT = 25_000_000


def _run_ffmpeg(source, target, codec_args):
    result = subprocess.run(
        ['ffmpeg', '-nostdin', '-v', 'error', '-y', '-i', str(source),
         '-vn', '-ac', '1', '-ar', '16000', *codec_args, str(target)],
        capture_output=True, timeout=120, check=False)
    return result.returncode == 0 and target.is_file() and target.stat().st_size > 0


def extract_audio(path, directory):
    """Return Path to extracted .ogg/.m4a audio, or None if not possible/needed."""
    source = Path(path)
    if not source.is_file():
        return None
    if source.suffix.lower() in AUDIO_SUFFIXES and source.stat().st_size <= GROQ_FREE_LIMIT:
        return None  # Already small audio; send as-is.
    if not shutil.which('ffmpeg'):
        log.warning('ffmpeg not available; cannot extract audio')
        return None
    directory = Path(directory)
    for name, codec in [('lecture-audio.ogg', ['-c:a', 'libopus', '-b:a', '24k']),
                        ('lecture-audio.m4a', ['-c:a', 'aac', '-b:a', '32k'])]:
        target = directory / name
        try:
            if _run_ffmpeg(source, target, codec):
                return target
        except (subprocess.TimeoutExpired, OSError) as exc:
            log.warning('Audio extraction failed: %s', type(exc).__name__)
            return None
    return None
