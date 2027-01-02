import { useEffect, useState } from 'react'
import { useAppStore } from '../store'

type UpdateStatus = Awaited<ReturnType<typeof window.iuman.getUpdateStatus>>

const appLogoUrl = new URL('../../../../build/icon.png', import.meta.url).href

/**
 * Barra titolo personalizzata per macOS (hiddenInset).
 * Include: spazio per traffic light, switcher modalità, stato engine.
 */
export function TitleBar(): JSX.Element {
  const {
    mode,
    setMode,
    workspacePath,
    openFiles,
    refreshFileTree,
    updateFileContent,
    markFileDirty,
    closeFile,
    showToast,
    setSettingsModalOpen
  } = useAppStore()
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null)
  const [appVersion, setAppVersion] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const unsubscribe = window.iuman.onUpdateStatus(status => {
      if (active) setUpdateStatus(status)
    })
    void window.iuman.getUpdateStatus().then(status => {
      if (active) setUpdateStatus(status)
    })
    void window.iuman.getAppInfo().then(info => {
      if (active) setAppVersion(info.version)
    })
    void window.iuman.checkForUpdates().then(status => {
      if (active) setUpdateStatus(status)
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const handleUpgrade = async (): Promise<void> => {
    if (!updateStatus?.latestVersion || ['downloading', 'installing'].includes(updateStatus.phase)) return
    showToast(`Downloading IUMAN ${updateStatus.latestVersion}. The app will restart automatically.`, 'success')
    const result = await window.iuman.installUpdate()
    if (!result.success) showToast(result.error || 'Unable to install the update.', 'error')
  }

  const modes: { key: typeof mode; label: string; icon: string }[] = [
    { key: 'coding', label: 'Coding', icon: '⌨️' },
    { key: 'browser', label: 'Browser', icon: '🌐' },
    { key: 'writing', label: 'Writing', icon: '✍️' },
    { key: 'specs', label: 'Specs', icon: '📋' }
  ]

  const handleUndo = async (): Promise<void> => {
    if (!workspacePath) {
      showToast('Open a workspace before using Undo.', 'warning')
      return
    }
    try {
      const latest = await window.iuman.getLatestCheckpoint()
      if (!latest.checkpoint) {
        showToast('No checkpoint is available for this workspace.', 'warning')
        return
      }
      const confirmed = window.confirm(
        `Undo the last IUMAN change?\n\n${latest.checkpoint.label}\n${latest.checkpoint.fileCount} file${latest.checkpoint.fileCount === 1 ? '' : 's'}`
      )
      if (!confirmed) return

      const result = await window.iuman.undoLastCheckpoint()
      if (!result.success) {
        showToast(result.error || 'Unable to restore checkpoint.', 'error')
        return
      }

      for (const path of result.files) {
        const restored = await window.iuman.readFile(path)
        if (restored.success && restored.data) {
          if (openFiles.some(file => file.path === path)) {
            updateFileContent(path, restored.data.content)
            markFileDirty(path, false)
          }
        } else if (openFiles.some(file => file.path === path)) {
          closeFile(path)
        }
      }
      refreshFileTree()
      showToast(`Restored ${result.files.length} file${result.files.length === 1 ? '' : 's'} from checkpoint.`, 'success')
    } catch (error) {
      showToast((error as Error).message || 'Unable to restore checkpoint.', 'error')
    }
  }

  const showUpgrade = Boolean(
    updateStatus?.latestVersion
    && ['available', 'downloading', 'installing', 'error'].includes(updateStatus.phase)
  )
  const upgradeLabel = updateStatus?.phase === 'downloading'
    ? `Updating ${updateStatus.progress ?? 0}%`
    : updateStatus?.phase === 'installing'
      ? 'Restarting…'
      : updateStatus?.phase === 'error'
        ? 'Retry upgrade'
        : `Upgrade to ${updateStatus?.latestVersion}`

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
        {appVersion && <span className="text-[10px] font-mono text-lg-text-dim">v{appVersion}</span>}
        {showUpgrade && (
          <button
            onClick={() => void handleUpgrade()}
            disabled={updateStatus?.phase === 'downloading' || updateStatus?.phase === 'installing'}
            className="titlebar-no-drag ml-2 px-2.5 py-1 rounded-md bg-lg-accent text-white text-[10px] font-semibold hover:bg-lg-accent-hover disabled:opacity-70 disabled:cursor-wait transition-colors whitespace-nowrap"
            title={updateStatus?.message || 'Install the latest IUMAN version'}
          >
            ↑ {upgradeLabel}
          </button>
        )}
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

      {/* Compact global actions. Runtime model details live in the right-panel footer. */}
      <div className="titlebar-no-drag flex items-center gap-3 flex-1 min-w-0 justify-end">
        <button
          onClick={() => void handleUndo()}
          disabled={!workspacePath}
          className="flex items-center gap-1 text-[11px] text-lg-text-dim hover:text-lg-text transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          title="Undo last IUMAN change"
        >
          <span className="text-sm">↶</span>
          <span>Undo</span>
        </button>

        {/* Settings */}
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
