import io
import os
import unittest
from unittest.mock import patch
from ai_service.pipeline import encoder, chunks, retrieve, post_json, Unavailable
from ai_service.vision_questions import answer_photo
class CloudLatencyTests(unittest.TestCase):
 def tearDown(self):encoder.cache_clear()
 def test_cloud_retrieval_skips_heavy_local_model(self):
  encoder.cache_clear()
  with patch.dict(os.environ,{'AI_PROVIDER':'groq','EMBEDDING_BACKEND':'keyword'}):
   with self.assertRaises(Unavailable):encoder()
   passages=chunks('Tokens are pieces of text in an LLM.')
   hits,mode=retrieve('tokens',passages)
   self.assertEqual(mode,'keyword-fallback');self.assertTrue(hits)
 def test_cloud_generation_uses_short_retry_budget(self):
  with patch('ai_service.pipeline.open_with_retry',return_value=io.BytesIO(b'{"ok":true}')) as call:
   self.assertEqual(post_json('https://api.groq.com/test',{}),{'ok':True})
   # max_wait covers a real Groq Retry-After (~9s); budget still bounds it.
   self.assertEqual(call.call_args.kwargs,{'timeout':15,'budget':20,'max_attempts':3,'max_wait':30})
 def test_non_cloud_provider_honors_caller_timeout(self):
  for url in ['http://127.0.0.1:11434/api/chat','https://provider.example/v1/chat/completions']:
   with self.subTest(url=url),patch.dict(os.environ,{'GENERATION_TIMEOUT_SECONDS':'300'}),patch('ai_service.pipeline.urlopen',return_value=io.BytesIO(b'{"ok":true}')) as call:
    self.assertEqual(post_json(url,{},timeout=7),{'ok':True})
    self.assertEqual(call.call_args.kwargs,{'timeout':7})
 def test_unconfigured_hosted_vision_is_honest_fallback(self):
  from PIL import Image
  env={k:v for k,v in os.environ.items() if k not in ('GEMINI_API_KEY','GOOGLE_API_KEY')}
  env['RENDER']='true'
  with patch.dict(os.environ,env,clear=True),patch('ai_service.vision_questions.decode_photo',return_value=Image.new('RGB',(10,10))):
   with self.assertRaisesRegex(Unavailable,'missing Gemini API key'):answer_photo(None,{})
