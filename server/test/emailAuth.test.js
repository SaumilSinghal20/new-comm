import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/app.js'
import { sendEmail, isEmailVerified, VERIFY_TTL_MS, RESET_TTL_MS } from '../src/emailAuth.js'
import { passwordHash } from '../src/security.js'

// Minimal in-memory stand-in for the Mongo collections the auth routes use,
// so these tests run without a local MongoDB.
function matches(doc, query) {
  return Object.entries(query).every(([key, value]) => {
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      if ('$gt' in value) return doc[key] > value.$gt
      return false
    }
    return doc[key] === value
  })
}
class FakeCollection {
  constructor() { this.docs = new Map() }
  async insertOne(doc) {
    if (this.docs.has(doc._id)) { const e = new Error('duplicate'); e.code = 11000; throw e }
    this.docs.set(doc._id, { ...doc }); return { insertedId: doc._id }
  }
  async findOne(query) {
    for (const doc of this.docs.values()) if (matches(doc, query)) return doc
    return null
  }
  async updateOne(query, update) {
    for (const doc of this.docs.values()) {
      if (matches(doc, query)) { Object.assign(doc, update.$set || {}); return { matchedCount: 1, modifiedCount: 1 } }
    }
    return { matchedCount: 0, modifiedCount: 0 }
  }
  async deleteOne(query) {
    for (const doc of this.docs.values()) if (matches(doc, query)) { this.docs.delete(doc._id); return { deletedCount: 1 } }
    return { deletedCount: 0 }
  }
  async deleteMany(query) {
    let deletedCount = 0
    for (const doc of [...this.docs.values()]) if (matches(doc, query)) { this.docs.delete(doc._id); deletedCount++ }
    return { deletedCount }
  }
}
function fakeDb() {
  const collections = new Map()
  return {
    collection(name) {
      if (!collections.has(name)) collections.set(name, new FakeCollection())
      return collections.get(name)
    },
    async command() { return { ok: 1 } },
  }
}

let server, base, db
const sent = []
async function fakeSend(message) { sent.push(message); return { sent: true } }
const tokenFrom = message => message.text.match(/token=([0-9a-f]{64})/)[1]
const otpFrom = message => message.text.match(/verification code: (\d{6})/)[1]

async function request(path, body, token) {
  const response = await fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(body || {}),
  })
  return { status: response.status, data: await response.json() }
}

before(async () => {
  db = fakeDb()
  server = createApp({ db, bucket: null }, { disableRateLimit: true, sendEmail: fakeSend }).listen(0, '127.0.0.1')
  await new Promise(r => server.once('listening', r))
  base = 'http://127.0.0.1:' + server.address().port + '/api'
  // Pre-existing account from before email verification existed: no field.
  await db.collection('users').insertOne({
    _id: 'legacy-1', email: 'legacy@example.test', full_name: 'Legacy Teacher',
    passwordHash: await passwordHash('legacy-password-1'), role: 'teacher',
    teacherStatus: 'approved', profile: {}, createdAt: new Date('2026-01-01'),
  })
})
after(async () => { if (server) await new Promise(r => server.close(r)) })

test('signup starts unverified, emails a 24h link, verify burns it once', async () => {
  const signup = await request('/auth/signup', { full_name: 'New Student', email: 'new@example.test', password: 'new-password-1' })
  assert.equal(signup.status, 201)
  assert.equal(signup.data.emailVerified, false)
  assert.equal(signup.data.verificationEmailSent, true)
  const mail = sent.at(-1)
  assert.equal(mail.to, 'new@example.test')
  assert.match(mail.subject, /verification code/)
  const stored = [...db.collection('authTokens').docs.values()].find(t => t.purpose === 'verify')
  assert.ok(Math.abs(stored.expiresAt - stored.createdAt - VERIFY_TTL_MS) < 1000)
  assert.ok(!JSON.stringify(stored).includes(tokenFrom(mail)), 'raw token must not be stored')

  const verify = await request('/auth/verify-email', { token: tokenFrom(mail) })
  assert.equal(verify.status, 200)
  const again = await request('/auth/verify-email', { token: tokenFrom(mail) })
  assert.equal(again.status, 400, 'verification token is single-use')
  const login = await request('/auth/login', { email: 'new@example.test', password: 'new-password-1' })
  assert.equal(login.data.emailVerified, true)
})

