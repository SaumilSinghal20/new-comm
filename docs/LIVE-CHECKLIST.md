# CommunityLearn — final live verification checklist

Run this end-to-end on the deployed site before any demo, pilot, or
"it's live" claim. Check items off only from what you actually saw on the live
deployment — not from local runs or earlier screenshots. Record the date, the
commit deployed, and any failure with the exact screen/error.

Live demo: https://new-comm-seven.vercel.app
Demo script: [DEMO.md](DEMO.md) · Hosting/env details: [../DEPLOYMENT.md](../DEPLOYMENT.md)

## 0. Record first

- [ ] Date/time (with timezone) and who verified.
- [ ] Commit SHA deployed to Vercel (frontend), Render Node service, and Render
      Flask service — all three, they deploy independently.
- [ ] Browser + device used; repeat key flows at a mobile width.

## 1. Services awake and healthy

- [ ] Landing page loads over HTTPS with no console errors; photography loads
      (Pexels CDN) and layout is not broken at desktop or mobile width.
- [ ] Sign-in works (Node core awake). First request after idle may be slow —
      note the cold-start time honestly instead of hiding it.
- [ ] Opening an AI screen warms the Flask service; one lecture-chat question
      returns an answer. Note first-answer latency.
- [ ] No secrets in the page source or network calls: browser talks only to the
      Node API; no AI-provider keys, no `AI_SERVICE_TOKEN`, no `VITE_*` secrets.

## 2. Auth and email

- [ ] New sign-up starts unverified and shows the OTP screen.
- [ ] OTP arrives (only the Resend account owner's inbox until a domain is
      verified — confirm which sender is configured), verifies once, and a
      wrong/expired code fails generically.
- [ ] Resend-code respects the cooldown; verification link (24 h) also works.
- [ ] Forgot password sends a reset link; reset works once, expires, and old
      sessions are revoked.
- [ ] Pre-existing (grandfathered) account still signs in without OTP.
- [ ] Sign-out actually ends the session; protected routes redirect to login.

## 3. Student flow

- [ ] Real published courses appear first; sample preview is clearly labelled
      "not your real progress" and collects no discussion/feedback.
- [ ] Preview lecture: video streams (range requests/seek work), notes show,
      quiz submits and is graded server-side; answer keys are absent from
      network responses.
- [ ] 70% pass unlocks the next preview; repeat passes award no extra points;
      locked lectures refuse video/notes/quiz/chat/discussion directly.
- [ ] Reward balance matches the ledger after first pass and challenge rules.

## 4. Lecture chat and photo questions

- [ ] Covered question: answer cites lecture passages.
- [ ] Question covered only by another unlocked lecture in the course: answer
      is labelled with that source lecture.
- [ ] Uncovered question: no invented lecture answer; "Answer generally" is
      labelled not-from-lecture; "Ask teacher" delivers the exact question to
      the teacher doubt inbox (verify from the teacher account).
- [ ] Handwriting/diagram photo: extracted text is shown for confirmation
      before sending; answer stays grounded.
- [ ] Photo of a person: refuses to identify them; no name/attribute guesses.
- [ ] Chat history persists across refresh in the same browser (browser-local;
      confirm it does not appear in a different browser/profile).

## 5. Community: discussions, feedback, doubts

- [ ] Post, reply, vote (toggle/switch), report, delete own comment; author
      identity comes from the server, not the client.
- [ ] Locked lecture blocks discussion reads and writes.
- [ ] Course feedback: one rating + text per student, updating replaces it;
      teacher sees the real average.
- [ ] Student doubt → teacher reply → student sees the reply.
- [ ] Teacher sees only their own lectures'/courses' discussions and feedback;
      admin sees all; students are refused teacher endpoints.

## 6. Teacher flow

- [ ] Unapproved teacher cannot reach teacher endpoints; approved teacher can.
- [ ] Upload lecture video → audio extraction → transcription → editable
      transcript → notes/MCQ draft → review → publish. Students see only the
      published snapshot; later draft edits stay private until re-publish.
- [ ] Assignment: select own lecture video + teacher prompt → generating status
      → saved draft with the requested question count; refresh keeps the draft
      in recent drafts; another teacher's lecture is refused.
- [ ] Student PDF = questions only with answer space; teacher PDF = solutions
      + rubrics; share sheet works where supported, download otherwise.
- [ ] Released assignment is locked against edits.
- [ ] Earnings page states payments are not connected; no sales/balance/payout
      numbers anywhere.

## 7. Admin flow

- [ ] Teacher application approve/reject persists with feedback.
- [ ] Grant full-course access by email; student's locked lectures open.
- [ ] Hide a reported discussion comment; students no longer see it.

## 8. Honesty and regression pass

- [ ] No fake data presented as real: sample preview labelled, earnings empty,
      general answers labelled, other-lecture answers labelled.
- [ ] Error states are honest: AI down/slow shows a retryable error, not a
      fabricated answer; missing `RESEND_API_KEY` never claims mail was sent.
- [ ] CI green on the deployed commit (frontend lint/build, server no-Mongo
      tests, AI cloud tests).
- [ ] README/docs still match what the live site does; update them in the same
      change as any behaviour change.

## Sign-off

- Verified by / date:
- Deployed commits (Vercel / Render Node / Render Flask):
- Failures found and follow-ups:
