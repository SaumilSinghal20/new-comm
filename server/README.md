# Community Learn Node backend

Node/Express owns accounts, profiles, teacher approvals, courses, lecture drafts, publishing, files, enrollments and quiz attempts. MongoDB stores the records; GridFS stores videos and notes attachments. Flask AI is connected through an authenticated server-to-server adapter. The previous Flask/SQLite content remains untouched and is not automatically migrated.

## Run locally

From the project directory:

```powershell
npm --prefix server install
Copy-Item server/.env.example server/.env
npm --prefix server start
npm run dev -- --host 127.0.0.1 --port 5173
```

MongoDB must be running on 127.0.0.1:27017. This session uses the installed MongoDB executable with its own data directory, D:/AdaptivePath-Backend/mongo. To start it again if needed (do not start a second copy while port 27017 is occupied):

```powershell
& 'C:/Program Files/MongoDB/Server/8.3/bin/mongod.exe' --dbpath 'D:/AdaptivePath-Backend/mongo' --bind_ip 127.0.0.1 --port 27017 --logpath 'D:/AdaptivePath-Backend/mongo/mongod.log' --logappend
```

Open http://127.0.0.1:5173 consistently: the frontend and API must use the same hostname for session cookies. Health: http://127.0.0.1:4000/api/health. No API key is required for local MongoDB. For Atlas, set MONGODB_URI in server/.env to your database connection string; never put it in a VITE variable.

## First administrator and teacher

1. Create an account through Sign up. Old prototype accounts do not carry over.
2. From the project directory, promote your existing review-team account:
   `npm --prefix server run admin -- your-email@example.com`
3. Sign in again and open /admin to review teacher applications.
4. A prospective teacher signs up and submits /teacher. Only approved teachers can open /teacher/studio and upload/publish.
5. Upload a video, write/import notes and a quiz, save, review and publish. Students see published lessons in /dashboard.

There is no default administrator password. New accounts cannot choose an elevated role. Sessions expire after seven days; logout revokes the session. Passwords are stored using salted scrypt hashes.

## Content and access

Video uploads support MP4, WebM and Ogg (100 MB server limit; UI uses 99 MB). Optional PDF/TXT/MD attachments allow 10 MB. Inline notes allow 60,000 characters; lecture quizzes contain 1-25 multiple-choice questions. Uploaded files are streamed through GridFS, including byte-range playback. Draft and published snapshots are separate, with revision checks preventing stale saves. The server checks file access on every request. Answers are withheld until a quiz is submitted, and grading is performed by the server.

Courses created through the lecture editor default to free. The API supports free/paid access and admin enrollment grants; payment processing and a purchase UI are not implemented. Existing rewards, comments, earnings and messaging screens are still prototypes, not part of this backend phase. AI buttons use Node authentication and MongoDB lecture IDs. Student context is read from the published snapshot, excluding quiz answer keys, and access/revision is checked again after inference.

## Main API routes

All paths below start with /api. Content routes require a session. Teacher routes require approval and ownership; admin routes require administrator access.

- POST /auth/signup, /auth/login, /auth/logout; GET /auth/me
- PUT /profile
- GET/POST /teacher/application
- GET /admin/applications; POST /admin/applications/:id/review
- GET/POST /teacher/courses; POST /teacher/courses/:id/access
- POST /admin/enrollments with userId and courseId
- GET/POST /teacher/lectures (POST multipart: lecture JSON, optional video and notesFile)
- POST /teacher/lectures/:id/publish with reviewed:true and revision; POST /teacher/lectures/:id/unpublish
- GET /teacher/lectures/:id/video or /notes-file
- GET /student/lectures; GET /student/lectures/:id/video, /notes, /notes-file
- POST /student/lectures/:id/quiz with revision and answers (option indexes)

## Verification

`npm --prefix server test` runs 13 integration tests against a uniquely named temporary MongoDB database and drops only that database afterward. A running MongoDB is required. Tests cover approval and ownership, private drafts, GridFS uploads and ranges, published snapshots, stale writes, paid access, server grading, validation, persistence and session revocation. `npm run build` checks the React production build.

Keep this local setup on loopback. A public deployment needs its own MongoDB credentials, HTTPS, production cookie settings, configured frontend origins, file storage retention/backups and a payment integration before selling courses.

## Connected local AI

The browser calls Node; Node calls Flask using AI_SERVICE_TOKEN from server/.env. Never put this token in a VITE variable or expose it to the browser. The existing ai_service/run-local.ps1 reads the same token and disables unauthenticated development mode. Local inference requires no cloud API key.

Start Ollama with OLLAMA_MODELS=D:/AdaptivePath-AI/models/ollama using D:/AdaptivePath-AI/runtime/ollama/ollama.exe serve, then run ./ai_service/run-local.ps1 from the project root. Restart Node after changing its environment. Flask listens on loopback port 5000; Ollama uses 11434.

Teacher Transcribe uses Whisper; Generate notes & quiz uses the local language model. Students can ask text questions, upload handwriting/diagrams, or use the OCR text reader. Images are limited to 5 MB and decoded by Flask before inference; temporary Node uploads are removed after the request. Slow local inference can take several minutes. The gateway times out after 950 seconds.

Fallbacks remain explicit: unavailable generation returns transcript-based notes with an empty quiz for manual completion; student answers fall back to labeled lecture excerpts. Photos that cannot be read require a clearer photo or typed text. AI output is never automatically published. Assignment generation/grading is not part of this connection.

Additional Flask checks: D:/AdaptivePath-AI/venv/Scripts/python.exe -m unittest ai_service.test_internal_gateway ai_service.test_service ai_service.test_lecture_chat ai_service.test_image_questions ai_service.test_vision_questions

`npm --prefix server run test:ai` performs a live text-answer and resource-generation check using the configured Flask service. It does not create accounts or publish content.

## Groq demo configuration

Groq is now supported for notes, quizzes, lecture-grounded text answers and transcription. Set AI_PROVIDER=groq and GROQ_API_KEY in ai_service/.env for the local launcher, or directly in the Flask host environment for deployment. The local launcher loads this ignored file without overriding existing environment values. The key never belongs in VITE variables. Replace the key in that file and restart Flask to rotate it.

Default configured models: openai/gpt-oss-20b and whisper-large-v3-turbo. Requests use the official api.groq.com endpoints. With Groq selected, teacher audio/video and generation context are sent to Groq; student answers receive only authorized published lecture passages. Free quotas still apply. File uploads above 25 MB fall back to local Whisper; they are not sent to Groq. GROQ_LOCAL_FALLBACK=false disables local model fallback. Text generation retains labeled excerpt fallback when no provider succeeds. There is no paid upgrade or billing setup performed by this app.

Photo interpretation stays on local Qwen vision and OCR. When Groq is selected, the resulting interpreted question and relevant lecture passages go to Groq for the text explanation; the photo itself remains local. Hosted photo inference is not configured.
