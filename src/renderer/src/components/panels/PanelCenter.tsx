import { useAppStore, type ChatMessage } from '../../store'
import { CodeEditor } from '../editor/CodeEditor'
import { BrowserPanel } from './BrowserPanel'
import { WritingPanel } from './WritingPanel'
import { useState, useEffect, useCallback, useRef } from 'react'

/**
 * Pannello centrale: cambia contenuto in base alla modalità
 */
export function PanelCenter(): JSX.Element {
  const { mode } = useAppStore()
  
  switch (mode) {
    case 'browser':
      return <BrowserPanel />
    case 'writing':
      return <WritingPanel />
    case 'coding':
    default:
      return <CodingPanel />
  }
}

/**
 * Modalità Coding: Editor + Chat
 */
function CodingPanel(): JSX.Element {
  const { openFiles, activeFilePath, closeFile, setActiveFile, updateFileContent, engineStatus, workspacePath } = useAppStore()
  
  const activeFile = openFiles.find(f => f.path === activeFilePath)
  const hasOpenFiles = openFiles.length > 0

  return (
    <div className="flex flex-col h-full bg-lg-bg">
      {/* Tab bar per file aperti */}
      {hasOpenFiles && (
        <div className="flex items-center bg-lg-surface border-b border-lg-border overflow-x-auto flex-shrink-0">
          {openFiles.map((file) => (
            <div
              key={file.path}
              className={`flex items-center gap-1.5 px-3 py-2 border-r border-lg-border cursor-pointer group min-w-0 ${
                activeFilePath === file.path
                  ? 'bg-lg-bg text-lg-text'
                  : 'text-lg-text-dim hover:text-lg-text hover:bg-lg-surface2'
              }`}
              onClick={() => setActiveFile(file.path)}
            >
              <span className="text-xs truncate max-w-[120px]">{file.name}</span>
              {file.isDirty && <span className="text-xs text-lg-warning">●</span>}
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  closeFile(file.path)
                }}
                className="text-lg-text-dim hover:text-lg-text opacity-0 group-hover:opacity-100 ml-1"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      
      {/* Editor (se ci sono file aperti) */}
      {hasOpenFiles && activeFile && (
        <div className="h-[50%] min-h-[200px] border-b border-lg-border relative">
          <CodeEditor
            filePath={activeFile.path}
            content={activeFile.content}
            onChange={(content) => updateFileContent(activeFile.path, content)}
          />
          {/* Toolbar editor */}
          <div className="absolute top-2 right-2 flex items-center gap-2">
            {activeFile.isDirty && (
              <button
                onClick={async () => {
                  const result = await window.localgravity.writeFile(activeFile.path, activeFile.content)
                  if (result.success) {
                    useAppStore.getState().markFileDirty(activeFile.path, false)
                  }
                }}
                className="px-2 py-1 bg-lg-accent text-white text-xs rounded hover:bg-lg-accent-hover"
              >
                Salva
              </button>
            )}
          </div>
        </div>
      )}
      
      {/* Chat */}
      <div className={`flex-1 min-h-[200px] ${hasOpenFiles ? '' : 'flex-1'}`}>
        <ChatPanel activeFile={activeFile} />
      </div>
    </div>
  )
}

/**
 * Chat Panel con supporto multi-turn
 */
function ChatPanel({ activeFile }: { activeFile?: { path: string; name: string; content: string; isDirty: boolean } }): JSX.Element {
  const { 
    refreshFileTree, 
    engineStatus,
    conversations,
    activeConversationId,
    loadConversations,
    createConversation,
    deleteConversation,
    setActiveConversation,
    addMessage,
    conversationsLoaded
  } = useAppStore()
  
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [streamingContent, setStreamingContent] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [showSidebar, setShowSidebar] = useState(true)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  // Trova la conversazione attiva
  const activeConversation = conversations.find(c => c.id === activeConversationId)

  // Carica conversazioni all'avvio
  useEffect(() => {
    if (!conversationsLoaded) {
      loadConversations()
    }
  }, [conversationsLoaded, loadConversations])

  useEffect(() => { 
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }) 
  }, [activeConversation?.messages, streamingContent])

  useEffect(() => {
    const unsubToken = window.localgravity.onChatToken((token) => setStreamingContent((p) => p + token))
    
    const unsubComplete = window.localgravity.onChatComplete(async () => {
      const prev = streamingContent
      setStreamingContent('')
      
      if (prev && activeConversationId) {
        // Salva il messaggio assistant nella conversazione
        await addMessage(activeConversationId, {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: prev,
          timestamp: Date.now()
        })
        
        // Esegui comandi se presenti
        const commands = parseCommands(prev)
        for (const cmd of commands) {
          if (cmd.type === 'create_file' && cmd.path && cmd.content) {
            const result = await window.localgravity.writeFile(cmd.path, cmd.content)
            if (result.success) {
              refreshFileTree()
              // Apri il file appena creato
              useAppStore.getState().openFile({
                path: cmd.path,
                name: cmd.path.split('/').pop() || cmd.path,
                content: cmd.content,
                isDirty: false
              })
            }
          } else if (cmd.type === 'open_file' && cmd.path) {
            // Apri un file esistente
            const result = await window.localgravity.readFile(cmd.path)
            if (result.success && result.data) {
              useAppStore.getState().openFile({
                path: cmd.path,
                name: cmd.path.split('/').pop() || cmd.path,
                content: result.data.content,
                isDirty: false
              })
            }
          } else if (cmd.type === 'edit_file' && cmd.path && cmd.content) {
            // Modifica un file esistente
            const result = await window.localgravity.writeFile(cmd.path, cmd.content)
            if (result.success) {
              refreshFileTree()
              // Aggiorna il file se è quello attivo
              if (useAppStore.getState().activeFilePath === cmd.path) {
                useAppStore.getState().updateFileContent(cmd.path, cmd.content)
                useAppStore.getState().markFileDirty(cmd.path, false)
              }
            }
          }
        }
      }
      setIsLoading(false)
    })
    
    const unsubError = window.localgravity.onChatError(() => { 
      setStreamingContent(''); 
      setIsLoading(false) 
    })
    
    return () => { 
      unsubToken(); 
      unsubComplete(); 
      unsubError() 
    }
  }, [activeConversationId, addMessage, refreshFileTree, streamingContent])

  const handleSend = useCallback(async (): Promise<void> => {
    if (!input.trim() || isLoading || !engineStatus.running || !engineStatus.modelLoaded) return
    
    // Crea una nuova conversazione se non ce n'è una attiva
    let conversationId = activeConversationId
    if (!conversationId) {
      conversationId = await createConversation()
    }
    
    const userMessage: ChatMessage = { 
      id: crypto.randomUUID(), 
      role: 'user', 
      content: input.trim(), 
      timestamp: Date.now() 
    }
    
    // Aggiungi il messaggio utente alla conversazione
    await addMessage(conversationId, userMessage)
    setInput('')
    setIsLoading(true)
    setStreamingContent('')
    
    // Prepara i messaggi per l'API (include tutta la cronologia)
    const conversation = useAppStore.getState().conversations.find(c => c.id === conversationId)
    const apiMessages = [
      ...(conversation?.messages.map((m) => ({ role: m.role, content: m.content })) || []),
      { role: 'user' as const, content: userMessage.content }
    ]
    
    try { 
      await window.localgravity.sendChat(apiMessages) 
    } catch (e) { 
      console.error(e)
      setIsLoading(false) 
    }
  }, [input, isLoading, engineStatus, activeConversationId, createConversation, addMessage])

  const handleStop = useCallback(async (): Promise<void> => {
    setIsLoading(false)
    if (streamingContent && activeConversationId) {
      await addMessage(activeConversationId, {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: streamingContent + ' [interrotto]',
        timestamp: Date.now()
      })
      setStreamingContent('')
    }
  }, [streamingContent, activeConversationId, addMessage])

  const handleCopy = useCallback(async (content: string, id: string) => {
    try { 
      await navigator.clipboard.writeText(content)
      setCopiedId(id)
      setTimeout(() => setCopiedId(null), 2000)
    } catch {}
  }, [])

  const handleNewChat = useCallback(async () => {
    await createConversation()
  }, [createConversation])

  const handleDeleteConversation = useCallback(async (id: string) => {
    await deleteConversation(id)
  }, [deleteConversation])

  const isEngineReady = engineStatus.running && engineStatus.modelLoaded
  const messages = activeConversation?.messages || []

  return (
    <div className="flex h-full">
      {/* Sidebar conversazioni */}
      {showSidebar && (
        <div className="w-48 flex-shrink-0 bg-lg-surface border-r border-lg-border flex flex-col">
          <div className="flex items-center justify-between px-3 py-2 border-b border-lg-border">
            <span className="text-xs font-medium text-lg-text-dim">Chat</span>
            <button 
              onClick={handleNewChat}
              className="text-xs text-lg-accent hover:text-lg-accent-hover"
            >
              + Nuova
            </button>
          </div>
          
          <div className="flex-1 overflow-y-auto">
            {conversations.length === 0 && (
              <div className="px-3 py-4 text-center">
                <p className="text-xs text-lg-text-dim">Nessuna conversazione</p>
                <button 
                  onClick={handleNewChat}
                  className="mt-2 text-xs text-lg-accent hover:underline"
                >
                  Inizia una chat
                </button>
              </div>
            )}
            
            {conversations.map((conv) => (
              <div
                key={conv.id}
                className={`group flex items-center gap-1 px-3 py-2 cursor-pointer border-b border-lg-border ${
                  activeConversationId === conv.id
                    ? 'bg-lg-surface2 text-lg-text'
                    : 'text-lg-text-dim hover:bg-lg-surface2 hover:text-lg-text'
                }`}
                onClick={() => setActiveConversation(conv.id)}
              >
                <span className="text-xs truncate flex-1">{conv.title}</span>
                <button
                  onClick={async (e) => {
                    e.stopPropagation()
                    await handleDeleteConversation(conv.id)
                  }}
                  className="text-xs text-lg-text-dim hover:text-lg-error opacity-0 group-hover:opacity-100"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Chat principale */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2 border-b border-lg-border bg-lg-surface flex-shrink-0">
          <div className="flex items-center gap-2">
            <button 
              onClick={() => setShowSidebar(!showSidebar)}
              className="text-xs text-lg-text-dim hover:text-lg-text"
            >
              {showSidebar ? '◀' : '▶'}
            </button>
            <span className="text-xs font-medium text-lg-text-dim">
              {activeConversation?.title || 'Nuova chat'}
            </span>
          </div>
          <span className="text-[10px] text-lg-text-dim">{engineStatus.modelName || 'Nessun modello'}</span>
        </div>
        
        {/* Messaggi */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {messages.length === 0 && !streamingContent && !isEngineReady && (
            <div className="flex flex-col items-center justify-center h-full text-center">
              <div className="text-2xl mb-2">⚠️</div>
              <p className="text-sm text-lg-text-dim">Engine non connesso. Avvia Ollama.</p>
            </div>
          )}
          
          {messages.length === 0 && isEngineReady && (
            <div className="flex flex-col items-center justify-center h-full text-center">
              <div className="text-2xl mb-2">💬</div>
              <p className="text-sm text-lg-text-dim">Inizia una nuova conversazione</p>
            </div>
          )}
          
          {messages.map((msg) => (
            <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} group`}>
              <div className={`max-w-[85%] rounded-xl px-3 py-2 text-sm relative ${
                msg.role === 'user' 
                  ? 'bg-lg-accent text-white' 
                  : 'bg-lg-surface2 text-lg-text border border-lg-border'
              }`}>
                <MessageContent content={msg.content} />
                {msg.role === 'assistant' && (
                  <button 
                    onClick={() => handleCopy(msg.content, msg.id)} 
                    className={`absolute -right-2 -top-2 w-6 h-6 rounded-full bg-lg-surface border text-xs opacity-0 group-hover:opacity-100 ${
                      copiedId === msg.id ? 'text-lg-success' : 'text-lg-text-dim'
                    }`}
                  >
                    {copiedId === msg.id ? '✓' : '📋'}
                  </button>
                )}
              </div>
            </div>
          ))}
          
          {streamingContent && (
            <div className="flex justify-start">
              <div className="max-w-[85%] rounded-xl px-3 py-2 text-sm bg-lg-surface2 text-lg-text border border-lg-border">
                <MessageContent content={streamingContent} />
                <span className="inline-block w-1 h-4 bg-lg-accent ml-0.5 animate-pulse" />
              </div>
            </div>
          )}
          
          {isLoading && !streamingContent && (
            <div className="flex justify-start">
              <div className="bg-lg-surface2 border rounded-xl px-3 py-2">
                <div className="flex gap-1">
                  <span className="w-2 h-2 bg-lg-text-dim rounded-full animate-bounce" />
                  <span className="w-2 h-2 bg-lg-text-dim rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                  <span className="w-2 h-2 bg-lg-text-dim rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                </div>
              </div>
            </div>
          )}
          
          <div ref={messagesEndRef} />
        </div>
        
        {/* Input */}
        <div className="flex-shrink-0 border-t border-lg-border p-3">
          {/* Quick actions per file aperto */}
          {activeFile && !isLoading && isEngineReady && (
            <div className="flex items-center gap-2 mb-2">
              <button
                onClick={() => setInput(`Analizza il file ${activeFile.name} e suggerisci miglioramenti:\n\n\`\`\`\n${activeFile.content.slice(0, 2000)}${activeFile.content.length > 2000 ? '...' : ''}\n\`\`\``)}
                className="px-2 py-1 bg-lg-surface2 text-xs text-lg-text rounded hover:bg-lg-border"
              >
                📝 Analizza file
              </button>
              <button
                onClick={() => setInput(`Spiega cosa fa questo codice:\n\n\`\`\`\n${activeFile.content.slice(0, 2000)}${activeFile.content.length > 2000 ? '...' : ''}\n\`\`\``)}
                className="px-2 py-1 bg-lg-surface2 text-xs text-lg-text rounded hover:bg-lg-border"
              >
                💡 Spiega codice
              </button>
              <button
                onClick={() => setInput(`Rifattorizza e migliora questo codice:\n\n\`\`\`\n${activeFile.content.slice(0, 2000)}${activeFile.content.length > 2000 ? '...' : ''}\n\`\`\``)}
                className="px-2 py-1 bg-lg-surface2 text-xs text-lg-text rounded hover:bg-lg-border"
              >
                🔧 Rifattorizza
              </button>
            </div>
          )}
          <div className="flex items-end gap-2 bg-lg-surface rounded-xl border border-lg-border p-2">
            <textarea 
              value={input} 
              onChange={(e) => setInput(e.target.value)} 
              onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), handleSend())} 
              placeholder={isEngineReady ? "Scrivi un messaggio..." : "Configura l'engine..."} 
              disabled={!isEngineReady} 
              className="flex-1 bg-transparent text-sm text-lg-text placeholder-lg-text-dim resize-none outline-none min-h-[36px] max-h-[120px] disabled:opacity-50" 
              rows={1} 
            />
            {isLoading ? (
              <button onClick={handleStop} className="px-3 py-1.5 bg-lg-error text-white text-xs rounded-lg">⏹</button>
            ) : (
              <button onClick={handleSend} disabled={!input.trim() || !isEngineReady} className="px-3 py-1.5 bg-lg-accent disabled:opacity-40 text-white text-xs rounded-lg">Invia</button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function MessageContent({ content }: { content: string }): JSX.Element {
  const parts = content.split(/(```[\w]*\n[\s\S]*?```)/g)
  return (
    <div className="whitespace-pre-wrap">
      {parts.map((part, i) => {
        if (part.startsWith('```')) {
          const lines = part.split('\n')
          const code = lines.slice(1, -1).join('\n')
          return (
            <pre key={i} className="mt-1 mb-1 bg-lg-bg rounded p-2 overflow-x-auto text-xs font-mono">
              <code>{code}</code>
            </pre>
          )
        }
        return <span key={i}>{part}</span>
      })}
    </div>
  )
}

interface ParsedCommand {
  type: 'create_file' | 'open_file' | 'edit_file'
  path?: string
  content?: string
}

function parseCommands(text: string): ParsedCommand[] {
  const commands: ParsedCommand[] = []
  
  // Pattern per "apri il file X" o "open file X"
  const openFilePattern = /(?:apri|open)\s+(?:il\s+)?file\s+([a-zA-Z0-9_\-\/.]+)/gi
  let openMatch
  while ((openMatch = openFilePattern.exec(text)) !== null) {
    commands.push({ type: 'open_file', path: openMatch[1] })
  }
  
  // Pattern per blocchi di codice
  const codeBlockPattern = /```(\w*)\n([\s\S]*?)```/g
  const codeBlocks: Array<{lang: string, code: string, index: number}> = []
  let blockMatch
  while ((blockMatch = codeBlockPattern.exec(text)) !== null) {
    codeBlocks.push({
      lang: blockMatch[1] || '',
      code: blockMatch[2].trim(),
      index: blockMatch.index
    })
  }
  
  codeBlocks.forEach((block) => {
    const textBefore = text.substring(Math.max(0, block.index - 200), block.index)
    let filePath = ''
    
    // Cerca riferimento al file nel testo precedente
    const fileBeforeMatch = textBefore.match(/(?:file\s+|ecco\s+(?:il\s+)?|crea\s+(?:il\s+)?|salva\s+(?:il\s+)?|modifica\s+(?:il\s+)?|in\s+)?([a-zA-Z0-9_\-]+\.[a-zA-Z]{1,5})[`'""]?\s*[:：]?\s*$/i)
    if (fileBeforeMatch) {
      filePath = fileBeforeMatch[1]
    }
    
    if (!filePath && block.lang) {
      const langExtensions: Record<string, string> = {
        'html': 'index.html', 'css': 'style.css', 'javascript': 'script.js', 'js': 'script.js',
        'typescript': 'main.ts', 'ts': 'main.ts', 'tsx': 'App.tsx', 'python': 'main.py', 'py': 'main.py',
        'json': 'data.json', 'markdown': 'README.md', 'md': 'README.md'
      }
      filePath = langExtensions[block.lang.toLowerCase()] || ''
    }
    
    if (filePath && !commands.find(c => c.path === filePath)) {
      // Determina se è una modifica o creazione
      const isEdit = /modifica|edit|aggiorna|update/i.test(textBefore)
      commands.push({ 
        type: isEdit ? 'edit_file' : 'create_file', 
        path: filePath, 
        content: block.code 
      })
    }
  })
  
  return commands
}
