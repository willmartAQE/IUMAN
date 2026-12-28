import { useState } from 'react'
import { useAppStore } from '../../store'

/**
 * Modal per le impostazioni dell'engine - versione minima.
 */
export function SettingsModal(): JSX.Element | null {
  const { settingsModalOpen, setSettingsModalOpen } = useAppStore()
  const [port, setPort] = useState('11434')
  const [modelName, setModelName] = useState('')

  if (!settingsModalOpen) return null

  const handleClose = (): void => {
    setSettingsModalOpen(false)
  }

  const handleSave = (): void => {
    const portNum = parseInt(port) || 11434
    
    window.localgravity.saveSettings({
      baseUrl: 'http://127.0.0.1',
      port: portNum,
      modelName: modelName || 'default',
      contextLength: 16384,
      maxTokens: 4096
    }).then(() => {
      handleClose()
    }).catch((err) => {
      console.error('Save error:', err)
    })
  }

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
      onClick={(e) => e.target === e.currentTarget && handleClose()}
    >
      <div className="bg-lg-surface border border-lg-border rounded-xl w-96 p-5">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-lg font-semibold text-lg-text">Impostazioni</h2>
          <button onClick={handleClose} className="text-lg-text-dim hover:text-lg-text">✕</button>
        </div>
        
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-lg-text-dim mb-1">Porta</label>
            <input
              type="text"
              value={port}
              onChange={(e) => setPort(e.target.value)}
              className="w-full bg-lg-bg border border-lg-border rounded-lg px-3 py-2 text-sm text-lg-text"
            />
          </div>
          
          <div>
            <label className="block text-xs text-lg-text-dim mb-1">Nome Modello</label>
            <input
              type="text"
              value={modelName}
              onChange={(e) => setModelName(e.target.value)}
              className="w-full bg-lg-bg border border-lg-border rounded-lg px-3 py-2 text-sm text-lg-text"
              placeholder="llama3.2"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 mt-4">
          <button
            type="button"
            onClick={handleClose}
            className="px-3 py-1.5 text-xs text-lg-text-dim hover:text-lg-text"
          >
            Annulla
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-3 py-1.5 bg-lg-accent hover:bg-lg-accent-hover text-white text-xs rounded-lg"
          >
            Salva
          </button>
        </div>
      </div>
    </div>
  )
}
