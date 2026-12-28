import { useState, useEffect, useCallback } from 'react'

interface ModelSource {
  type: string
  name: string
  path?: string
  url?: string
  size?: number
  downloaded?: boolean
}

interface DownloadProgress {
  modelId: string
  progress: number
  downloadedBytes: number
  totalBytes: number
  status: string
  error?: string
}

interface BackendInfo {
  type: string
  available: boolean
  name: string
}

interface ModelsModalProps {
  isOpen: boolean
  onClose: () => void
}

export function ModelsModal({ isOpen, onClose }: ModelsModalProps): JSX.Element {
  const [activeTab, setActiveTab] = useState<'popular' | 'downloaded' | 'local' | 'url'>('popular')
  const [popularModels, setPopularModels] = useState<ModelSource[]>([])
  const [downloadedModels, setDownloadedModels] = useState<ModelSource[]>([])
  const [backends, setBackends] = useState<BackendInfo[]>([])
  const [downloading, setDownloading] = useState<string | null>(null)
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgress | null>(null)
  const [selectedBackend, setSelectedBackend] = useState<string>('ollama')
  const [customUrl, setCustomUrl] = useState('')
  const [customName, setCustomName] = useState('')

  useEffect(() => {
    if (isOpen) {
      loadPopularModels()
      loadDownloadedModels()
      detectBackends()
    }
  }, [isOpen])

  useEffect(() => {
    const unsub = window.localgravity.onDownloadProgress((progress) => {
      setDownloadProgress(progress)
      if (progress.status === 'complete' || progress.status === 'error') {
        setDownloading(null)
        loadDownloadedModels()
      }
    })
    return unsub
  }, [])

  const loadPopularModels = async () => {
    const models = await window.localgravity.getPopularModels()
    setPopularModels(models)
  }

  const loadDownloadedModels = async () => {
    const models = await window.localgravity.listDownloadedModels()
    setDownloadedModels(models)
  }

  const detectBackends = async () => {
    const detected = await window.localgravity.detectBackends()
    setBackends(detected)
    const available = detected.find(b => b.available)
    if (available) {
      setSelectedBackend(available.type)
    }
  }

  const handleDownload = useCallback(async (model: ModelSource) => {
    if (!model.url) return
    
    setDownloading(model.name)
    setDownloadProgress({
      modelId: model.name,
      progress: 0,
      downloadedBytes: 0,
      totalBytes: model.size || 0,
      status: 'downloading'
    })

    const result = await window.localgravity.downloadModel(model.url, model.name)
    if (!result.success) {
      console.error('Download failed:', result.error)
    }
  }, [])

  const handleCancelDownload = useCallback(async () => {
    await window.localgravity.cancelDownload()
    setDownloading(null)
    setDownloadProgress(null)
  }, [])

  const handleDeleteModel = useCallback(async (name: string) => {
    if (confirm(`Eliminare il modello "${name}"?`)) {
      await window.localgravity.deleteModel(name)
      loadDownloadedModels()
    }
  }, [])

  const handleSelectLocal = useCallback(async () => {
    const result = await window.localgravity.selectLocalModel()
    if (!result.canceled && result.path) {
      loadDownloadedModels()
    }
  }, [])

  const formatSize = (bytes?: number): string => {
    if (!bytes) return 'N/A'
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
  }

  if (!isOpen) return <></>

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-lg-surface border border-lg-border rounded-xl w-full max-w-3xl max-h-[80vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-lg-border">
          <h2 className="text-lg font-semibold text-lg-text">Gestione Modelli</h2>
          <button onClick={onClose} className="text-lg-text-dim hover:text-lg-text text-xl">×</button>
        </div>

        {/* Backend Selection */}
        <div className="px-4 py-3 border-b border-lg-border bg-lg-bg">
          <label className="text-xs text-lg-text-dim mb-2 block">Backend Attivo</label>
          <div className="flex gap-2">
            {backends.map((backend) => (
              <button
                key={backend.type}
                onClick={() => setSelectedBackend(backend.type)}
                disabled={!backend.available}
                className={`px-3 py-1.5 rounded-lg text-sm ${
                  selectedBackend === backend.type
                    ? 'bg-lg-accent text-white'
                    : backend.available
                    ? 'bg-lg-surface2 text-lg-text hover:bg-lg-accent/20'
                    : 'bg-lg-surface2/50 text-lg-text-dim cursor-not-allowed'
                }`}
              >
                {backend.name}
                {!backend.available && ' (non disponibile)'}
              </button>
            ))}
          </div>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-lg-border">
          <button
            onClick={() => setActiveTab('popular')}
            className={`px-4 py-2 text-sm ${activeTab === 'popular' ? 'text-lg-accent border-b-2 border-lg-accent' : 'text-lg-text-dim'}`}
          >
            Modelli Popolari
          </button>
          <button
            onClick={() => setActiveTab('url')}
            className={`px-4 py-2 text-sm ${activeTab === 'url' ? 'text-lg-accent border-b-2 border-lg-accent' : 'text-lg-text-dim'}`}
          >
            Da URL
          </button>
          <button
            onClick={() => setActiveTab('downloaded')}
            className={`px-4 py-2 text-sm ${activeTab === 'downloaded' ? 'text-lg-accent border-b-2 border-lg-accent' : 'text-lg-text-dim'}`}
          >
            Scaricati ({downloadedModels.length})
          </button>
          <button
            onClick={() => setActiveTab('local')}
            className={`px-4 py-2 text-sm ${activeTab === 'local' ? 'text-lg-accent border-b-2 border-lg-accent' : 'text-lg-text-dim'}`}
          >
            File Locale
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4">
          {/* Download Progress */}
          {downloading && downloadProgress && (
            <div className="mb-4 p-3 bg-lg-accent/10 rounded-lg border border-lg-accent/30">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-lg-text">Download: {downloading}</span>
                <button onClick={handleCancelDownload} className="text-xs text-lg-error hover:underline">
                  Annulla
                </button>
              </div>
              <div className="w-full bg-lg-bg rounded-full h-2">
                <div
                  className="bg-lg-accent h-2 rounded-full transition-all"
                  style={{ width: `${downloadProgress.progress}%` }}
                />
              </div>
              <div className="text-xs text-lg-text-dim mt-1">
                {formatSize(downloadProgress.downloadedBytes)} / {formatSize(downloadProgress.totalBytes)} ({downloadProgress.progress.toFixed(1)}%)
              </div>
            </div>
          )}

          {/* Popular Models */}
          {activeTab === 'popular' && (
            <div className="space-y-2">
              {popularModels.map((model) => (
                <div key={model.name} className="flex items-center justify-between p-3 bg-lg-bg rounded-lg border border-lg-border">
                  <div>
                    <div className="text-sm text-lg-text font-medium">{model.name}</div>
                    <div className="text-xs text-lg-text-dim">{formatSize(model.size)}</div>
                  </div>
                  <button
                    onClick={() => handleDownload(model)}
                    disabled={!!downloading}
                    className="px-3 py-1.5 bg-lg-accent hover:bg-lg-accent-hover text-white text-xs rounded-lg disabled:opacity-50"
                  >
                    {downloading === model.name ? 'Download...' : 'Scarica'}
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Custom URL */}
          {activeTab === 'url' && (
            <div className="space-y-4">
              <div>
                <label className="text-xs text-lg-text-dim mb-1 block">URL HuggingFace (GGUF)</label>
                <input
                  type="text"
                  value={customUrl}
                  onChange={(e) => setCustomUrl(e.target.value)}
                  placeholder="https://huggingface.co/utente/modello-gguf/resolve/main/modello.gguf"
                  className="w-full px-3 py-2 bg-lg-bg border border-lg-border rounded-lg text-sm text-lg-text placeholder-lg-text-dim focus:outline-none focus:border-lg-accent"
                />
                <p className="text-xs text-lg-text-dim mt-1">
                  Inserisci il link diretto al file .gguf da HuggingFace
                </p>
              </div>
              <div>
                <label className="text-xs text-lg-text-dim mb-1 block">Nome Modello</label>
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="mio-modello"
                  className="w-full px-3 py-2 bg-lg-bg border border-lg-border rounded-lg text-sm text-lg-text placeholder-lg-text-dim focus:outline-none focus:border-lg-accent"
                />
              </div>
              <button
                onClick={() => {
                  if (customUrl && customName) {
                    handleDownload({ name: customName, url: customUrl, type: 'huggingface' })
                    setCustomUrl('')
                    setCustomName('')
                  }
                }}
                disabled={!customUrl || !customName || !!downloading}
                className="w-full px-4 py-2 bg-lg-accent hover:bg-lg-accent-hover text-white text-sm rounded-lg disabled:opacity-50"
              >
                {downloading ? 'Download in corso...' : 'Scarica Modello'}
              </button>
              
              <div className="pt-4 border-t border-lg-border">
                <p className="text-xs text-lg-text-dim mb-2">Esempi di URL validi:</p>
                <div className="space-y-1 text-xs text-lg-text-dim font-mono bg-lg-bg p-2 rounded">
                  <div>https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf</div>
                  <div>https://huggingface.co/maziyarpanahi/Llama-3-8B-Instruct-GGUF/resolve/main/Llama-3-8B-Instruct.Q4_K_M.gguf</div>
                </div>
              </div>
            </div>
          )}

          {/* Downloaded Models */}
          {activeTab === 'downloaded' && (
            <div className="space-y-2">
              {downloadedModels.length === 0 ? (
                <div className="text-center py-8 text-lg-text-dim text-sm">
                  Nessun modello scaricato
                </div>
              ) : (
                downloadedModels.map((model) => (
                  <div key={model.name} className="flex items-center justify-between p-3 bg-lg-bg rounded-lg border border-lg-border">
                    <div>
                      <div className="text-sm text-lg-text font-medium">{model.name}</div>
                      <div className="text-xs text-lg-text-dim">{formatSize(model.size)} • {model.path}</div>
                    </div>
                    <button
                      onClick={() => handleDeleteModel(model.name)}
                      className="px-3 py-1.5 bg-lg-error/20 hover:bg-lg-error/30 text-lg-error text-xs rounded-lg"
                    >
                      Elimina
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Local File */}
          {activeTab === 'local' && (
            <div className="text-center py-8">
              <div className="text-4xl mb-4">📁</div>
              <p className="text-sm text-lg-text-dim mb-4">
                Seleziona un file GGUF dal tuo computer
              </p>
              <button
                onClick={handleSelectLocal}
                className="px-4 py-2 bg-lg-accent hover:bg-lg-accent-hover text-white text-sm rounded-lg"
              >
                Scegli File GGUF
              </button>
              <p className="text-xs text-lg-text-dim mt-4">
                I file selezionati verranno copiati nella cartella modelli
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-lg-border bg-lg-bg">
          <div className="text-xs text-lg-text-dim">
            💡 I modelli vengono salvati in: <code className="text-lg-accent">~/.localgravity/models/</code>
          </div>
        </div>
      </div>
    </div>
  )
}
