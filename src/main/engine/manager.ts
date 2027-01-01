/**
 * Engine Manager - Gestisce la connessione al server LLM locale.
 * Supporta: Ollama (API nativa), Magnitude, vllm-metal, Strata, qualsiasi server OpenAI-compatible.
 */

import type { EngineConfig, EngineStatus, EngineHealthCheck, ModelInfo, ChatMessage, ChatRequestOptions } from './types'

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
  private activeControllers: Set<AbortController> = new Set()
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
   * Scarica esplicitamente dalla memoria il modello Ollama corrente.
   * Ollama altrimenti mantiene il modello residente per keep_alive, causando
   * picchi di memoria quando si passa a un modello diverso o a llama.cpp.
   */
  async unloadCurrentModel(): Promise<void> {
    const config = this.config
    if (!config || config.port !== 11434 || !config.modelName || config.modelName === 'default') return

    const response = await fetch(`${config.baseUrl}:${config.port}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.modelName,
        prompt: '',
        stream: false,
        keep_alive: 0
      })
    })
    if (!response.ok) {
      throw new Error(`Ollama did not unload ${config.modelName}: HTTP ${response.status}`)
    }

    // Verifica effettiva: non considerare riuscito l'unload finché il
    // modello compare ancora tra quelli residenti in memoria.
    for (let attempt = 0; attempt < 20; attempt++) {
      const psResponse = await fetch(`${config.baseUrl}:${config.port}/api/ps`)
      if (!psResponse.ok) {
        throw new Error(`Unable to verify Ollama memory: HTTP ${psResponse.status}`)
      }
      const data = await psResponse.json() as { models?: Array<{ name?: string; model?: string }> }
      const stillLoaded = (data.models || []).some(model =>
        model.name === config.modelName || model.model === config.modelName
      )
      if (!stillLoaded) {
        console.log(`[Engine] Unloaded model from memory: ${config.modelName}`)
        return
      }
      await new Promise(resolve => setTimeout(resolve, 100))
    }

    throw new Error(`The model ${config.modelName} is still resident in memory`)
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
      return { healthy: false, models: [], error: 'Missing configuration' }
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
        this.status.error = `Server returned status ${response.status}`
        this.status.lastCheck = Date.now()
        this.notifyStatusChange()
        return { healthy: false, models: [], error: this.status.error }
      }

      const data = await response.json() as {
        models?: Array<{ name: string }>
        data?: Array<{ id: string }>
      }
      const discoveredModels = this.isOllama
        ? (data.models || []).map(model => model.name)
        : (data.data || []).map(model => model.id)
      console.log('[Engine] Models found:', discoveredModels.length)
      
      this.status.running = true
      this.status.modelLoaded = discoveredModels.length > 0
      this.status.error = null
      this.status.lastCheck = Date.now()

      if (discoveredModels.length > 0) {
        this.status.modelName = this.config.modelName && discoveredModels.includes(this.config.modelName)
          ? this.config.modelName
          : discoveredModels[0]
      }

      this.notifyStatusChange()
      
      const models: ModelInfo[] = discoveredModels.map(name => ({
        id: name,
        object: 'model',
        created: Date.now(),
        owned_by: 'local'
      }))
      
      return { healthy: true, models, error: null }

    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Connection error'
      console.error('[Engine] Health check error:', errorMsg)
      this.status.running = false
      this.status.modelLoaded = false
      this.status.error = errorMsg
      this.status.lastCheck = Date.now()
      this.notifyStatusChange()
      return { healthy: false, models: [], error: errorMsg }
    }
  }

  cancelActiveGenerations(): void {
    for (const controller of this.activeControllers) controller.abort()
    this.activeControllers.clear()
  }

  /**
   * Invia un messaggio di chat con streaming.
   * Supporta sia API Ollama nativa che OpenAI-compatible.
   */
  async chatStream(
    messages: ChatMessage[],
    onToken: (token: string) => void,
    onComplete: () => void,
    onError: (error: string) => void,
    options: ChatRequestOptions = {}
  ): Promise<AbortController> {
    if (!this.config) {
      onError('Missing configuration')
      throw new Error('Missing configuration')
    }

    const endpoint = `${this.config.baseUrl}:${this.config.port}`
    const controller = new AbortController()
    this.activeControllers.add(controller)
    const complete = (): void => {
      this.activeControllers.delete(controller)
      onComplete()
    }
    const fail = (error: string): void => {
      this.activeControllers.delete(controller)
      onError(error)
    }

    try {
      // Usa API nativa Ollama se rilevato
      if (this.isOllama) {
        return await this.ollamaChat(endpoint, messages, onToken, complete, fail, controller, options)
      }

      // Altrimenti usa OpenAI-compatible
      return await this.openaiChat(endpoint, messages, onToken, complete, fail, controller, options)

    } catch (error) {
      this.activeControllers.delete(controller)
      if ((error as Error).name === 'AbortError') {
        onError('Generation stopped by the user')
        return controller
      }
      const errorMsg = error instanceof Error ? error.message : 'Chat error'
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
    controller: AbortController,
    options: ChatRequestOptions
  ): Promise<AbortController> {
    // Un prompt specifico della richiesta (es. modalità Scrittura) ha
    // priorità sul prompt generale configurato per il coding.
    const messageSystemPrompt = messages.find(m => m.role === 'system')?.content
    const systemPrompt = options.systemPrompt || messageSystemPrompt || this.config!.systemPrompt || `You are a helpful local AI assistant.
- Reply in English unless the user explicitly requests another language
- Be concise and complete
- Use a professional, direct tone
- When asked to create files, provide clear paths and complete content`

    // I messaggi system sono già rappresentati da systemPrompt: non
    // ripeterli nel prompt conversazionale.
    const conversationPrompt = messages
      .filter(m => m.role !== 'system')
      .map(m => {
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
          num_predict: options.maxTokens ?? this.config!.maxTokens,
          temperature: options.temperature ?? this.config!.temperature ?? 0.7,
          top_p: options.topP ?? this.config!.topP ?? 0.9
        }
      }),
      signal: controller.signal
    })

    if (!response.ok) {
      throw new Error(`Server returned status ${response.status}`)
    }

    const reader = response.body?.getReader()
    if (!reader) {
      throw new Error('Unable to read stream')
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
    controller: AbortController,
    options: ChatRequestOptions
  ): Promise<AbortController> {
    const requestMessages = options.systemPrompt
      ? [
          { role: 'system' as const, content: options.systemPrompt },
          ...messages.filter(m => m.role !== 'system')
        ]
      : messages

    const response = await fetch(`${endpoint}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.config!.modelName,
        messages: requestMessages.map(m => ({
          role: m.role,
          content: m.content
        })),
        max_tokens: options.maxTokens ?? this.config!.maxTokens,
        temperature: options.temperature ?? this.config!.temperature ?? 0.7,
        top_p: options.topP ?? this.config!.topP ?? 0.9,
        cache_prompt: true,
        chat_template_kwargs: { enable_thinking: false },
        stream: true
      }),
      signal: controller.signal
    })

    if (!response.ok) {
      throw new Error(`Server returned status ${response.status}`)
    }

    const reader = response.body?.getReader()
    if (!reader) {
      throw new Error('Unable to read stream')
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
