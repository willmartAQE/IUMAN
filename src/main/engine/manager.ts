/**
 * Engine Manager - Gestisce la connessione al server LLM locale.
 * Supporta: Ollama (API nativa), Magnitude, vllm-metal, Strata, qualsiasi server OpenAI-compatible.
 */

import type { EngineConfig, EngineStatus, EngineHealthCheck, ModelInfo, ChatMessage } from './types'

// Usiamo fetch globale di Node.js
const fetch = globalThis.fetch

/**
 * Gestore del motore LLM locale.
 */
class EngineManager {
  private status: EngineStatus = {
    running: false,
    endpoint: null,
    modelName: null,
    modelLoaded: false,
    error: null,
    lastCheck: null
  }

  private config: EngineConfig | null = null
  private checkInterval: ReturnType<typeof setInterval> | null = null
  private statusListeners: Set<(status: EngineStatus) => void> = new Set()
  private isOllama: boolean = false

  /**
   * Configura l'engine con i parametri forniti.
   */
  configure(config: EngineConfig): void {
    console.log('[Engine] Configuring:', config)
    this.config = config
    this.status.endpoint = `${config.baseUrl}:${config.port}`
    this.status.modelName = config.modelName
    
    // Rileva se è Ollama (porta 11434)
    this.isOllama = config.port === 11434
    
    // Riavvia il health check se già attivo
    if (this.checkInterval) {
      this.stopHealthCheck()
      this.startHealthCheck()
    }
  }

  /**
   * Ottiene la configurazione corrente.
   */
  getConfig(): EngineConfig | null {
    return this.config
  }

  /**
   * Ottiene lo stato corrente.
   */
  getStatus(): EngineStatus {
    return { ...this.status }
  }

  /**
   * Aggiunge un listener per i cambiamenti di stato.
   */
  onStatusChange(callback: (status: EngineStatus) => void): () => void {
    this.statusListeners.add(callback)
    return () => this.statusListeners.delete(callback)
  }

  /**
   * Notifica tutti i listener del cambio di stato.
   */
  private notifyStatusChange(): void {
    const status = this.getStatus()
    this.statusListeners.forEach(cb => cb(status))
  }

  /**
   * Avvia il health check periodico.
   */
  startHealthCheck(): void {
    if (this.checkInterval) return

    console.log('[Engine] Starting health check')
    
    // Controllo immediato
    this.checkHealth()

    // Controllo ogni 5 secondi
    this.checkInterval = setInterval(() => {
      this.checkHealth()
    }, 5000)
  }

  /**
   * Ferma il health check periodico.
   */
  stopHealthCheck(): void {
    if (this.checkInterval) {
      clearInterval(this.checkInterval)
      this.checkInterval = null
    }
  }

