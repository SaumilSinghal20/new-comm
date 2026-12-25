# CommunityLearn — AI-Powered Learning Platform

CommunityLearn turns a teacher's lecture video into reviewed notes, a quiz, an
assignment, and a lecture-grounded AI tutor. The teacher uploads a lecture; AI
transcribes it and drafts notes and MCQs; the teacher reviews and publishes;
students watch, take the quiz, earn reward points, discuss the lecture, and ask
questions that are answered **from that lecture's content, with citations** —
searched across the rest of the course next, and only then offered as a clearly
labelled general answer or sent to the teacher. It does not quietly fall back
to general LLM knowledge and present it as lecture content.

**Live demo:** https://new-comm-seven.vercel.app
**Demo script:** [docs/DEMO.md](docs/DEMO.md) ·
**Pre-demo verification:** [docs/LIVE-CHECKLIST.md](docs/LIVE-CHECKLIST.md) ·
**Hosting:** [DEPLOYMENT.md](DEPLOYMENT.md)

## Why

Teachers spend hours turning lectures into notes, quizzes, and assignments, and
student doubts often go unanswered. CommunityLearn automates the drafting while
keeping the teacher accountable for what students see (human-in-the-loop), and
grounds student answers in the teacher's own material instead of general LLM
knowledge.

## What it looks like

The UI is deliberately plain and authentic: real photography (Pexels, plus one
OpenStax CC BY 4.0 image — see `src/assets/photos/ATTRIBUTION.md`; photos are
served from the Pexels CDN, not bundled), a restrained palette, subtle
hover/reveal motion, and no gradients, glassmorphism, stickers, or slogan copy.
Signed-in routes (student workspace, teacher studio, teacher application, admin
review, email-auth pages) are code-split with `React.lazy`, so the landing page
does not ship the whole app; the assignment PDF libraries load on demand too.

Screens, in demo order: landing → sign-up with email OTP → student workspace
(real published courses first, clearly labelled sample preview below) → lecture
page with video, notes, quiz, discussion, and feedback → lecture chat with
source labels → teacher studio (lectures, AI assistant, doubts, assignments,
discussions, feedback, earnings) → admin review. No screenshots are committed;
the live demo is the reference, and [docs/DEMO.md](docs/DEMO.md) describes each
screen and what to click.

## Architecture

Three tiers with a strict trust boundary: the browser only talks to the Node
core service, and only Node talks to the Flask AI microservice (secret token).
AI downtime degrades AI features only — lectures, quizzes, discussions, and
feedback keep working.

```mermaid
flowchart LR
    B[Browser] -->|HTTPS + session cookie| V[React + Vite<br/>Vercel]
    V -->|/api rewrite| N[Node.js / Express core service<br/>Render]
    N -->|secret-token API| F[Flask AI microservice<br/>Render]
    N --> M[(MongoDB Atlas<br/>+ GridFS videos)]
    N --> R[Resend<br/>OTP / verify / reset email]
    F --> G[Groq: Whisper + LLM]
    F -. fallback / vision .-> GM[Gemini LLM + vision]
```

| Tier | Stack | Responsibility |
|---|---|---|
| Frontend (`src/`) | React 19, Vite, React Router, pdf-lib | Landing, auth + OTP screens, student workspace, lecture chat, quiz, discussions, feedback, rewards, teacher studio, assignment PDFs, admin review; signed-in routes code-split |
| Core service (`server/`) | Node.js 22, Express, MongoDB/GridFS | Auth + email OTP/verification/reset, roles, course/lecture access control, enrollments, server-side quiz grading, points ledger, discussions/feedback/doubts, assignment drafts, AI gateway + rate limiting |
| AI microservice (`ai_service/`) | Python 3.11, Flask | Transcription, notes/quiz/assignment generation, RAG lecture chat with course search, general-help answers, Gemini vision photo questions |

## Key features

- **Teacher pipeline:** upload lecture (MP4/WebM/Ogg) → ffmpeg extracts 16 kHz
  mono Opus audio (a 91 MB test video becomes ~1.26 MB) → Groq Whisper
  large-v3-turbo transcription → editable transcript → LLM drafts notes + MCQs
  as validated strict JSON → mandatory teacher review → publish a versioned
  snapshot. Draft edits stay private until re-published. Locally, the same
  pipeline can run faster-whisper and Ollama on CPU instead of cloud providers.
