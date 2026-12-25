# Community Learn deployment handoff

This archive contains source code, not a database backup. Existing local users, lectures and videos are not included. Create demo accounts and upload your demo lectures after deployment, or separately migrate the local MongoDB database.

## Secrets
Real .env files are deliberately excluded from this ZIP and ignored by Git. Enter their values directly in hosting environment settings. Never put passwords or API keys into VITE_* variables. The local server/.env.atlas.local file contains your tested Atlas connection but is NOT in this archive. The local ai_service/.env contains your AI provider settings and is NOT in this archive. Rotate credentials previously shared in chat before using the deployed demo.

## Node backend on Render
Use repository root as the service root (server has a parent-directory dependency).
Build: npm ci && npm --prefix server ci
Start: npm --prefix server start
Node: 22.12 or later.
Environment:
- NODE_ENV=production
- HOST=0.0.0.0
- MONGODB_URI: your Atlas connection, with password URL-encoded
- MONGODB_DB=communitylearn
- CLIENT_ORIGINS=https://YOUR-FRONTEND.vercel.app (no trailing slash)
- FLASK_URL=https://YOUR-FLASK.onrender.com
- AI_SERVICE_TOKEN: generate a long random secret and use the same value in Flask
Allow the backend service's outbound addresses in Atlas Network Access. PORT is supplied by Render.

