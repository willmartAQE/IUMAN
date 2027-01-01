import { useState, useEffect } from 'react'
import { useAppStore } from '../../store'

interface ModelInfo {
  name: string
  size?: number
  modified_at?: string
  backend?: 'ollama' | 'llamacpp'
  port?: number
}

interface Qwen4Status {
  installed: boolean
  modelReady: boolean
  downloadedBytes: number
  totalBytes: number
  serverRunning: boolean
  modelPath: string
}

interface RoutingStat {
  model: string
  task: string
  samples: number
  successes: number
  failures: number
  averageTokensPerSecond: number
  averageDurationSeconds: number
}

/**
 * Modal per le impostazioni dell'engine.
 */
export function SettingsModal(): JSX.Element | null {
  const { settingsModalOpen, setSettingsModalOpen, engineStatus } = useAppStore()
  const [port, setPort] = useState('11434')
  const [modelName, setModelName] = useState('')
  const [contextLength, setContextLength] = useState('16384')
  const [maxTokens, setMaxTokens] = useState('4096')
  const [temperature, setTemperature] = useState('0.7')
  const [topP, setTopP] = useState('0.9')
  const [systemPrompt, setSystemPrompt] = useState('')
  const [routingMode, setRoutingMode] = useState<'auto' | 'speed' | 'quality' | 'fixed'>('auto')
  const [availableModels, setAvailableModels] = useState<ModelInfo[]>([])
  const [loadingModels, setLoadingModels] = useState(false)
  const [qwen4Status, setQwen4Status] = useState<Qwen4Status | null>(null)
  const [qwen4Busy, setQwen4Busy] = useState(false)
  const [qwen4Error, setQwen4Error] = useState<string | null>(null)
  const [routingStats, setRoutingStats] = useState<RoutingStat[]>([])
  const [activeTab, setActiveTab] = useState<'general' | 'model' | 'advanced'>('general')

  // Carica settings esistenti
  useEffect(() => {
    if (settingsModalOpen) {
      window.iuman.getSettings().then((settings) => {
        setPort(settings.port.toString())
        setModelName(settings.modelName || '')
        setContextLength(settings.contextLength?.toString() || '16384')
        setMaxTokens(settings.maxTokens?.toString() || '4096')
        setTemperature(settings.temperature?.toString() || '0.7')
        setTopP(settings.topP?.toString() || '0.9')
        setSystemPrompt(settings.systemPrompt || '')
        setRoutingMode(settings.routingMode || 'auto')
      })
      // Carica modelli e statistiche router
      loadModels()
      window.iuman.getRoutingStats().then(result => setRoutingStats(result.entries))
    }
  }, [settingsModalOpen])

  // Carica modelli disponibili da Ollama tramite IPC
  const loadModels = async (): Promise<void> => {
    setLoadingModels(true)
    console.log('[Settings] Loading models via IPC...')
    try {
      const result = await window.iuman.listModels()
      console.log('[Settings] IPC result:', result)
      if (result.success && result.models) {
        console.log('[Settings] Models found:', result.models.length)
        setAvailableModels(result.models)
      } else {
        console.error('[Settings] Failed to load models:', result.error)
        setAvailableModels([])
      }
    } catch (error) {
      console.error('[Settings] Error loading models:', error)
      setAvailableModels([])
    }
    setLoadingModels(false)
  }

  // Refresh periodicamente download e stato server Qwen4 mentre il modal è aperto.
  useEffect(() => {
    if (!settingsModalOpen) return
    void loadQwen4Status()
    const interval = setInterval(() => void loadQwen4Status(), 3000)
    return () => clearInterval(interval)
  }, [settingsModalOpen])

  const loadQwen4Status = async (): Promise<void> => {
    try {
      setQwen4Status(await window.iuman.getQwen4Status())
    } catch (error) {
      console.error('[Settings] Qwen4 status error:', error)
    }
  }

  const handleQwen4Toggle = async (): Promise<void> => {
    if (!qwen4Status || qwen4Busy) return
    setQwen4Busy(true)
    setQwen4Error(null)
    try {
      const result: { success: boolean; error?: string } = qwen4Status.serverRunning
        ? await window.iuman.stopQwen4()
        : await window.iuman.startQwen4()
      if (!result.success) setQwen4Error(result.error || 'Qwen4 operation failed')
      await loadQwen4Status()
      if (result.success && !qwen4Status.serverRunning) {
        setPort('8080')
        setModelName('qwen4-35b-a3b')
        setContextLength('8192')
      }
    } catch (error) {
      setQwen4Error(error instanceof Error ? error.message : 'Qwen4 error')
    } finally {
      setQwen4Busy(false)
    }
  }

  if (!settingsModalOpen) return null

  const handleClose = (): void => {
    setSettingsModalOpen(false)
  }

  const handleSave = async (): Promise<void> => {
    const portNum = parseInt(port) || 11434
    const contextNum = parseInt(contextLength) || 16384
    const maxTokensNum = parseInt(maxTokens) || 4096
    const tempNum = parseFloat(temperature) || 0.7
    const topPNum = parseFloat(topP) || 0.9
    
    await window.iuman.saveSettings({
      baseUrl: 'http://127.0.0.1',
      port: portNum,
      modelName: modelName || 'default',
      contextLength: contextNum,
      maxTokens: maxTokensNum,
      temperature: tempNum,
      topP: topPNum,
      systemPrompt: systemPrompt.trim(),
      routingMode
    })
    
    handleClose()
  }

  const formatSize = (bytes?: number): string => {
    if (!bytes) return ''
    const gb = bytes / (1024 * 1024 * 1024)
    return `${gb.toFixed(1)} GB`
  }

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
      onClick={(e) => e.target === e.currentTarget && handleClose()}
    >
      <div className="bg-lg-surface border border-lg-border rounded-xl w-[500px] max-h-[80vh] flex flex-col">
        <div className="flex justify-between items-center p-4 border-b border-lg-border">
          <h2 className="text-lg font-semibold text-lg-text">Settings</h2>
          <button onClick={handleClose} className="text-lg-text-dim hover:text-lg-text">✕</button>
        </div>
        
        {/* Tabs */}
        <div className="flex border-b border-lg-border">
          <button
            onClick={() => setActiveTab('general')}
            className={`px-4 py-2 text-xs font-medium ${
              activeTab === 'general' 
                ? 'text-lg-accent border-b-2 border-lg-accent' 
                : 'text-lg-text-dim hover:text-lg-text'
            }`}
          >
            General
          </button>
          <button
            onClick={() => setActiveTab('model')}
            className={`px-4 py-2 text-xs font-medium ${
              activeTab === 'model' 
                ? 'text-lg-accent border-b-2 border-lg-accent' 
                : 'text-lg-text-dim hover:text-lg-text'
            }`}
          >
            Model
          </button>
          <button
            onClick={() => setActiveTab('advanced')}
            className={`px-4 py-2 text-xs font-medium ${
              activeTab === 'advanced' 
                ? 'text-lg-accent border-b-2 border-lg-accent' 
                : 'text-lg-text-dim hover:text-lg-text'
            }`}
          >
            Advanced
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {/* Tab General */}
          {activeTab === 'general' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs text-lg-text-dim mb-1">Automatic model routing</label>
                <select
                  value={routingMode}
                  onChange={(event) => setRoutingMode(event.target.value as typeof routingMode)}
                  className="w-full bg-lg-bg border border-lg-border rounded-lg px-3 py-2 text-sm text-lg-text"
                >
                  <option value="auto">Auto — best model for each task</option>
                  <option value="speed">Fast — prefer 3B models</option>
                  <option value="quality">Quality — use Qwen4 for complex tasks</option>
                  <option value="fixed">Fixed — always use the selected model</option>
                </select>
                <p className="text-[10px] text-lg-text-dim mt-1">
                  Auto keeps one model in memory and switches between Coding, Writing, tools, and review.
                </p>
              </div>

              <div>
                <label className="block text-xs text-lg-text-dim mb-1">Local server port</label>
                <input
                  type="text"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  className="w-full bg-lg-bg border border-lg-border rounded-lg px-3 py-2 text-sm text-lg-text"
                  placeholder="11434"
                />
              </div>
              
              <div>
                <label className="block text-xs text-lg-text-dim mb-1">Context Length</label>
                <select
                  value={contextLength}
                  onChange={(e) => setContextLength(e.target.value)}
                  className="w-full bg-lg-bg border border-lg-border rounded-lg px-3 py-2 text-sm text-lg-text"
                >
                  <option value="4096">4K token</option>
                  <option value="8192">8K token</option>
                  <option value="16384">16K token</option>
                  <option value="32768">32K token</option>
                  <option value="65536">64K token</option>
                </select>
              </div>
              
              <div>
                <label className="block text-xs text-lg-text-dim mb-1">Max Token Output</label>
                <input
                  type="text"
                  value={maxTokens}
                  onChange={(e) => setMaxTokens(e.target.value)}
                  className="w-full bg-lg-bg border border-lg-border rounded-lg px-3 py-2 text-sm text-lg-text"
                  placeholder="4096"
                />
              </div>
            </div>
          )}

          {/* Tab Model */}
          {activeTab === 'model' && (
            <div className="space-y-4">
              {/* Qwen4 preset optimized for this M2 Pro 16 GB */}
              <div className="p-3 bg-lg-bg border border-lg-border rounded-lg">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-lg-text">Qwen4 35B-A3B · llama.cpp</div>
                    <div className="text-xs text-lg-text-dim mt-1">
                      UD-IQ2_XXS · lazy Engram on SSD · Metal 35 layer · 8K context
                    </div>
                  </div>
                  <span className={`text-[10px] px-2 py-1 rounded-full ${
                    qwen4Status?.serverRunning
                      ? 'bg-lg-success/20 text-lg-success'
                      : qwen4Status?.modelReady
                        ? 'bg-lg-accent/20 text-lg-accent'
                        : 'bg-lg-surface2 text-lg-text-dim'
                  }`}>
                    {qwen4Status?.serverRunning ? 'ACTIVE' : qwen4Status?.modelReady ? 'READY' : 'DOWNLOADING'}
                  </span>
                </div>

                {qwen4Status && !qwen4Status.modelReady && (
                  <div className="mt-3">
                    <div className="w-full h-2 bg-lg-surface2 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-lg-accent transition-all"
                        style={{ width: `${Math.min(100, (qwen4Status.downloadedBytes / qwen4Status.totalBytes) * 100)}%` }}
                      />
                    </div>
                    <div className="text-[10px] text-lg-text-dim mt-1">
                      {formatSize(qwen4Status.downloadedBytes)} / {formatSize(qwen4Status.totalBytes)}
                    </div>
                  </div>
                )}

                {qwen4Error && <p className="text-xs text-lg-error mt-2">{qwen4Error}</p>}

                <button
                  onClick={() => void handleQwen4Toggle()}
                  disabled={!qwen4Status?.modelReady || qwen4Busy}
                  className={`mt-3 w-full px-3 py-2 text-xs rounded-lg text-white disabled:opacity-40 disabled:cursor-not-allowed ${
                    qwen4Status?.serverRunning ? 'bg-lg-error hover:bg-lg-error/80' : 'bg-lg-accent hover:bg-lg-accent-hover'
                  }`}
                >
                  {qwen4Busy ? 'Please wait…' : qwen4Status?.serverRunning ? 'Stop Qwen4' : 'Start Qwen4'}
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-lg-text-dim">Available Models</label>
                  <button 
                    onClick={loadModels}
                    className="text-xs text-lg-accent hover:text-lg-accent-hover"
                  >
                    Refresh
                  </button>
                </div>
                
                {loadingModels ? (
                  <div className="text-xs text-lg-text-dim py-4 text-center">Loading...</div>
                ) : availableModels.length > 0 ? (
                  <div className="border border-lg-border rounded-lg max-h-48 overflow-y-auto">
                    {availableModels.map((model) => (
                      <div
                        key={model.name}
                        onClick={() => {
                          setModelName(model.name)
                          if (model.backend === 'llamacpp') {
                            setPort(String(model.port || 8080))
                            setContextLength('8192')
                          } else if (model.backend === 'ollama') {
                            setPort('11434')
                          }
                        }}
                        className={`flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-lg-surface2 ${
                          modelName === model.name ? 'bg-lg-accent/20' : ''
                        }`}
                      >
                        <span className="text-sm text-lg-text">
                          {model.name}
                          {model.backend && <span className="ml-2 text-[10px] text-lg-text-dim">{model.backend}</span>}
                        </span>
                        {model.size && (
                          <span className="text-xs text-lg-text-dim">{formatSize(model.size)}</span>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-lg-text-dim py-4 text-center border border-lg-border rounded-lg">
                    No models found. Make sure Ollama is running.
                  </div>
                )}
              </div>
              
              <div>
                <label className="block text-xs text-lg-text-dim mb-1">Model Name (manual)</label>
                <input
                  type="text"
                  value={modelName}
                  onChange={(e) => setModelName(e.target.value)}
                  className="w-full bg-lg-bg border border-lg-border rounded-lg px-3 py-2 text-sm text-lg-text"
                  placeholder="llama3.2:3b"
                />
              </div>
            </div>
          )}

          {/* Tab Advanced */}
          {activeTab === 'advanced' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs text-lg-text-dim mb-1">
                  Temperature: {temperature}
                </label>
                <input
                  type="range"
                  min="0"
                  max="2"
                  step="0.1"
                  value={temperature}
                  onChange={(e) => setTemperature(e.target.value)}
                  className="w-full"
                />
                <div className="flex justify-between text-xs text-lg-text-dim mt-1">
                  <span>Precise (0)</span>
                  <span>Creative (2)</span>
                </div>
              </div>
              
              <div>
                <label className="block text-xs text-lg-text-dim mb-1">
                  Top P: {topP}
                </label>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={topP}
                  onChange={(e) => setTopP(e.target.value)}
                  className="w-full"
                />
                <div className="flex justify-between text-xs text-lg-text-dim mt-1">
                  <span>Focused (0)</span>
                  <span>Diverse (1)</span>
                </div>
              </div>
              
              <div>
                <label className="block text-xs text-lg-text-dim mb-1">
                  Custom System Prompt
                </label>
                <textarea
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  className="w-full bg-lg-bg border border-lg-border rounded-lg px-3 py-2 text-sm text-lg-text min-h-[100px] resize-y"
                  placeholder="Leave blank to use the default system prompt..."
                />
              </div>
              
              {/* Statistiche adattive del router */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs text-lg-text-dim">Observed performance on this Mac</label>
                  <button
                    onClick={() => window.iuman.getRoutingStats().then(result => setRoutingStats(result.entries))}
                    className="text-xs text-lg-accent hover:text-lg-accent-hover"
                  >
                    Refresh
                  </button>
                </div>
                {routingStats.length === 0 ? (
                  <p className="text-xs text-lg-text-dim bg-lg-bg border border-lg-border rounded-lg p-3">
                    Statistics will appear after at least one completed task.
                  </p>
                ) : (
                  <div className="max-h-44 overflow-y-auto border border-lg-border rounded-lg divide-y divide-lg-border">
                    {routingStats.map((stat, index) => (
                      <div key={`${stat.model}-${stat.task}-${index}`} className="px-3 py-2 bg-lg-bg text-xs">
                        <div className="flex justify-between gap-2">
                          <span className="text-lg-text font-mono truncate">{stat.model}</span>
                          <span className="text-lg-accent">{stat.averageTokensPerSecond > 0 ? `${stat.averageTokensPerSecond.toFixed(1)} tok/s` : '— tok/s'}</span>
                        </div>
                        <div className="text-lg-text-dim mt-1">
                          {stat.task} · {stat.successes}/{stat.samples} successes · {stat.averageDurationSeconds.toFixed(1)}s average
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Template prompts */}
              <div>
                <label className="block text-xs text-lg-text-dim mb-2">Prompt Templates</label>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => setSystemPrompt('Sei un assistente AI che risponde in italiano. Sii conciso e preciso.')}
                    className="px-2 py-1 bg-lg-bg border border-lg-border rounded text-xs text-lg-text hover:bg-lg-surface2"
                  >
                    🇮🇹 Italian
                  </button>
                  <button
                    onClick={() => setSystemPrompt('You are a helpful AI assistant. Be concise and accurate.')}
                    className="px-2 py-1 bg-lg-bg border border-lg-border rounded text-xs text-lg-text hover:bg-lg-surface2"
                  >
                    🇬🇧 English
                  </button>
                  <button
                    onClick={() => setSystemPrompt('You are an expert software engineer. Produce clean, maintainable code and follow best practices. Reply in English.')}
                    className="px-2 py-1 bg-lg-bg border border-lg-border rounded text-xs text-lg-text hover:bg-lg-surface2"
                  >
                    💻 Coding
                  </button>
                  <button
                    onClick={() => setSystemPrompt('You are a creative writing assistant. Help write stories, novels, and creative content while preserving the requested language and tone.')}
                    className="px-2 py-1 bg-lg-bg border border-lg-border rounded text-xs text-lg-text hover:bg-lg-surface2"
                  >
                    ✍️ Writing
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 p-4 border-t border-lg-border">
          <button
            type="button"
            onClick={handleClose}
            className="px-3 py-1.5 text-xs text-lg-text-dim hover:text-lg-text"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-3 py-1.5 bg-lg-accent hover:bg-lg-accent-hover text-white text-xs rounded-lg"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  )
}
