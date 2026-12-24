import unittest
from unittest.mock import patch
from ai_service.vision_questions import answer_photo,validate_interpretation
from ai_service.pipeline import Unavailable
from ai_service.test_image_questions import picture
import ai_service.test_publishing as publishing
GOOD={'readable':True,'content_type':'study','question':'Explain this diagram','observations':'Prompt -> AI -> new image','uncertainties':[]}
class VisionTests(unittest.TestCase):
    def test_image_interpretation_is_question_not_lecture_source(self):
        lecture={'transcript':'Approved lecture'}
        with patch('ai_service.vision_questions.vision_request',return_value=(GOOD,'gemini-2.5-flash')),patch('ai_service.vision_questions.answer_lecture',return_value={'status':'answered','sources':[{'id':1}]}) as answer:
            result=answer_photo(picture(),lecture,'Explain the arrows')
            self.assertEqual(result['interpretation'],GOOD)
            self.assertEqual(answer.call_args.args[1],lecture)
            self.assertIn('Prompt -> AI',answer.call_args.args[0])
    def test_ambiguity_and_blank_stop_before_answering(self):
        for data in [{**GOOD,'observations':'Voltage is [unclear]','uncertainties':['Cannot read the voltage']},{**GOOD,'readable':False}]:
            with patch('ai_service.vision_questions.vision_request',return_value=(data,'gemini-2.5-flash')),patch('ai_service.vision_questions.answer_lecture') as answer:
                self.assertEqual(answer_photo(picture(),{})['status'],'needs-clarification');answer.assert_not_called()
    def test_general_caveat_is_visible_but_does_not_block_readable_photo(self):
        with patch('ai_service.vision_questions.vision_request',return_value=({**GOOD,'uncertainties':['Lecture supplied in next stage']},'gemini-2.5-flash')),patch('ai_service.vision_questions.answer_lecture',return_value={'status':'answered'}) as answer:
            result=answer_photo(picture(),{'transcript':'Approved lecture'})
            self.assertEqual(result['status'],'answered');self.assertTrue(result['image_warning']);answer.assert_called_once()
    def test_malformed_output_and_outage_are_explicit(self):
        for value in [{},{**GOOD,'readable':'yes'},{**GOOD,'uncertainties':'unknown'}]:
            with self.assertRaises(ValueError):validate_interpretation(value)
        with patch('ai_service.vision_questions.vision_request',side_effect=TimeoutError()),patch('ai_service.vision_questions.answer_lecture') as answer:
            with self.assertRaises(Unavailable):answer_photo(picture(),{})
            answer.assert_not_called()

class GeminiVisionTests(unittest.TestCase):
    def test_person_photo_is_never_identified(self):
        person={'readable':False,'content_type':'person','question':'','observations':'The photo shows a person and no readable study material.','uncertainties':[]}
        with patch('ai_service.vision_questions.vision_request',return_value=(person,'gemini-2.5-flash')),patch('ai_service.vision_questions.answer_lecture') as answer:
            result=answer_photo(picture(),{'transcript':'Lecture'},'Who is this person?')
        self.assertEqual(result['status'],'person-photo')
        self.assertIn('cannot identify',result['answer'])
        answer.assert_not_called()
    def test_gemini_request_sends_image_and_privacy_rules(self):
        import io,json,os
        from ai_service.vision_questions import gemini_vision_request
        from PIL import Image
        captured={}
        class Response:
            def __enter__(self):return self
            def __exit__(self,*a):return False
            def read(self,n=-1):
                body={'choices':[{'message':{'content':json.dumps({**GOOD,'visual_uncertainties':[]})}}]}
                return json.dumps(body).encode()
        def fake_urlopen(request,timeout=None):
            captured['url']=request.full_url
            captured['auth']=request.headers.get('Authorization')
            captured['payload']=json.loads(request.data)
            return Response()
        with patch.dict(os.environ,{'GEMINI_API_KEY':'test-key','GEMINI_MODEL':'gemini-2.5-flash'}),patch('ai_service.vision_questions.urlopen',side_effect=fake_urlopen):
            data,model=gemini_vision_request(Image.new('RGB',(20,20)),'Explain')
        self.assertEqual(model,'gemini-2.5-flash')
        self.assertEqual(data['content_type'],'study')
        self.assertTrue(captured['auth'].startswith('Bearer '))
        content=captured['payload']['messages'][1]['content']
        self.assertTrue(content[1]['image_url']['url'].startswith('data:image/jpeg;base64,'))
        self.assertIn('never identify',captured['payload']['messages'][0]['content'])
    def test_missing_key_on_render_is_honest_fallback(self):
        import os
        from ai_service.vision_questions import vision_request
        from PIL import Image
        env={k:v for k,v in os.environ.items() if k not in ('GEMINI_API_KEY','GOOGLE_API_KEY')}
        env['RENDER']='true'
        with patch.dict(os.environ,env,clear=True):
            with self.assertRaises(Unavailable) as ctx:
                vision_request(Image.new('RGB',(10,10)),'Explain')
        self.assertIn('missing Gemini API key',str(ctx.exception))

class VisionRouteTests(unittest.TestCase):
    setUp=publishing.PublishingTests.setUp
    tearDown=publishing.PublishingTests.tearDown
    save=publishing.PublishingTests.save
    publish=publishing.PublishingTests.publish
    def upload(self,url,revision='1'):
        return self.client.post(url,data={'revision':revision,'image':(picture(),'question.png'),'question':'Explain this'})
    def test_private_drafts_and_stale_revision(self):
        draft=self.save().json;url='/student/lectures/'+draft['id']+'/photo-chat'
        self.assertEqual(self.upload(url).status_code,404);self.publish(draft)
        self.assertEqual(self.upload(url,'0').status_code,409)
        with patch('ai_service.vision_questions.answer_photo',return_value={'answer':'Test answer','sources':[]}) as answer:
            self.assertEqual(self.upload(url).status_code,200)
            self.assertEqual(answer.call_args.args[1]['notes'],draft['notes'])
    def test_unpublish_while_vision_runs(self):
        draft=self.save().json;self.publish(draft)
        def answer(*args):
            self.client.post('/teacher/lectures/'+draft['id']+'/unpublish');return {'answer':'Hidden'}
        with patch('ai_service.vision_questions.answer_photo',side_effect=answer):
            self.assertEqual(self.upload('/student/lectures/'+draft['id']+'/photo-chat').status_code,404)
if __name__=='__main__':unittest.main()
