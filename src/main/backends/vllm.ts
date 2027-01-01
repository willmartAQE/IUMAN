/**
 * vLLM Metal Backend
 * Esegue modelli con vLLM ottimizzato per macOS Metal
 */

import { spawn, ChildProcess } from 'child_process'
import { existsSync } from 'fs'
import { join } from 'path'
import type { BackendConfig } from './types'
import type { ChatMessage } from '../engine/types'

export class VLLMBackend {
  private process: ChildProcess | null = null
  private config: BackendConfig | null = null
  private isRunning: boolean = false

  /**
   * Verifica se vLLM è installato
   */
  isInstalled(): boolean {
    // Cerca vllm nel PATH
    try {
      const result = require('child_process').execSync('which vllm || which python3', { encoding: 'utf-8' })
      return result.trim().length > 0
    } catch {
      return false
    }
  }

  /**
   * Avvia vLLM server
   */
  async start(config: BackendConfig): Promise<boolean> {
    this.config = config

    const port = config.port || 8000
    const args = [
      '-m', 'vllm.entrypoints.openai.api_server',
      '--model', config.modelName,
      '--port', String(port),
      '--host', '127.0.0.1',
      '--max-model-len', String(config.contextLength || 4096),
      '--gpu-memory-utilization', '0.9',
      '--trust-remote-code'
    ]

    try {
      // Usa python3 -m vllm per avviare il server
      this.process = spawn('python3', args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          // Abilita Metal su macOS
          VLLM_TARGET_DEVICE: 'metal'
        }
      })

      this.process.stdout?.on('data', (data) => {
        console.log('[vLLM]', data.toString())
      })

      this.process.stderr?.on('data', (data) => {
        console.error('[vLLM]', data.toString())
      })

      this.process.on('error', (error) => {
        console.error('[vLLM] Process error:', error)
        this.isRunning = false
      })

      this.process.on('exit', (code) => {
        console.log(`[vLLM] Process exited with code ${code}`)
        this.isRunning = false
      })

      // Attendi che il server sia pronto
      await this.waitForServer(port)
      this.isRunning = true
      return true

    } catch (error) {
      console.error('[vLLM] Failed to start:', error)
      this.isRunning = false
      return false
    }
  }

  /**
   * Attende che il server sia pronto
   */
  private async waitForServer(port: number, timeout = 60000): Promise<void> {
    const startTime = Date.now()
    
    while (Date.now() - startTime < timeout) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/health`)
        if (response.ok) {
          return
        }
      } catch {
        // Server non pronto
      }
      await new Promise(resolve => setTimeout(resolve, 1000))
    }
    
    throw new Error('Timeout attesa server vLLM')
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
   * Chat con streaming usando API OpenAI-compatible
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

    const port = this.config.port || 8000
    const endpoint = `http://127.0.0.1:${port}`

    try {
      const response = await fetch(`${endpoint}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.config.modelName,
          messages: messages.map(m => ({
            role: m.role,
            content: m.content
          })),
          max_tokens: this.config.maxTokens || 1024,
          stream: true,
          temperature: 0.7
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
          const trimmed = line.trim()
          if (!trimmed || !trimmed.startsWith('data: ')) continue
          
          const data = trimmed.slice(6)
          if (data === '[DONE]') {
            onComplete()
            return
          }

          try {
            const chunk = JSON.parse(data) as { choices?: Array<{ delta?: { content?: string } }> }
            const content = chunk.choices?.[0]?.delta?.content
            if (content) {
              onToken(content)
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

export const vllmBackend = new VLLMBackend()
