import os
import unittest
from unittest.mock import patch
from ai_service.app import create_app

class InternalGatewayTests(unittest.TestCase):
    def test_internal_requires_secret_even_in_dev(self):
        with patch.dict(os.environ, {'AI_DEV_MODE':'true','AI_SERVICE_TOKEN':''}):
            self.assertEqual(create_app().test_client().post('/internal/lecture/chat',json={}).status_code,503)
    def test_context_and_photo_dispatch(self):
        with patch.dict(os.environ, {'AI_SERVICE_TOKEN':'test-only'}):
            client=create_app().test_client()
            self.assertEqual(client.post('/internal/lecture/chat',json={}).status_code,401)
            headers={'Authorization':'Bearer test-only'}
            with patch('ai_service.lecture_chat.answer_lecture',return_value={'answer':'Grounded','sources':[]}) as answer:
                result=client.post('/internal/lecture/chat',headers=headers,json={'question':'Tokens?','lecture':{'transcript':'Tokens are text pieces.'}})
                self.assertEqual(result.status_code,200)
                self.assertEqual(answer.call_args.args[1]['transcript'],'Tokens are text pieces.')
            self.assertEqual(client.post('/internal/lecture/photo-chat',headers=headers,data={'lecture':'{}'}).status_code,400)
            import io
            with patch('ai_service.vision_questions.answer_photo',return_value={'answer':'Diagram explanation'}) as photo:
                result=client.post('/internal/lecture/photo-chat',headers=headers,data={'lecture':'{"notes":"Teacher evidence"}','image':(io.BytesIO(b'fixture'),'question.png')})
                self.assertEqual(result.status_code,200)
                self.assertEqual(photo.call_args.args[1]['notes'],'Teacher evidence')
