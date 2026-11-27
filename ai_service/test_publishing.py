import io
import os
import tempfile
import unittest
from unittest.mock import patch
from ai_service.app import create_app
import json

class PublishingTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(dir="ai_service/local_content")
        self.env=patch.dict(os.environ,{'AI_DEV_MODE':'true','AI_SERVICE_TOKEN':'','LECTURE_STORAGE_DIR':self.temp.name})
        self.env.start()
        self.client=create_app().test_client()
        self.data={'title':'Generative AI','course':'AI foundations','notes':'AI generates content.','questions':[{'question':'What does it create?','options':['Content','Nothing','A battery','A screen'],'answer':0}]}
    def tearDown(self):
        self.env.stop();self.temp.cleanup()
    def save(self,data=None,video=True):
        body={'lecture':json.dumps(data or self.data)}
        if video:body['video']=(io.BytesIO(b'test-video'), 'lecture.mp4')
        return self.client.post('/teacher/lectures',data=body)
    def publish(self,draft,reviewed=True):
        return self.client.post('/teacher/lectures/'+draft['id']+'/publish',json={'revision':draft['revision'],'reviewed':reviewed})
    def test_draft_hidden_review_required_and_answers_private(self):
        draft=self.save().json
        self.assertEqual(self.client.get('/student/lectures').json['lectures'],[])
        self.assertEqual(self.client.get('/student/lectures/'+draft['id']+'/video').status_code,404)
        self.assertEqual(self.publish(draft,False).status_code,400)
        self.assertEqual(self.publish(draft).status_code,200)
        public=self.client.get('/student/lectures').json['lectures'][0]
        self.assertNotIn('answer',public['questions'][0])
        self.assertNotIn('transcript',public)
        with self.client.get(public['videoUrl'],headers={'Range':'bytes=0-3'}) as response:
            self.assertEqual(response.status_code,206)
        self.assertEqual(self.client.post('/student/lectures/'+draft['id']+'/quiz',json={'revision':draft['revision'],'answers':[0]}).json['score'],1)
    def test_edits_preserve_snapshot_and_stale_publish_rejected(self):
        draft=self.save().json;self.publish(draft)
        edited=self.save({**draft,'notes':'Changed draft'},False).json
        self.assertEqual(self.client.get('/student/lectures').json['lectures'][0]['notes'],self.data['notes'])
        self.assertEqual(self.publish(draft).status_code,409)
        self.assertEqual(self.save(draft,False).status_code,409)
        self.publish(edited)
        self.assertEqual(self.client.get('/student/lectures').json['lectures'][0]['notes'],'Changed draft')
        self.assertEqual(self.client.post('/student/lectures/'+draft['id']+'/quiz',json={'revision':draft['revision'],'answers':[0]}).status_code,409)
        self.client.post('/teacher/lectures/'+draft['id']+'/unpublish')
        self.assertEqual(self.client.get('/student/lectures').json['lectures'],[])
        self.assertEqual(self.client.get('/student/lectures/'+draft['id']+'/video').status_code,404)
    def test_incomplete_and_invalid_content_cannot_publish(self):
        draft=self.save(video=False).json
        self.assertEqual(self.publish(draft).status_code,400)
        incomplete=self.save({**self.data,'questions':[{'question':'','options':['']*4,'answer':0}]}).json
        self.assertEqual(self.publish(incomplete).status_code,400)
        self.assertEqual(self.save({**self.data,'id':'../../escape'}).status_code,400)
    def test_persistence_and_local_only(self):
        draft=self.save().json
        other=create_app().test_client()
        self.assertEqual(other.get('/teacher/lectures').json['lectures'][0]['id'],draft['id'])
        with patch.dict(os.environ,{'AI_DEV_MODE':'false','AI_SERVICE_TOKEN':'test'}):
            self.assertEqual(other.get('/teacher/lectures',headers={'Authorization':'Bearer test'}).status_code,403)
if __name__=='__main__':unittest.main()
