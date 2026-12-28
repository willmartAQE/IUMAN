/**
 * Tipi per i diversi backend LLM supportati.
 */

export type BackendType = 'ollama' | 'vllm' | 'llamacpp'

export interface BackendConfig {
  type: BackendType
  endpoint: string
  port: number
  modelName: string
  // Per GGUF locali
  modelPath?: string
  // Per HuggingFace
  huggingFaceRepo?: string
  huggingFaceFile?: string
  // Parametri modello
  contextLength: number
  maxTokens: number
  // GPU layers (per llama.cpp)
  gpuLayers?: number
  // Thread (per llama.cpp)
  threads?: number
}

export interface ModelSource {
  type: 'local' | 'ollama' | 'huggingface'
  name: string
  path?: string
  url?: string
  size?: number
  downloaded?: boolean
}

export interface DownloadProgress {
  modelId: string
  progress: number
  downloadedBytes: number
  totalBytes: number
  status: 'downloading' | 'extracting' | 'complete' | 'error'
  error?: string
}
