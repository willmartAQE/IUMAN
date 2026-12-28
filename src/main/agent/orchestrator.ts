/**
 * Agent Orchestrator - Gestisce il loop di tool-calling con streaming.
 * Coordina LLM, tools e comunicazioni con il renderer.
 */

import { BrowserWindow } from 'electron'
import { engineManager } from '../engine'
import { toolsManager } from '../tools'
import type { ChatMessage } from '../engine/types'

interface ToolCall {
  id: string
  function: {
    name: string
    arguments: string
  }
}

interface AgentState {
  messages: ChatMessage[]
  pendingToolCalls: ToolCall[]
  isRunning: boolean
}

/**
 * Orchestratore dell'agente.
 */
class AgentOrchestrator {
  private state: AgentState = {
    messages: [],
    pendingToolCalls: [],
    isRunning: false
  }

  /**
   * Esegue una richiesta all'agente con tool-calling.
   */
  async execute(
    userMessage: string,
    onToken: (token: string) => void,
    onComplete: () => void,
    onError: (error: string) => void,
    onToolCall: (toolName: string, args: Record<string, unknown>) => void,
    onToolResult: (toolName: string, result: Record<string, unknown>) => void
  ): Promise<void> {
    if (this.state.isRunning) {
      onError('Agente già in esecuzione')
      return
    }

    this.state.isRunning = true

    // Aggiungi messaggio utente
    this.state.messages.push({
      role: 'user',
      content: userMessage
    })

    try {
      await this.runLoop(onToken, onComplete, onError, onToolCall, onToolResult)
    } catch (error) {
      onError((error as Error).message)
    } finally {
      this.state.isRunning = false
    }
  }

  /**
   * Loop principale: chiama LLM, esegue tools, ripete.
   */
  private async runLoop(
    onToken: (token: string) => void,
    onComplete: () => void,
    onError: (error: string) => void,
    onToolCall: (toolName: string, args: Record<string, unknown>) => void,
    onToolResult: (toolName: string, result: Record<string, unknown>) => void
  ): Promise<void> {
    const maxIterations = 10 // Previene loop infiniti
    let iteration = 0

    while (iteration < maxIterations) {
      iteration++

      // Prepara il contesto per il modello
      const systemPrompt = this.buildSystemPrompt()
      const messagesForLLM: ChatMessage[] = [
        { role: 'system', content: systemPrompt },
        ...this.state.messages
      ]

      // Chiama il LLM
      let assistantContent = ''
      let toolCalls: ToolCall[] = []

      await this.callLLMWithTools(
        messagesForLLM,
        (token) => {
          assistantContent += token
          onToken(token)
        },
        (calls) => {
          toolCalls = calls
        }
      )

      // Se ci sono tool calls, eseguili
      if (toolCalls.length > 0) {
        // Aggiungi messaggio assistente con tool calls
        this.state.messages.push({
          role: 'assistant',
          content: assistantContent || null,
          tool_calls: toolCalls.map(tc => ({
            id: tc.id,
            type: 'function',
            function: tc.function
          }))
        } as unknown as ChatMessage)

        // Esegui ogni tool
        for (const toolCall of toolCalls) {
          const toolName = toolCall.function.name
          let args: Record<string, unknown> = {}
          
          try {
            args = JSON.parse(toolCall.function.arguments)
          } catch {
            args = {}
          }

          onToolCall(toolName, args)

          // Esegui il tool
          const result = await this.executeTool(toolName, args)
          onToolResult(toolName, result as Record<string, unknown>)

          // Aggiungi risultato ai messaggi
          this.state.messages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: JSON.stringify(result)
          } as unknown as ChatMessage)
        }

        // Continua il loop per far processare i risultati al LLM
        continue
      }

      // Se non ci sono tool calls, abbiamo finito
      if (assistantContent) {
        this.state.messages.push({
          role: 'assistant',
          content: assistantContent
        })
      }

