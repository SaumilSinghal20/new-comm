# Community Learn AI service — first implementation

This is an isolated Flask development gateway. The existing app backend remains FastAPI; no Node backend was found in this repository. Production should route browser requests through the authenticated application backend to this internal service.

## What is implemented
- POST /teacher/transcribe: multipart video file (100 MB), local faster-whisper transcription with timestamps and language, primary then smaller cached model fallback. PyAV used by faster-whisper decodes the audio track; a separate ffmpeg executable is not required for this path.
- POST /teacher/resources: transcript -> local Ollama JSON generation -> optional explicitly enabled cloud OpenAI-compatible generator -> labelled transcript-only fallback with no quiz. Output validation checks four distinct options, valid answer index, unique question wording, and nonempty notes. These checks do not guarantee factual accuracy: teacher review remains mandatory.
- POST /search: transcript + question -> token-aware MiniLM chunks -> normalized-vector ranking. Missing model/packages fall back to keyword overlap, labelled accordingly. It is not semantic search in fallback mode. The current index is per-request; persistent course-scoped retrieval is still to be added.
- POST /student/chat: returns actual retrieved excerpts when a transcript is supplied. It does not pretend that excerpts are a generated explanation. The current student UI does not yet have a backend-authorized lecture transcript, so it receives an explicit source-required response. Image understanding is not implemented yet.
- Assignment generation/grading endpoints return explicit 503 responses until protected course sources and server-owned submissions are connected. They do not invent scores.
- Video transcription button added to the lecture editor. Generator warnings and service errors are shown by the existing frontend adapters.

## Run locally (PowerShell, project root)

Installed on this computer under `D:/AdaptivePath-AI` to preserve free space on C:. Python environment: `venv`; model caches: `models/huggingface` and `models/ollama`. CPU inference uses MiniLM-L6-v2, Whisper small (base fallback), and Qwen3 4B Instruct.

Start Ollama in one PowerShell terminal:
```powershell
$env:OLLAMA_MODELS='D:/AdaptivePath-AI/models/ollama'
$env:OLLAMA_HOST='127.0.0.1:11434'
& 'D:/AdaptivePath-AI/runtime/ollama/ollama.exe' serve
```
Then, from the project root in another terminal:
```powershell
./ai_service/run-local.ps1
# To test a video instead of starting the gateway:
./ai_service/run-local.ps1 -Video 'C:/path/to/lecture.mp4'
```
The gateway listens on http://127.0.0.1:5000. The launcher sets local model caches and disables cloud fallback. Test artifacts are written to `ai_service/test_output/`.

For a fresh installation, create the Python environment at the path above, install CPU PyTorch and `ai_service/requirements.txt`, run `ai_service/install_models.py`, install the official Ollama Windows standalone runtime, and run `ollama pull qwen3:4b-instruct` with the same OLLAMA_MODELS setting. PyAV is pinned below version 17 because version 19 failed faster-whisper's audio decoding with an unsupported metadata_errors argument.


No model download occurs automatically during requests. Copy settings from .env.example into your process environment; dotenv loading is intentionally not implicit. Set VITE_AI_API_URL=http://127.0.0.1:5000 in the frontend environment and restart Vite to use the gateway. The default is fail-closed unless AI_DEV_MODE=true for loopback use or AI_SERVICE_TOKEN is configured. With AI_SERVICE_TOKEN enabled, only an application backend should hold and send that secret; the user's ap_token is not that service token. Do not put service/provider keys in VITE_* variables.

## Keys
- MiniLM, local faster-whisper and local Ollama: no API keys; packages, weights and compute are required.
- AI_SERVICE_TOKEN: self-generated server-to-server secret, required for the internal authenticated gateway outside explicit local development. Not a paid-provider key and not the user's login JWT.
- LLM_API_KEY: optional chosen cloud generator key; requires LLM_BASE_URL and LLM_MODEL and ALLOW_CLOUD_FALLBACK=true. Cloud is disabled by default because fallback would transmit lecture content to that provider. One configured provider is implemented, not automatic multi-vendor routing.
- HF_TOKEN: not required for these public models. Only needed if you later choose private/gated models or authenticated Hugging Face hosting; not used by this service configuration.
- No transcription, OCR, vector-database, video-hosting or storage API keys are required by this local implementation. Cloud variants would add provider-specific credentials only if chosen.

