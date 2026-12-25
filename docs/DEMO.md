# CommunityLearn — 2-minute demo script & pilot checklist

Live demo: https://new-comm-seven.vercel.app

Run [LIVE-CHECKLIST.md](LIVE-CHECKLIST.md) first. The two Render services sleep
on the free tier, so warm them up **10–15 minutes before** you present (see
"Warmup" below) — never let the first AI click of the demo pay the cold start.

## Test accounts — caution

- Use dedicated demo accounts (one student, one approved teacher, one admin),
  created in advance. **Never write their passwords in this repo, in slides, or
  in chat** — keep them in a password manager and type them yourself.
- Email OTP/reset mail only reaches the Resend account owner until a domain is
  verified in Resend (default `onboarding@resend.dev` sender). For a live
  sign-up demo, use an inbox you control that is that owner address, or
  pre-verify the demo accounts and show the OTP screen without depending on
  delivery to an audience member's inbox.
- Seed one real published course with at least two lectures (so course search
  and the 70% preview gate have something to show), one discussion thread, and
  one piece of course feedback. The labelled sample preview is fine to point at,
  but demo the real flows on real data.

## Warmup (Render free tier)

1. Open the live demo and sign in as the teacher; open the AI assistant /
   assignments screen — opening an AI screen pings the AI service in the
   background.
2. Ask one throwaway lecture-chat question and generate nothing heavy; wait for
   the answer. That wakes both the Node core and the Flask AI service.
3. Leave the tab open. If more than ~15 minutes pass before you present,
   repeat step 2.

## The 2-minute script

Timings are cumulative. Say the bold line, click while you say it.

**0:00 — Landing (15 s).** "CommunityLearn turns a teacher's lecture video into
reviewed notes, a quiz, an assignment, and an AI tutor that answers from the
lecture itself." Point at the plain, photographic UI — no stock dashboard look.
Click **Sign up** briefly to show email OTP verification, then sign in with the
pre-verified student account instead of waiting on mail.

**0:15 — Student lecture (30 s).** Open the published course → a lecture.
"This is a real published lecture: video, teacher-reviewed notes, and a quiz
graded on the server — answer keys never reach the browser. Passing the preview
quiz at 70% unlocks the next lecture." Scroll to the discussion and feedback:
"Discussions, votes, reports, and course feedback are real and saved
server-side. The sample preview further down is labelled as sample — nothing
fake is presented as progress."

**0:45 — Lecture chat, the honest fallback (30 s).** Ask a question the lecture
covers → answer with citations. Then ask one it doesn't: "It doesn't
hallucinate. It searches the rest of the course and labels the source lecture —
and if it's still not covered, I choose: a clearly labelled general answer, or
ask the teacher, which lands in their doubt inbox." Optionally attach a photo
of handwriting: "Gemini vision reads handwriting and diagrams; it will never
identify a person in a photo."

**1:15 — Teacher studio (30 s).** Switch to the teacher account (second browser
profile or sign out/in — rehearse this). Show Lectures → AI assistant:
"Upload a video; audio is extracted, transcribed, and notes + MCQs are drafted
for my review — nothing reaches students until I publish." Then Assignments:
"Pick a lecture video, write a prompt, and the assignment is generated from that
lecture's transcript. The draft is saved — refresh-safe — and I can share a
student PDF with questions only, or a teacher PDF with solutions and rubrics."
Show the generating/saved status and the recent-drafts list; do not start a
fresh generation live unless services are warm and you have a fallback draft.

**1:45 — Doubts, feedback, honest earnings (15 s).** Open Student doubts (the
question from 0:45 is there — reply to it), Student feedback (real average),
then Earnings: "Payments are not connected yet, so this page is honestly empty —
no invented sales or payouts. Access is admin-granted until payments exist."

Close on the architecture in one sentence: "React on Vercel, Node core and
Flask AI service on Render, MongoDB with GridFS — the browser never talks to
the AI service directly."

## If something is slow or fails live

- AI spinner > ~20 s: "Free-tier services sleep; this is the cold start I
  warmed up earlier" — keep talking over the teacher screens and come back.
- Generation fails: open a recent saved draft instead; that is exactly why
  drafts persist. Show its student/teacher PDFs.
- OTP mail doesn't arrive: expected with the onboarding sender for non-owner
  inboxes; use the pre-verified account and say the verified-domain step is the
  remaining production task.
- Never improvise numbers: no invented users, earnings, accuracy, or load
  claims. If asked about scale, use the README limitations.

## Pilot checklist

Teacher flow
- [ ] Teacher applies; admin approves; teacher signs in and sees the studio.
- [ ] Upload a short lecture video; transcription completes; edit transcript.
- [ ] Generate notes + MCQs; review/edit; publish; confirm students see the
      published snapshot, not later draft edits.
- [ ] Generate an assignment from the lecture video + a teacher prompt; check
      generating → saved status; refresh and confirm the draft persists.
- [ ] Download student PDF (questions only) and teacher PDF (solutions +
      rubrics); share the student PDF.
- [ ] Reply to a student doubt; read discussions and course feedback.
- [ ] Earnings page shows "payments not connected", no numbers.

Student flow
- [ ] Sign up; receive OTP (owner inbox until domain verified); verify; sign in.
- [ ] Forgot password → reset link → old session no longer works.
- [ ] Open a preview lecture; take the quiz; 70% pass unlocks the next preview.
- [ ] Ask a covered question (citations), an other-lecture question (labelled
      source), and an uncovered question (general-answer label + ask-teacher).
- [ ] Attach a handwriting photo; confirm extracted text; get a grounded answer.
- [ ] Post/reply/vote/report in a lecture discussion; submit course feedback.
- [ ] Confirm sample preview is labelled and collects no discussion/feedback.
- [ ] Reward points increase once per first pass, not on repeats.

Admin flow
- [ ] Approve/reject a teacher application with feedback.
- [ ] Grant a student full-course access by email; locked lectures open.
- [ ] Hide a reported discussion comment.

Operations
- [ ] Warm both Render services 10–15 min before the session.
- [ ] Demo accounts ready; passwords only in a password manager.
- [ ] Fallback saved assignment draft + PDFs already generated.
- [ ] One real course with ≥2 published lectures, a discussion, and feedback.
