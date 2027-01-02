import { existsSync } from 'fs'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { join } from 'path'
import { homedir } from 'os'
import { engineManager } from '../engine'
import { backendManager } from '../backends'
import { llamaCppBackend } from '../backends/llamacpp'
import type { BackendConfig } from '../backends/types'
import type { EngineConfig, RoutingMode } from '../engine/types'
import { modelPerformance } from './modelPerformance'

const execFileAsync = promisify(execFile)
const QWEN4_MODEL_DIR = join(homedir(), '.iuman', 'models', 'Qwen4-35B-A3B-UD-IQ2_XXS')
const QWEN4_SHARD1 = join(QWEN4_MODEL_DIR, 'Qwen4-35B-A3B-UD-IQ2_XXS-00001-of-00002.gguf')
const LEGACY_QWEN4_SHARD1 = join(homedir(), '.localgravity', 'models', 'Qwen4-35B-A3B-UD-IQ2_XXS', 'Qwen4-35B-A3B-UD-IQ2_XXS-00001-of-00002.gguf')
const QWEN4_VERIFIED_MARKER = join(QWEN4_MODEL_DIR, '.sha256-verified')

type TaskKind = 'coding' | 'execution' | 'website' | 'writing' | 'vision'

export interface RoutingDecision {
  model: string
  backend: 'ollama' | 'llamacpp'
  switched: boolean
  reason: string
}

class ModelRouter {
  async route(prompt: string, kind: TaskKind): Promise<RoutingDecision> {
    const current = engineManager.getConfig()
    if (!current) throw new Error('Engine is not configured')

    const mode: RoutingMode = current.routingMode || 'auto'
    if (mode === 'fixed' && kind !== 'vision') {
      return {
        model: current.modelName,
        backend: current.port === 11434 ? 'ollama' : 'llamacpp',
        switched: false,
        reason: 'Fixed model mode'
      }
    }

    const ollamaModels = await this.getOllamaModels()
    const target = this.selectModel(prompt, kind, mode, ollamaModels)

    if (target.backend === 'llamacpp') {
      return this.activateQwen4(current, target.reason)
    }
    return this.activateOllama(target.model, current, target.reason)
  }

