"""Explicit one-time downloads and real inference smoke tests."""
import json
import os
from pathlib import Path
os.environ.setdefault('HF_HOME', 'D:/AdaptivePath-AI/models/huggingface')
os.environ.setdefault('HF_HUB_DISABLE_SYMLINKS_WARNING', '1')
from sentence_transformers import SentenceTransformer
from faster_whisper import WhisperModel

model=SentenceTransformer('sentence-transformers/all-MiniLM-L6-v2')
vectors=model.encode(['A block scopes a let variable.', 'A let variable is visible inside its block.'],normalize_embeddings=True)
print(json.dumps({'stage':'minilm','shape':list(vectors.shape),'similarity':float(vectors[0]@vectors[1])}),flush=True)
for name in ['small','base']:
    WhisperModel(name,device='cpu',compute_type='int8')
    print(json.dumps({'stage':'whisper','model':name,'loaded':True}),flush=True)
