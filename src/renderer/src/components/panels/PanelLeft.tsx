import { useAppStore } from '../../store'
import { useState } from 'react'

/**
 * Pannello sinistro: file tree + area editor.
 * M0: mostra workspace placeholder con pulsante per aprire cartella.
 */
export function PanelLeft(): JSX.Element {
  const { workspacePath, setWorkspacePath } = useAppStore()
  const [showWelcome, setShowWelcome] = useState(true)

  const handleOpenWorkspace = async (): Promise<void> => {
    const result = await window.localgravity.openWorkspace()
    if (!result.canceled && result.path) {
      setWorkspacePath(result.path)
      setShowWelcome(false)
    }
  }

  return (
    <div className="flex flex-col h-full bg-lg-surface border-r border-lg-border">
      {/* Header pannello */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-lg-border">
        <h2 className="text-xs font-semibold text-lg-text-dim uppercase tracking-wider">
          Esplora
        </h2>
        <button
          onClick={handleOpenWorkspace}
          className="text-xs text-lg-accent hover:text-lg-accent-hover transition-colors"
          title="Apri cartella workspace"
        >
          📂 Apri
        </button>
      </div>

      {/* Contenuto */}
      <div className="flex-1 overflow-auto">
        {workspacePath ? (
          <FileTreePlaceholder path={workspacePath} />
        ) : showWelcome ? (
          <WelcomePanel onOpen={handleOpenWorkspace} />
        ) : null}
      </div>
    </div>
  )
}

/**
 * Placeholder per il file tree. In M3 verrà sostituito con tree reale.
 */
function FileTreePlaceholder({ path }: { path: string }): JSX.Element {
  return (
    <div className="p-3">
      <div className="text-xs text-lg-text-dim mb-2 font-mono truncate" title={path}>
        {path}
      </div>
      <div className="flex items-center gap-2 text-xs text-lg-text-dim bg-lg-bg rounded px-2 py-3">
        <span>📁</span>
        <span>File tree disponibile dalla Milestone 3</span>
      </div>
    </div>
  )
}

/**
 * Pannello di benvenuto quando non c'è un workspace aperto.
 */
function WelcomePanel({ onOpen }: { onOpen: () => void }): JSX.Element {
  return (
    <div className="flex flex-col items-center justify-center h-full px-4 text-center animate-fade-in">
      <div className="text-4xl mb-4">🪐</div>
      <h3 className="text-sm font-semibold text-lg-text mb-2">
        Benvenuto in LocalGravity
      </h3>
      <p className="text-xs text-lg-text-dim mb-4 leading-relaxed">
        IDE agentico 100% locale.<br />
        Apri una cartella per iniziare.
      </p>
      <button
        onClick={onOpen}
        className="px-4 py-2 bg-lg-accent hover:bg-lg-accent-hover text-white text-xs font-medium rounded-lg transition-colors"
      >
        Apri cartella workspace
      </button>
    </div>
  )
}
