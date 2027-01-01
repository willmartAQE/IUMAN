/**
 * Backend Manager
 * Gestisce i diversi backend LLM: Ollama, vLLM, llama.cpp
 */

import { app } from 'electron'
import { existsSync } from 'fs'
import { join } from 'path'
import type { BackendConfig, BackendType, DownloadProgress, ModelSource } from './types'
import type { ChatMessage } from '../engine/types'
import { huggingfaceDownloader } from './huggingface'
import { llamaCppBackend } from './llamacpp'
import { vllmBackend } from './vllm'

export type { BackendConfig, BackendType, ChatMessage, DownloadProgress, ModelSource }

class BackendManager {
  private config: BackendConfig | null = null
  private activeBackend: 'ollama' | 'vllm' | 'llamacpp' = 'ollama'

  /**
   * Configura il backend
   */
  configure(config: BackendConfig): void {
    this.config = config
    this.activeBackend = config.type
  }

  /**
   * Ottiene la configurazione corrente
   */
  getConfig(): BackendConfig | null {
    return this.config
  }

  /**
   * Verifica quale backend è disponibile
   */
  async detectAvailableBackends(): Promise<Array<{ type: BackendType; available: boolean; name: string }>> {
    const backends = [
      { type: 'ollama' as BackendType, available: false, name: 'Ollama' },
      { type: 'vllm' as BackendType, available: false, name: 'vLLM Metal' },
      { type: 'llamacpp' as BackendType, available: false, name: 'llama.cpp' }
    ]

    // Verifica Ollama (porta 11434)
    try {
      const response = await fetch('http://127.0.0.1:11434/api/tags', { method: 'GET' })
      backends[0].available = response.ok
    } catch {
      backends[0].available = false
    }

    // Verifica vLLM
    backends[1].available = vllmBackend.isInstalled()

    // Verifica llama.cpp
    backends[2].available = llamaCppBackend.isInstalled()

    return backends
  }

  /**
   * Avvia il backend selezionato
   */
  async startBackend(config: BackendConfig): Promise<{ success: boolean; error?: string }> {
    this.config = config
    this.activeBackend = config.type

    try {
      switch (config.type) {
        case 'vllm':
          const vllmSuccess = await vllmBackend.start(config)
          return { success: vllmSuccess, error: vllmSuccess ? undefined : 'Unable to start vLLM' }

        case 'llamacpp':
          const llamacppSuccess = await llamaCppBackend.start(config)
          return { success: llamacppSuccess, error: llamacppSuccess ? undefined : 'Unable to start llama.cpp' }

        case 'ollama':
        default:
          // Ollama non richiede avvio, deve essere già in esecuzione
          return { success: true }
      }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  }

  /**
   * Ferma il backend attivo
   */
  stopBackend(): void {
    vllmBackend.stop()
    llamaCppBackend.stop()
  }

  /**
   * Chat con streaming
   */
  async chatStream(
    messages: ChatMessage[],
    onToken: (token: string) => void,
    onComplete: () => void,
    onError: (error: string) => void
  ): Promise<AbortController> {
    const controller = new AbortController()

    if (!this.config) {
      onError('Backend is not configured')
      return controller
    }

    switch (this.config.type) {
      case 'vllm':
        await vllmBackend.chatStream(messages, onToken, onComplete, onError, controller)
        break

      case 'llamacpp':
        await llamaCppBackend.chatStream(messages, onToken, onComplete, onError, controller)
        break

      case 'ollama':
      default:
        // Per Ollama, usa l'engine manager esistente
        const { engineManager } = await import('../engine/manager')
        await engineManager.chatStream(messages, onToken, onComplete, onError)
        break
    }

    return controller
  }

  // === HuggingFace ===

  /**
   * Ottiene i modelli popolari da HuggingFace
   */
  getPopularModels(): ModelSource[] {
    return huggingfaceDownloader.getPopularModels()
  }

  /**
   * Scarica un modello da HuggingFace
   */
  async downloadModel(
    url: string,
    name: string,
    onProgress: (progress: DownloadProgress) => void
  ): Promise<string> {
    return huggingfaceDownloader.downloadModel(url, name, onProgress)
  }

  /**
   * Annulla il download
   */
  cancelDownload(): void {
    huggingfaceDownloader.cancelDownload()
  }

  /**
   * Elenca i modelli scaricati
   */
  listDownloadedModels(): ModelSource[] {
    return huggingfaceDownloader.listDownloadedModels()
  }

  /**
   * Elimina un modello scaricato
   */
  deleteModel(name: string): boolean {
    return huggingfaceDownloader.deleteModel(name)
  }

  /**
   * Ottiene il percorso della cartella modelli
   */
  getModelsDir(): string {
    return huggingfaceDownloader.getModelsDir()
  }

  /**
   * Seleziona un file GGUF locale
   */
  async selectLocalModel(): Promise<string | null> {
    const { dialog, BrowserWindow } = await import('electron')
    const result = await dialog.showOpenDialog(BrowserWindow.getAllWindows()[0], {
      title: 'Select GGUF model',
      filters: [{ name: 'GGUF Files', extensions: ['gguf'] }],
      properties: ['openFile']
    })

    if (result.canceled || !result.filePaths[0]) {
      return null
    }

    return result.filePaths[0]
  }
}

export const backendManager = new BackendManager()