- **Email auth (Resend):** new sign-ups verify with a 6-digit OTP (10-minute
  expiry, 5 attempts, 60-second resend cooldown; only the code's hash is
  stored) or a 24-hour verification link; forgot-password sends a 1-hour,
  single-use reset link and revokes existing sessions. Accounts created before
  this feature are grandfathered as verified. **Domain caveat:** until a domain
  is verified in Resend, the default `onboarding@resend.dev` sender only
  delivers to the Resend account owner's inbox — real users need `EMAIL_FROM`
  on a verified domain. If `RESEND_API_KEY` is unset, no mail is sent and
  nothing is faked; the skip is logged server-side.
- **Assignments from a lecture video:** the teacher selects one of their own
  lecture videos and writes a prompt (focus, difficulty, question type, count
  20–100). Generation is grounded in that lecture's transcript + notes, shows a
  clear generating/saved status, and persists as a draft in MongoDB — recent
  drafts survive refresh and appear in the teacher's list. Drafts can be edited
  and released (released assignments are locked). Sharing produces two PDFs
  client-side: a **student PDF** (questions only, with answer space; shareable
  via the Web Share API where supported, download otherwise) and a **teacher
  PDF** (solutions + rubrics).
- **Lecture chat with honest fallbacks:** transcript + notes are chunked with
  overlap; relevant passages are retrieved (MiniLM sentence-transformer
  embeddings locally, keyword + stemming retrieval on the free-tier cloud
  deployment — there is no vector database). Answers cite retrieved passages.
  If this lecture doesn't cover the question, the rest of the course's unlocked
  lectures are searched and any hit is labelled "from another lecture in this
  course". Still nothing: the student chooses **"Answer generally"** (labelled
  "general answer · not from this lecture") or **"Ask teacher"**, which sends
  the exact question to the teacher's doubt inbox. Summary/conclusion questions
  use representative passages from the start, middle, and end of the lecture.
  Chat history is browser-local (last 40 messages per lecture revision, in
  `localStorage`); it does not sync across devices.
- **Photo questions (Gemini vision):** students can attach a photo of
  handwriting, a printed question, or a diagram. Gemini vision interprets it,
  the student confirms the extracted text before it is sent, and the answer
  stays lecture-grounded. The vision prompt and response validation forbid
  identifying people: a photo of a person gets a refusal to identify them, never
  a name or personal attribute guess.
- **Real community, saved server-side:** per-lecture discussions (threaded
  replies, votes, reports, author/admin delete, owner hide, rate limits),
  per-course feedback (one upserted rating + text per student, teacher sees the
  average), and private student doubts with teacher replies. All are gated by
  the same lecture-access rules as the video itself; sample/preview courses
  have no database IDs and show an honest "not collected here" state instead of
  fake threads.
- **Access & integrity:** student / approved-teacher / admin roles checked
  server-side on every route; free-preview lectures unlock through a 70% quiz
  gate; quiz answer keys never reach the browser; grading and reward points are
  computed server-side with a unique-entry ledger.
