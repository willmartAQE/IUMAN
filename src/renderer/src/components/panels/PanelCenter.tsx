import { useAppStore } from '../../store'
import { useState, useRef, useEffect } from 'react'

interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: number
}

/**
 * Pannello centrale: chat agente + pannello artefatti.
 * M0: chat funzionante con UI, invio messaggi, placeholder per streaming.
 */
export function PanelCenter(): JSX.Element {
  const { centerPanelTab, setCenterPanelTab } = useAppStore()

  return (
    <div className="flex flex-col h-full bg-lg-bg">
      {/* Tab header */}
      <div className="flex items-center border-b border-lg-border flex-shrink-0">
        <button
          onClick={() => setCenterPanelTab('chat')}
          className={`px-4 py-2 text-xs font-medium transition-colors ${
            centerPanelTab === 'chat'
              ? 'text-lg-text border-b-2 border-lg-accent'
              : 'text-lg-text-dim hover:text-lg-text'
          }`}
        >
          💬 Chat
        </button>
        <button
          onClick={() => setCenterPanelTab('artifacts')}
          className={`px-4 py-2 text-xs font-medium transition-colors ${
            centerPanelTab === 'artifacts'
              ? 'text-lg-text border-b-2 border-lg-accent'
              : 'text-lg-text-dim hover:text-lg-text'
          }`}
        >
          📋 Artefatti
        </button>
      </div>

      {/* Contenuto tab */}
      <div className="flex-1 overflow-hidden">
        {centerPanelTab === 'chat' ? <ChatPanel /> : <ArtifactsPanel />}
      </div>
    </div>
  )
}

/**
 * Pannello chat con input e lista messaggi.
 */
function ChatPanel(): JSX.Element {
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const handleSend = async (): Promise<void> => {
    if (!input.trim() || isLoading) return

    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: 'user',
      content: input.trim(),
      timestamp: Date.now()
    }

    setMessages((prev) => [...prev, userMessage])
    setInput('')
    setIsLoading(true)

    // M0: risposta placeholder. In M1 verrà collegato all'engine locale.
    setTimeout(() => {
      const assistantMessage: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content:
          'Ciao! Sono LocalGravity, il tuo assistente locale. L\'engine LLM verrà collegato nella Milestone 1. Per ora sono un placeholder funzionante.',
        timestamp: Date.now()
      }
      setMessages((prev) => [...prev, assistantMessage])
      setIsLoading(false)
    }, 800)
  }

  const handleKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  return (
    <div className="flex flex-col h-full">
      {/* Lista messaggi */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {messages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full text-center animate-fade-in">
            <div className="text-3xl mb-3">🤖</div>
            <p className="text-sm text-lg-text-dim">
              Scrivi un messaggio per iniziare la conversazione.
            </p>
            <p className="text-xs text-lg-text-dim mt-1">
              L'agente locale risponderà usando il modello configurato.
            </p>
          </div>
        )}

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} animate-fade-in`}
          >
            <div
              className={`max-w-[85%] rounded-xl px-3 py-2 text-sm leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-lg-accent text-white'
                  : 'bg-lg-surface2 text-lg-text border border-lg-border'
              }`}
            >
              {msg.content}
            </div>
          </div>
        ))}

        {isLoading && (
          <div className="flex justify-start animate-fade-in">
            <div className="bg-lg-surface2 border border-lg-border rounded-xl px-3 py-2">
              <div className="flex gap-1">
                <span className="w-2 h-2 bg-lg-text-dim rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                <span className="w-2 h-2 bg-lg-text-dim rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                <span className="w-2 h-2 bg-lg-text-dim rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input area */}
      <div className="flex-shrink-0 border-t border-lg-border p-3">
        <div className="flex items-end gap-2 bg-lg-surface rounded-xl border border-lg-border p-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Scrivi un messaggio... (Invio per inviare, Shift+Invio per nuova riga)"
            className="flex-1 bg-transparent text-sm text-lg-text placeholder-lg-text-dim resize-none outline-none min-h-[36px] max-h-[120px]"
            rows={1}
          />
          <button
            onClick={handleSend}
            disabled={!input.trim() || isLoading}
            className="flex-shrink-0 px-3 py-1.5 bg-lg-accent hover:bg-lg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-medium rounded-lg transition-colors"
          >
            Invia
          </button>
        </div>
        <div className="flex items-center gap-2 mt-1.5 px-1">
          <span className="text-[10px] text-lg-text-dim">
            📎 Allegati (M2) • 🖥️ Screenshot (M2)
          </span>
        </div>
      </div>
    </div>
  )
}

/**
 * Pannello artefatti: mostra piano, task list, riepilogo lavoro.
 * M0: placeholder.
 */
function ArtifactsPanel(): JSX.Element {
  return (
    <div className="flex flex-col items-center justify-center h-full text-center px-4 animate-fade-in">
      <div className="text-3xl mb-3">📋</div>
      <p className="text-sm text-lg-text-dim mb-1">Pannello Artefatti</p>
      <p className="text-xs text-lg-text-dim leading-relaxed">
        Qui l'agente mostrerà il piano di lavoro, la lista task e il riepilogo
        delle attività in corso. Disponibile dalla Milestone 3.
      </p>
    </div>
  )
}
