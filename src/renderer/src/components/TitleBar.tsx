import { useAppStore, AppMode } from '../store'

/**
 * Barra titolo personalizzata per macOS (hiddenInset).
 * Include: spazio per traffic light, switcher modalità, stato engine.
 */
export function TitleBar(): JSX.Element {
  const { mode, setMode, engineRunning } = useAppStore()

  const modes: { key: AppMode; label: string; icon: string }[] = [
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

      {/* Stato engine (destra) */}
      <div className="titlebar-no-drag flex items-center gap-2 w-20 justify-end">
        <div
          className={`w-2 h-2 rounded-full ${
            engineRunning ? 'bg-lg-success' : 'bg-lg-text-dim'
          }`}
          title={engineRunning ? 'Engine in esecuzione' : 'Engine non attivo'}
        />
      </div>
    </div>
  )
}