- **Payments (Razorpay):** teachers set a course price; students buy full
  access through Razorpay Checkout. The server creates the order, verifies
  the checkout signature, and also handles signed webhooks (capture, failure,
  refunds — a full refund removes the access it bought). Sales land in a
  `payments` collection and the teacher Earnings page shows real gross /
  refunded / net. Keys (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`,
  `RAZORPAY_WEBHOOK_SECRET`) live only in the server env — `rzp_test_` keys
  run test mode, `rzp_live_` keys go live. Without keys the UI honestly
  shows "Payments not connected" and admin-granted access still works.
- **Latency engineering:** diagnosed slow AI responses to two sleeping free-tier
  services paying cold starts in series, triple full-video uploads, and a 25 MB
  provider cap vs a 99 MB UI limit. Fixes: audio extraction, background AI
  warmup health ping when AI screens open, bounded provider retries inside the
  gateway timeout, slim cloud dependencies for the Flask service, and
  code-splitting signed-in routes out of the landing bundle.

## Repository structure

```
src/          React frontend (workspaces, lecture chat, discussions, feedback,
              assignment PDFs, contentApi.js)
server/       Node/Express core service (src/app.js routes, emailAuth.js,
              community.js discussions/feedback, doubts.js, security.js,
              files.js GridFS, flask.js AI client, audio.js extraction) + tests
ai_service/   Flask AI microservice (app.py, pipeline.py generation/retrieval,
              lecture_chat.py RAG + course search, vision_questions.py Gemini
              vision, groq_audio.py transcription) + tests
docs/         DEMO.md (2-minute script + pilot checklist),
              LIVE-CHECKLIST.md (final verification)
api/          Legacy FastAPI prototype, kept for reference; not part of the
              deployed architecture
DEPLOYMENT.md Hosting configuration (Vercel + Render + MongoDB Atlas + Resend)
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
with your `GROQ_API_KEY` in the AI service env, and `MONGODB_URI` in the server
env. Optional: `RESEND_API_KEY` + `EMAIL_FROM` in the server env for OTP/reset
email (see the domain caveat above). Never put secrets in `VITE_*` variables —
they are visible in the browser bundle.

Then, one terminal each:

```powershell
mongod --dbpath <your-data-dir> --bind_ip 127.0.0.1 --port 27017  # skip for Atlas
python -m ai_service.app                    # Flask AI service  -> 127.0.0.1:5000
npm --prefix server start                   # Node core service -> 127.0.0.1:4000
npm run dev -- --host 127.0.0.1 --port 5173 # React frontend    -> 127.0.0.1:5173
```

Sign up, then promote your account to admin to approve teacher applications:
`npm --prefix server run admin -- your-email@example.com`

## Tests and CI

CI (`.github/workflows/ci.yml`, no secrets needed) runs three jobs on every push
and pull request: frontend `npm ci` + lint + build (Node 22); the server tests
that run without MongoDB (in-memory collection stand-ins); and the AI service
tests against the slim cloud requirements (Python 3.11).

```bash
# Frontend
npm ci && npm run lint && npm run build

# Server — no MongoDB needed (backend.test.js and courseLearning.test.js
# need a running MongoDB and are run locally only)
npm --prefix server ci
cd server && node --test --test-concurrency=1 \
  test/audio.test.js test/chatHistory.test.js test/community.test.js \
  test/courseLectures.test.js test/doubts.test.js test/emailAuth.test.js \
  test/flask.test.js test/responseJson.test.js

# AI service — cloud requirements. test_image_questions.py exercises the local
# RapidOCR reader (numpy + rapidocr-onnxruntime, in requirements.txt for local
# dev only), so CI compiles everything and runs the other test modules.
pip install -r ai_service/requirements-cloud.txt
python -m compileall -q ai_service
python -m unittest ai_service.test_assignment_draft ai_service.test_audio_extract \
  ai_service.test_chat_history ai_service.test_cloud_latency \
  ai_service.test_gemini_fallback ai_service.test_general_help \
  ai_service.test_generation_errors ai_service.test_groq \
  ai_service.test_internal_gateway ai_service.test_lecture \
  ai_service.test_lecture_chat ai_service.test_lecture_matching \
  ai_service.test_provider_retry ai_service.test_publishing \
  ai_service.test_service ai_service.test_vision_questions
```

Coverage highlights: lecture-chat grounding/refusal/course search, OTP and
reset-token lifecycle, discussion/feedback/doubt authorization, assignment
draft validation, vision privacy refusal, provider retries/fallback, publishing
rules, and latency behaviour. The audio test self-skips when ffmpeg is absent.

## Known limitations / roadmap

- **Free-tier hosting sleeps when idle.** Both Render services cold-start; the
  first AI request after a quiet period can take tens of seconds. Warm them up
  before a demo (see [docs/DEMO.md](docs/DEMO.md)); production needs always-on
  instances.
- **AI requests are synchronous.** Transcription/generation hold the request
  open; production scale needs an async job queue with progress updates.
- **Cloud retrieval is keyword-based.** The free-tier deployment uses keyword +
  stemming retrieval per lecture/course (MiniLM embeddings run locally only);
  there is no vector database. Searching across many courses needs precomputed
  embeddings (e.g. pgvector) with metadata filters.
- **Payments are not connected.** No course sales, fees, balances, or payouts
  exist yet; the Earnings page states this instead of showing illustrative
  numbers. Full-course access is admin-granted.
- **Email needs a verified domain.** With the default Resend onboarding sender,
  OTP/verification/reset mail only reaches the Resend account owner.
- **Sample preview is local and labelled.** The student workspace shows a
  clearly marked "Sample preview — not your real progress" section with local
  sample courses; discussions/feedback are not collected there. Real progress,
  points, and community data come from published courses only.
- **Chat history is browser-local** (last 40 messages per lecture revision);
  database-backed history would sync across devices.
- **Media lives in GridFS**, which is pragmatic at this scale; object storage +
  CDN is the next step.

## Author

Saumil Singhal — B.Tech CSE (AI & ML), VIT Bhopal (2027).
[GitHub](https://github.com/SaumilSinghal20) ·
[LinkedIn](https://linkedin.com/in/saumil-singhal-544ab0278) ·
[Portfolio](https://portfolio-saumil.vercel.app)
