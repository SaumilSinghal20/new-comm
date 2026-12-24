import BackendGate from './BackendGate'
import AdminReview from './AdminReview'
import { useEffect } from 'react'
import { BrowserRouter, Routes, Route, Link, useLocation } from 'react-router-dom'
import { Workspace } from './Studio'
import { Frontpage, EntryAuth, GuidedOnboarding } from './Entry'
import ThemeToggle from './ThemeToggle'
import TeacherStudio from './TeacherStudio'
import TeacherApply from './TeacherApply'
import OAuthCallback from './pages/OAuthCallback'
import { VerifyEmail, VerifyOtp, ForgotPassword, ResetPassword } from './AuthEmail'

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  return null
}

function NotFound() {
  return (
    <main className="not-found">
      <div className="not-found-card">
        <p className="not-found-eyebrow">404 · Page not found</p>
        <h1>We couldn&rsquo;t find that page</h1>
        <p>The link may be old, or the address may have a typo.</p>
        <div className="not-found-actions">
          <Link className="not-found-home" to="/">Go to home</Link>
          <Link className="not-found-dashboard" to="/dashboard">Open my dashboard</Link>
        </div>
      </div>
    </main>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <ThemeToggle />
      <Routes>
        <Route path="/" element={<Frontpage />} />
        <Route path="/dashboard" element={<Workspace />} />
        <Route path="/teacher" element={<TeacherApply />} />
        <Route path="/teacher/studio" element={<BackendGate teacher><TeacherStudio /></BackendGate>} />
        <Route path="/admin" element={<BackendGate admin><AdminReview /></BackendGate>} />
        <Route path="/login" element={<EntryAuth />} />
        <Route path="/signup" element={<EntryAuth signupMode />} />
        <Route path="/onboarding" element={<GuidedOnboarding />} />
        <Route path="/oauth-callback" element={<OAuthCallback />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/verify-otp" element={<VerifyOtp />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  )
}