  selectModel(
    prompt: string,
    kind: TaskKind,
    mode: RoutingMode,
    installed: Set<string>
  ): { model: string; backend: 'ollama' | 'llamacpp'; reason: string } {
    const has = (name: string): boolean => installed.has(name)
    const qwen4Ready = existsSync(QWEN4_SHARD1) && existsSync(QWEN4_VERIFIED_MARKER)
    const normalized = prompt.toLowerCase()

    if (kind === 'vision') {
      const visionModels = ['gemma3:4b', 'qwen2.5vl:7b', 'llava:7b', 'llava:latest']
      const selected = visionModels.find(has)
      if (!selected) throw new Error('No vision-capable Ollama model is installed')
      return { model: selected, backend: 'ollama', reason: `Image analysis: ${selected}` }
    }

    // Il profilo Speed ha precedenza sulle preferenze specifiche di fase.
    if (mode === 'speed') {
      if ((kind === 'website' || kind === 'coding' || kind === 'execution') && has('qwen2.5-coder:3b')) {
        return { model: 'qwen2.5-coder:3b', backend: 'ollama', reason: 'Fast profile: Coder 3B' }
      }
      if (kind === 'writing' && has('llama3.2:3b')) {
        return { model: 'llama3.2:3b', backend: 'ollama', reason: 'Fast profile: Llama 3B for Writing' }
      }
    }

    const richUiSignals = [
      /\b(?:design|ui|ux|elegant|refined|responsive|elegante|raffinato)\b/i,
      /\b(?:gallery|events|reviews|carousel|map|booking|reservation|galleria|eventi|recensioni|carosello|mappa|prenotazioni)\b/i,
      /\b(?:animations|hover|typography|palette|layout|animazioni|tipografia)\b/i
    ].filter(pattern => pattern.test(prompt)).length
    const richUiTask = kind === 'website' && (prompt.length > 900 || richUiSignals >= 2)
    if ((mode === 'quality' || mode === 'auto') && richUiTask && qwen4Ready) {
      return {
        model: 'qwen4-35b-a3b',
        backend: 'llamacpp',
        reason: 'Rich UI task: Qwen4 preserves layout and visual design quality'
      }
    }

    if (mode === 'auto') {
      const adaptiveCandidates = kind === 'website' || kind === 'execution' || kind === 'coding'
        ? ['qwen2.5-coder:7b', 'qwen2.5-coder:3b'].filter(has)
        : ['gemma3:4b', 'llama3.2:3b'].filter(has)
      const adaptive = modelPerformance.chooseBest(
        adaptiveCandidates,
        kind,
        {
          'qwen2.5-coder:7b': 1.2,
          'qwen2.5-coder:3b': 1,
          'gemma3:4b': 1.2,
          'llama3.2:3b': 1
        }
      )
      if (adaptive) {
        return {
          model: adaptive.model,
          backend: 'ollama',
          reason: `Adaptive local choice (score ${adaptive.score.toFixed(2)})`
        }
      }
    }

    // Dopo una fase di pianificazione/tool, l'esecuzione del codice passa
    // al coder più efficiente, anche nello stesso task.
    if (kind === 'execution') {
      if (has('qwen2.5-coder:7b')) return { model: 'qwen2.5-coder:7b', backend: 'ollama', reason: 'Execution phase: Coder 7B applies the plan faster' }
      if (has('qwen2.5-coder:3b')) return { model: 'qwen2.5-coder:3b', backend: 'ollama', reason: 'Execution phase: Coder 3B fallback' }
    }

    if (kind === 'writing') {
      if (has('gemma3:4b')) return { model: 'gemma3:4b', backend: 'ollama', reason: 'Gemma is better suited to natural writing' }
      if (has('llama3.2:3b')) return { model: 'llama3.2:3b', backend: 'ollama', reason: 'General-purpose Writing fallback' }
    }

    if (kind === 'website') {
      if (has('qwen2.5-coder:7b')) return { model: 'qwen2.5-coder:7b', backend: 'ollama', reason: 'Coder 7B is faster for large HTML/CSS/JS output' }
      if (has('qwen2.5-coder:3b')) return { model: 'qwen2.5-coder:3b', backend: 'ollama', reason: 'Coder 3B is the fastest available frontend generator' }
    }

    const complexReview = /\b(architecture|analyze|analyse|audit|complex debug|review|security|plan|design|complex refactor|architettura|analizza|debug complesso|revisione|sicurezza|pianifica|progetta|refactor complesso)\b/i.test(normalized)
    const simpleToolTask = /\b(read|list|search|run|execute|show|explain|leggi|elenca|cerca|esegui|mostra|spiega)\b/i.test(normalized) && prompt.length < 600

    if (mode === 'quality' && qwen4Ready) {
      return { model: 'qwen4-35b-a3b', backend: 'llamacpp', reason: 'Quality profile: Qwen4 for reasoning and review' }
    }
    if (mode === 'auto' && complexReview && qwen4Ready) {
      return { model: 'qwen4-35b-a3b', backend: 'llamacpp', reason: 'Complex task: Qwen4 provides stronger reasoning' }
    }
    if (simpleToolTask && has('llama3.2:3b')) {
      return { model: 'llama3.2:3b', backend: 'ollama', reason: 'Short/tool task: Llama 3B reduces latency' }
    }
    if (has('qwen2.5-coder:7b')) {
      return { model: 'qwen2.5-coder:7b', backend: 'ollama', reason: 'General coding: best speed/quality balance' }
    }
    if (has('qwen2.5-coder:3b')) {
      return { model: 'qwen2.5-coder:3b', backend: 'ollama', reason: 'Fast coding fallback' }
    }
    if (has('llama3.2:3b')) {
      return { model: 'llama3.2:3b', backend: 'ollama', reason: 'Available local fallback' }
    }
    if (qwen4Ready) {
      return { model: 'qwen4-35b-a3b', backend: 'llamacpp', reason: 'Only compatible model available' }
    }

    throw new Error('No compatible local model is available')
  }

  private async getOllamaModels(): Promise<Set<string>> {
    try {
      const response = await fetch('http://127.0.0.1:11434/api/tags')
      if (!response.ok) return new Set()
      const data = await response.json() as { models?: Array<{ name: string }> }
      return new Set((data.models || []).map(model => model.name))
    } catch {
      return new Set()
    }
  }

  private async activateOllama(
    model: string,
    current: EngineConfig,
    reason: string
  ): Promise<RoutingDecision> {
    const qwenWasRunning = await this.isQwen4Running()
    if (qwenWasRunning) {
      await this.stopQwen4Safely()
      backendManager.stopBackend()
    }
    await this.unloadOllamaModelsExcept(model)

    if (current.port === 11434 && current.modelName === model && !qwenWasRunning) {
      return { model, backend: 'ollama', switched: false, reason }
    }

    engineManager.configure({
      ...current,
      baseUrl: 'http://127.0.0.1',
      port: 11434,
      modelName: model,
      contextLength: model === 'llama3.2:3b' ? 8192 : 16384,
      maxTokens: Math.min(current.maxTokens || 4096, 4096)
    })
    await engineManager.checkHealth()
    return { model, backend: 'ollama', switched: true, reason }
  }