      onComplete()
      return
    }

    onError('Raggiunto limite massimo di iterazioni')
  }

  /**
   * Costruisce il system prompt.
   */
  private buildSystemPrompt(): string {
    const workspace = toolsManager.getWorkspace()
    
    return `Sei un assistente AI integrato in LocalGravity IDE. Aiuti l'utente con:
- Scrittura e modifica di codice
- Analisi di file nel progetto
- Esecuzione di comandi
- Spiegazioni tecniche

${workspace ? `Workspace corrente: ${workspace}` : 'Nessun workspace aperto.'}

Quando devi creare o modificare file, usa i tool disponibili:
- read_file: per leggere un file
- write_file: per creare/sovrascrivere un file
- list_directory: per esplorare le cartelle
- search_code: per cercare nel codice
- run_command: per eseguire comandi shell

Rispondi sempre in italiano. Sii conciso ma completo.`
  }

  /**
   * Chiama il LLM con supporto per tool calling.
   */
  private async callLLMWithTools(
    messages: ChatMessage[],
    onToken: (token: string) => void,
    onToolCalls: (calls: ToolCall[]) => void
  ): Promise<void> {
    // Per ora facciamo streaming normale
    // Il tool calling richiede supporto dal server LLM
    // Ollama lo supporta parzialmente
    
    const config = engineManager.getConfig()
    if (!config) throw new Error('Configurazione mancante')

    const endpoint = `${config.baseUrl}:${config.port}`
    
    // Per Ollama, usiamo l'API nativa
    const isOllama = config.port === 11434
    
    if (isOllama) {
      // Converti messaggi in prompt
      const prompt = messages.map(m => {
        if (m.role === 'system') return `System: ${m.content}`
        if (m.role === 'user') return `User: ${m.content}`
        if (m.role === 'assistant') return `Assistant: ${m.content}`
        return ''
      }).join('\n\n')

      const response = await fetch(`${endpoint}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: config.modelName,
          prompt: prompt,
          stream: true
        })
      })

      if (!response.ok) throw new Error(`Errore LLM: ${response.status}`)

      const reader = response.body?.getReader()
      if (!reader) throw new Error('Impossibile leggere risposta')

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
            const data = JSON.parse(line)
            if (data.response) onToken(data.response)
            if (data.done) return
          } catch { /* ignore */ }
        }
      }
    } else {
      // Per server OpenAI-compatible
      const response = await fetch(`${endpoint}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: config.modelName,
          messages: messages.map(m => ({ role: m.role, content: m.content })),
          max_tokens: config.maxTokens,
          stream: true
        })
      })

      if (!response.ok) throw new Error(`Errore LLM: ${response.status}`)

      const reader = response.body?.getReader()
      if (!reader) throw new Error('Impossibile leggere risposta')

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
          if (data === '[DONE]') return
          try {
            const chunk = JSON.parse(data)
            const content = chunk.choices?.[0]?.delta?.content
            if (content) onToken(content)
          } catch { /* ignore */ }
        }
      }
    }
  }

  /**
   * Esegue un tool.
   */
  private async executeTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    switch (name) {
      case 'read_file':
        return toolsManager.readFile(args.path as string)
      
      case 'write_file':
        return toolsManager.writeFile(args.path as string, args.content as string)
      
      case 'list_directory':
        return toolsManager.listDirectory(args.path as string || '.')
      
      case 'search_code':
        return toolsManager.searchCode(args.query as string, args.path as string || '.')
      
      case 'run_command':
        return toolsManager.runCommand(args.command as string, args.timeout as number || 30000)
      
      default:
        return { success: false, error: `Tool sconosciuto: ${name}` }
    }
  }

  /**
   * Resetta lo stato.
   */
  reset(): void {
    this.state = {
      messages: [],
      pendingToolCalls: [],
      isRunning: false
    }
  }

  /**
   * Verifica se è in esecuzione.
   */
  isActive(): boolean {
    return this.state.isRunning
  }
}

// Singleton
export const agentOrchestrator = new AgentOrchestrator()
