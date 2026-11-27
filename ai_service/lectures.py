"""Persistent local-development lecture publishing. Not production role authorization."""

from contextlib import contextmanager

import json

import os

import sqlite3

import uuid

from datetime import datetime, timezone

from pathlib import Path

from flask import Blueprint, abort, jsonify, request, send_file

from .pipeline import validate_resources



def lecture_routes():

    bp = Blueprint('lectures', __name__)

    root = Path(os.getenv('LECTURE_STORAGE_DIR', Path(__file__).parent / 'local_content')).resolve()

    root.mkdir(parents=True, exist_ok=True)

    @contextmanager

    def db():

        connection = sqlite3.connect(root / 'lectures.sqlite', timeout=20)

        connection.row_factory = sqlite3.Row

        connection.execute('CREATE TABLE IF NOT EXISTS lectures (id TEXT PRIMARY KEY, draft TEXT NOT NULL, published TEXT)')

        try:

            with connection:

                yield connection

        finally:

            connection.close()

    def get(id):

        with db() as connection:

            row = connection.execute('SELECT * FROM lectures WHERE id=?', (id,)).fetchone()

        if row is None: abort(404, 'Lecture not found.')

        return row

    def published(id):

        row = get(id)

        if not row['published']: abort(404, 'This lecture is not published.')

        return json.loads(row['published'])

    def public(data):

        return {**{k: data.get(k, '') for k in ['id','title','course','subject','description','notes','publishedAt','revision']},

                'questions': [{'question': q['question'], 'options': q['options']} for q in data['questions']],

                'videoUrl': '/student/lectures/'+data['id']+'/video'}

    @bp.before_request

    def local_only():

        if os.getenv('AI_DEV_MODE') != 'true' or request.remote_addr not in {'127.0.0.1','::1'}:

            abort(403, 'The lecture publishing preview is local-only. Production requires teacher roles and enrollment checks.')

    @bp.get('/teacher/lectures')

    def teacher_list():

        with db() as connection:

            rows = connection.execute('SELECT * FROM lectures ORDER BY rowid DESC').fetchall()

        return jsonify(lectures=[{**json.loads(r['draft']), 'published': bool(r['published'])} for r in rows])

    @bp.post('/teacher/lectures')

    def save():

        data = json.loads(request.form.get('lecture', '{}'))

        if not isinstance(data, dict): raise ValueError('Lecture data must be an object.')

        id = data.get('id') or str(uuid.uuid4())

        try: uuid.UUID(id)

        except (ValueError, TypeError, AttributeError): raise ValueError('Invalid lecture ID.')

        with db() as connection:

            connection.execute('BEGIN IMMEDIATE')

            row = connection.execute('SELECT * FROM lectures WHERE id=?', (id,)).fetchone()

            previous = json.loads(row['draft']) if row else {}

            if row and data.get('revision') != previous['revision']: abort(409, 'This draft changed elsewhere. Reload it before saving.')

            draft = {'id': id, 'revision': previous.get('revision', 0)+1, 'questions': data.get('questions', [])}

            for key, limit in [('title',120),('course',120),('subject',100),('description',4000),('transcript',24000),('notes',60000)]:

                value = data.get(key, '')

                if not isinstance(value, str) or len(value)>limit: raise ValueError(f'{key} exceeds its size limit.')

                draft[key] = value.strip()

            if not draft['title'] or not draft['course']: raise ValueError('Add a lecture title and course.')

            if not isinstance(draft['questions'], list) or len(draft['questions']) > 25: raise ValueError('Use up to 25 quiz questions.')

            for q in draft['questions']:

                if not isinstance(q, dict) or not isinstance(q.get('question'), str) or len(q['question'])>2000 or not isinstance(q.get('options'), list) or len(q['options'])!=4 or any(not isinstance(o,str) or len(o)>2000 for o in q['options']) or type(q.get('answer')) is not int or q['answer'] not in range(4):

                    raise ValueError('Each draft question needs question text, four text options and an answer index from 0 to 3.')

            file = request.files.get('video')

            draft['videoFile'] = previous.get('videoFile', '')

            draft['videoName'] = previous.get('videoName', '')

            if file:

                suffix = Path(file.filename or '').suffix.lower()

                if suffix not in {'.mp4','.webm','.ogg'}: raise ValueError('Choose an MP4, WebM or Ogg video.')

                draft['videoFile'] = str(uuid.uuid4())+suffix

                draft['videoName'] = Path(file.filename).name

                file.save(root / draft['videoFile'])

            draft['updatedAt'] = datetime.now(timezone.utc).isoformat()

            connection.execute('INSERT INTO lectures(id,draft) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET draft=excluded.draft', (id,json.dumps(draft)))

        return jsonify(**draft, published=bool(row and row['published']))

    @bp.post('/teacher/lectures/<id>/publish')

    def publish(id):

        data = request.get_json(silent=True) or {}

        if data.get('reviewed') is not True: raise ValueError('Review the notes and every quiz answer before publishing.')

        with db() as connection:

            connection.execute('BEGIN IMMEDIATE')

            row = connection.execute('SELECT * FROM lectures WHERE id=?', (id,)).fetchone()

            if not row: abort(404)

            draft = json.loads(row['draft'])

            if data.get('revision') != draft['revision']: abort(409, 'The draft changed. Review the latest version.')

            if not draft['videoFile'] or not (root / draft['videoFile']).is_file(): raise ValueError('Upload a lecture video first.')

            validate_resources(draft)

            draft['publishedAt'] = datetime.now(timezone.utc).isoformat()

            connection.execute('UPDATE lectures SET published=? WHERE id=?', (json.dumps(draft),id))

        return jsonify(status='published', revision=draft['revision'])

    @bp.post('/teacher/lectures/<id>/unpublish')

    def unpublish(id):

        get(id)

        with db() as connection: connection.execute('UPDATE lectures SET published=NULL WHERE id=?',(id,))

        return jsonify(status='draft')

    @bp.get('/teacher/lectures/<id>/video')

    def draft_video(id):

        name = json.loads(get(id)['draft']).get('videoFile')

        if not name: abort(404)

        return send_file(root / name, conditional=True)

    @bp.get('/student/lectures')

    def student_list():

        with db() as connection:

            rows = connection.execute('SELECT published FROM lectures WHERE published IS NOT NULL ORDER BY rowid DESC').fetchall()

        return jsonify(lectures=[public(json.loads(r['published'])) for r in rows])

    @bp.get('/student/lectures/<id>/video')

    def student_video(id):

        return send_file(root / published(id)['videoFile'], conditional=True)

    @bp.post('/student/lectures/<id>/photo-chat')
    def photo_chat(id):
        from .vision_questions import answer_photo
        lecture = published(id)
        if request.form.get('revision') != str(lecture['revision']):
            abort(409, 'This lecture changed. Refresh before asking about a photo.')
        files = request.files.getlist('image')
        if len(files) != 1: raise ValueError('Upload one photo at a time.')
        prompt = request.form.get('question','').strip()
        if len(prompt)>2000: raise ValueError('Use a question of at most 2,000 characters.')
        result = answer_photo(files[0], lecture, prompt)
        current = published(id)
        if current['revision'] != lecture['revision']: abort(409, 'This lecture changed. Refresh and ask again.')
        return jsonify(**result, lecture_id=id, revision=lecture['revision'])

    @bp.post('/student/lectures/<id>/image-question')
    def image_question(id):
        from .image_questions import extract_question
        lecture = published(id)
        if request.form.get('revision') != str(lecture['revision']):
            abort(409, 'This lecture changed. Refresh before uploading a photo.')
        files = request.files.getlist('image')
        if len(files) != 1: raise ValueError('Upload one question photo at a time.')
        result = extract_question(files[0])
        current = published(id)
        if current['revision'] != lecture['revision']: abort(409, 'This lecture changed. Refresh and try again.')
        return jsonify(**result)

    @bp.post('/student/lectures/<id>/chat')

    def lecture_chat(id):

        from .lecture_chat import answer_lecture

        lecture = published(id)

        data = request.get_json(silent=True)

        if not isinstance(data, dict): raise ValueError('Send a question as JSON.')

        question = data.get('question')

        if not isinstance(question, str) or not question.strip() or len(question)>2000:

            raise ValueError('Write a question of 1–2,000 characters.')

        if data.get('revision') != lecture['revision']: abort(409, 'This lecture changed. Refresh the lecture before asking again.')

        result = answer_lecture(question.strip(), lecture)

        # Recheck publication after slow inference; an unpublished source must not be returned.

        current = published(id)

        if current['revision'] != lecture['revision']: abort(409, 'This lecture changed while answering. Refresh and ask again.')

        return jsonify(**result, lecture_id=id, revision=lecture['revision'])

    @bp.post('/student/lectures/<id>/quiz')

    def quiz(id):

        lecture = published(id)

        data = request.get_json(silent=True) or {}

        if data.get('revision') != lecture['revision']: abort(409, 'This lecture was updated. Refresh before taking its quiz.')

        answers = data.get('answers')

        if not isinstance(answers, list) or len(answers) != len(lecture['questions']) or any(type(a) is not int or a not in range(4) for a in answers):

            raise ValueError('Answer each question before submitting.')

        keys = [q['answer'] for q in lecture['questions']]

        return jsonify(score=sum(a==b for a,b in zip(answers,keys)), total=len(keys), answers=keys)

    return bp

