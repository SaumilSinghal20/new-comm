import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Logo } from './Entry'
import { verifyEmail, resendVerification, forgotPassword, resetPassword } from './api/api'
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
