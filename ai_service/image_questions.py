"""Local photo text extraction. Images are decoded in memory and never persisted."""
from functools import lru_cache
from io import BytesIO
import threading
import warnings
from .pipeline import Unavailable

_lock=threading.Lock()
@lru_cache(maxsize=1)
def reader():
    from rapidocr_onnxruntime import RapidOCR
    return RapidOCR(intra_op_num_threads=2, inter_op_num_threads=2)

def decode_photo(file):
    from PIL import Image, ImageOps, UnidentifiedImageError
    payload=file.read(5*1024*1024+1)
    if not payload or len(payload)>5*1024*1024:
        raise ValueError('Choose a photo up to 5 MB.')
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('error', Image.DecompressionBombWarning)
            with Image.open(BytesIO(payload)) as source:
                if source.format not in {'JPEG','PNG','WEBP'}:raise ValueError('Choose a JPG, PNG or WebP image.')
                if source.width*source.height>12_000_000:raise ValueError('Choose a photo with at most 12 megapixels.')
                if getattr(source,'n_frames',1)>1:raise ValueError('Choose a still photo rather than an animated image.')
                source.load()
                photo=ImageOps.exif_transpose(source).convert('RGB')
                photo.thumbnail((2200,2200))
    except (UnidentifiedImageError, OSError, Image.DecompressionBombWarning, Image.DecompressionBombError):
        raise ValueError('This image could not be read. Try another JPG, PNG or WebP photo.')
    return photo

def extract_question(file):
    photo=decode_photo(file)
    if not _lock.acquire(blocking=False):raise Unavailable('Another photo is being read. Try again in a moment.')
    try:
        import numpy as np
        result,_=reader()(np.asarray(photo)[:,:,::-1].copy())
        lines=[{'text':str(row[1]),'confidence':round(float(row[2]),3)} for row in (result or []) if str(row[1]).strip()]
    except Exception as exc:
        raise Unavailable('The local photo reader is unavailable. Type the question or retry later.') from exc
    finally:
        _lock.release()
    text='\n'.join(line['text'] for line in lines)
    if len(text)>6000:raise ValueError('This photo has too much text. Crop it to just your question.')
    return {'text':text,'status':'review-required' if text else 'no-text','review_required':True,
            'warning':('Check every word, number and symbol before asking. Handwriting, formulas and diagrams may not be read correctly.' if text else 'No readable text found. Try a clearer crop or type the question. Diagrams alone cannot be interpreted.'),
            'low_confidence':any(line['confidence']<.8 for line in lines),'method':'local-ocr'}