## Pipeline and remaining work
Video audio -> timestamped transcript -> teacher correction -> small MiniLM chunks for retrieval; a separate generative language model reads the transcript to create notes, questions, answer keys and explanations -> validation -> teacher review -> release. MiniLM embeddings cannot generate prose, transcribe audio, read images or determine a reliable grade.

Speech alone misses information only visible on slides/boards. Add slide uploads or sampled-frame OCR and merge their text with timestamps in a later stage. Never assume the spoken transcript covers all visible equations. Long lectures should use a durable background queue, chapter-level summaries and a final merge, preserving source references. This first synchronous prototype limits resource-generation input to 24,000 characters and asks the teacher to use sections rather than silently truncate. Transcription has no durable job queue yet; frontend times out at 180 seconds, and client timeout does not cancel an already-running local transcription. One transcription per process is allowed.

For full assignments, generate in small batches covering an explicit course blueprint, deduplicate, validate rubrics and model solutions, then require teacher approval. For grading, the backend must retrieve the authoritative submission and rubric, generate per-question feedback, and route uncertain results to a teacher. Embedding similarity alone must not be used as a correctness score or to award real rewards. A service outage must leave grading pending.

## Verification
python -m unittest ai_service.test_service -v

Nine tests cover auth/origin/input boundaries, explicit transcript fallback, keyword fallback, invalid generator output, cloud opt-in, mocked provider failover, unavailable grading and validation. Real-model results are recorded separately in test_output/report.json. The supplied 302-second generative-AI lecture was transcribed with Whisper small on CPU in approximately 127 seconds. Review technical names in the transcript: DALL·E was transcribed as Dahli. Local generation has a 300-second timeout; the frontend allows 360 seconds for it. Production also requires durable jobs, limits/timeouts, authenticated roles, course ownership, enrollment checks, protected answer keys, persistent vector indexes and server-side reward rules.

## Completed local video test

The supplied generative-AI video completed in 269.06 seconds: Whisper small, Qwen3 4B through Ollama (five quiz questions), and MiniLM semantic retrieval, with no fallback. See test_output/report.json, notes.md, resources.json, quiz-reviewed.md and review.md. The raw AI output is preserved; the reviewed quiz corrects two wording/ambiguity issues and still requires teacher approval. No cloud API key or cloud processing was used.

## Connected teacher and student portals

Open http://127.0.0.1:5173/teacher/studio?view=lectures. The lecture workspace now uploads a video to the local service, transcribes through Whisper, generates editable notes and quizzes through Ollama, and requires explicit review before publishing. Teachers can also import text/Markdown notes or a JSON quiz. Save draft supports incomplete questions; publication validates all questions and answers. PDF attachment publishing is not part of this new flow.

Records are persisted in ai_service/local_content/lectures.sqlite and videos in the same ignored directory. Set LECTURE_STORAGE_DIR to move this storage. Published snapshots are separate from drafts: changes do not affect students until republished. Revision checks reject stale saves and publication. Unpublish removes student access but preserves the draft. Student video responses support byte ranges; answer keys are omitted from lecture listings and returned after quiz submission. No reward points or timed/unique quiz claims are made for this new quiz.

The student dashboard lists published lectures with video, note downloads, and server-scored quizzes. This is explicitly a single-computer development flow: publishing routes require AI_DEV_MODE=true and loopback. They do not implement production teacher ownership, approval, enrollment, or paid access. Connect the authenticated application backend before enabling real users. AI work remains synchronous; keep the editor open and allow several minutes for CPU inference.

Verification: 13 regression tests pass using `python -m unittest ai_service.test_service ai_service.test_publishing -v`. A live test uploaded the supplied MP4, published it, fetched a 206 video range response, and scored the five-question quiz 5/5. The test lecture was then unpublished and retained as a draft for user review. Browser visual automation was unavailable in this session; localhost HTTP checks and the production frontend build passed.

## Student lecture questions

Students can ask inside the published lecture dialog or select a lecture in AI study buddy. POST /student/lectures/<id>/chat accepts only question and revision; the server selects the published transcript (or teacher notes if absent), ranks passages with MiniLM, and asks the local Qwen generator for a concise explanation with supporting passage IDs. Browser-supplied transcripts and quiz answer keys are not used. Answers display expandable evidence, not invented timestamps. Ask complete questions; conversational history and image understanding are not implemented in this text-only flow.

