import re
import threading
import time
import unittest
from unittest.mock import patch
from ai_service.pipeline import assignment_draft, Unavailable


def questions(start, count):
    return [{'prompt': f'Question {i}?', 'solution': f'Solution {i}.', 'rubric': '10 marks.'}
            for i in range(start, start + count)]


def batch_size(task):
    return int(re.search(r'Create exactly (\d+)', task).group(1))


class AssignmentDraftTests(unittest.TestCase):
    def draft(self, side_effect, count=20, **kwargs):
        with patch('ai_service.pipeline.generate', side_effect=side_effect) as generate:
            result = assignment_draft('Final', 'Cover the lecture', count,
                                      lecture={'title': 'L', 'transcript': 'Lecture text.'},
                                      **kwargs)
            return result, generate

    def test_batches_run_in_parallel(self):
        barrier = threading.Barrier(2)

        def generate(task, source, validate, **kwargs):
            barrier.wait(timeout=5)  # sequential batches would break this
            start = 0 if 'batch 1 of 2' in task else 10
            data = {'questions': questions(start, batch_size(task))}
            validate(data)
            return data, 'groq'

        result, generate = self.draft(generate)
        self.assertEqual(len(result['questions']), 20)
        self.assertEqual(generate.call_count, 2)

    def test_cross_batch_duplicates_filtered_and_topped_up(self):
        def generate(task, source, validate, **kwargs):
            if 'top-up' in task:
                self.assertEqual(batch_size(task), 5)
                self.assertIn('Question 0?', task)  # avoid-list is passed
                data = {'questions': questions(15, 5)}
            elif 'batch 1 of 2' in task:
                data = {'questions': questions(0, 10)}
            else:  # second batch repeats 5 prompts from the first
                data = {'questions': questions(5, 10)}
            validate(data)
            return data, 'groq'

        result, generate = self.draft(generate)
        prompts = [q['prompt'] for q in result['questions']]
        self.assertEqual(len(prompts), 20)
        self.assertEqual(len(set(prompts)), 20)
        self.assertEqual(generate.call_count, 3)  # 2 batches + 1 top-up

    def test_failed_batch_recovered_by_top_up(self):
        def generate(task, source, validate, **kwargs):
            if 'batch 2 of 2' in task:
                raise Unavailable('Groq: rate-limited.')
            start = 10 if 'top-up' in task else 0
            data = {'questions': questions(start, batch_size(task))}
            validate(data)
            return data, 'gemini'

        result, _ = self.draft(generate)
        self.assertEqual(len(result['questions']), 20)

    def test_partial_failure_raises_with_partial_count(self):
        # Node requires exactly `count` questions, so >=10 generated is
        # reported in the error, never returned as a short success.
        def generate(task, source, validate, **kwargs):
            if 'batch 1 of 2' in task:
                data = {'questions': questions(0, 10)}
                validate(data)
                return data, 'groq'
            raise Unavailable('Groq: rate-limited.')

        with patch('ai_service.pipeline.generate', side_effect=generate):
            with self.assertRaises(Unavailable) as raised:
                assignment_draft('Final', 'Cover the lecture', 20,
                                 lecture={'title': 'L', 'transcript': 'Lecture text.'})
        self.assertIn('generated 10 of 20 questions', str(raised.exception))
        self.assertIn('not saved', str(raised.exception))

    def test_overall_deadline_bounds_generation(self):
        def generate(task, source, validate, **kwargs):
            time.sleep(0.3)
            data = {'questions': questions(0, batch_size(task))}
            validate(data)
            return data, 'groq'

        started = time.monotonic()
        with patch('ai_service.pipeline.generate', side_effect=generate):
            with self.assertRaises(Unavailable) as raised:
                assignment_draft('Final', 'Cover the lecture', 20,
                                 lecture={'title': 'L', 'transcript': 'Lecture text.'},
                                 deadline_seconds=0.05)
        self.assertLess(time.monotonic() - started, 0.25)
        self.assertIn('generated 0 of 20 questions', str(raised.exception))
        self.assertIn('deadline', str(raised.exception).lower())


if __name__ == '__main__':
    unittest.main()
