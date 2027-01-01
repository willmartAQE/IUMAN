import { useAppStore, EngineStatus } from '../store'

const appLogoUrl = new URL('../../../../build/icon.png', import.meta.url).href

/**
 * Barra titolo personalizzata per macOS (hiddenInset).
 * Include: spazio per traffic light, switcher modalità, stato engine.
 */
export function TitleBar(): JSX.Element {
  const { mode, setMode, engineStatus, tokensPerSecond, generationStatus, setSettingsModalOpen } = useAppStore()

  const modes: { key: typeof mode; label: string; icon: string }[] = [
    { key: 'coding', label: 'Coding', icon: '⌨️' },
    { key: 'browser', label: 'Browser', icon: '🌐' },
    { key: 'writing', label: 'Writing', icon: '✍️' }
  ]

  return (
    <div className="titlebar-drag flex items-center h-11 bg-lg-surface border-b border-lg-border px-4 select-none flex-shrink-0">
      {/* Brand area, leaving room for the macOS traffic lights. */}
      <div className="flex-1 min-w-0 pl-16 flex items-center gap-2">
        <img
          src={appLogoUrl}
          alt="IUMAN"
          draggable={false}
          className="w-7 h-7 rounded-md object-cover shadow-sm"
        />
        <span className="text-xs font-semibold tracking-[0.18em] text-lg-text">IUMAN</span>
      </div>

      {/* Switcher modalità (centro) */}
      <div className="titlebar-no-drag flex items-center gap-1 bg-lg-bg rounded-lg p-1 flex-shrink-0">
        {modes.map((m) => (
          <button
            key={m.key}
            onClick={() => setMode(m.key)}
            className={`
              flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium
              transition-all duration-150
              ${
                mode === m.key
                  ? 'bg-lg-accent text-white shadow-sm'
                  : 'text-lg-text-dim hover:text-lg-text hover:bg-lg-surface2'
              }
            `}
            title={`${m.label} mode`}
          >
            <span className="text-sm">{m.icon}</span>
            <span>{m.label}</span>
          </button>
        ))}
      </div>

      {/* Stato engine + Settings (destra) */}
      <div className="titlebar-no-drag flex items-center gap-3 flex-1 min-w-0 justify-end">
        {/* Indicatore stato engine */}
        <div className="flex items-center gap-1.5" title={getStatusTooltip(engineStatus)}>
          <div
            className={`w-2 h-2 rounded-full ${
              engineStatus.running && engineStatus.modelLoaded
                ? 'bg-lg-success'
                : engineStatus.running
                ? 'bg-lg-warning'
                : 'bg-lg-text-dim'
            }`}
          />
          {engineStatus.modelName && (
            <span className="text-[11px] text-lg-text whitespace-nowrap" title={engineStatus.modelName}>
              {engineStatus.modelName}
            </span>
          )}
          <span className="text-[10px] font-mono text-lg-accent whitespace-nowrap" title="Latest generation speed">
            {tokensPerSecond !== null ? `${tokensPerSecond.toFixed(1)} tok/s` : '— tok/s'}
          </span>
          {generationStatus && (
            <span
              className={`text-[10px] whitespace-nowrap ${generationStatus.phase === 'error' ? 'text-lg-error' : generationStatus.phase === 'completed' ? 'text-lg-success' : 'text-lg-warning'}`}
              title={generationStatus.message}
            >
              {generationStatus.phase !== 'completed' && generationStatus.phase !== 'error' && '● '}
              {generationStatus.message} · {Math.floor(generationStatus.elapsedSeconds / 60)}:{String(generationStatus.elapsedSeconds % 60).padStart(2, '0')}
            </span>
          )}
        </div>

        {/* Pulsante Settings */}
        <button
          onClick={() => setSettingsModalOpen(true)}
          className="text-lg-text-dim hover:text-lg-text transition-colors"
          title="Settings"
        >
          ⚙️
        </button>
      </div>
    </div>
  )
}

function getStatusTooltip(status: EngineStatus): string {
  if (status.error) {
    return `Error: ${status.error}`
  }
  if (status.running && status.modelLoaded) {
    return `Active engine: ${status.modelName}`
  }
  if (status.running) {
    return 'Engine connected, model not loaded'
  }
  return 'Engine offline'
}
