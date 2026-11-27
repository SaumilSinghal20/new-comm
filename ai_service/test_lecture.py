"""Run real models over a short video and save inspectable artifacts."""
import json
import sys
import time
from pathlib import Path
from .pipeline import transcribe, resources, retrieve, chunks

def main():
    video=Path(sys.argv[1]).resolve()
    if not video.is_file():raise SystemExit('Video file not found')
    destination=Path('ai_service/test_output')
    destination.mkdir(exist_ok=True)
    start=time.monotonic()
    transcript=transcribe(str(video))
    (destination/'transcript.json').write_text(json.dumps(transcript,indent=2,ensure_ascii=False),encoding='utf-8')
    print(json.dumps({'stage':'transcribed','characters':len(transcript['transcript']),'seconds':round(time.monotonic()-start,2)}),flush=True)
    result=resources(transcript['transcript'])
    (destination/'resources.json').write_text(json.dumps(result,indent=2,ensure_ascii=False),encoding='utf-8')
    (destination/'notes.md').write_text(result['notes'],encoding='utf-8')
    passages,mode=retrieve('What are the main concepts in this lecture?',chunks(transcript['transcript']))
    summary={'transcription_model':transcript['model'],'language':transcript['language'],'generation_provider':result['provider'],'generation_status':result['status'],'question_count':len(result['questions']),'retrieval':mode,'retrieved_passages':len(passages),'total_seconds':round(time.monotonic()-start,2)}
    (destination/'report.json').write_text(json.dumps(summary,indent=2),encoding='utf-8')
    print(json.dumps(summary),flush=True)
    if result['status']!='draft' or mode!='minilm':raise SystemExit('Incomplete model test: fallback was used; inspect report.json')
if __name__=='__main__':main()
