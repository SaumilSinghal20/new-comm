import json
import os
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from ai_service.pipeline import generate, resources, Unavailable

ENV={'AI_PROVIDER':'groq','GROQ_API_KEY':'fixture-groq','GROQ_LOCAL_FALLBACK':'false','GEMINI_FALLBACK_ENABLED':'true','GEMINI_API_KEY':'fixture-gemini'}
def response(data):
    return {'choices':[{'message':{'content':json.dumps(data)}}]}
def validate(data):
    if not isinstance(data.get('answer'),str): raise ValueError('missing answer')

class GeminiFallbackTests(unittest.TestCase):
    def run_generation(self,side_effect,env=None,grounded=True):
        with patch.dict(os.environ,{**ENV,**(env or {})}), patch('ai_service.pipeline.post_json',side_effect=side_effect) as call:
            result=generate('Return an answer','Reference',validate,grounded=grounded)
            return result,call.call_args_list
    def test_success_does_not_call_google(self):
        result,calls=self.run_generation([response({'answer':'Groq'})])
        self.assertEqual(result[1],'groq');self.assertEqual(len(calls),1)
    def test_provider_failures_use_gemini(self):
        for failure in [TimeoutError(),HTTPError('https://example.invalid',429,'limit',{},None),ValueError('bad JSON')]:
            with self.subTest(failure=type(failure).__name__):
                result,calls=self.run_generation([failure,response({'answer':'Gemini'})])
                self.assertEqual(result[1],'gemini');self.assertIn('generativelanguage.googleapis.com',calls[1].args[0])
                self.assertEqual(calls[0].args[1]['messages'],calls[1].args[1]['messages'])
                self.assertEqual(calls[1].args[2],'fixture-gemini')
    def test_invalid_primary_response_uses_gemini(self):
        result,_=self.run_generation([response({}),response({'answer':'Valid'})]);self.assertEqual(result[1],'gemini')
    def test_disabled_or_missing_key_never_calls_google(self):
        for env in [{'GEMINI_FALLBACK_ENABLED':'false'},{'GEMINI_API_KEY':''}]:
            with patch.dict(os.environ,{**ENV,**env}),patch('ai_service.pipeline.post_json',side_effect=TimeoutError) as call:
                with self.assertRaises(Unavailable):generate('Task','Reference',validate)
                self.assertEqual(call.call_count,1)
    def test_both_fail_preserves_transcript(self):
        with patch.dict(os.environ,ENV),patch('ai_service.pipeline.post_json',side_effect=TimeoutError):
            result=resources('Original transcript')
            self.assertEqual(result['status'],'partial');self.assertEqual(result['questions'],[])
            self.assertIn('Original transcript',result['notes'])
    def test_general_mode_keeps_general_instructions(self):
        _,calls=self.run_generation([TimeoutError(),response({'answer':'General'})],grounded=False)
        self.assertIn('general knowledge',calls[1].args[1]['messages'][0]['content'])
    def test_missing_groq_key_can_use_enabled_gemini(self):
        result,calls=self.run_generation([response({'answer':'Gemini'})],{'GROQ_API_KEY':''})
        self.assertEqual(result[1],'gemini');self.assertEqual(len(calls),1)
