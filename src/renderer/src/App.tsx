import { useEffect } from 'react'
import { Layout } from './components/Layout'
import { SettingsModal } from './components/settings/SettingsModal'
import { ErrorBoundary } from './components/ErrorBoundary'
import { useAppStore } from './store'

/**
 * Listener globale per la generazione Scrittura.
 * Rimane montato passando tra Scrittura, Coding e Browser: i token non
 * possono più essere intercettati dalla chat Coding e il lavoro continua
 * ad accumularsi nello store in background.
 */
function WritingGenerationBridge(): null {
  const appendWritingToken = useAppStore(state => state.appendWritingToken)
  const completeWritingGeneration = useAppStore(state => state.completeWritingGeneration)
  const failWritingGeneration = useAppStore(state => state.failWritingGeneration)

  useEffect(() => {
    const unsubToken = window.iuman.onWritingToken(appendWritingToken)
    const unsubComplete = window.iuman.onWritingComplete(completeWritingGeneration)
    const unsubError = window.iuman.onWritingError(failWritingGeneration)
    return () => {
      unsubToken()
      unsubComplete()
      unsubError()
    }
  }, [appendWritingToken, completeWritingGeneration, failWritingGeneration])

  return null
}

function GenerationMetricsBridge(): null {
  const setTokensPerSecond = useAppStore(state => state.setTokensPerSecond)
  const setGenerationStatus = useAppStore(state => state.setGenerationStatus)

  useEffect(() => {
    const unsubMetrics = window.iuman.onGenerationMetrics(({ tokensPerSecond }) => {
      setTokensPerSecond(Number.isFinite(tokensPerSecond) ? tokensPerSecond : null)
    })
    const unsubStatus = window.iuman.onGenerationStatus((status) => {
      setGenerationStatus(status.phase === 'idle' ? null : status)
    })
    return () => {
      unsubMetrics()
      unsubStatus()
    }
  }, [setGenerationStatus, setTokensPerSecond])

  return null
}

function ToastNotification(): JSX.Element | null {
  const toast = useAppStore(state => state.toast)
  const dismissToast = useAppStore(state => state.dismissToast)

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(dismissToast, 4000)
    return () => clearTimeout(timer)
  }, [dismissToast, toast])

  if (!toast) return null
  const colors = toast.type === 'error'
    ? 'border-lg-error bg-lg-error/15 text-lg-error'
    : toast.type === 'success'
      ? 'border-lg-success bg-lg-success/15 text-lg-success'
      : 'border-lg-warning bg-lg-warning/15 text-lg-warning'

  return (
    <button
      onClick={dismissToast}
      className={`fixed top-14 right-4 z-[100] max-w-md px-4 py-3 border rounded-lg shadow-xl text-sm text-left ${colors}`}
      title="Close notification"
    >
      {toast.message}
    </button>
  )
}

function App(): JSX.Element {
  return (
    <ErrorBoundary>
      <WritingGenerationBridge />
      <GenerationMetricsBridge />
      <Layout />
      <SettingsModal />
      <ToastNotification />
    </ErrorBoundary>
  )
}

export default App
