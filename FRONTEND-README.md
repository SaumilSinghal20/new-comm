# Community Learn frontend makeover

## Run

Node.js 22.12+ is recommended.

    npm install
    npm run dev

Production build: `npm run build`. Preview the build: `npm run preview`.

## What changed

The active React interface is in `src/Studio.jsx` and `src/studio.css`. The original pages and styles are retained for reference; they are no longer routed except the OAuth callback. The original API folder is preserved.

- Student workspace with subject filters and course/teacher search.
- Lecture preview, sample notes download, and lecture selection.
- Two-minute randomized sample physics quiz, results, one-time local lecture points, and a course completion bonus.
- Preferences form: name, phone, exam goal, optional class 10/12 marks, interests. Goals and interests prioritize matching courses.
- Teacher workspace with locally saved course drafts and quiz questions.
- Restyled sign-in/sign-up using the existing authentication API.
- Responsive layouts, keyboard focus states, labelled controls, and modal focus trapping.

## Frontend scope and integration work

Course content, course progress, and teachers are sample data. The lecture list has four preview entries; card totals illustrate the intended course catalog. Progress, profile data, rewards, teacher drafts and questions are stored on this browser/device. They are not production records or authorization controls.

AI chat explicitly shows that the AI service is disconnected. Quiz attempts shuffle a small physics question bank; they are not AI-generated and cannot guarantee a unique set on every attempt. Teacher questions are stored as drafts and are not yet delivered to students.

Production work still required: purchase/entitlement endpoints, actual lecture video and PDF uploads, lecture-scoped AI retrieval/chat, server-generated quiz variants, server-authoritative timers/scoring/rewards, teacher authorization, and profile storage. The ZIP contains a FastAPI backend, not Node/Flask services.

Set `VITE_API_URL` before building to point authentication and the existing API client at your backend. Without it, development uses http://localhost:8000 and production uses the same origin. Never put private API keys in Vite environment variables.

## Routes

- `/` and `/dashboard`: student frontend preview
- `/teacher`: teacher frontend preview (not a protected production portal)
- `/login`, `/signup`: existing API authentication
- `/onboarding`: learning preferences
- `/oauth-callback`: retained existing OAuth callback

The preview is intentionally accessible without sign-in. Production permissions must be enforced by the backend.

## Validation

Production build passed. Browser checks covered student dashboard rendering, course search, lecture modal, quiz scoring and reward updates, and teacher draft creation. Responsive layouts were inspected at desktop and phone widths. Authentication and external services were not end-to-end tested because those services were not running.

The 200-point course bonus is awarded once per course in the preview when all four sample lecture quizzes are passed within their timers in the same browser session. Reloading starts a new challenge session; previously earned lecture points and bonuses remain persisted locally.

## Updated first-impression flow

The `/` route is now a public landing page. `/login` and `/signup` use the new student entry design. `/onboarding` is a three-step flow for background, goals/interests, and personal details. A clearly labelled design-preview link on the login page opens onboarding without claiming an authenticated session.

Student navigation has no teacher switch. The separate educator entry is in the public footer. Hiding navigation does not replace backend teacher authorization.

Choosing Technology saves `background: tech`, enables a dark developer-inspired student workspace, and selects sample web development, data structures, and Python courses. The Technology quiz uses a sample web-foundations question bank. Other backgrounds keep the original academic catalog. Profile preferences are stored locally; production profile and role storage remain integration work.

New first-impression files: `src/Entry.jsx` and `src/entry.css`. Route-level scroll reset is in `src/App.jsx`.

## Teacher studio and theme update

