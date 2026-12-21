"""Groq speech-to-text adapter. Called only when AI_PROVIDER=groq."""
import json
import os
from pathlib import Path
from uuid import uuid4
from urllib.request import Request, urlopen
from .provider_retry import open_with_retry


def transcribe_groq(path):
    key = os.getenv('GROQ_API_KEY')
    if not key:
        raise ValueError('Groq API key missing')
    file = Path(path)
    if file.stat().st_size > 25_000_000:
        raise ValueError('Groq free-tier upload exceeds 25 MB')
    boundary = 'communitylearn-' + uuid4().hex
    model = os.getenv('GROQ_TRANSCRIPTION_MODEL', 'whisper-large-v3-turbo')
    parts = []
    for name, value in [('model', model), ('response_format', 'verbose_json')]:
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode())
    # Use a generated filename, never interpolate a user-controlled filename into headers.
    suffix = file.suffix.lower()
    if suffix not in {'.mp4', '.webm', '.ogg', '.wav', '.mp3', '.m4a', '.flac'}:
        raise ValueError('Unsupported audio format')
    parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="lecture{suffix}"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode())
    parts.extend([file.read_bytes(), f'\r\n--{boundary}--\r\n'.encode()])
    req = Request('https://api.groq.com/openai/v1/audio/transcriptions', data=b''.join(parts),
                  headers={'Authorization': 'Bearer '+key, 'User-Agent': 'CommunityLearn/1.0',
                           'Content-Type': 'multipart/form-data; boundary='+boundary})
    # Bounded so a cold start plus transcription stays inside the Node
    # gateway's 190s cap instead of stacking retries past it.
    with open_with_retry(urlopen, req, timeout=75, budget=110, max_attempts=2) as response:
        raw = response.read(2_000_001)
        if len(raw) > 2_000_000:
            raise ValueError('Transcription response too large')
        result = json.loads(raw)
    if not isinstance(result.get('text'), str) or not result['text'].strip():
        raise ValueError('No speech detected')
    return {'transcript': result['text'].strip(), 'segments': result.get('segments', []),
            'language': result.get('language', ''), 'model': model, 'provider': 'groq', 'review_required': True}
