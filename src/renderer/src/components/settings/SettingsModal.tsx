import { useState, useEffect } from 'react'
import { useAppStore } from '../../store'

interface ModelInfo {
  name: string
  size?: number
  modified_at?: string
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
  const [availableModels, setAvailableModels] = useState<ModelInfo[]>([])
  const [loadingModels, setLoadingModels] = useState(false)
  const [activeTab, setActiveTab] = useState<'general' | 'model' | 'advanced'>('general')

  // Carica settings esistenti
  useEffect(() => {
    if (settingsModalOpen) {
      window.localgravity.getSettings().then((settings) => {
        setPort(settings.port.toString())
        setModelName(settings.modelName || '')
        setContextLength(settings.contextLength?.toString() || '16384')
        setMaxTokens(settings.maxTokens?.toString() || '4096')
        setTemperature(settings.temperature?.toString() || '0.7')
        setTopP(settings.topP?.toString() || '0.9')
        setSystemPrompt(settings.systemPrompt || '')
        // Carica modelli dopo aver ricevuto le impostazioni
        loadModelsWithPort(settings.port)
      })
    }
  }, [settingsModalOpen])

  // Carica modelli disponibili da Ollama
  const loadModelsWithPort = async (portNum: number): Promise<void> => {
    setLoadingModels(true)
    try {
      const response = await fetch(`http://127.0.0.1:${portNum}/api/tags`)
      if (response.ok) {
        const data = await response.json() as { models: ModelInfo[] }
        setAvailableModels(data.models || [])
      } else {
        console.error('Response not ok:', response.status)
        setAvailableModels([])
      }
    } catch (error) {
      console.error('Error loading models:', error)
      setAvailableModels([])
    }
    setLoadingModels(false)
  }

  const loadModels = (): void => {
    const portNum = parseInt(port) || 11434
    loadModelsWithPort(portNum)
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
    
    await window.localgravity.saveSettings({
      baseUrl: 'http://127.0.0.1',
      port: portNum,
      modelName: modelName || 'default',
      contextLength: contextNum,
      maxTokens: maxTokensNum,
      temperature: tempNum,
      topP: topPNum,
      systemPrompt: systemPrompt.trim()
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
          <h2 className="text-lg font-semibold text-lg-text">Impostazioni</h2>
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
            Generale
          </button>
          <button
            onClick={() => setActiveTab('model')}
            className={`px-4 py-2 text-xs font-medium ${
              activeTab === 'model' 
                ? 'text-lg-accent border-b-2 border-lg-accent' 
                : 'text-lg-text-dim hover:text-lg-text'
            }`}
          >
            Modello
          </button>
          <button
            onClick={() => setActiveTab('advanced')}
            className={`px-4 py-2 text-xs font-medium ${
              activeTab === 'advanced' 
                ? 'text-lg-accent border-b-2 border-lg-accent' 
                : 'text-lg-text-dim hover:text-lg-text'
            }`}
          >
            Avanzate
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {/* Tab Generale */}
          {activeTab === 'general' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs text-lg-text-dim mb-1">Porta Ollama</label>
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

          {/* Tab Modello */}
          {activeTab === 'model' && (
            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-lg-text-dim">Modelli Disponibili</label>
                  <button 
                    onClick={loadModels}
                    className="text-xs text-lg-accent hover:text-lg-accent-hover"
                  >
                    Aggiorna
                  </button>
                </div>
                
                {loadingModels ? (
                  <div className="text-xs text-lg-text-dim py-4 text-center">Caricamento...</div>
                ) : availableModels.length > 0 ? (
                  <div className="border border-lg-border rounded-lg max-h-48 overflow-y-auto">
                    {availableModels.map((model) => (
                      <div
                        key={model.name}
                        onClick={() => setModelName(model.name)}
                        className={`flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-lg-surface2 ${
                          modelName === model.name ? 'bg-lg-accent/20' : ''
                        }`}
                      >
                        <span className="text-sm text-lg-text">{model.name}</span>
                        {model.size && (
                          <span className="text-xs text-lg-text-dim">{formatSize(model.size)}</span>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-lg-text-dim py-4 text-center border border-lg-border rounded-lg">
                    Nessun modello trovato. Assicurati che Ollama sia in esecuzione.
                  </div>
                )}
              </div>
              
              <div>
                <label className="block text-xs text-lg-text-dim mb-1">Nome Modello (manuale)</label>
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

          {/* Tab Avanzate */}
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
                  <span>Preciso (0)</span>
                  <span>Creativo (2)</span>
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
                  <span>Focalizzato (0)</span>
                  <span>Diversificato (1)</span>
                </div>
              </div>
              
              <div>
                <label className="block text-xs text-lg-text-dim mb-1">
                  System Prompt Personalizzato
                </label>
                <textarea
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  className="w-full bg-lg-bg border border-lg-border rounded-lg px-3 py-2 text-sm text-lg-text min-h-[100px] resize-y"
                  placeholder="Lascia vuoto per usare il prompt italiano di default..."
                />
              </div>
              
              {/* Template prompts */}
              <div>
                <label className="block text-xs text-lg-text-dim mb-2">Template Prompt</label>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => setSystemPrompt('Sei un assistente AI che risponde in italiano. Sii conciso e preciso.')}
                    className="px-2 py-1 bg-lg-bg border border-lg-border rounded text-xs text-lg-text hover:bg-lg-surface2"
                  >
                    🇮🇹 Italiano
                  </button>
                  <button
                    onClick={() => setSystemPrompt('You are a helpful AI assistant. Be concise and accurate.')}
                    className="px-2 py-1 bg-lg-bg border border-lg-border rounded text-xs text-lg-text hover:bg-lg-surface2"
                  >
                    🇬🇧 English
                  </button>
                  <button
                    onClick={() => setSystemPrompt('Sei un esperto programmatore. Fornisci codice pulito, commentato e seguendo le best practice. Rispondi in italiano.')}
                    className="px-2 py-1 bg-lg-bg border border-lg-border rounded text-xs text-lg-text hover:bg-lg-surface2"
                  >
                    💻 Coding
                  </button>
                  <button
                    onClick={() => setSystemPrompt('Sei uno scrittore creativo. Aiuta a scrivere storie, romanzi e contenuti creativi in italiano.')}
                    className="px-2 py-1 bg-lg-bg border border-lg-border rounded text-xs text-lg-text hover:bg-lg-surface2"
                  >
                    ✍️ Scrittura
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