## Flask on Render
Use repository root as service root.
Build: pip install -r ai_service/requirements-cloud.txt
(Slim cloud set: Flask, Pillow, python-dotenv, gunicorn. Heavy local-model libraries in ai_service/requirements.txt are local-dev only; installing them on Render slows cold starts and risks the free memory limit. ffmpeg for audio extraction ships with Render's native runtimes.)
Start: gunicorn ai_service.app:app --bind 0.0.0.0:$PORT --workers 1 --threads 4 --timeout 240
Environment:
- AI_DEV_MODE=false
- AI_SERVICE_TOKEN: same value as Node
- AI_PROVIDER=groq
- GROQ_API_KEY: your private provider key
- GROQ_MODEL=openai/gpt-oss-20b
- GROQ_TRANSCRIPTION_MODEL=whisper-large-v3-turbo
- GROQ_LOCAL_FALLBACK=false
- ALLOW_CLOUD_FALLBACK=false
This is the current full AI dependency set; it includes heavy local-model libraries and has NOT been validated on Render's free memory limit. Cloud deployment may require slimming dependencies or additional hosting capacity. Local Ollama, downloaded embedding models, OCR/vision and Whisper fallbacks do not transfer with this ZIP. Image/diagram and retrieval features must be tested separately; do not assume all local AI features work on free hosting.

## React on Vercel
Framework: Vite. Root: repository root. Build: npm run build. Output: dist.
Set VITE_CONTENT_API_URL=/api. Leave VITE_API_URL unset so production auth uses the frontend origin.
IMPORTANT: before deployment, edit vercel.json and replace the old /api/index.py rewrite destination with https://YOUR-NODE.onrender.com/api/$1. Keep the /index.html fallback. This sends API calls to Node through the same frontend origin and avoids cross-site cookie problems. The api/ Python directory is a legacy placeholder, not the current Node backend.
Never configure the browser to contact Flask directly; Node supplies internal authentication.

## Verify after deployment
Sign up, sign in, create a teacher application, approve it, upload and publish a short video, open it as a student, and test notes, quizzes, lecture chat and General AI help. To create an administrator, run npm --prefix server run admin -- YOUR-EXISTING-ACCOUNT-EMAIL in an environment with the Atlas settings loaded. Free hosting may sleep, AI quotas apply, and online deployment has not been tested by this archive creation.

## Vercel Python function size error
The root .vercelignore excludes api/, ai_service/, server/ and requirements.txt from Vercel. These services run separately on Render. Keep the Vercel project framework set to Vite and deploy the latest main commit with its root directory at the repository root. If retrying a failed deployment, use the latest commit and disable the existing build cache.

## Optional Gemini text fallback
In the Render Flask service only, set GEMINI_FALLBACK_ENABLED=true, GEMINI_API_KEY to your Google AI Studio key, and GEMINI_MODEL=gemini-2.5-flash (or a compatible model available to your account). Keep AI_PROVIDER=groq. Save and redeploy. Never put the key in Vercel or GitHub.
Groq is tried first; failures or invalid responses trigger Gemini before optional local fallback. Google receives the same lecture/question text and grounding instructions. Successful Groq requests do not contact Google. Both providers must pass existing output validation; teacher review is still required. If both fail, transcript-only notes remain labeled and no quiz is fabricated. Cloud text requests use bounded retries and an 85-second connection-attempt budget per provider; fallback improves availability, not guaranteed latency.
This covers notes, quizzes, lecture text answers, General AI help and handwriting/diagram photo analysis (Gemini vision, same key and GEMINI_MODEL; optional GEMINI_VISION_MODEL overrides the vision model). Photos are re-encoded in memory, sent only to Gemini, never stored, and people in photos are never identified. It does not add Gemini audio transcription. Free model access and quota depend on your Google account; verify them in AI Studio. To disable, set GEMINI_FALLBACK_ENABLED=false.

## Student conversation memory
Deploy Node, Flask and the frontend from the same latest commit. Student text chats and unsent drafts are retained in browser localStorage, scoped to account and to lecture ID/revision or General AI help. This is browser-local persistence, not cross-device database history. Up to 40 displayed messages are retained; up to 8 recent messages and 24,000 characters are sent as untrusted follow-up context. Lecture answers must still cite current server-owned lecture passages. New conversation clears the current saved chat and draft. Original uploaded images are not saved; text explanations remain available for follow-up questions.

## AI rate-limit recovery
Groq and Gemini text requests and Groq transcription retry HTTP 429 and temporary 500/502/503/504 responses at most twice. Retry-After seconds/HTTP dates and Google RetryInfo are respected; otherwise waits use 2 and 4 seconds plus jitter. Total sleeping is capped at 20 seconds per provider call. A provider asking for a longer wait is not retried early: text generation moves to the configured fallback. Recognized daily/zero quota or billing exhaustion skips retries. Unrecognized quotas may still consume the two bounded retries. Authentication, bad requests and ambiguous network timeouts are not retried.
No environment changes are needed. Keep GEMINI_FALLBACK_ENABLED=true and a valid GEMINI_API_KEY if you want Google fallback. Waiting does not increase daily quotas. These are synchronous, bounded retries, not a background job queue, and hosting/proxy timeouts can still interrupt long requests. The Node 12 AI requests/minute guard remains unchanged.

## Course folders, previews and earned rewards
Deploy frontend and Node together. Existing course records appear as teacher folders without moving video assets. All course folders now default to three free previews; teachers may select two. Previously unrestricted courses are subject to this preview policy after deployment. Draft lecture positions are applied only when published; ties use original creation time and ID. Republishing a prerequisite requires a pass on the current version to unlock the next free preview, but never pays duplicate quiz rewards.
Non-enrolled students must pass the previous preview quiz with 70%; later lectures require full enrollment. An enrolled student can open every lecture immediately. Access checks cover catalog payloads, video, note downloads, quizzes and lecture AI. Admins and course owners can review all content. Enrollment is a manual admin grant by registered email and course; no payment processor is connected.
The server awards 10 points once per lecture first pass and 50 points once per course challenge. Enrolled learners start a 30-minute challenge, then pass every currently published quiz within its server deadline. Retakes are allowed; changes to the course invalidate the current snapshot. Expired challenges may be restarted. Own-course teachers and admins are excluded from rewards. Ledger entries use unique IDs to prevent double credits; balances are computed from this ledger and persist across devices.
Goodie fulfilment, real discount checkout, verified referral tracking and assignment rewards are not integrated with this earned wallet. Old browser-only reward demonstrations are not migrated as actual credits. No claims of payment or fulfilment are made.

## Hosted chat latency and proxy errors
Text generation now uses up to two attempts per provider with 15-second socket timeouts, a 20-second attempt budget and at most 3 seconds total backoff. Provider Retry-After values longer than that cause immediate fallback rather than sleeping beyond the chat budget. Socket timeouts bound inactivity; they are not a background job scheduler. Node caps chat calls at 55 seconds and the browser at 65 seconds. Cold starts may still exceed these limits. Retry after the service wakes up.
When AI_PROVIDER=groq or RENDER is set, lecture retrieval defaults to lightweight keyword matching and skips importing/loading MiniLM. Set EMBEDDING_BACKEND=minilm only on a host with cached model weights and adequate memory. Keyword retrieval may miss paraphrases; lecture evidence is still required. This change avoids expensive failed model loads on the free host.
Plain-text/HTML hosting errors are converted to readable retry messages at the Node and browser boundaries; chat drafts remain saved. Local-only handwriting/diagram analysis returns an immediate unsupported-host message on Render. This does not add cloud vision support.

## AI latency: audio extraction and warmup
Transcription extracts 16 kHz mono Opus audio with ffmpeg in Node before forwarding to Flask, and again in Flask as a safety net, so Groq receives a few MB of speech audio instead of the raw video and long lectures stay under the 25 MB free-tier cap. The frontend pings GET /api/ai/health (Node really pings Flask /health) when the teacher workspace or student assistant opens, waking a sleeping free-tier AI service before the first AI click. Neither removes free-tier spin-down after 15 idle minutes; for production use an always-on instance.

## Email verification and password reset (Resend)

New sign-ups get a verification email (link valid 24 hours, single use) and
the sign-in page offers forgot-password (reset link valid 1 hour, single
use; resetting signs the account out everywhere). Accounts created before
this feature have no `emailVerified` field and are treated as verified, so
existing students/teachers are never locked out. Unverified new accounts can
still sign in; the client shows a verify/resend notice.

On the Render Node service set:
- RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET: from Razorpay Dashboard → Settings
  → API Keys (server only). `rzp_test_` = test mode, `rzp_live_` = real money.
- RAZORPAY_WEBHOOK_SECRET: secret set when creating the webhook in Razorpay
  Dashboard → Settings → Webhooks, URL `https://<node-service>/api/payments/webhook`,
  events: payment.captured, payment.failed, order.paid, refund.created,
  refund.processed.
- RESEND_API_KEY: API key from resend.com (server only, never in Vercel/Git)
- EMAIL_FROM: sender, e.g. `CommunityLearn <onboarding@resend.dev>` for
  testing; use an address on a domain verified in Resend for real users
  (the resend.dev sender only delivers to the Resend account owner's inbox)
- APP_URL=https://new-comm-seven.vercel.app (base for emailed links)

Until RESEND_API_KEY is set, no mail is sent and nothing is faked: the server
logs `[email] RESEND_API_KEY not set`, sign-up still works with verification
pending, and forgot/resend return their generic message. Deploy Node and the
frontend from the same commit; no Flask change is needed.
