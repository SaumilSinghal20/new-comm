import os
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from ai_service.pipeline import resources

class GenerationErrors(unittest.TestCase):
    def test_safe_http_diagnostics_preserve_transcript(self):
        for status, phrase in [(401, 'API key'), (403, 'denied access'), (429, 'quota'), (500, 'temporarily unavailable')]:
            with self.subTest(status=status), patch.dict(os.environ, {'AI_PROVIDER':'groq','GROQ_API_KEY':'fixture','GROQ_LOCAL_FALLBACK':'false'}), patch('ai_service.pipeline.post_json', side_effect=HTTPError('https://provider.invalid',status,'SECRET provider detail',{},None)):
                result=resources('Sample transcript')
                self.assertEqual(result['status'],'partial')
                self.assertEqual(result['questions'],[])
                self.assertIn('Sample transcript',result['notes'])
                self.assertIn(phrase,result['warning'])
                self.assertNotIn('SECRET',result['warning'])
    def test_invalid_output_is_not_published(self):
        with patch.dict(os.environ, {'AI_PROVIDER':'groq','GROQ_API_KEY':'fixture','GROQ_LOCAL_FALLBACK':'false'}), patch('ai_service.pipeline.post_json', return_value={'choices':[{'message':{'content':'{}'}}]}):
            result=resources('Sample transcript')
            self.assertIn('incomplete or had an invalid format',result['warning'])
            self.assertEqual(result['questions'],[])
    def test_truncated_output_is_explained(self):
        with patch.dict(os.environ, {'AI_PROVIDER':'groq','GROQ_API_KEY':'fixture','GROQ_LOCAL_FALLBACK':'false'}), patch('ai_service.pipeline.post_json', return_value={'choices':[{'finish_reason':'length'}]}):
            self.assertIn('output limit',resources('Sample transcript')['warning'])