- `/teacher`: three-step teacher application, saved pending-review state, and edit/resubmit flow. Status presentation supports pending, approved, and rejected records, including optional review feedback. No self-approval control is provided.
- `/teacher/studio`: explicitly labelled studio design preview. This route does not grant a production teacher role. Server-side approval and authorization must be enforced before production publishing.
- Global light/dark switch on every route; selection persists under `ap_color_mode`. Dark is the default when no preference exists.
- Lecture library: draft creation, editing, search, browser video preview, and local persistence. MP4, WebM, and Ogg videos up to 100 MB are stored in IndexedDB. No video is uploaded to a server.
- AI assistant: transcript input, editable notes, editable multiple-choice quiz, manual questions, review confirmation, save to lecture, and text download. A fixed JavaScript sample is clearly identified and does not claim to derive from the transcript.
- Doubt inbox: sample student questions, search, answered/unanswered filters, and local reply drafts. Replies are not sent to students.
- Earnings: illustrative sales, fees, net totals, pending/available filters, and CSV export. No actual withdrawals or bank account connection.
- Teacher profile: editable display name, headline, subject, bio, and student doubt hours; profile links to the teacher doubt inbox.

### Optional AI service contract

Set `VITE_AI_API_URL` to your AI gateway origin. The assistant POSTs to `/teacher/resources` with `{ transcript, title, kind: "Notes & quiz" }`. If present, the existing session token is included as a Bearer token. Configure CORS at the gateway and keep AI provider keys on the server.

Expected JSON response:

    {
      "notes": "Editable notes text",
      "questions": [
        {"question": "Question text", "options": ["A", "B", "C", "D"], "answer": 0}
      ]
    }

Questions require four string options and a zero-based correct-answer index. Requests time out after 60 seconds. The UI reports disconnected, failed, and unsupported responses. This service was not live during frontend verification.

### Review and storage integration

Application details and optional qualification documents are stored only on this browser. In production, replace local status with a backend-owned application record and enforce approval at every teacher endpoint. The backend must deliver student doubts, store replies, process media uploads, issue signed media URLs, calculate earnings, and connect payouts. No real teacher approval, student communication, or financial action occurs in this preview.

### Checks performed

Production build; browser checks of lecture draft creation, sample AI-resource review/save, doubt reply persistence and filtering, earnings filtering, complete application-to-pending flow, theme persistence across routes, teacher profile rendering, and mobile layout with no horizontal document overflow. Browser video upload and live backend integrations still need end-to-end checks with the actual services and media.

## Resource uploads, image doubts, and course feedback
- Teacher lecture editor accepts PDF/DOCX/TXT notes and quiz documents (20 MB each) in IndexedDB, with download/remove controls. Save the lecture to retain attachment references. Uploaded quiz documents are not auto-marked; use the quiz editor or JSON import for interactive questions.
- Quiz editor supports manual authoring, validated JSON import (template supplied; 1–100 questions, four options, zero-based correct answer), and the existing AI generation adapter. Review is required before saving.
- Student AI chat supports up to three JPG/PNG/WebP attachments, 5 MB each, preview/removal, and image-only questions. With VITE_AI_API_URL configured it POSTs multipart form data to /student/chat: question, subject, lecture, repeated images files. Expected response: {"answer":"..."}. Server must authenticate users, validate files, enforce limits and provide vision-capable inference. Without configuration, images stay in the local session and the UI explicitly reports no AI connection.
- Student course dialogs include 1–5 star ratings and written feedback; one record per learner/course can be updated. Teacher studio Student feedback shows locally submitted reviews, average rating and course filtering. localStorage is a frontend demonstration only: production APIs must enforce enrollment, identity, ownership and teacher-specific visibility.
- Validation: production build passed; browser checked submission of a four-star sample review and its appearance in teacher feedback, plus student image-attachment UI. Real uploads, AI responses, and cross-device account synchronization were not integration-tested.