Missing/low-relevance sources or a model judgment that the question is unsupported produce a not-covered response. A generation failure returns explicitly labelled excerpts. Citation IDs are validated, but this does not prove factual entailment: AI errors remain possible. Revision checks run both before and after generation, and unpublished lectures return 404. The same localhost-only authorization limits as publishing still apply; production enrollment and teacher/student role authorization remain pending.

Student chat verification: 18 regression tests and the frontend build passed. The live local endpoint answered the token/cat-example question with MiniLM evidence and an Ollama explanation, and returned not-covered for an unrelated baking question. The two-question run took 118 seconds including model startup. See test_output/student-chat-test.json. The test restored the lecture to its original publication state.

## Photo questions in the student portal

Students can upload one JPG, PNG or WebP image (5 MB / 12 megapixels maximum) inside a published lecture or AI study buddy. The local RapidOCR ONNX reader extracts text; students review/edit it and explicitly confirm numbers and symbols before sending the question to the existing lecture-grounded chat. The image is processed in memory and not saved by the service. Image content is question input, never a trusted lecture source. No paid API key is needed.

The reader is OCR, not a visual reasoning model: diagram-only questions require a written description, and handwriting/formulas can be misread. No readable text, corrupt/oversized images, stale/unpublished lectures, concurrent OCR, missing models, and service outages return actionable messages. Raw image bytes are not sent to Ollama or cloud services. Install the updated requirements in the existing D: Python environment; RapidOCR 1.4.4 includes its local model files. Reference: https://github.com/RapidAI/RapidOCR .

Validation: 22 service tests and the frontend build pass. A generated printed-question test image was processed by the real OCR model; it recovered the tokens/cat-example question but confused AI with Al. This is corrected in the test's review step. This test does not establish accuracy for arbitrary handwriting or complex mathematical notation.

The live multipart photo endpoint and subsequent lecture chat also passed: the reviewed image question produced an Ollama explanation with MiniLM-selected lecture evidence. Results are saved in test_output/photo-chat-test.json. The lecture publication state was restored after testing.

## Direct handwriting and diagram explanations

The default photo mode now sends the image to local Qwen3-VL 2B via Ollama. The vision stage reads handwriting, equations, diagram labels, arrows, and spatial relationships into a bounded structured interpretation. MiniLM retrieves evidence from the published lecture; the existing Qwen text model explains the interpreted problem using that evidence. Students can ask directly without the OCR confirmation step, then expand “What I read from your photo” to check the interpretation. Text reader (review first) remains an explicitly selected fallback.

Set VISION_MODEL=qwen3-vl:2b-instruct (included in run-local.ps1), and install it using the local Ollama server with `ollama pull qwen3-vl:2b-instruct`. Vision has a 600-second timeout, text explanation 300 seconds, and the browser allows 960 seconds for the combined CPU path. The vision model unloads after reading to leave RAM for the explanation model. Requests use a single-photo lock, validate the image with the existing 5 MB/12 MP restrictions, strip metadata, and downsize to at most 1024 pixels per side. Densely written full pages should be cropped to one question.

The vision stage is local-only, with no automatic cloud image fallback. No image is retained in the app's content store (multipart parsing may use temporary upload buffers). Unreadable images or explicitly unclear essential values stop with a clarification request. Other image-reader caveats remain visible and are passed to the lecture explanation stage; they do not automatically block a legible photo. Unavailable vision yields a retry/text-reader message rather than pretending OCR understood a diagram. Interpretation and source IDs are validated structurally; this is not a guarantee of handwriting or diagram accuracy. Production enrollment/role authorization remains pending as previously documented.

Model reference: https://ollama.com/library/qwen3-vl:2b-instruct ; image API: https://docs.ollama.com/capabilities/vision .

Direct-vision verification: 28 automated checks and the frontend production build passed. A synthetic handwriting-style flow diagram (Prompt -> Generative AI -> New image) was read by the actual local vision model and explained with lecture citations. The complete request took 246 seconds on this CPU. The model produced some overcautious/contradictory caveats despite reading the labels correctly; these are shown to the student rather than hidden. This is limited functional validation, not a benchmark for arbitrary human handwriting, complex equations, or dense diagrams. See test_output/vision-chat-test.json and handwriting-diagram-test.png. The earlier default qwen3-vl:2b tag did not produce a usable structured response; the configured model is explicitly qwen3-vl:2b-instruct.
