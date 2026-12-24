import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './studio.css'


import App from './App.jsx'
import ErrorBoundary from './ErrorBoundary.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

import './next.css'

import './theme.css'

import './premium-dark.css'
import './authentic.css'
