import io
import json
import os
import unittest
from email.message import Message
from unittest.mock import patch
from urllib.error import HTTPError
from ai_service.pipeline import generate, resources, Unavailable, DEFAULT_GEMINI_MODEL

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
    def test_groq_429_waits_retry_after_then_succeeds(self):
        # Live failure: Groq asked for ~9s but max_wait=3 refused the wait.
        headers=Message();headers['Retry-After']='9'
        rate_limited=HTTPError('https://api.groq.com/openai/v1/chat/completions',429,'limit',headers,io.BytesIO(b'{}'))
        ok=io.BytesIO(json.dumps(response({'answer':'Groq after wait'})).encode())
        with patch.dict(os.environ,ENV),patch('ai_service.pipeline.urlopen',side_effect=[rate_limited,ok]) as opener,patch('ai_service.provider_retry.time.sleep') as sleep,patch('ai_service.provider_retry.random.uniform',return_value=0):
            result=generate('Return an answer','Reference',validate,timeout=60)
        self.assertEqual(result[1],'groq');self.assertEqual(opener.call_count,2)
        sleep.assert_called_once_with(9)
    def test_gemini_404_retries_with_valid_default_model(self):
        not_found=HTTPError('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',404,'not found',{},io.BytesIO(b'{}'))
        result,calls=self.run_generation(
            [TimeoutError(),not_found,response({'answer':'Gemini default'})],
            {'GEMINI_MODEL':'gemini-3.5-flash-lite'})
        self.assertEqual(result[1],'gemini');self.assertEqual(len(calls),3)
        self.assertEqual(calls[1].args[1]['model'],'gemini-3.5-flash-lite')
        self.assertEqual(calls[2].args[1]['model'],DEFAULT_GEMINI_MODEL)
        self.assertEqual(DEFAULT_GEMINI_MODEL,'gemini-2.5-flash')
    def test_gemini_default_model_and_models_prefix_normalized(self):
        for configured in ['', 'models/gemini-2.5-flash']:
            with self.subTest(configured=configured):
                _,calls=self.run_generation([TimeoutError(),response({'answer':'Gemini'})],
                                             {'GEMINI_MODEL':configured})
                self.assertEqual(calls[1].args[1]['model'],'gemini-2.5-flash')
    def test_gemini_404_on_default_model_gives_clear_env_error(self):
        not_found=HTTPError('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',404,'not found',{},io.BytesIO(b'{}'))
        with patch.dict(os.environ,{**ENV,'GEMINI_MODEL':'gemini-2.5-flash'}),patch('ai_service.pipeline.post_json',side_effect=[TimeoutError(),not_found]):
            with self.assertRaises(Unavailable) as raised:
                generate('Return an answer','Reference',validate)
        self.assertIn('GEMINI_MODEL',str(raised.exception))
        self.assertIn('gemini-2.5-flash',str(raised.exception))
