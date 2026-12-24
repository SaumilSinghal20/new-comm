import { Component } from 'react'

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error, info) {
    console.error('Community Learn hit an unexpected error:', error, info)
  }

  render() {
    if (!this.state.hasError) return this.props.children

    return (
      <main className="error-boundary" role="alert">
        <div className="error-boundary-card">
          <p className="error-boundary-eyebrow">Community Learn</p>
          <h1>Something went wrong</h1>
          <p>
            This page ran into an unexpected problem. Reloading usually fixes
            it — your saved work should still be there.
          </p>
          <div className="error-boundary-actions">
            <button
              type="button"
              className="error-boundary-reload"
              onClick={() => window.location.reload()}
            >
              Reload page
            </button>
            <a className="error-boundary-home" href="/">
              Go to home
            </a>
          </div>
        </div>
      </main>
    )
  }
}