  /**
   * Esegue un health check sul server.
   */
  async checkHealth(): Promise<EngineHealthCheck> {
    if (!this.config) {
      return { healthy: false, models: [], error: 'Configurazione mancante' }
    }

    const endpoint = `${this.config.baseUrl}:${this.config.port}`
    
    // Usa endpoint diverso per Ollama
    const url = this.isOllama 
      ? `${endpoint}/api/tags`  // Ollama native
      : `${endpoint}/v1/models` // OpenAI-compatible
    
    console.log('[Engine] Checking health:', url)
    
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' }
      })

      console.log('[Engine] Response status:', response.status)

      if (!response.ok) {
        this.status.running = false
        this.status.modelLoaded = false
        this.status.error = `Server risponde con status ${response.status}`
        this.status.lastCheck = Date.now()
        this.notifyStatusChange()
        return { healthy: false, models: [], error: this.status.error }
      }

      const data = await response.json() as { models?: Array<{ name: string }> }
      console.log('[Engine] Models found:', data.models?.length || 0)
      
      this.status.running = true
      this.status.modelLoaded = data.models && data.models.length > 0
      this.status.error = null
      this.status.lastCheck = Date.now()

      // Se c'è un modello, aggiorna il nome
      if (data.models && data.models.length > 0) {
        // Per Ollama, controlla se il modello configurato è nella lista
        const modelNames = data.models.map((m: { name: string }) => m.name)
        if (this.config.modelName && modelNames.includes(this.config.modelName)) {
          this.status.modelName = this.config.modelName
        } else {
          this.status.modelName = data.models[0].name
        }
      }

      this.notifyStatusChange()
      
      // Converti in formato standard
      const models: ModelInfo[] = (data.models || []).map((m: { name: string }) => ({
        id: m.name,
        object: 'model',
        created: Date.now(),
        owned_by: 'local'
      }))
      
      return { healthy: true, models, error: null }

    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Errore di connessione'
      console.error('[Engine] Health check error:', errorMsg)
      this.status.running = false
      this.status.modelLoaded = false
      this.status.error = errorMsg
      this.status.lastCheck = Date.now()
      this.notifyStatusChange()
      return { healthy: false, models: [], error: errorMsg }
    }
  }

  /**
   * Invia un messaggio di chat con streaming.
   * Supporta sia API Ollama nativa che OpenAI-compatible.
   */
  async chatStream(
    messages: ChatMessage[],
    onToken: (token: string) => void,
    onComplete: () => void,
    onError: (error: string) => void
  ): Promise<AbortController> {
    if (!this.config) {
      onError('Configurazione mancante')
      throw new Error('Configurazione mancante')
    }

    const endpoint = `${this.config.baseUrl}:${this.config.port}`
    const controller = new AbortController()

    try {
      // Usa API nativa Ollama se rilevato
      if (this.isOllama) {
        return await this.ollamaChat(endpoint, messages, onToken, onComplete, onError, controller)
      }

      // Altrimenti usa OpenAI-compatible
      return await this.openaiChat(endpoint, messages, onToken, onComplete, onError, controller)

    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        onComplete()
        return controller
      }
      const errorMsg = error instanceof Error ? error.message : 'Errore durante la chat'
      onError(errorMsg)
      throw error
    }
  }

  /**
   * Chat usando API nativa Ollama.
   */
  private async ollamaChat(
    endpoint: string,
    messages: ChatMessage[],
    onToken: (token: string) => void,
    onComplete: () => void,
    onError: (error: string) => void,
    controller: AbortController
  ): Promise<AbortController> {
    // System prompt configurabile o default italiano
    const systemPrompt = this.config!.systemPrompt || `Sei un assistente AI utile e amichevole. Rispondi SEMPRE in italiano. Segui queste regole:
- Rispondi esclusivamente in italiano
- Sii conciso ma esauriente
- Usa un tono professionale ma amichevole
- Se ti viene chiesto di creare file, fornisci il percorso e il contenuto in blocchi di codice

ORA RISPONDI IN ITALIANO.`

    // Converti messaggi in prompt per Ollama
    const conversationPrompt = messages.map(m => {
      if (m.role === 'user') return `User: ${m.content}`
      if (m.role === 'assistant') return `Assistant: ${m.content}`
      return m.content
    }).join('\n')
    
    const prompt = `${systemPrompt}\n\n${conversationPrompt}`

    const response = await fetch(`${endpoint}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.config!.modelName,
        prompt: prompt,
        stream: true,
        keep_alive: '10m',
        options: {
          num_ctx: this.config!.contextLength,
          num_predict: this.config!.maxTokens,
          temperature: this.config!.temperature ?? 0.7,
          top_p: this.config!.topP ?? 0.9
        }
      }),
      signal: controller.signal
    })

    if (!response.ok) {
      throw new Error(`Server risponde con status ${response.status}`)
    }

    const reader = response.body?.getReader()
    if (!reader) {
      throw new Error('Impossibile leggere lo stream')
    }

    const decoder = new TextDecoder()
    let buffer = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''

      for (const line of lines) {
        if (!line.trim()) continue
        
        try {
          const data = JSON.parse(line) as { response?: string; done?: boolean }
          if (data.response) {
            onToken(data.response)
          }
          if (data.done) {
            onComplete()
            return controller
          }
        } catch {
          // Ignora errori di parsing
        }
      }
    }

    onComplete()
    return controller
  }

  /**
   * Chat usando API OpenAI-compatible.
   */
  private async openaiChat(
    endpoint: string,
    messages: ChatMessage[],
    onToken: (token: string) => void,
    onComplete: () => void,
    onError: (error: string) => void,
    controller: AbortController
  ): Promise<AbortController> {
    const response = await fetch(`${endpoint}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.config!.modelName,
        messages: messages.map(m => ({
          role: m.role,
          content: m.content
        })),
        max_tokens: this.config!.maxTokens,
        stream: true
      }),
      signal: controller.signal
    })

    if (!response.ok) {
      throw new Error(`Server risponde con status ${response.status}`)
    }

    const reader = response.body?.getReader()
    if (!reader) {
      throw new Error('Impossibile leggere lo stream')
    }

    const decoder = new TextDecoder()
    let buffer = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''

      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed || !trimmed.startsWith('data: ')) continue
        
        const data = trimmed.slice(6)
        if (data === '[DONE]') {
          onComplete()
          return controller
        }

        try {
          const chunk = JSON.parse(data) as { choices?: Array<{ delta?: { content?: string } }> }
          const content = chunk.choices?.[0]?.delta?.content
          if (content) {
            onToken(content)
          }
        } catch {
          // Ignora errori di parsing
        }
      }
    }

    onComplete()
    return controller
  }
}

// Singleton
export const engineManager = new EngineManager()
