import { useState } from 'react'

/**
 * Pannello Scrittura: editor distraction-free per romanzi/articoli
 */
export function WritingPanel(): JSX.Element {
  const [content, setContent] = useState('')
  const [title, setTitle] = useState('Senza titolo')
  const [wordCount, setWordCount] = useState(0)

  const handleContentChange = (value: string): void => {
    setContent(value)
    // Conta parole
    const words = value.trim().split(/\s+/).filter(w => w.length > 0).length
    setWordCount(words)
  }

  return (
    <div className="flex flex-col h-full bg-lg-bg">
      {/* Toolbar minimale */}
      <div className="flex items-center justify-between px-6 py-3 bg-lg-surface border-b border-lg-border">
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="text-lg font-medium text-lg-text bg-transparent border-none outline-none"
          placeholder="Titolo"
        />
        <div className="flex items-center gap-4 text-xs text-lg-text-dim">
          <span>{wordCount} parole</span>
          <span>{content.length} caratteri</span>
        </div>
      </div>

      {/* Editor principale */}
      <div className="flex-1 overflow-auto">
        <div className="max-w-3xl mx-auto py-12 px-8">
          <textarea
            value={content}
            onChange={(e) => handleContentChange(e.target.value)}
            placeholder="Inizia a scrivere..."
            className="w-full h-full min-h-[500px] bg-transparent text-lg text-lg-text placeholder-lg-text-dim resize-none outline-none leading-relaxed"
            style={{ fontFamily: 'Georgia, serif' }}
          />
        </div>
      </div>

      {/* Writing Assistant */}
      <div className="border-t border-lg-border h-[150px] flex-shrink-0">
        <WritingAssistant content={content} />
      </div>
    </div>
  )
}

function WritingAssistant({ content }: { content: string }): JSX.Element {
  const [input, setInput] = useState('')

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-4 py-2 border-b border-lg-border bg-lg-surface">
        <span className="text-xs font-medium text-lg-text-dim">✍️ Assistente Scrittura</span>
      </div>
      <div className="flex-1 flex items-center justify-center text-center px-4">
        <p className="text-xs text-lg-text-dim">Chiedi suggerimenti, correzioni o idee per continuare</p>
      </div>
      <div className="p-3 border-t border-lg-border">
        <div className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Suggeriscimi come continuare..."
            className="flex-1 px-3 py-1.5 bg-lg-surface border border-lg-border rounded-lg text-sm text-lg-text placeholder-lg-text-dim"
          />
          <button className="px-3 py-1.5 bg-lg-accent text-white text-sm rounded-lg">Chiedi</button>
        </div>
      </div>
    </div>
  )
}
