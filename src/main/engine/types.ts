/**
 * Tipi per l'engine manager.
 * Supporta Magnitude, vllm-metal, Strata, Ollama e qualsiasi server OpenAI-compatible.
 */

export type RoutingMode = 'auto' | 'speed' | 'quality' | 'fixed'

export interface EngineConfig {
  baseUrl: string      // es. "http://127.0.0.1"
  port: number         // es. 8080
  modelName: string    // es. "llama-3.2-3b-instruct"
  contextLength: number
  maxTokens: number
  temperature?: number  // 0.0 - 2.0, default 0.7
  topP?: number        // 0.0 - 1.0, default 0.9
  systemPrompt?: string // Custom system prompt
  routingMode?: RoutingMode
}

export interface ChatRequestOptions {
  systemPrompt?: string
  temperature?: number
  topP?: number
  maxTokens?: number
}

export interface EngineStatus {
  running: boolean
  endpoint: string | null
  modelName: string | null
  modelLoaded: boolean
  error: string | null
  lastCheck: number | null
}

export interface ModelInfo {
  id: string
  object: string
  created: number
  owned_by: string
}

export interface EngineHealthCheck {
  healthy: boolean
  models: ModelInfo[]
  error: string | null
}

/**
 * Risposta dal server OpenAI-compatible (streaming chunk)
 */
export interface ChatCompletionChunk {
  id: string
  object: 'chat.completion.chunk'
  created: number
  model: string
  choices: Array<{
    index: number
    delta: {
      role?: string
      content?: string
    }
    finish_reason: string | null
  }>
}

/**
 * Messaggio per la chat
 */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  name?: string
  tool_call_id?: string
  tool_calls?: Array<{
    id: string
    type: 'function'
    function: {
      name: string
      arguments: string
    }
  }>
}
