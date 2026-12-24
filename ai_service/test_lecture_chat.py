import unittest
from unittest.mock import patch
from ai_service.lecture_chat import answer_lecture
from ai_service.pipeline import Unavailable
import ai_service.test_publishing as publishing

class AnswerTests(unittest.TestCase):
    def test_generated_answer_and_citations(self):
        hit=[{'chunk':0,'text':'Generative AI creates content.','score':.8}]
        def generate(task,source,validate):
            data={'covered':True,'answer':'It creates new content.','citations':[1]};validate(data);return data,'ollama'
        with patch('ai_service.lecture_chat.chunks',return_value=['text']),patch('ai_service.lecture_chat.retrieve',return_value=(hit,'minilm')),patch('ai_service.lecture_chat.generate',side_effect=generate):
            result=answer_lecture('What does it do?',{'transcript':'Generative AI creates content.'})
        self.assertEqual(result['status'],'answered');self.assertEqual(result['sources'][0]['id'],1)
    def test_missing_and_irrelevant_sources(self):
        self.assertEqual(answer_lecture('Anything?',{})['status'],'not-covered')
        with patch('ai_service.lecture_chat.chunks',return_value=['x']),patch('ai_service.lecture_chat.retrieve',return_value=([{'score':.1}], 'minilm')),patch('ai_service.lecture_chat.generate') as generate:
            self.assertEqual(answer_lecture('Football?',{'transcript':'AI content'})['status'],'not-covered');generate.assert_not_called()
    def test_outage_returns_labelled_evidence(self):
        with patch('ai_service.lecture_chat.chunks',return_value=['x']),patch('ai_service.lecture_chat.retrieve',return_value=([{'chunk':0,'text':'Teacher explanation','score':.9}], 'minilm')),patch('ai_service.lecture_chat.generate',side_effect=Unavailable('Groq: The AI provider rate limit or quota was reached.')):
            result=answer_lecture('Explain?',{'notes':'Teacher explanation'})
        self.assertIn('rate limit or quota',result['answer']);self.assertEqual(result['status'],'retrieval-only');self.assertIn('Teacher notes',result['sources'][0]['label'])
    def test_outage_sources_limited_to_top_5_relevant(self):
        passages=[f'Passage {i}' for i in range(10)]
        hits=[{'chunk':i,'text':passages[i],'score':(i+1)/10} for i in range(9,-1,-1)]
        with patch('ai_service.lecture_chat.chunks',return_value=passages),patch('ai_service.lecture_chat.retrieve',return_value=(hits,'minilm')),patch('ai_service.lecture_chat.generate',side_effect=Unavailable('down')):
            result=answer_lecture('Explain?',{'transcript':'Lecture'})
        self.assertEqual([s['text'] for s in result['sources']],[f'Passage {i}' for i in range(9,4,-1)])

class MetaQuestionTests(unittest.TestCase):
    PARA=("Generative AI models learn patterns from large datasets and create new text images and code. "
          "Transformers use attention to weigh relationships between tokens. Training adjusts billions of parameters. "
          "Applications include chatbots summarisation and content creation, with risks like hallucination and bias. ")
    def test_conclusion_question_on_long_lecture_reaches_model(self):
        transcript=self.PARA*120  # long lecture, no word "conclusion" anywhere
        self.assertGreater(len(transcript),30000)
        def generate(task,source,validate):
            data={'covered':True,'answer':'GenAI creates content but can hallucinate.','citations':[1]};validate(data);return data,'groq'
        with patch('ai_service.lecture_chat.generate',side_effect=generate) as gen:
            result=answer_lecture('give me the conclusion of this lecture',{'transcript':transcript})
        self.assertTrue(gen.called)
        self.assertEqual(result['status'],'answered')
    def test_keyword_mismatch_lets_model_judge_coverage(self):
        transcript=self.PARA*120
        def generate(task,source,validate):
            data={'covered':False,'answer':'Not in the lecture.','citations':[]};validate(data);return data,'groq'
        with patch('ai_service.lecture_chat.generate',side_effect=generate) as gen:
            result=answer_lecture('Who won the football match?',{'transcript':transcript})
        self.assertTrue(gen.called)
        self.assertEqual(result['status'],'not-covered')
    def test_empty_lecture_says_what_is_missing(self):
        result=answer_lecture('Conclusion?',{'transcript':'','notes':''})
        self.assertEqual(result['status'],'not-covered')
        self.assertIn('no transcript or notes',result['answer'])

