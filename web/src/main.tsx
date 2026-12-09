import { Component, StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen bg-neutral-950 p-6 font-mono text-sm text-rose-300">
          <div className="mx-auto max-w-xl rounded-lg border border-rose-500/30 bg-rose-500/10 p-4">
            <div className="font-semibold text-rose-200">RelayPulse UI Error</div>
            <pre className="mt-2 whitespace-pre-wrap text-xs">{this.state.error.message}</pre>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
