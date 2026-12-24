import io
import json
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError
from email.message import Message
from ai_service.provider_retry import open_with_retry, retry_hint

def error(status=429,delay=None,body=None):
    headers=Message()
    if delay is not None: headers['Retry-After']=str(delay)
    return HTTPError('https://provider.invalid',status,'Provider error',headers,io.BytesIO(json.dumps(body or {}).encode()))

class ProviderRetryTests(unittest.TestCase):
    def test_retry_after_then_success(self):
        opener=Mock(side_effect=[error(delay=3),'ok'])
        with patch('ai_service.provider_retry.time.sleep') as sleep,patch('ai_service.provider_retry.random.uniform',return_value=0):
            self.assertEqual(open_with_retry(opener,object()),'ok')
            sleep.assert_called_once_with(3);self.assertEqual(opener.call_count,2)
    def test_backoff_is_bounded(self):
        opener=Mock(side_effect=[error(503),error(503),error(503)])
        with patch('ai_service.provider_retry.time.sleep') as sleep,patch('ai_service.provider_retry.random.uniform',return_value=0):
            with self.assertRaises(HTTPError):open_with_retry(opener,object())
            self.assertEqual([c.args[0] for c in sleep.call_args_list],[2,4]);self.assertEqual(opener.call_count,3)
    def test_long_delay_is_not_shortened(self):
        opener=Mock(side_effect=error(delay=60))
        with patch('ai_service.provider_retry.time.sleep') as sleep:
            with self.assertRaises(HTTPError):open_with_retry(opener,object())
            sleep.assert_not_called();self.assertEqual(opener.call_count,1)
    def test_daily_and_zero_quota_do_not_retry(self):
        bodies=[{'error':{'code':'insufficient_quota'}},{'error':{'message':'Tokens per day reached'}},{'error':{'details':[{'violations':[{'quotaId':'GeneratePerDay','quotaValue':'0'}]}]}}]
        for body in bodies:
            opener=Mock(side_effect=error(body=body))
            with self.subTest(body=body),patch('ai_service.provider_retry.time.sleep') as sleep:
                with self.assertRaises(HTTPError) as raised:open_with_retry(opener,object())
                self.assertTrue(raised.exception.daily_quota);sleep.assert_not_called()
    def test_auth_invalid_request_and_timeouts_not_retried(self):
        for failure in [error(401),error(403),error(400),TimeoutError()]:
            opener=Mock(side_effect=failure)
            with self.subTest(failure=failure),patch('ai_service.provider_retry.time.sleep') as sleep:
                with self.assertRaises(type(failure)):open_with_retry(opener,object())
                sleep.assert_not_called();self.assertEqual(opener.call_count,1)
    def test_google_retry_hint_and_header_use_longer_delay(self):
        body={'error':{'details':[{'@type':'type.googleapis.com/google.rpc.RetryInfo','retryDelay':'5s'}]}}
        self.assertEqual(retry_hint(error(delay=2,body=body)),(5,False))
    def test_deadline_bounds_request_timeout(self):
        opener=Mock(return_value='ok')
        with patch('ai_service.provider_retry.time.monotonic',side_effect=[0,80]):
            open_with_retry(opener,object(),budget=85)
            self.assertEqual(opener.call_args.kwargs['timeout'],5)
    def test_try_again_message_delay(self):
        body={'error':{'message':'Rate limit reached. Please try again in 8.5s.'}}
        self.assertEqual(retry_hint(error(body=body)),(8.5,False))
        body={'error':{'message':'Please try again in 1m30s.'}}
        self.assertEqual(retry_hint(error(body=body)),(90,False))
    def test_http_date(self):
        with patch('ai_service.provider_retry.time.time',return_value=0):
            self.assertEqual(retry_hint(error(delay='Thu, 01 Jan 1970 00:00:10 GMT')),(10,False))
