import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from 'fs'
import { join } from 'path'
import { homedir } from 'os'

export type PerformanceTask = 'coding' | 'execution' | 'website' | 'writing'

export interface ModelPerformanceEntry {
  model: string
  task: PerformanceTask
  samples: number
  successes: number
  failures: number
  averageTokensPerSecond: number
  speedSamples: number
  averageDurationSeconds: number
  lastUsedAt: number
}

interface PerformanceData {
  version: 1
  entries: ModelPerformanceEntry[]
}

const DATA_DIR = join(homedir(), '.iuman')
const DATA_PATH = join(DATA_DIR, 'model-performance.json')

class ModelPerformanceStore {
  private data: PerformanceData = this.load()

  record(
    model: string,
    task: PerformanceTask,
    result: { success: boolean; tokensPerSecond?: number; durationSeconds: number }
  ): void {
    let entry = this.data.entries.find(item => item.model === model && item.task === task)
    if (!entry) {
      entry = {
        model,
        task,
        samples: 0,
        successes: 0,
        failures: 0,
        averageTokensPerSecond: 0,
        speedSamples: 0,
        averageDurationSeconds: 0,
        lastUsedAt: Date.now()
      }
      this.data.entries.push(entry)
    }

    const previousSamples = entry.samples
    entry.samples++
    if (result.success) entry.successes++
    else entry.failures++
    entry.averageDurationSeconds = this.runningAverage(
      entry.averageDurationSeconds,
      result.durationSeconds,
      previousSamples
    )
    if (result.tokensPerSecond && result.tokensPerSecond > 0) {
      // La media TPS considera solo campioni che espongono una misura valida.
      const speedSamples = entry.speedSamples || 0
      entry.averageTokensPerSecond = this.runningAverage(
        entry.averageTokensPerSecond,
        result.tokensPerSecond,
        speedSamples
      )
      entry.speedSamples = speedSamples + 1
    }
    entry.lastUsedAt = Date.now()
    this.save()
  }

  get(model: string, task: PerformanceTask): ModelPerformanceEntry | undefined {
    return this.data.entries.find(item => item.model === model && item.task === task)
  }

  list(): ModelPerformanceEntry[] {
    return [...this.data.entries].sort((a, b) => b.lastUsedAt - a.lastUsedAt)
  }

  /**
   * Se almeno due candidati hanno campioni sufficienti, sceglie quello con
   * miglior combinazione tra affidabilità, velocità e qualità di base.
   * Restituisce undefined finché non esistono dati abbastanza solidi.
   */
  chooseBest(
    models: string[],
    task: PerformanceTask,
    qualityWeights: Record<string, number>
  ): { model: string; score: number } | undefined {
    const candidates = models
      .map(model => ({ model, stats: this.get(model, task) }))
      .filter(candidate => candidate.stats && candidate.stats.samples >= 2)

    if (candidates.length < 2) return undefined

    return candidates
      .map(({ model, stats }) => {
        const reliability = ((stats!.successes + 2) / (stats!.samples + 3))
        const speed = Math.max(stats!.averageTokensPerSecond, 1)
        const quality = qualityWeights[model] || 1
        // Radice della velocità: evita che un modello molto veloce ma meno
        // accurato domini completamente qualità e affidabilità.
        return { model, score: reliability * Math.sqrt(speed) * quality }
      })
      .sort((a, b) => b.score - a.score)[0]
  }

  private runningAverage(current: number, next: number, previousSamples: number): number {
    return ((current * previousSamples) + next) / (previousSamples + 1)
  }

  private load(): PerformanceData {
    try {
      if (existsSync(DATA_PATH)) {
        const parsed = JSON.parse(readFileSync(DATA_PATH, 'utf-8')) as PerformanceData
        if (parsed.version === 1 && Array.isArray(parsed.entries)) return parsed
      }
    } catch (error) {
      console.warn('[ModelPerformance] Unable to read statistics:', error)
    }
    return { version: 1, entries: [] }
  }

  private save(): void {
    try {
      mkdirSync(DATA_DIR, { recursive: true })
      const temporaryPath = `${DATA_PATH}.tmp`
      writeFileSync(temporaryPath, JSON.stringify(this.data, null, 2), 'utf-8')
      renameSync(temporaryPath, DATA_PATH)
    } catch (error) {
      console.warn('[ModelPerformance] Unable to save statistics:', error)
    }
  }
}

export const modelPerformance = new ModelPerformanceStore()
