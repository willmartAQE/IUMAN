import { Layout } from './components/Layout'
import { SettingsModal } from './components/settings/SettingsModal'
import { ErrorBoundary } from './components/ErrorBoundary'

function App(): JSX.Element {
  return (
    <ErrorBoundary>
      <Layout />
      <SettingsModal />
    </ErrorBoundary>
  )
}

export default App
