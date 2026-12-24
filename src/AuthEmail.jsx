import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Logo } from './Entry'
import { verifyEmail, verifyOtp, resendVerification, forgotPassword, resetPassword } from './api/api'
import './entry.css'

// Shared shell for the three email-link pages. Same plain authentic style as
// the sign-in form: paper background, ink text, one green accent.
function Shell({ kicker, title, children }) {
  return (
    <div className="entry-auth">
      <section className="auth-brand-side">
        <Logo />
        <div>
          <span className="entry-kicker">COMMUNITY LEARN</span>
          <h1>Your courses, lectures and quizzes, in one workspace.</h1>
        </div>
        <p>Students and teachers use the same account system.</p>
      </section>
      <section className="entry-auth-form">
        <Link to="/" className="entry-text-link">← Back to home</Link>
        <div>
          <span className="entry-kicker">{kicker}</span>
          <h1>{title}</h1>
          {children}
        </div>
        <small>Community Learn</small>
      </section>
    </div>
  )
}

export function VerifyEmail() {
  const [params] = useSearchParams()
  const token = params.get('token') || ''
  const [state, setState] = useState(token ? 'working' : 'missing')
  const [message, setMessage] = useState('')
  const [email, setEmail] = useState('')
  const [resent, setResent] = useState('')
  const started = useRef(false)

  useEffect(() => {
    if (!token || started.current) return
    started.current = true // StrictMode double-invoke must not burn the token twice
    verifyEmail(token)
      .then(data => { setState('done'); setMessage(data.message); localStorage.setItem('ap_email_verified', '1') })
      .catch(err => { setState('failed'); setMessage(err.message) })
  }, [token])

  return (
    <Shell kicker="EMAIL VERIFICATION" title={state === 'done' ? 'Email verified' : 'Verify your email'}>
      {state === 'working' && <p role="status">Checking your verification link…</p>}
      {state === 'done' && <>
        <p role="status">{message}</p>
        <Link className="entry-button" to="/login">Sign in <span aria-hidden="true">→</span></Link>
      </>}
      {(state === 'failed' || state === 'missing') && <>
        <p className="error" role="alert">{state === 'missing' ? 'This page needs the verification link from your email.' : message}</p>
        <form className="stack-form" onSubmit={async e => {
          e.preventDefault(); setResent('')
          try { const data = await resendVerification(email); setResent(data.message) }
          catch (err) { setResent(err.message) }
        }}>
          <label>Email address
            <input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" />
          </label>
          {resent && <p role="status">{resent}</p>}
          <button className="entry-button">Send a new verification link <span aria-hidden="true">→</span></button>
        </form>
        <p className="auth-crosslink">Already verified? <Link to="/login">Log in ↗</Link></p>
      </>}
    </Shell>
  )
}

// First-time onboarding: 6-digit email OTP. Paste fills all boxes,
// typing auto-advances, full code auto-submits, resend has a 60s countdown
// (the server enforces the same cooldown and a 5-attempt cap).
export function VerifyOtp() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const email = params.get('email') || sessionStorage.getItem('ap_verify_email') || ''
  const rawNext = params.get('next') || '/onboarding'
  const dest = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/onboarding'
  const [digits, setDigits] = useState(['', '', '', '', '', ''])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [cooldown, setCooldown] = useState(60)
  const inputs = useRef([])
  const submitted = useRef('')

  useEffect(() => { if (email) sessionStorage.setItem('ap_verify_email', email) }, [email])
  useEffect(() => {
    if (cooldown <= 0) return
    const t = setTimeout(() => setCooldown(c => c - 1), 1000)
    return () => clearTimeout(t)
  }, [cooldown])

  async function submit(code) {
    if (busy || submitted.current === code) return
    submitted.current = code
    setBusy(true); setError(''); setMessage('')
    try {
      const data = await verifyOtp(email, code)
      localStorage.setItem('ap_email_verified', '1')
      sessionStorage.removeItem('ap_verify_email')
      setMessage(data.message)
      setTimeout(() => navigate(dest), 700)
    } catch (err) {
      submitted.current = ''
      setError(err.message === 'Failed to fetch' ? 'The authentication service isn’t reachable right now. Try again in a minute.' : err.message)
      setDigits(['', '', '', '', '', ''])
      inputs.current[0]?.focus()
    } finally { setBusy(false) }
  }

  function setDigit(index, value) {
    const clean = value.replace(/\D/g, '')
    if (!clean) {
      const next = [...digits]; next[index] = ''; setDigits(next); return
    }
    const next = [...digits]
    clean.slice(0, 6 - index).split('').forEach((d, i) => { next[index + i] = d })
    setDigits(next)
    const focusAt = Math.min(index + clean.length, 5)
    inputs.current[focusAt]?.focus()
    if (next.every(Boolean)) submit(next.join(''))
  }

  return (
    <Shell kicker="EMAIL VERIFICATION" title="Enter the code from your email">
      <p>We sent a 6-digit code to <b>{email || 'your email'}</b>. It expires in 10 minutes. Check spam if it is not in your inbox.</p>
      <form className="stack-form" onSubmit={e => { e.preventDefault(); const code = digits.join(''); if (code.length === 6) submit(code); else setError('Enter all 6 digits of the code.') }}>
        <div className="otp-boxes" role="group" aria-label="6-digit verification code">
          {digits.map((d, i) => (
            <input key={i} ref={el => { inputs.current[i] = el }} className="otp-box" value={d}
              inputMode="numeric" autoComplete={i === 0 ? 'one-time-code' : 'off'} aria-label={`Digit ${i + 1}`}
              maxLength={6} disabled={busy} autoFocus={i === 0}
              onChange={e => setDigit(i, e.target.value)}
              onPaste={e => { e.preventDefault(); setDigit(0, e.clipboardData.getData('text')) }}
              onKeyDown={e => { if (e.key === 'Backspace' && !digits[i] && i > 0) inputs.current[i - 1]?.focus() }} />
          ))}
        </div>
        {message && <p role="status">{message}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="entry-button" disabled={busy || digits.join('').length !== 6}>{busy ? 'Verifying…' : 'Verify email'} <span aria-hidden="true">→</span></button>
      </form>
      <p className="auth-crosslink">
        Didn’t get it?{' '}
        {cooldown > 0
          ? <span>Resend code in {cooldown}s</span>
          : <button type="button" className="entry-text-link otp-resend" onClick={async () => {
              setError(''); setMessage('')
              try { const data = await resendVerification(email); setMessage(data.message); setCooldown(data.resendAfterSeconds || 60) }
              catch (err) { setError(err.message) }
            }}>Resend code</button>}
      </p>
      <p className="auth-crosslink">Wrong email? <Link to="/signup">Create account again ↗</Link> · Already verified? <Link to="/login">Log in ↗</Link></p>
    </Shell>
  )
}

