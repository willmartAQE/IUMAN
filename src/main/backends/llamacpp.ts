/**
 * llama.cpp Backend
 * Esegue modelli GGUF localmente usando llama.cpp
 */

import { spawn, ChildProcess } from 'child_process'
import { existsSync } from 'fs'
import { join, dirname } from 'path'
import { app } from 'electron'
import type { BackendConfig } from './types'
import type { ChatMessage } from '../engine/types'

interface LlamaCppOptions {
  modelPath: string
  contextLength: number
  gpuLayers: number
  threads: number
  port: number
}

export class LlamaCppBackend {
  private process: ChildProcess | null = null
  private config: BackendConfig | null = null
  private isRunning: boolean = false

  /**
   * Trova l'eseguibile llama.cpp
   */
  private findLlamaCppBinary(): string | null {
    // In produzione, cerca nella cartella resources
    const possiblePaths = [
      // macOS
      '/usr/local/bin/llama-server',
      '/opt/homebrew/bin/llama-server',
      join(app.getAppPath(), 'bin', 'llama-server'),
      // Sviluppo - cerca nella cartella home
      join(process.env.HOME || '', '.iuman', 'bin', 'llama-server'),
    ]

    for (const path of possiblePaths) {
      if (existsSync(path)) {
        return path
      }
    }

    return null
  }

  /**
   * Verifica se llama.cpp è installato
   */
  isInstalled(): boolean {
    return this.findLlamaCppBinary() !== null
  }

  /**
   * Avvia il server llama.cpp
   */
  async start(config: BackendConfig): Promise<boolean> {
    if (!config.modelPath || !existsSync(config.modelPath)) {
      throw new Error('Invalid model path')
    }

    const binary = this.findLlamaCppBinary()
    if (!binary) {
      throw new Error('llama.cpp not found. Install it with: brew install llama.cpp')
    }

    this.config = config

    const isQwen4 = config.modelPath.includes('Qwen4-35B-A3B')
    const args = isQwen4
      ? [
          '-m', config.modelPath,
          '--load-mode', 'mmap',
          '--lazy-mode', 'on',
          '-ot', 'per_layer_token_embd=CPU',
          '-ngl', String(config.gpuLayers ?? 35),
          '-c', String(config.contextLength || 8192),
          '-np', '1',
          '-fa', 'on',
          '-ctk', 'q8_0',
          '-ctv', 'q8_0',
          '--spec-type', 'draft-mtp',
          '--spec-draft-n-max', '2',
          '--alias', config.modelName || 'qwen4-35b-a3b',
          '--host', '127.0.0.1',
          '--port', String(config.port || 8080)
        ]
      : [
          '-m', config.modelPath,
          '--ctx-size', String(config.contextLength || 4096),
          '--n-gpu-layers', String(config.gpuLayers ?? 1),
          '--threads', String(config.threads || 4),
          '--host', '127.0.0.1',
          '--port', String(config.port || 8080),
          '--cont-batching',
          '--metrics'
        ]

    try {
      if (this.process) this.stop()

      console.log('[llama.cpp] Starting:', binary, args.join(' '))
      this.process = spawn(binary, args, {
        stdio: ['ignore', 'pipe', 'pipe']
      })

      this.process.stdout?.on('data', (data) => {
        console.log('[llama.cpp]', data.toString())
      })

      this.process.stderr?.on('data', (data) => {
        console.error('[llama.cpp]', data.toString())
      })

      this.process.on('error', (error) => {
        console.error('[llama.cpp] Process error:', error)
        this.isRunning = false
      })

      this.process.on('exit', (code) => {
        console.log(`[llama.cpp] Process exited with code ${code}`)
        this.isRunning = false
      })

      // Attendi che il processo avviato sia vivo e, per Qwen4, che
      // /v1/models esponga esattamente l'alias atteso. In questo modo un
      // servizio estraneo già presente sulla stessa porta non viene
      // scambiato per il backend appena avviato.
      await this.waitForServer(
        config.port || 8080,
        isQwen4 ? (config.modelName || 'qwen4-35b-a3b') : undefined
      )
      this.isRunning = true
      return true

    } catch (error) {
      console.error('[llama.cpp] Failed to start:', error)
      this.isRunning = false
      return false
    }
  }

  /**
   * Attende che il server sia pronto
   */
  private async waitForServer(
    port: number,
    expectedModel?: string,
    timeout = 120000
  ): Promise<void> {
    const startTime = Date.now()

    while (Date.now() - startTime < timeout) {
      if (!this.process || this.process.exitCode !== null) {
        throw new Error(`llama-server terminato prima di diventare pronto (exit ${this.process?.exitCode ?? 'unknown'})`)
      }

      try {
        if (expectedModel) {
          const response = await fetch(`http://127.0.0.1:${port}/v1/models`, {
            headers: { 'Authorization': 'Bearer local' }
          })
          if (response.ok) {
            const data = await response.json() as { data?: Array<{ id: string }> }
            if ((data.data || []).some(model => model.id === expectedModel)) return
          }
        } else {
          const response = await fetch(`http://127.0.0.1:${port}/health`)
          if (response.ok) return
        }
      } catch {
        // Server non pronto
      }
      await new Promise(resolve => setTimeout(resolve, 500))
    }

    throw new Error('Timeout attesa server llama.cpp')
  }

  /**
   * Ferma il server
   */
  stop(): void {
    if (this.process) {
      this.process.kill()
      this.process = null
      this.isRunning = false
    }
  }

  /**
   * Verifica se il server è in esecuzione
   */
  isActive(): boolean {
    return this.isRunning && this.process !== null
  }

  /**
   * Invia una chat con streaming
   */
  async chatStream(
    messages: ChatMessage[],
    onToken: (token: string) => void,
    onComplete: () => void,
    onError: (error: string) => void,
    controller: AbortController
  ): Promise<void> {
    if (!this.config) {
      onError('Server is not configured')
      return
    }

    const port = this.config.port || 8080
    const endpoint = `http://127.0.0.1:${port}`

    // Costruisci il prompt
    const prompt = messages.map(m => {
      if (m.role === 'system') return `<|system|>\n${m.content}</s>\n`
      if (m.role === 'user') return `<|user|>\n${m.content}</s>\n`
      if (m.role === 'assistant') return `<|assistant|>\n${m.content}</s>\n`
      return m.content
    }).join('') + '<|assistant|>\n'

    try {
      const response = await fetch(`${endpoint}/completion`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          n_predict: this.config.maxTokens || 1024,
          stream: true,
          temperature: 0.7,
          stop: ['</s>', '<|user|>', '<|system|>']
        }),
        signal: controller.signal
      })

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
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
          if (!line.trim() || !line.startsWith('data: ')) continue
          
          try {
            const data = JSON.parse(line.slice(6))
            if (data.content) {
              onToken(data.content)
            }
            if (data.stop) {
              onComplete()
              return
            }
          } catch {
            // Ignora errori parsing
          }
        }
      }

      onComplete()

    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        onComplete()
      } else {
        onError((error as Error).message)
      }
    }
  }
}

export const llamaCppBackend = new LlamaCppBackend()
