import io,unittest
from unittest.mock import patch
from PIL import Image
from ai_service.image_questions import extract_question
from ai_service.pipeline import Unavailable
import ai_service.test_publishing as publishing

def picture(format='PNG',size=(100,100)):
    stream=io.BytesIO();Image.new('RGB',size,'white').save(stream,format);stream.seek(0);return stream
class ImageTests(unittest.TestCase):
    def test_invalid_and_oversized_images(self):
        for data in [io.BytesIO(b'not an image'),io.BytesIO(b'x'*(5*1024*1024+1)),picture('BMP'),picture(size=(4001,3000))]:
            with self.assertRaises(ValueError):extract_question(data)
    def test_empty_low_confidence_and_failure(self):
        with patch('ai_service.image_questions.reader',return_value=lambda image:(None,None)):
            self.assertEqual(extract_question(picture())['status'],'no-text')
        with patch('ai_service.image_questions.reader',return_value=lambda image:([[None,'What are tokens?',.7]],None)):
            result=extract_question(picture());self.assertEqual(result['text'],'What are tokens?');self.assertTrue(result['review_required']);self.assertTrue(result['low_confidence'])
        with patch('ai_service.image_questions.reader',side_effect=RuntimeError('missing model')):
            with self.assertRaises(Unavailable):extract_question(picture())
class ImageRoutes(unittest.TestCase):
    setUp=publishing.PublishingTests.setUp
    tearDown=publishing.PublishingTests.tearDown
    save=publishing.PublishingTests.save
    publish=publishing.PublishingTests.publish
    def upload(self,url,revision='1'):
        return self.client.post(url,data={'revision':revision,'image':(picture(),'question.png')})
    def test_only_published_current_lecture(self):
        draft=self.save().json;url='/student/lectures/'+draft['id']+'/image-question'
        self.assertEqual(self.upload(url).status_code,404);self.publish(draft)
        self.assertEqual(self.upload(url,'0').status_code,409)
        with patch('ai_service.image_questions.extract_question',return_value={'text':'Question','review_required':True}) as extract:
            self.assertEqual(self.upload(url).json['text'],'Question');extract.assert_called_once()
    def test_unpublished_during_extraction(self):
        draft=self.save().json;self.publish(draft)
        def extract(file):
            self.client.post('/teacher/lectures/'+draft['id']+'/unpublish');return {'text':'Hidden'}
        with patch('ai_service.image_questions.extract_question',side_effect=extract):
            self.assertEqual(self.upload('/student/lectures/'+draft['id']+'/image-question').status_code,404)
if __name__=='__main__':unittest.main()
