# CommunityLearn — AI-Powered Learning Platform

CommunityLearn turns a teacher's lecture video into reviewed notes, a quiz, and a
lecture-grounded AI tutor. The teacher uploads a lecture; AI transcribes it and drafts
notes and MCQs; the teacher reviews and publishes; students watch, take the quiz, earn
rewards, and ask questions that are answered **only from that lecture's content, with
citations** — or honestly refused when the lecture doesn't cover the question.

**Live demo:** https://new-comm-seven.vercel.app

## Why

Teachers spend hours turning lectures into notes and quizzes, and student doubts often
go unanswered. CommunityLearn automates the drafting while keeping the teacher
accountable for what students see (human-in-the-loop), and grounds student answers in
the teacher's own material instead of general LLM knowledge.

## Architecture

Microservices architecture with a strict trust boundary: the browser only talks to the
Node core service, and only Node talks to the Flask AI microservice (secret token).
AI downtime degrades AI features only — lectures and quizzes keep working.

```mermaid
flowchart LR
    B[Browser] -->|HTTPS + session cookie| V[React + Vite<br/>Vercel]
    V -->|/api rewrite| N[Node.js / Express core service<br/>Render]
    N -->|secret-token API| F[Flask AI microservice<br/>Render]
    N --> M[(MongoDB Atlas<br/>+ GridFS videos)]
    F --> G[Groq: Whisper + LLM]
    F -. fallback .-> GM[Gemini LLM]
```

| Tier | Stack | Responsibility |
|---|---|---|
| Frontend (`src/`) | React 19, Vite, React Router | Teacher studio, student portal, lecture chat, quiz, rewards, admin |
| Core service (`server/`) | Node.js, Express, MongoDB/GridFS | Auth, roles, course/lecture access control, enrollments, server-side quiz grading, points ledger, AI gateway + rate limiting |
| AI microservice (`ai_service/`) | Python, Flask | Transcription, notes/quiz generation, RAG lecture chat, photo questions |

## Key features

- **Teacher pipeline:** upload lecture (MP4/WebM/Ogg) → ffmpeg extracts 16 kHz mono
  Opus audio (a 91 MB test video becomes ~1.26 MB) → Groq Whisper large-v3-turbo
  transcription → editable transcript → LLM drafts notes + MCQs as validated strict
  JSON → mandatory teacher review → publish a versioned snapshot. Draft edits stay
  private until re-published. Locally, the same pipeline can run faster-whisper and
  Ollama on CPU instead of cloud providers.
- **RAG lecture chat:** transcript + notes are chunked with overlap; relevant passages
  are retrieved (MiniLM sentence-transformer embeddings locally, keyword retrieval on
  the free-tier cloud deployment); the LLM answers only from retrieved passages with
  validated citations, or returns `covered=false` → "not covered by this lecture"
  instead of hallucinating. Summary/conclusion questions use representative passages
  from the start, middle, and end of the lecture. A separate, clearly labelled
  general AI help mode handles questions outside the lecture.
- **Access & integrity:** student / approved-teacher / admin roles checked server-side
  on every route; free-preview lectures unlock through a 70% quiz gate; quiz answer
  keys never reach the browser; grading and reward points are computed server-side
  with a unique-entry ledger.
- **Photo questions:** students can ask from an image of a handwritten/printed
  question (OCR/vision extraction, student confirms the text before it is sent).
- **Latency engineering:** diagnosed slow AI responses to two sleeping free-tier
  services paying cold starts in series, triple full-video uploads, and a 25 MB
  provider cap vs a 99 MB UI limit. Fixes: audio extraction, background AI warmup
  health ping when AI screens open, bounded provider retries inside the gateway
  timeout, and slim cloud dependencies for the Flask service.

## Repository structure

```
src/          React frontend (pages, teacher/student/admin screens, contentApi.js)
server/       Node/Express core service (src/app.js routes, security.js, files.js
              GridFS, flask.js AI client, audio.js extraction) + tests
ai_service/   Flask AI microservice (app.py, pipeline.py generation/retrieval,
              lecture_chat.py RAG, groq_audio.py transcription) + tests
api/          Legacy FastAPI prototype, kept for reference; not part of the
              deployed architecture
DEPLOYMENT.md Hosting configuration (Vercel + Render + MongoDB Atlas)
```

## Run locally

Prerequisites: Node 22+, Python 3.11+, MongoDB (local or Atlas), ffmpeg in PATH.

```powershell
npm install
npm --prefix server install
python -m venv venv; .\venv\Scripts\Activate.ps1
pip install -r ai_service/requirements-cloud.txt   # slim set for Groq mode
```

Copy `server/.env.example` → `server/.env` and `ai_service/.env.example` →
`ai_service/.env`. Set the **same** `AI_SERVICE_TOKEN` in both, `AI_PROVIDER=groq`
with your `GROQ_API_KEY` in the AI service env, and `MONGODB_URI` in the server env.
Never put secrets in `VITE_*` variables — they are visible in the browser bundle.

Then, one terminal each:

```powershell
mongod --dbpath <your-data-dir> --bind_ip 127.0.0.1 --port 27017  # skip for Atlas
python -m ai_service.app                    # Flask AI service  -> 127.0.0.1:5000
npm --prefix server start                   # Node core service -> 127.0.0.1:4000
npm run dev -- --host 127.0.0.1 --port 5173 # React frontend    -> 127.0.0.1:5173
```

Sign up, then promote your account to admin to approve teacher applications:
`npm --prefix server run admin -- your-email@example.com`

## Tests

- AI service: `python -m unittest discover -s ai_service -p "test_*.py"` — lecture
  chat grounding/refusal, transcription, provider retries/fallback, publishing,
  vision questions, latency behaviour.
- Backend: `npm --prefix server test` — auth/access, GridFS, grading, chat history,
  learning rules (requires a running MongoDB).
- Frontend: `npm run build`.

## Known limitations / roadmap

- AI requests are synchronous; production scale needs an async job queue with
  progress updates for transcription/generation.
- Retrieval is per-lecture and in-memory (embeddings) or keyword (free-tier cloud);
  searching across many lectures needs precomputed embeddings in a vector database
  (e.g. pgvector) with metadata filters.
- Free-tier hosting sleeps when idle; production needs always-on instances.
- Chat history is browser-local; database-backed history would sync across devices.
- Media in GridFS is pragmatic at this scale; object storage + CDN is the next step.

## Author

Saumil Singhal — B.Tech CSE (AI & ML), VIT Bhopal (2027).
[GitHub](https://github.com/SaumilSinghal20) ·
[LinkedIn](https://linkedin.com/in/saumil-singhal-544ab0278) ·
[Portfolio](https://portfolio-saumil.vercel.app)