  private async activateQwen4(current: EngineConfig, reason: string): Promise<RoutingDecision> {
    if (await this.isQwen4Running()) {
      await this.getVerifiedQwen4Pid()
      await this.unloadOllamaModelsExcept(null)
      if (current.port !== 8080 || current.modelName !== 'qwen4-35b-a3b') {
        engineManager.configure({
          ...current,
          baseUrl: 'http://127.0.0.1',
          port: 8080,
          modelName: 'qwen4-35b-a3b',
          contextLength: 8192,
          maxTokens: 4096
        })
      }
      return { model: 'qwen4-35b-a3b', backend: 'llamacpp', switched: false, reason }
    }

    await this.unloadOllamaModelsExcept(null)
    backendManager.stopBackend()

    const config: BackendConfig = {
      type: 'llamacpp',
      endpoint: 'http://127.0.0.1',
      port: 8080,
      modelName: 'qwen4-35b-a3b',
      modelPath: QWEN4_SHARD1,
      contextLength: 8192,
      maxTokens: 4096,
      gpuLayers: 35,
      threads: 8
    }
    const result = await backendManager.startBackend(config)
    if (!result.success) throw new Error(result.error || 'Unable to start Qwen4')

    engineManager.configure({
      ...current,
      baseUrl: config.endpoint,
      port: config.port,
      modelName: config.modelName,
      contextLength: config.contextLength,
      maxTokens: config.maxTokens
    })
    await engineManager.checkHealth()
    return { model: config.modelName, backend: 'llamacpp', switched: true, reason }
  }

  private async unloadOllamaModelsExcept(keepModel: string | null): Promise<void> {
    try {
      const response = await fetch('http://127.0.0.1:11434/api/ps')
      if (!response.ok) return
      const data = await response.json() as { models?: Array<{ name?: string; model?: string }> }
      const loaded = (data.models || [])
        .map(model => model.name || model.model)
        .filter((name): name is string => !!name && name !== keepModel)

      for (const model of loaded) {
        const unload = await fetch('http://127.0.0.1:11434/api/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, keep_alive: 0, stream: false })
        })
        if (!unload.ok) throw new Error(`Unable to unload ${model}: HTTP ${unload.status}`)
      }

      for (let attempt = 0; attempt < 20; attempt++) {
        const check = await fetch('http://127.0.0.1:11434/api/ps')
        const current = await check.json() as { models?: Array<{ name?: string; model?: string }> }
        const unwanted = (current.models || []).some(model => {
          const name = model.name || model.model
          return !!name && name !== keepModel
        })
        if (!unwanted) return
        await new Promise(resolve => setTimeout(resolve, 100))
      }
      throw new Error('One or more Ollama models are still resident in memory')
    } catch (error) {
      if ((error as Error).message.includes('still resident') || (error as Error).message.includes('Unable to unload')) throw error
      // Ollama non attivo: nessun modello Ollama da scaricare.
    }
  }

  private async getVerifiedQwen4Pid(): Promise<number> {
    const { stdout } = await execFileAsync('/usr/sbin/lsof', ['-t', '-iTCP:8080', '-sTCP:LISTEN'])
    const pid = Number(stdout.trim().split('\n')[0])
    if (!Number.isInteger(pid) || pid <= 0) throw new Error('Invalid Qwen4 PID')
    const command = (await execFileAsync('/bin/ps', ['-p', String(pid), '-o', 'command='])).stdout.trim()
    if (!command.includes('llama-server') || (!command.includes(QWEN4_SHARD1) && !command.includes(LEGACY_QWEN4_SHARD1))) {
      throw new Error('The active Qwen4 server does not match the verified model')
    }
    return pid
  }

  private async isQwen4Running(): Promise<boolean> {
    try {
      const response = await fetch('http://127.0.0.1:8080/v1/models', {
        headers: { Authorization: 'Bearer local' },
        signal: AbortSignal.timeout(1500)
      })
      if (!response.ok) return false
      const data = await response.json() as { data?: Array<{ id: string }> }
      return (data.data || []).some(model => model.id === 'qwen4-35b-a3b')
    } catch {
      return false
    }
  }

  private async stopQwen4Safely(): Promise<void> {
    if (llamaCppBackend.isActive()) {
      llamaCppBackend.stop()
      await this.waitForQwen4Stop()
      return
    }
    if (!await this.isQwen4Running()) return

    // Dopo un riavvio Electron il processo può essere ancora attivo ma non
    // più referenziato dal backend. Lo termina solo dopo verifica rigorosa
    // di PID, eseguibile e percorso del modello.
    const pid = await this.getVerifiedQwen4Pid()
    process.kill(pid, 'SIGTERM')
    await this.waitForQwen4Stop()
  }

  private async waitForQwen4Stop(): Promise<void> {
    for (let attempt = 0; attempt < 40; attempt++) {
      if (!await this.isQwen4Running()) return
      await new Promise(resolve => setTimeout(resolve, 250))
    }
    throw new Error('Qwen4 did not stop before timeout')
  }
}

export const modelRouter = new ModelRouter()