export function ForgotPassword() {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  return (
    <Shell kicker="PASSWORD RESET" title="Forgot your password?">
      <p>Enter the email you signed up with. If an account exists for it, we will email you a link to choose a new password. The link expires in 1 hour.</p>
      <form className="stack-form" onSubmit={async e => {
        e.preventDefault(); setBusy(true); setError(''); setMessage('')
        const email = new FormData(e.target).get('email')
        try { const data = await forgotPassword(email); setMessage(data.message) }
        catch (err) { setError(err.message === 'Failed to fetch' ? 'The authentication service isn’t reachable right now. Try again in a minute.' : err.message) }
        finally { setBusy(false) }
      }}>
        <label>Email address
          <input type="email" required autoComplete="email" name="email" placeholder="you@example.com" />
        </label>
        {message && <p role="status">{message}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="entry-button" disabled={busy}>{busy ? 'Sending…' : 'Email me a reset link'} <span aria-hidden="true">→</span></button>
      </form>
      <p className="auth-crosslink">Remembered it? <Link to="/login">Log in ↗</Link></p>
    </Shell>
  )
}

export function ResetPassword() {
  const [params] = useSearchParams()
  const token = params.get('token') || ''
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  if (!token) {
    return (
      <Shell kicker="PASSWORD RESET" title="Reset your password">
        <p className="error" role="alert">This page needs the reset link from your email.</p>
        <p className="auth-crosslink"><Link to="/forgot-password">Request a new reset link ↗</Link></p>
      </Shell>
    )
  }
  return (
    <Shell kicker="PASSWORD RESET" title="Choose a new password">
      {message ? <>
        <p role="status">{message}</p>
        <Link className="entry-button" to="/login">Sign in <span aria-hidden="true">→</span></Link>
      </> : <>
        <p>Use at least 8 characters. After resetting, you will be signed out on every device.</p>
        <form className="stack-form" onSubmit={async e => {
          e.preventDefault(); setBusy(true); setError('')
          const f = new FormData(e.target)
          if (f.get('password') !== f.get('confirm')) { setError('The two passwords do not match.'); setBusy(false); return }
          try { const data = await resetPassword(token, f.get('password')); setMessage(data.message) }
          catch (err) { setError(err.message === 'Failed to fetch' ? 'The authentication service isn’t reachable right now. Try again in a minute.' : err.message) }
          finally { setBusy(false) }
        }}>
          <label>New password
            <input type="password" required minLength={8} autoComplete="new-password" name="password" placeholder="At least 8 characters" />
          </label>
          <label>Repeat new password
            <input type="password" required minLength={8} autoComplete="new-password" name="confirm" placeholder="Same password again" />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="entry-button" disabled={busy}>{busy ? 'Resetting…' : 'Reset password'} <span aria-hidden="true">→</span></button>
        </form>
        <p className="auth-crosslink">Link expired? <Link to="/forgot-password">Request a new one ↗</Link></p>
      </>}
    </Shell>
  )
}
