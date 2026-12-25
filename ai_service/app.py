"""Development-only Flask AI gateway, isolated from the application backend."""
import hmac
import importlib.util
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from flask import Flask, jsonify, request
from werkzeug.exceptions import HTTPException
from .pipeline import Unavailable, assignment_draft, chunks, grade_assignment, retrieve, resources, transcribe


def create_app():
    app = Flask(__name__)
    app.config['MAX_CONTENT_LENGTH'] = 100 * 1024 * 1024
    origins = {'http://127.0.0.1:5173', 'http://localhost:5173'}

    @app.before_request
    def authorize():
        origin = request.headers.get('Origin')
        if origin and origin not in origins:
            return jsonify(error='Origin not allowed'), 403
        if request.method == 'OPTIONS':
            return '', 204
        if request.path.startswith('/internal/') and not os.getenv('AI_SERVICE_TOKEN'):
            return jsonify(error='Internal AI authentication is not configured'), 503
        if request.path == '/health':
            return None
        secret = os.getenv('AI_SERVICE_TOKEN')
        if secret:
            received = request.headers.get('Authorization', '')
            # Compare as bytes: compare_digest rejects non-ASCII str,
            # which would turn a bad token into a 500 instead of a 401.
            if not hmac.compare_digest(received.encode(), ('Bearer '+secret).encode()):
                return jsonify(error='AI gateway authentication required'), 401
        elif os.getenv('AI_DEV_MODE') != 'true' or request.remote_addr not in {'127.0.0.1', '::1'}:
            return jsonify(error='Set AI_SERVICE_TOKEN, or explicitly enable AI_DEV_MODE for loopback development.'), 401

    @app.after_request
    def cors(response):
        origin = request.headers.get('Origin')
        if origin in origins:
            response.headers['Access-Control-Allow-Origin'] = origin
            response.headers['Vary'] = 'Origin'
            response.headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization'
            response.headers['Access-Control-Allow-Methods'] = 'POST, GET, OPTIONS'
        response.headers['Cache-Control'] = 'no-store'
        return response

    @app.errorhandler(HTTPException)
    def http_error(error):
        return jsonify(error=error.description), error.code

    @app.errorhandler(ValueError)
    def bad_input(error):
        return jsonify(error=str(error)), 400

    @app.errorhandler(Unavailable)
    def unavailable(error):
        return jsonify(error=str(error), status='unavailable'), 503

    def text_input(data, name, maximum=24000):
        value = data.get(name)
        if not isinstance(value, str) or not value.strip() or len(value) > maximum:
            raise ValueError(f'{name} must contain 1–{maximum} characters.')
        return value.strip()

    def body():
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            raise ValueError('A JSON object is required.')
        return data

    @app.get('/health')
    def health():
        return jsonify(status='ok', mode='development gateway', provider=os.getenv('AI_PROVIDER', 'local'),
                       embedding_model='sentence-transformers/all-MiniLM-L6-v2',
                       packages={name: bool(importlib.util.find_spec(name)) for name in ['sentence_transformers', 'faster_whisper']},
                       note='Package presence does not mean model weights are cached or a generator is running.')

    @app.post('/teacher/resources')
    def teacher_resources():
        return jsonify(resources(text_input(body(), 'transcript')))

    @app.post('/teacher/transcribe')
    def teacher_transcribe():
        file = request.files.get('video')
        if not file or Path(file.filename or '').suffix.lower() not in {'.mp4', '.webm', '.ogg', '.wav', '.mp3', '.m4a'}:
            raise ValueError('Upload a supported video/audio file as video, up to 100 MB.')
        with TemporaryDirectory(prefix='communitylearn-asr-') as directory:
            path = Path(directory) / ('lecture'+Path(file.filename).suffix.lower())
            file.save(path)
            return jsonify(transcribe(str(path)))

    @app.post('/search')
    def search():
        data = body()
        hits, mode = retrieve(text_input(data, 'question', 2000), chunks(text_input(data, 'transcript', 100000)))
        return jsonify(matches=hits, retrieval=mode)

    @app.post('/student/chat')
    def chat():
        if request.files.getlist('images'):
            return jsonify(error='Image understanding is not connected yet. Enter the question as text; images have not been processed.'), 503
        data = request.form if request.form else body()
        question = text_input(data, 'question', 2000)
        transcript = data.get('transcript', '')
        if not isinstance(transcript, str) or not transcript.strip():
            return jsonify(error='Lecture source is required. Course retrieval and enrollment checks are not connected yet.'), 503
        if len(transcript) > 100000:
            raise ValueError('Transcript must be at most 100,000 characters.')
        hits, mode = retrieve(question, chunks(transcript))
        # Return actual excerpts, never label retrieval alone as a generated answer.
        answer = 'Relevant lecture excerpts (not a generated explanation):\n\n'+'\n\n'.join(h['text'] for h in hits) if hits else 'No matching lecture passages found. Ask your teacher or rephrase your question.'
        return jsonify(answer=answer, sources=hits, retrieval=mode, status='retrieval-only')

    @app.post('/internal/assignments/generate')
    def assignment_generate():
        data = body()
        count = data.get('count')
        lecture = data.get('lecture') if isinstance(data.get('lecture'), dict) else {}
        for key, limit in [('title', 200), ('course', 200), ('transcript', 24000), ('notes', 8000)]:
            if not isinstance(lecture.get(key, ''), str) or len(lecture.get(key, '')) > limit:
                raise ValueError('Invalid lecture context.')
        difficulty = data.get('difficulty') or 'mixed'
        question_type = data.get('questionType') or 'mixed'
        if difficulty not in {'easy', 'medium', 'hard', 'mixed'} or question_type not in {'mixed', 'conceptual', 'application', 'numerical', 'practical'}:
            raise ValueError('Choose a valid difficulty and question type.')
        teacher_prompt = data.get('teacherPrompt') or data.get('requirements') or ''
        if not isinstance(teacher_prompt, str) or len(teacher_prompt) > 12000:
            raise ValueError('Teacher prompt must be under 12,000 characters.')
        return jsonify(assignment_draft(text_input(data, 'title', 120),
                                        teacher_prompt, count, lecture=lecture,
                                        teacher_prompt=teacher_prompt,
                                        difficulty=difficulty, question_type=question_type))

    @app.post('/internal/assignments/grade')
    def assignment_grade():
        # Internal only: Node supplies the authoritative questions,
        # solutions, rubrics and the stored student answers. The browser
        # never calls this and students never see solutions through it.
        return jsonify(grade_assignment(body().get('items')))

    @app.post('/student/assignments/grade')
    def assignment_not_ready():
        return jsonify(error='Grading is done by your teacher. No AI grade has been produced here.'), 503

    @app.post('/internal/general-chat')
    def general_chat():
        from .lecture_chat import answer_general
        data=body()
        return jsonify(answer_general(text_input(data, 'question', 2000), data.get('history')))

    @app.post('/internal/lecture/<operation>')
    def internal_lecture(operation):
        import json
        from .lecture_chat import answer_lecture
        from .vision_questions import answer_photo
        from .image_questions import extract_question
        data = body() if request.is_json else request.form
        lecture = data.get('lecture', {})
        if isinstance(lecture, str):
            lecture = json.loads(lecture)
        if not isinstance(lecture, dict):
            raise ValueError('Lecture context is required.')
        for key in ['transcript', 'notes']:
            if not isinstance(lecture.get(key, ''), str) or len(lecture.get(key, '')) > 100000:
                raise ValueError('Invalid lecture context.')
        for key in ['id', 'title', 'course']:
            if not isinstance(lecture.get(key, ''), str) or len(lecture.get(key, '')) > 200:
                raise ValueError('Invalid lecture context.')
        # Other lectures in the same course, supplied by Node only for
        # lectures this student can already open; searched when the
        # current lecture does not cover the question.
        course_lectures = data.get('course_lectures') or []
        if isinstance(course_lectures, str):
            course_lectures = json.loads(course_lectures)
        if not isinstance(course_lectures, list) or len(course_lectures) > 12:
            raise ValueError('Invalid course context.')
        for other in course_lectures:
            if not isinstance(other, dict):
                raise ValueError('Invalid course context.')
            for key, limit in [('id', 200), ('title', 200), ('transcript', 24000), ('notes', 8000)]:
                if not isinstance(other.get(key, ''), str) or len(other.get(key, '')) > limit:
                    raise ValueError('Invalid course context.')
        if operation == 'chat':
            return jsonify(answer_lecture(text_input(data, 'question', 2000), lecture, data.get('history'), course_lectures))
        files = request.files.getlist('image')
        if len(files) != 1:
            raise ValueError('Upload one question photo.')
        if operation == 'image-question':
            return jsonify(extract_question(files[0]))
        if operation == 'photo-chat':
            question = data.get('question', '')
            if not isinstance(question, str) or len(question) > 2000:
                raise ValueError('Question must be under 2,000 characters.')
            history=data.get('history')
            if isinstance(history,str): history=json.loads(history)
            return jsonify(answer_photo(files[0], lecture, question, history, course_lectures))
        return jsonify(error='Unknown operation'), 404

    from .lectures import lecture_routes
    app.register_blueprint(lecture_routes())
    return app

app = create_app()
if __name__ == '__main__':
    from dotenv import load_dotenv
    load_dotenv(Path(__file__).with_name('.env'), override=False)
    app.run(host='127.0.0.1', port=5000, debug=False, threaded=True)
