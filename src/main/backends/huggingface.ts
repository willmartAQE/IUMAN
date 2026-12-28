/**
 * HuggingFace Model Downloader
 * Scarica modelli GGUF direttamente da HuggingFace
 */

import { createWriteStream, existsSync, mkdirSync, statSync, unlinkSync } from 'fs'
import { join, dirname } from 'path'
import { homedir } from 'os'
import type { DownloadProgress, ModelSource } from './types'

// Cartella per i modelli scaricati
const MODELS_DIR = join(homedir(), '.localgravity', 'models')

export class HuggingFaceDownloader {
  private abortController: AbortController | null = null
  private downloads: Map<string, DownloadProgress> = new Map()

  /**
   * Ottiene la lista dei modelli GGUF popolari da HuggingFace
   */
  getPopularModels(): ModelSource[] {
    return [
      {
        type: 'huggingface',
        name: 'Llama 3.2 3B Instruct (Q4_K_M)',
        url: 'https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf',
        size: 2_000_000_000
      },
      {
        type: 'huggingface',
        name: 'Llama 3.2 1B Instruct (Q4_K_M)',
        url: 'https://huggingface.co/bartowski/Llama-3.2-1B-Instruct-GGUF/resolve/main/Llama-3.2-1B-Instruct-Q4_K_M.gguf',
        size: 770_000_000
      },
      {
        type: 'huggingface',
        name: 'Phi 3.5 Mini (Q4_K_M)',
        url: 'https://huggingface.co/bartowski/Phi-3.5-mini-instruct-GGUF/resolve/main/Phi-3.5-mini-instruct-Q4_K_M.gguf',
        size: 2_200_000_000
      },
      {
        type: 'huggingface',
        name: 'Mistral 7B v0.3 (Q4_K_M)',
        url: 'https://huggingface.co/bartowski/Mistral-7B-Instruct-v0.3-GGUF/resolve/main/Mistral-7B-Instruct-v0.3-Q4_K_M.gguf',
        size: 4_400_000_000
      },
      {
        type: 'huggingface',
        name: 'Qwen 2.5 7B Instruct (Q4_K_M)',
        url: 'https://huggingface.co/bartowski/Qwen2.5-7B-Instruct-GGUF/resolve/main/Qwen2.5-7B-Instruct-Q4_K_M.gguf',
        size: 4_700_000_000
      },
      {
        type: 'huggingface',
        name: 'Gemma 2 9B IT (Q4_K_M)',
        url: 'https://huggingface.co/bartowski/gemma-2-9b-it-GGUF/resolve/main/gemma-2-9b-it-Q4_K_M.gguf',
        size: 5_900_000_000
      }
    ]
  }

  /**
   * Parsa un URL HuggingFace per estrarre repo e file
   * Es: https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf
   */
  parseHuggingFaceUrl(url: string): { repo: string; file: string } | null {
    const match = url.match(/huggingface\.co\/([^/]+\/[^/]+)\/resolve\/([^/]+)\/(.+)/)
    if (!match) return null
    
    return {
      repo: match[1],
      file: match[3]
    }
  }

  /**
   * Scarica un modello da HuggingFace
   */
  async downloadModel(
    url: string,
    name: string,
    onProgress: (progress: DownloadProgress) => void
  ): Promise<string> {
    // Crea la cartella modelli se non esiste
    if (!existsSync(MODELS_DIR)) {
      mkdirSync(MODELS_DIR, { recursive: true })
    }

    // Nome file locale
    const fileName = name.replace(/[^a-zA-Z0-9_-]/g, '_') + '.gguf'
    const localPath = join(MODELS_DIR, fileName)

    // Se esiste già, restituisci il percorso
    if (existsSync(localPath)) {
      onProgress({
        modelId: name,
        progress: 100,
        downloadedBytes: statSync(localPath).size,
        totalBytes: statSync(localPath).size,
        status: 'complete'
      })
      return localPath
    }

    this.abortController = new AbortController()
    const modelId = name

    try {
      const response = await fetch(url, {
        signal: this.abortController.signal,
        headers: {
          'User-Agent': 'LocalGravity/1.0'
        }
      })

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`)
      }

      const totalBytes = parseInt(response.headers.get('content-length') || '0')
      let downloadedBytes = 0

      // Crea file temporaneo
      const tempPath = localPath + '.tmp'
      const fileStream = createWriteStream(tempPath)

      const reader = response.body?.getReader()
      if (!reader) {
        throw new Error('Impossibile leggere lo stream')
      }

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        fileStream.write(Buffer.from(value))
        downloadedBytes += value.length

        const progress: DownloadProgress = {
          modelId,
          progress: totalBytes > 0 ? (downloadedBytes / totalBytes) * 100 : 0,
          downloadedBytes,
          totalBytes,
          status: 'downloading'
        }

        this.downloads.set(modelId, progress)
        onProgress(progress)
      }

      fileStream.end()

      // Rinomina il file temporaneo
      const fs = require('fs')
      fs.renameSync(tempPath, localPath)

      onProgress({
        modelId,
        progress: 100,
        downloadedBytes,
        totalBytes,
        status: 'complete'
      })

      return localPath

    } catch (error) {
      // Rimuovi file temporaneo se esiste
      const tempPath = localPath + '.tmp'
      if (existsSync(tempPath)) {
        unlinkSync(tempPath)
      }

      const errorMsg = (error as Error).name === 'AbortError' 
        ? 'Download annullato' 
        : (error as Error).message

      onProgress({
        modelId,
        progress: 0,
        downloadedBytes: 0,
        totalBytes: 0,
        status: 'error',
        error: errorMsg
      })

      throw error
    }
  }

  /**
   * Annulla il download corrente
   */
  cancelDownload(): void {
    if (this.abortController) {
      this.abortController.abort()
      this.abortController = null
    }
  }

  /**
   * Ottiene lo stato di un download
   */
  getDownloadProgress(modelId: string): DownloadProgress | undefined {
    return this.downloads.get(modelId)
  }

  /**
   * Elenca i modelli scaricati localmente
   */
  listDownloadedModels(): ModelSource[] {
    if (!existsSync(MODELS_DIR)) return []

    const fs = require('fs')
    const files = fs.readdirSync(MODELS_DIR).filter((f: string) => f.endsWith('.gguf'))

    return files.map((file: string) => ({
      type: 'local' as const,
      name: file.replace('.gguf', ''),
      path: join(MODELS_DIR, file),
      size: statSync(join(MODELS_DIR, file)).size,
      downloaded: true
    }))
  }

  /**
   * Elimina un modello scaricato
   */
  deleteModel(name: string): boolean {
    const fileName = name.replace(/[^a-zA-Z0-9_-]/g, '_') + '.gguf'
    const path = join(MODELS_DIR, fileName)
    
    if (existsSync(path)) {
      unlinkSync(path)
      return true
    }
    return false
  }

  /**
   * Ottiene il percorso della cartella modelli
   */
  getModelsDir(): string {
    return MODELS_DIR
  }
}

export const huggingfaceDownloader = new HuggingFaceDownloader()
