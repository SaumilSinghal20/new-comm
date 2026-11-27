import BackendGate from './BackendGate'
import AdminReview from './AdminReview'
import { useEffect } from 'react'
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom'
import { Workspace } from './Studio'
import { Frontpage, EntryAuth, GuidedOnboarding } from './Entry'
import ThemeToggle from './ThemeToggle'
import TeacherStudio from './TeacherStudio'
import TeacherApply from './TeacherApply'
import OAuthCallback from './pages/OAuthCallback'
function ScrollToTop(){const {pathname}=useLocation();useEffect(()=>{window.scrollTo(0,0)},[pathname]);return null}
export default function App(){return <BrowserRouter><ScrollToTop/><ThemeToggle/><Routes><Route path="/" element={<Frontpage/>}/><Route path="/dashboard" element={<Workspace/>}/><Route path="/teacher" element={<TeacherApply/>}/><Route path="/teacher/studio" element={<BackendGate teacher><TeacherStudio/></BackendGate>}/><Route path="/admin" element={<BackendGate admin><AdminReview/></BackendGate>}/><Route path="/login" element={<EntryAuth/>}/><Route path="/signup" element={<EntryAuth signupMode/>}/><Route path="/onboarding" element={<GuidedOnboarding/>}/><Route path="/oauth-callback" element={<OAuthCallback/>}/><Route path="*" element={<Workspace/>}/></Routes></BrowserRouter>}