test('existing accounts are grandfathered as verified and never emailed', async () => {
  assert.equal(isEmailVerified({}), true)
  assert.equal(isEmailVerified({ emailVerified: false }), false)
  assert.equal(isEmailVerified({ role: 'admin', emailVerified: false }), true, 'admin never OTP-blocked')
  const login = await request('/auth/login', { email: 'legacy@example.test', password: 'legacy-password-1' })
  assert.equal(login.status, 200)
  assert.equal(login.data.emailVerified, true)
  const beforeCount = sent.length
  const resend = await request('/auth/resend-verification', { email: 'legacy@example.test' })
  assert.equal(resend.status, 200)
  assert.equal(sent.length, beforeCount, 'no verification mail for grandfathered account')
})

test('resend/forgot answer generically and resend invalidates the old link', async () => {
  await request('/auth/signup', { full_name: 'Second', email: 'second@example.test', password: 'second-password-1' })
  const firstToken = tokenFrom(sent.at(-1))
  for (const doc of db.collection('authTokens').docs.values()) if (doc.purpose === 'otp') doc.lastSentAt = new Date(Date.now() - 61000)
  const known = await request('/auth/resend-verification', { email: 'second@example.test' })
  const unknown = await request('/auth/resend-verification', { email: 'nobody@example.test' })
  assert.deepEqual(known.data, unknown.data)
  assert.equal((await request('/auth/verify-email', { token: firstToken })).status, 400, 'old link invalidated by resend')
  assert.equal((await request('/auth/verify-email', { token: tokenFrom(sent.at(-1)) })).status, 200)

  const forgotKnown = await request('/auth/forgot-password', { email: 'second@example.test' })
  const forgotUnknown = await request('/auth/forgot-password', { email: 'nobody@example.test' })
  assert.deepEqual(forgotKnown.data, forgotUnknown.data)
})

test('reset: 1h single-use token, sessions revoked, new password works', async () => {
  const login = await request('/auth/login', { email: 'second@example.test', password: 'second-password-1' })
  await request('/auth/forgot-password', { email: 'second@example.test' })
  const mail = sent.at(-1)
  assert.match(mail.subject, /Reset/)
  const stored = [...db.collection('authTokens').docs.values()].find(t => t.purpose === 'reset' && !t.usedAt)
  assert.ok(Math.abs(stored.expiresAt - stored.createdAt - RESET_TTL_MS) < 1000)

  const short = await request('/auth/reset-password', { token: tokenFrom(mail), password: 'short' })
  assert.equal(short.status, 400)
  const reset = await request('/auth/reset-password', { token: tokenFrom(mail), password: 'brand-new-password-2' })
  assert.equal(reset.status, 200, 'short-password attempt must not burn the token')
  assert.equal((await request('/auth/reset-password', { token: tokenFrom(mail), password: 'another-password-3' })).status, 400, 'reset token is single-use')

  const me = await fetch(base + '/auth/me', { headers: { Authorization: 'Bearer ' + login.data.token } })
  assert.equal(me.status, 401, 'all sessions revoked after reset')
  assert.equal((await request('/auth/login', { email: 'second@example.test', password: 'second-password-1' })).status, 401)
  assert.equal((await request('/auth/login', { email: 'second@example.test', password: 'brand-new-password-2' })).status, 200)
})

test('expired and malformed tokens are rejected identically', async () => {
  await request('/auth/forgot-password', { email: 'new@example.test' })
  const token = tokenFrom(sent.at(-1))
  for (const doc of db.collection('authTokens').docs.values()) {
    if (doc.purpose === 'reset' && !doc.usedAt) doc.expiresAt = new Date(Date.now() - 1000)
  }
  assert.equal((await request('/auth/reset-password', { token, password: 'whatever-password-1' })).status, 400)
  assert.equal((await request('/auth/reset-password', { token: 'not-a-token', password: 'whatever-password-1' })).status, 400)
  assert.equal((await request('/auth/verify-email', { token })).status, 400, 'reset token cannot verify email')
})