## Lecture discussions
Students can post lecture-specific comments, reply to a comment or reply, react with a mutually exclusive like/dislike (click again to undo), sort roots by newest/top liked, and save a reasoned report. Replies use a flat thread with a reply-to mention to keep mobile conversations readable. Teachers can open Discussions in the studio, select a lecture and reply with a clearly labelled preview teacher badge.
Data is stored under ap_lecture_discussions_v1. Updates refresh other views/tabs on the same origin. No comments or reports are sent externally. Live multi-user use requires authenticated APIs, course/lecture enrollment and ownership checks, server-generated roles, unique reactions/reports, moderation review, pagination and concurrency controls. Reports do not automatically remove comments. The teacher preview lists local threads for demonstration, not production-authorized course access.
Verification: production build; model assertions for vote toggle/switch, independent users and report deduplication; browser checks of student posting, like-to-dislike switching, report acknowledgement, teacher reply appearing in the student view, persisted reload, and a separate lecture remaining empty.

## Final assignments and rewards
Teacher studio > Assignments supports 20–100 written questions, an optional PDF/DOCX/TXT paper (20 MB), structured JSON import, manual question authoring and AI generation. Each question includes a prompt, written solution and grading rubric. Release requires complete content, a valid future deadline, a reward of 0–1000 points and teacher review. One released assignment per course is supported in this preview; released content is immutable.

Student course dialogs unlock the final after all four preview lecture quizzes are passed. Answers autosave locally. All questions must have nonblank answers; a final confirmation submits once. A submission at or before the deadline earns the teacher-configured points exactly once. Late submissions are accepted with zero deadline points. Teacher-reviewed written solutions unlock in the UI immediately after submission. AI checking runs automatically when configured, or can be retried; an unavailable service never produces a fabricated grade. Teachers can view local submissions in their assignment editor.

AI gateway contracts (VITE_AI_API_URL):
- POST /teacher/assignments/generate: {courseId,title,count,requirements}; response {questions:[{prompt,solution,rubric}]} with exactly the requested count. Generated questions and solutions are editable and must be reviewed.
- POST /student/assignments/grade: {assignmentId,submissionId,answers,questions}; response {results:[{score,feedback}]} in question order, with one result per question and scores between 0 and 10.
- Requests use JSON, optional ap_token bearer authentication and a 60-second timeout. In production the service must retrieve the authoritative question/rubric and submission from protected storage rather than trust client-supplied questions. No live AI service was available for integration testing.

My rewards combines existing quiz/challenge points with an assignment/referral/redemption ledger. Sharing uses the native share sheet or copies an invite link. Copying/sharing alone does not award points: the chosen eligibility is a verified friend signup (50 points). An explicitly labelled one-time simulation is available to test the wallet. Localhost links are not usable by friends on other devices. Rewards include a 150-point sticker pack, a 300-point demo 10% course discount (₹200 cap), and a 500-point notebook. Redemptions require confirmation, deduct points, reject insufficient balances and duplicate preview redemptions, and create demo order/voucher receipts. There is no real checkout, shipment or monetary value.

State is stored in ap_course_final_v1; answer drafts use ap_assignment_answers:<learner>:<assignment>. Backend work remains: role/ownership/enrollment validation, protected solutions, server-time deadlines, atomic idempotent submissions and wallets, verified referrals, real coupon checkout rules and fulfilment. Local storage is not an authorization or anti-cheating boundary. Existing quiz points/completion are still legacy browser-wide preview values.

Validation completed: production build, focused lint, five model tests (node src/finalModel.test.js), teacher review/release of a 20-question sample, course-completion gating, completing four quizzes, submission of 20 answers, +100 on-time credit and written-solution reveal, honest disconnected grading status, simulated referral credit, goodie and voucher redemption with ledger deductions, persistence after reload, and desktop/mobile rewards layout with no page-width overflow. Native sharing, uploaded papers/JSON import and live AI success responses were not exercised end-to-end in this pass.

## AI gateway implementation
See ai_service/README.md for the local-first Flask service, model setup, API contracts, authentication boundary, fallback behavior and remaining work. The development frontend can point VITE_AI_API_URL at http://127.0.0.1:5000. The gateway is not a replacement for the existing FastAPI application backend. Provider credentials must remain server-side.
