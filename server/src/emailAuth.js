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
import { randomBytes } from 'node:crypto'
import { hashToken } from './security.js'

export const VERIFY_TTL_MS = 24 * 60 * 60 * 1000
export const RESET_TTL_MS = 60 * 60 * 1000
export const DEFAULT_APP_URL = 'https://new-comm-seven.vercel.app'
export const DEFAULT_EMAIL_FROM = 'CommunityLearn <onboarding@resend.dev>'

export const isEmailVerified = user => user?.emailVerified !== false

const appUrl = env => (env.APP_URL || DEFAULT_APP_URL).replace(/\/+$/, '')

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

// Plain, authentic template: off-white paper, ink text, one deep-green
// accent, hairline border. No gradients, no glass, no slogan copy.
function template({ heading, intro, buttonLabel, link, expiryLine, ignoreLine }) {
  const html = `<!doctype html>
<html><body style="margin:0;padding:32px 16px;background:#FAFAF8;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1A1D21">
  <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E3E5E0;border-radius:8px;padding:32px">
    <p style="margin:0 0 24px;font-size:15px;font-weight:700;letter-spacing:-0.2px">Community<span style="font-weight:400">Learn</span></p>
    <h1 style="margin:0 0 12px;font-size:22px;line-height:1.25;font-weight:650">${escapeHtml(heading)}</h1>
    <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#3E454D">${escapeHtml(intro)}</p>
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
    `${buttonLabel}: ${link}`,
    '',
    expiryLine,
    ignoreLine,
  ].join('\n')
  return { html, text }
}

export function verificationEmail({ name, link }) {
  const first = String(name || '').trim().split(/\s+/)[0]
  return {
    subject: 'Verify your CommunityLearn email',
    ...template({
      heading: 'Verify your email',
      intro: `${first ? `Hi ${first}, ` : ''}confirm this email address to finish setting up your CommunityLearn account.`,
      buttonLabel: 'Verify email',
      link,
      expiryLine: 'This link expires in 24 hours and can be used once.',
      ignoreLine: 'If you did not create a CommunityLearn account, you can ignore this email.',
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

export async function sendVerificationEmail(db, user, { send = sendEmail, env = process.env, now } = {}) {
  const token = await issueToken(db, user._id, 'verify', { now })
  const link = `${appUrl(env)}/verify-email?token=${token}`
  return send({ to: user.email, ...verificationEmail({ name: user.full_name, link }) }, { env })
}

export async function sendPasswordResetEmail(db, user, { send = sendEmail, env = process.env, now } = {}) {
  const token = await issueToken(db, user._id, 'reset', { now })
  const link = `${appUrl(env)}/reset-password?token=${token}`
  return send({ to: user.email, ...passwordResetEmail({ name: user.full_name, link }) }, { env })
}
