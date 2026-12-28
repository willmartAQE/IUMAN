import { useAppStore, EngineStatus } from '../store'

interface TitleBarProps {
  onOpenModels?: () => void
}

/**
 * Barra titolo personalizzata per macOS (hiddenInset).
 * Include: spazio per traffic light, switcher modalità, stato engine.
 */
export function TitleBar({ onOpenModels }: TitleBarProps): JSX.Element {
  const { mode, setMode, engineStatus, setSettingsModalOpen } = useAppStore()

  const modes: { key: typeof mode; label: string; icon: string }[] = [
    { key: 'coding', label: 'Coding', icon: '⌨️' },
    { key: 'browser', label: 'Browser', icon: '🌐' },
    { key: 'writing', label: 'Scrittura', icon: '✍️' }
  ]

  return (
    <div className="titlebar-drag flex items-center h-11 bg-lg-surface border-b border-lg-border px-4 select-none flex-shrink-0">
      {/* Spazio per traffic light macOS (sinistra) */}
      <div className="w-20 flex-shrink-0" />

      {/* Switcher modalità (centro) */}
      <div className="titlebar-no-drag flex items-center gap-1 bg-lg-bg rounded-lg p-1 mx-auto">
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
            title={`Modalità ${m.label}`}
          >
            <span className="text-sm">{m.icon}</span>
            <span>{m.label}</span>
          </button>
        ))}
      </div>

      {/* Stato engine + Settings (destra) */}
      <div className="titlebar-no-drag flex items-center gap-3 w-20 justify-end">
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
            <span className="text-[10px] text-lg-text-dim max-w-[60px] truncate">
              {engineStatus.modelName}
            </span>
          )}
        </div>

        {/* Pulsante Modelli */}
        {onOpenModels && (
          <button
            onClick={onOpenModels}
            className="text-lg-text-dim hover:text-lg-text transition-colors"
            title="Gestione Modelli"
          >
            📦
          </button>
        )}

        {/* Pulsante Settings */}
        <button
          onClick={() => setSettingsModalOpen(true)}
          className="text-lg-text-dim hover:text-lg-text transition-colors"
          title="Impostazioni"
        >
          ⚙️
        </button>
      </div>
    </div>
  )
}

function getStatusTooltip(status: EngineStatus): string {
  if (status.error) {
    return `Errore: ${status.error}`
  }
  if (status.running && status.modelLoaded) {
    return `Engine attivo: ${status.modelName}`
  }
  if (status.running) {
    return 'Engine connesso, modello non caricato'
  }
  return 'Engine non attivo'
}