test('sendEmail: missing key is an honest skip, configured key posts to Resend', async () => {
  const warnings = []
  const skipped = await sendEmail(
    { to: 'a@example.test', subject: 'Verify', html: '<p>x</p>', text: 'x' },
    { env: {}, log: { warn: m => warnings.push(m), error: () => {} } },
  )
  assert.deepEqual(skipped, { sent: false, reason: 'not-configured' })
  assert.match(warnings[0], /RESEND_API_KEY not set/)

  let seen
  const delivered = await sendEmail(
    { to: 'a@example.test', subject: 'Verify', html: '<p>x</p>', text: 'x' },
    {
      env: { RESEND_API_KEY: 'test-key' },
      fetchImpl: async (url, init) => { seen = { url, init }; return { ok: true, status: 200 } },
      log: { warn: () => {}, error: () => {} },
    },
  )
  assert.deepEqual(delivered, { sent: true })
  assert.equal(seen.url, 'https://api.resend.com/emails')
  assert.equal(seen.init.headers.Authorization, 'Bearer test-key')
  assert.match(JSON.parse(seen.init.body).from, /onboarding@resend\.dev/)
})

test('OTP: signup code verifies once, hashed at rest, wrong code generic', async () => {
  const signup = await request('/auth/signup', { full_name: 'Otp User', email: 'otp@example.test', password: 'otp-password-1' })
  assert.equal(signup.data.otpSent, true)
  assert.equal(signup.data.resendAfterSeconds, 60)
  const code = otpFrom(sent.at(-1))
  assert.match(sent.at(-1).subject, new RegExp(code))
  const stored = [...db.collection('authTokens').docs.values()].find(t => t.purpose === 'otp' && !t.usedAt)
  assert.ok(stored)
  assert.ok(!JSON.stringify(stored).includes(code), 'raw OTP must not be stored')
  assert.ok(Math.abs(stored.expiresAt - stored.createdAt - 10 * 60 * 1000) < 1000)
  const wrong = code === '000000' ? '111111' : '000000'
  const bad = await request('/auth/verify-otp', { email: 'otp@example.test', code: wrong })
  assert.equal(bad.status, 400)
  const unknown = await request('/auth/verify-otp', { email: 'nobody@example.test', code })
  assert.equal(unknown.status, 400)
  assert.equal(unknown.data.error, bad.data.error, 'generic error, no account probing')
  const ok = await request('/auth/verify-otp', { email: 'otp@example.test', code })
  assert.equal(ok.status, 200)
  assert.equal(ok.data.emailVerified, true)
  const login = await request('/auth/login', { email: 'otp@example.test', password: 'otp-password-1' })
  assert.equal(login.data.emailVerified, true)
})

test('OTP: resend cooldown, attempt cap burns code, expiry rejected', async () => {
  await request('/auth/signup', { full_name: 'Cap User', email: 'cap@example.test', password: 'cap-password-1' })
  const code = otpFrom(sent.at(-1))
  const beforeCount = sent.length
  const resend = await request('/auth/resend-verification', { email: 'cap@example.test' })
  assert.equal(resend.status, 200)
  assert.equal(sent.length, beforeCount, 'cooldown: no second email within 60s')
  const wrong = code === '000000' ? '111111' : '000000'
  for (let i = 0; i < 5; i++) assert.equal((await request('/auth/verify-otp', { email: 'cap@example.test', code: wrong })).status, 400)
  assert.equal((await request('/auth/verify-otp', { email: 'cap@example.test', code })).status, 400, 'correct code rejected after 5 wrong attempts')
  // Fresh code after cooldown, then expire it.
  for (const doc of db.collection('authTokens').docs.values()) if (doc.purpose === 'otp') doc.lastSentAt = new Date(Date.now() - 61000)
  await request('/auth/resend-verification', { email: 'cap@example.test' })
  const fresh = otpFrom(sent.at(-1))
  for (const doc of db.collection('authTokens').docs.values()) if (doc.purpose === 'otp' && !doc.usedAt) doc.expiresAt = new Date(Date.now() - 1000)
  assert.equal((await request('/auth/verify-otp', { email: 'cap@example.test', code: fresh })).status, 400, 'expired OTP rejected')
})
