// Email verification + password reset via Resend (HTTPS API, no SDK).
//
// Tokens: the raw token only ever travels in the emailed link. Mongo stores
// its SHA-256 hash, a purpose, an expiry and a usedAt stamp, so a database
// leak does not hand out usable links and every link works exactly once.
//
// Grandfathering: accounts created before this feature have no
// `emailVerified` field and are treated as verified, so existing students
// and teachers are never locked out. Only new sign-ups start unverified.
//
// If RESEND_API_KEY is not configured we do NOT pretend to send: the skip is
// logged server-side (never with the token/link) and callers still return
// their generic response, so sign-up/forgot/resend keep working and simply
// start delivering once the key is set on Render.
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { hashToken } from './security.js'

export const VERIFY_TTL_MS = 24 * 60 * 60 * 1000
export const RESET_TTL_MS = 60 * 60 * 1000
export const OTP_TTL_MS = 10 * 60 * 1000
export const OTP_MAX_ATTEMPTS = 5
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000
export const DEFAULT_APP_URL = 'https://new-comm-seven.vercel.app'
export const DEFAULT_EMAIL_FROM = 'CommunityLearn <onboarding@resend.dev>'

// Admins and pre-verification accounts (no emailVerified field) are always
// treated as verified — the admin account must never be OTP-blocked.
export const isEmailVerified = user => user?.role === 'admin' || user?.emailVerified !== false

const appUrl = env => (env.APP_URL || DEFAULT_APP_URL).replace(/\/+$/, '')

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

// Plain, authentic template: off-white paper, ink text, one deep-green
// accent, hairline border. No gradients, no glass, no slogan copy.
function template({ heading, intro, buttonLabel, link, expiryLine, ignoreLine, code }) {
  const html = `<!doctype html>
<html><body style="margin:0;padding:32px 16px;background:#FAFAF8;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1A1D21">
  <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E3E5E0;border-radius:8px;padding:32px">
    <p style="margin:0 0 24px;font-size:15px;font-weight:700;letter-spacing:-0.2px">Community<span style="font-weight:400">Learn</span></p>
    <h1 style="margin:0 0 12px;font-size:22px;line-height:1.25;font-weight:650">${escapeHtml(heading)}</h1>
    <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#3E454D">${escapeHtml(intro)}</p>
    ${code ? `<p style="margin:0 0 8px;font-size:13px;color:#5C646D">Your verification code</p><p style="margin:0 0 20px;font-size:36px;font-weight:700;letter-spacing:10px;color:#1A1D21">${escapeHtml(code)}</p><p style="margin:0 0 20px;font-size:13px;line-height:1.6;color:#5C646D">Enter this code on the verification page. It expires in 10 minutes. Never share it with anyone — CommunityLearn will never ask for it.</p>` : ''}
    <p style="margin:0 0 20px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#176F5C;color:#FFFFFF;text-decoration:none;font-size:15px;font-weight:600;padding:12px 22px;border-radius:6px">${escapeHtml(buttonLabel)}</a></p>
    <p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:#5C646D">${escapeHtml(expiryLine)}</p>
    <p style="margin:0 0 20px;font-size:13px;line-height:1.6;color:#5C646D">If the button does not work, open this link:<br><a href="${escapeHtml(link)}" style="color:#176F5C;word-break:break-all">${escapeHtml(link)}</a></p>
    <p style="margin:0;padding-top:16px;border-top:1px solid #E3E5E0;font-size:13px;line-height:1.6;color:#5C646D">${escapeHtml(ignoreLine)}</p>
  </div>
</body></html>`
  const text = [
    'CommunityLearn',
    '',
    heading,
    '',
    intro,
    '',
    ...(code ? [`Your verification code: ${code}`, 'It expires in 10 minutes. Never share it with anyone.', ''] : []),
    `${buttonLabel}: ${link}`,
    '',
    expiryLine,
    ignoreLine,
  ].join('\n')
  return { html, text }
}

export function verificationEmail({ name, link, code }) {
  const first = String(name || '').trim().split(/\s+/)[0]
  return {
    subject: code ? `${code} is your CommunityLearn verification code` : 'Verify your CommunityLearn email',
    ...template({
      heading: 'Verify your email',
      intro: `${first ? `Hi ${first}, ` : ''}confirm this email address to finish setting up your CommunityLearn account.`,
      buttonLabel: 'Verify email',
      link,
      expiryLine: 'This link expires in 24 hours and can be used once.',
      ignoreLine: 'If you did not create a CommunityLearn account, you can ignore this email.',
      code,
    }),
  }
}

export function passwordResetEmail({ name, link }) {
  const first = String(name || '').trim().split(/\s+/)[0]
  return {
    subject: 'Reset your CommunityLearn password',
    ...template({
      heading: 'Reset your password',
      intro: `${first ? `Hi ${first}, ` : ''}use the link below to choose a new password for your CommunityLearn account.`,
      buttonLabel: 'Reset password',
      link,
      expiryLine: 'This link expires in 1 hour and can be used once. After resetting, you will be signed out everywhere.',
      ignoreLine: 'If you did not ask to reset your password, you can ignore this email — your password stays unchanged.',
    }),
  }
}

