import io
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from ai_service.pipeline import generate, transcribe, Unavailable
from ai_service.groq_audio import transcribe_groq

class GroqTests(unittest.TestCase):
    def test_explicit_opt_in_and_json_validation(self):
        with patch.dict(os.environ, {'AI_PROVIDER':'groq','GROQ_API_KEY':'fixture-only','GROQ_LOCAL_FALLBACK':'false'}):
            with patch('ai_service.pipeline.post_json', return_value={'choices':[{'message':{'content':'{"answer":"ok"}'}}]}) as call:
                result,provider=generate('Reply in JSON','Fixture',lambda d:self.assertEqual(d['answer'],'ok'))
                self.assertEqual(provider,'groq');self.assertEqual(call.call_args.args[0],'https://api.groq.com/openai/v1/chat/completions')
            with patch('ai_service.pipeline.post_json', side_effect=TimeoutError):
                with self.assertRaises(Unavailable):generate('Task','Source',lambda d:None)
    def test_cloud_audio_multipart(self):
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ,{'GROQ_API_KEY':'fixture-only'}):
            p=Path(directory)/'sample.wav';p.write_bytes(b'RIFFfixture')
            with patch('ai_service.groq_audio.urlopen',return_value=io.BytesIO(json.dumps({'text':'Spoken words','segments':[]}).encode())) as call:
                result=transcribe_groq(p);self.assertEqual(result['provider'],'groq');self.assertEqual(result['transcript'],'Spoken words');self.assertIn(b'name="file"',call.call_args.args[0].data)
    def test_audio_fallback_is_labeled(self):
        with patch.dict(os.environ,{'AI_PROVIDER':'groq','GROQ_LOCAL_FALLBACK':'true'}),patch('ai_service.groq_audio.transcribe_groq',side_effect=TimeoutError),patch('ai_service.pipeline.transcribe_local',return_value={'transcript':'local'}):
            self.assertIn('local Whisper',transcribe('fixture.wav')['warning'])