class ChatRouteTests(unittest.TestCase):
    setUp=publishing.PublishingTests.setUp
    tearDown=publishing.PublishingTests.tearDown
    save=publishing.PublishingTests.save
    publish=publishing.PublishingTests.publish
    def test_chat_requires_published_source_and_current_revision(self):
        draft=self.save().json;url='/student/lectures/'+draft['id']+'/chat'
        self.assertEqual(self.client.post(url,json={'question':'Explain','revision':1}).status_code,404)
        self.publish(draft)
        self.assertEqual(self.client.post(url,json={'question':'Explain','revision':0}).status_code,409)
        self.assertEqual(self.client.post(url,json={'question':'','revision':1}).status_code,400)
        with patch('ai_service.lecture_chat.answer_lecture',return_value={'answer':'Grounded','sources':[]}) as answer:
            result=self.client.post(url,json={'question':'Explain','revision':1,'transcript':'INJECTED browser source'})
            self.assertEqual(result.status_code,200)
            self.assertNotIn('INJECTED',str(answer.call_args))
    def test_unpublish_during_inference_blocks_answer(self):
        draft=self.save().json;self.publish(draft)
        def answer(*args):
            self.client.post('/teacher/lectures/'+draft['id']+'/unpublish')
            return {'answer':'Must not be returned','sources':[]}
        with patch('ai_service.lecture_chat.answer_lecture',side_effect=answer):
            self.assertEqual(self.client.post('/student/lectures/'+draft['id']+'/chat',json={'question':'Explain','revision':1}).status_code,404)

class NotCoveredFallbackTests(unittest.TestCase):
    LECTURE={'id':'l1','title':'Integration Basics','transcript':'Integration finds area under a curve.','notes':'# Definite integrals\nArea under curve.'}
    OTHER=[{'id':'l2','title':'Tokens and Embeddings','transcript':'A token is a unit of text that a model reads. Tokens are converted to embeddings.','notes':''}]
    def test_other_course_lecture_answers_and_is_cited(self):
        calls=[]
        def generate(task,source,validate):
            calls.append(source)
            # First call: current lecture does not cover it. Second: course lecture does.
            data={'covered':len(calls)>1,'answer':'A token is a unit of text.','citations':[1] if len(calls)>1 else []}
            validate(data);return data,'groq'
        with patch('ai_service.lecture_chat.generate',side_effect=generate):
            result=answer_lecture('what is tokens',self.LECTURE,course_lectures=self.OTHER)
        self.assertEqual(result['status'],'answered-other-lecture')
        self.assertEqual(result['source_lecture']['title'],'Tokens and Embeddings')
        self.assertIn('Tokens and Embeddings',result['answer'])
        self.assertIn('Tokens and Embeddings',result['sources'][0]['label'])
    def test_not_covered_anywhere_offers_actions_and_suggestions(self):
        def generate(task,source,validate):
            data={'covered':False,'answer':'Not covered.','citations':[]};validate(data);return data,'groq'
        with patch('ai_service.lecture_chat.generate',side_effect=generate):
            result=answer_lecture('Who won the football match?',self.LECTURE,course_lectures=self.OTHER)
        self.assertEqual(result['status'],'not-covered')
        self.assertEqual(result['actions'],['general','ask-teacher'])
        self.assertTrue(result['searched_course'])
        self.assertIn('other lectures',result['answer'])
        self.assertTrue(any('Integration Basics' in s for s in result['suggestions']))
        self.assertTrue(any('definite integrals' in s.lower() for s in result['suggestions']))
    def test_no_transcript_still_searches_course(self):
        def generate(task,source,validate):
            data={'covered':True,'answer':'A token is a unit of text.','citations':[1]};validate(data);return data,'groq'
        with patch('ai_service.lecture_chat.generate',side_effect=generate):
            result=answer_lecture('what is tokens',{'id':'l1','title':'Empty'},course_lectures=self.OTHER)
        self.assertEqual(result['status'],'answered-other-lecture')

if __name__=='__main__':unittest.main()
