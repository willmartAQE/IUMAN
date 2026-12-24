import { useAppStore } from '../../store'

/**
 * Pannello destro: terminale + preview browser.
 * M0: UI funzionante con tab switching, placeholder per contenuto.
 */
export function PanelRight(): JSX.Element {
  const { rightPanelTab, setRightPanelTab } = useAppStore()

  return (
    <div className="flex flex-col h-full bg-lg-surface">
      {/* Tab header */}
      <div className="flex items-center border-b border-lg-border flex-shrink-0">
        <button
          onClick={() => setRightPanelTab('terminal')}
          className={`px-4 py-2 text-xs font-medium transition-colors ${
            rightPanelTab === 'terminal'
              ? 'text-lg-text border-b-2 border-lg-accent'
              : 'text-lg-text-dim hover:text-lg-text'
          }`}
        >
          ⌨️ Terminale
        </button>
        <button
          onClick={() => setRightPanelTab('browser')}
          className={`px-4 py-2 text-xs font-medium transition-colors ${
            rightPanelTab === 'browser'
              ? 'text-lg-text border-b-2 border-lg-accent'
              : 'text-lg-text-dim hover:text-lg-text'
          }`}
        >
          🌐 Browser
        </button>
      </div>

      {/* Contenuto tab */}
      <div className="flex-1 overflow-hidden">
        {rightPanelTab === 'terminal' ? <TerminalPanel /> : <BrowserPanel />}
      </div>
    </div>
  )
}

/**
 * Placeholder terminale. In M3 verrà integrato xterm.js + node-pty.
 */
function TerminalPanel(): JSX.Element {
  return (
    <div className="flex flex-col h-full">
      {/* Toolbar terminale */}
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-lg-border flex-shrink-0">
        <span className="text-[10px] text-lg-text-dim font-mono">bash</span>
        <div className="flex items-center gap-2">
          <button
            className="text-[10px] text-lg-text-dim hover:text-lg-text transition-colors"
            title="Nuovo terminale"
          >
            +
          </button>
          <button
            className="text-[10px] text-lg-text-dim hover:text-lg-text transition-colors"
            title="Cancella"
          >
            🗑️
          </button>
        </div>
      </div>

      {/* Area terminale */}
      <div className="flex-1 bg-[#0d0d0f] p-3 font-mono text-xs text-green-400 overflow-auto">
        <div className="text-lg-text-dim mb-1">
          LocalGravity Terminal — Milestone 0
        </div>
        <div className="text-lg-text-dim mb-2">
          Il terminale interattivo (xterm.js + node-pty) sarà disponibile dalla Milestone 3.
        </div>
        <div className="flex items-center gap-1">
          <span className="text-lg-success">$</span>
          <span className="text-lg-text-dim animate-pulse">_</span>
        </div>
      </div>
    </div>
  )
}

/**
 * Placeholder browser preview. In M4 verrà integrato Playwright.
 */
function BrowserPanel(): JSX.Element {
  return (
    <div className="flex flex-col h-full">
      {/* Barra indirizzi */}
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-lg-border flex-shrink-0">
        <div className="flex items-center gap-1">
          <button className="text-[10px] text-lg-text-dim hover:text-lg-text" title="Indietro">
            ◀
          </button>
          <button className="text-[10px] text-lg-text-dim hover:text-lg-text" title="Avanti">
            ▶
          </button>
          <button className="text-[10px] text-lg-text-dim hover:text-lg-text" title="Ricarica">
            ⟳
          </button>
        </div>
        <div className="flex-1 bg-lg-bg rounded px-2 py-1 text-[10px] text-lg-text-dim font-mono">
          about:blank
        </div>
      </div>

      {/* Area browser */}
      <div className="flex-1 bg-white flex items-center justify-center">
        <div className="text-center px-4">
          <div className="text-3xl mb-3">🌐</div>
          <p className="text-xs text-gray-500 mb-1">Browser Preview</p>
          <p className="text-[10px] text-gray-400 leading-relaxed">
            Il browser integrato (Playwright) sarà disponibile dalla Milestone 4.<br />
            L'agente potrà navigare il web e fare screenshot.
          </p>
        </div>
      </div>
    </div>
  )
}
