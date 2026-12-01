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
   self.assertEqual(call.call_args.kwargs,{'timeout':15,'budget':20,'max_attempts':2,'max_wait':3})
 def test_unavailable_hosted_vision_fails_before_decoding(self):
  with patch.dict(os.environ,{'RENDER':'true'}),patch('ai_service.vision_questions.decode_photo') as decode:
   with self.assertRaisesRegex(Unavailable,'Type the question'):answer_photo(None,{})
   decode.assert_not_called()
