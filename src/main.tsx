import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { ErrorBoundary } from './components/common/ErrorBoundary'
import { deviceHints, isPhone } from './services/device'
import { initTheme } from './services/theme'
import { blockPagePinch } from './utils/wheelGestures'

initTheme()

const show = (content: ReactNode) =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary what="Trace">{content}</ErrorBoundary>
    </StrictMode>,
  )

async function start() {
  // Decided before the app is loaded, so that a phone does not download all of it.
  if (!window.electronAPI?.isDesktop && isPhone(deviceHints())) {
    const { MobileNotice } = await import('./components/layout/MobileNotice')
    show(<MobileNotice />)
    return
  }
  blockPagePinch()
  const { default: App } = await import('./App')
  show(<App />)
}

start().catch((err) => {
  console.error('Trace did not load:', err)
  show(
    <div role="alert" className="fixed inset-0 flex flex-col items-center justify-center gap-3 bg-[var(--t-bg)] text-[12px] text-zinc-300">
      Trace could not be loaded. Check your connection and try again.
      <button type="button" className="t-btn t-btn-primary" onClick={() => window.location.reload()}>
        Reload
      </button>
    </div>,
  )
})
