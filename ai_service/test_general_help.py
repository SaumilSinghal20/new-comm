import os
import unittest
from unittest.mock import patch
from ai_service.app import create_app
from ai_service.lecture_chat import answer_general, answer_lecture
class GeneralHelpTests(unittest.TestCase):
 def test_general_explicitly_uses_general_knowledge_and_no_sources(self):
  with patch('ai_service.lecture_chat.generate',return_value=({'answer':'Tokens are text units.'},'groq')) as generate:
   r=answer_general('What are tokens?');self.assertEqual(r['status'],'general');self.assertEqual(r['sources'],[]);self.assertIs(generate.call_args.kwargs['grounded'],False)
 def test_lecture_stays_grounded(self):
  with patch('ai_service.lecture_chat.generate') as generate:
   self.assertEqual(answer_lecture('Tokens?',{'transcript':''})['status'],'not-covered');generate.assert_not_called()
 def test_service_auth_and_validation(self):
  with patch.dict(os.environ,{'AI_SERVICE_TOKEN':'fixture-only'}):
   client=create_app().test_client();self.assertEqual(client.post('/internal/general-chat',json={'question':'Tokens?'}).status_code,401)
   headers={'Authorization':'Bearer fixture-only'}
   self.assertEqual(client.post('/internal/general-chat',headers=headers,json={'question':''}).status_code,400)
   with patch('ai_service.lecture_chat.answer_general',return_value={'answer':'Text units','status':'general','sources':[]}):
    self.assertEqual(client.post('/internal/general-chat',headers=headers,json={'question':'Tokens?'}).json['status'],'general')