// Sends one email through Resend. Never throws: returns {sent, reason} so
// auth flows can stay generic even when the provider is down or unconfigured.
export async function sendEmail({ to, subject, html, text }, { env = process.env, fetchImpl = fetch, log = console } = {}) {
  const apiKey = env.RESEND_API_KEY
  if (!apiKey) {
    log.warn(`[email] RESEND_API_KEY not set — not sending "${subject}" to ${to}. Set RESEND_API_KEY (and EMAIL_FROM) on the Render Node service to enable delivery.`)
    return { sent: false, reason: 'not-configured' }
  }
  try {
    const response = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM || DEFAULT_EMAIL_FROM, to: [to], subject, html, text }),
      signal: AbortSignal.timeout(10000),
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      log.error(`[email] Resend rejected "${subject}" to ${to}: HTTP ${response.status} ${detail.slice(0, 300)}`)
      return { sent: false, reason: 'provider-error', status: response.status }
    }
    return { sent: true }
  } catch (error) {
    log.error(`[email] Resend request failed for "${subject}" to ${to}: ${error.message}`)
    return { sent: false, reason: 'network-error' }
  }
}

// Issues a fresh token, invalidating any earlier unused token for the same
// purpose so only the newest emailed link works.
export async function issueToken(db, userId, purpose, { now = new Date() } = {}) {
  const ttl = purpose === 'verify' ? VERIFY_TTL_MS : RESET_TTL_MS
  const token = randomBytes(32).toString('hex')
  const tokens = db.collection('authTokens')
  await tokens.deleteMany({ userId, purpose, usedAt: null })
  await tokens.insertOne({
    _id: hashToken(token),
    userId,
    purpose,
    createdAt: now,
    expiresAt: new Date(now.getTime() + ttl),
    usedAt: null,
  })
  return token
}

// Validates and burns a token in one conditional update: expired, already
// used, wrong-purpose and unknown tokens all return null identically.
export async function consumeToken(db, token, purpose, { now = new Date() } = {}) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/i.test(token)) return null
  const tokens = db.collection('authTokens')
  const record = await tokens.findOne({ _id: hashToken(token), purpose })
  if (!record || record.usedAt || record.expiresAt <= now) return null
  const burned = await tokens.updateOne(
    { _id: record._id, usedAt: null },
    { $set: { usedAt: now } },
  )
  if (!burned.matchedCount) return null
  return record.userId
}

const otpHash = (userId, code) => hashToken(`otp:${userId}:${code}`)

// Issues a 6-digit OTP. Only its hash is stored (authTokens, purpose 'otp'),
// with attempt count and last-sent time for the resend cooldown. The raw
// code exists only in this return value and the email — never logged.
export async function issueOtp(db, userId, { now = new Date() } = {}) {
  const tokens = db.collection('authTokens')
  const existing = await tokens.findOne({ userId, purpose: 'otp', usedAt: null })
  if (existing?.lastSentAt) {
    const elapsed = now.getTime() - new Date(existing.lastSentAt).getTime()
    if (elapsed < OTP_RESEND_COOLDOWN_MS) {
      return { code: null, cooldown: true, retryAfterSeconds: Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsed) / 1000) }
    }
  }
  const code = String(randomInt(0, 1000000)).padStart(6, '0')
  await tokens.deleteMany({ userId, purpose: 'otp', usedAt: null })
  await tokens.insertOne({
    _id: `otp:${userId}:${randomBytes(8).toString('hex')}`,
    userId, purpose: 'otp', codeHash: otpHash(userId, code),
    attempts: 0, createdAt: now, lastSentAt: now,
    expiresAt: new Date(now.getTime() + OTP_TTL_MS), usedAt: null,
  })
  return { code, cooldown: false, retryAfterSeconds: OTP_RESEND_COOLDOWN_MS / 1000 }
}

// Verifies an OTP: expiry, attempt cap and wrong codes all fail the same
// generic way. The 5th wrong attempt burns the code.
export async function verifyOtp(db, userId, code, { now = new Date() } = {}) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return false
  const tokens = db.collection('authTokens')
  const record = await tokens.findOne({ userId, purpose: 'otp', usedAt: null })
  if (!record || record.expiresAt <= now || record.attempts >= OTP_MAX_ATTEMPTS) return false
  const expected = Buffer.from(record.codeHash, 'hex')
  const attempt = Buffer.from(otpHash(userId, code), 'hex')
  if (expected.length === attempt.length && timingSafeEqual(expected, attempt)) {
    const burned = await tokens.updateOne({ _id: record._id, usedAt: null }, { $set: { usedAt: now } })
    return Boolean(burned.matchedCount)
  }
  const attempts = (record.attempts || 0) + 1
  await tokens.updateOne(
    { _id: record._id },
    attempts >= OTP_MAX_ATTEMPTS ? { $set: { attempts, usedAt: now } } : { $set: { attempts } },
  )
  return false
}

// One email carries both: the 6-digit OTP (primary) and the 24h verify
// link (fallback). During the 60s resend cooldown nothing is sent and the
// previous code/link stay valid.
export async function sendVerificationEmail(db, user, { send = sendEmail, env = process.env, now } = {}) {
  const otp = await issueOtp(db, user._id, { now })
  if (otp.cooldown) return { sent: false, reason: 'cooldown', retryAfterSeconds: otp.retryAfterSeconds }
  const token = await issueToken(db, user._id, 'verify', { now })
  const link = `${appUrl(env)}/verify-email?token=${token}`
  const mail = await send({ to: user.email, ...verificationEmail({ name: user.full_name, link, code: otp.code }) }, { env })
  return { ...mail, retryAfterSeconds: otp.retryAfterSeconds }
}

export async function sendPasswordResetEmail(db, user, { send = sendEmail, env = process.env, now } = {}) {
  const token = await issueToken(db, user._id, 'reset', { now })
  const link = `${appUrl(env)}/reset-password?token=${token}`
  return send({ to: user.email, ...passwordResetEmail({ name: user.full_name, link }) }, { env })
}
