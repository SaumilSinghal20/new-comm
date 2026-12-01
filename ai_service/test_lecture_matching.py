import json
import unittest
from unittest.mock import patch
from ai_service.lecture_chat import answer_lecture
from ai_service.pipeline import retrieve, Unavailable
class MatchingTests(unittest.TestCase):
 def test_shorthand_and_math_word_forms(self):
  with patch('ai_service.pipeline.encoder',side_effect=Unavailable()):
   hits,_=retrieve('diff bw integration and differentiation',['An integral accumulates quantities. A derivative measures their rate of change.'])
  self.assertEqual(hits[0]['score'],1)
 def test_notes_are_not_discarded(self):
  def generate(task,source,validate):
   passages=json.loads(source)['passages'];self.assertTrue(any('rate of change' in p['text'] for p in passages))
   data={'covered':True,'answer':'Integration accumulates; differentiation measures change.','citations':[1,2]};validate(data);return data,'test'
  with patch('ai_service.pipeline.encoder',side_effect=Unavailable()),patch('ai_service.lecture_chat.generate',side_effect=generate):
   result=answer_lecture('diff bw integration and differentiation',{'transcript':'Integration accumulates quantities.','notes':'Differentiation measures rate of change.'})
  self.assertEqual(result['status'],'answered')
 def test_short_lecture_mismatch_is_assessed_without_inventing_answer(self):
  with patch('ai_service.pipeline.encoder',side_effect=Unavailable()),patch('ai_service.lecture_chat.generate',return_value=({'covered':False,'answer':'Not supported','citations':[]},'test')) as generate:
   result=answer_lecture('Who won the football match?',{'transcript':'Integration accumulates quantities.'})
  generate.assert_called_once();self.assertEqual(result['status'],'not-covered')
