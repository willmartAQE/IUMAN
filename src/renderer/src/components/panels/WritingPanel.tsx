import { useCallback, useEffect, useState } from 'react'
import { useAppStore } from '../../store'

/**
 * Pannello Scrittura: editor distraction-free per romanzi/articoli.
 */
export function WritingPanel(): JSX.Element {
  const {
    writingTitle: title,
    writingContent: content,
    writingFilePath,
    writingDirty,
    writingAssistantLoading,
    setWritingTitle: setTitle,
    setWritingContent: setContent,
    markWritingSaved,
    newWritingDocument,
    refreshFileTree
  } = useAppStore()
  const [saveStatus, setSaveStatus] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle')

  const wordCount = content.trim().split(/\s+/).filter(w => w.length > 0).length

  const handleSave = useCallback(async (saveAs = false): Promise<void> => {
    if (isSaving) return
    setIsSaving(true)
    setSaveStatus(null)
    try {
      const result = await window.iuman.saveWritingDocument({
        title,
        content,
        currentPath: writingFilePath,
        saveAs
      })
      if (result.success && result.path) {
        markWritingSaved(result.path)
        refreshFileTree()
        setSaveStatus('Saved')
      } else if (!result.canceled) {
        setSaveStatus(result.error || 'Save failed')
      }
    } catch (error) {
      setSaveStatus(error instanceof Error ? error.message : 'Save failed')
    } finally {
      setIsSaving(false)
    }
  }, [content, isSaving, markWritingSaved, refreshFileTree, title, writingFilePath])

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void handleSave(event.shiftKey)
      }
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [handleSave])

  const handleNewDocument = (): void => {
    if (writingDirty && !window.confirm('Create a new document? Unsaved changes will be lost.')) return
    newWritingDocument()
    setSaveStatus(null)
  }

  const handleCopy = async (): Promise<void> => {
    if (!content) return
    try {
      await navigator.clipboard.writeText(content)
      setCopyStatus('copied')
      setTimeout(() => setCopyStatus('idle'), 2000)
    } catch {
      setCopyStatus('error')
      setTimeout(() => setCopyStatus('idle'), 3000)
    }
  }

  return (
    <div className="flex flex-col h-full bg-lg-bg">
      <div className="flex items-center justify-between px-6 py-3 bg-lg-surface border-b border-lg-border flex-shrink-0 gap-4">
        <div className="min-w-0 flex-1">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full text-lg font-medium text-lg-text bg-transparent border-none outline-none focus:ring-0"
            placeholder="Title"
          />
          <div className="text-[10px] text-lg-text-dim font-mono truncate" title={writingFilePath || undefined}>
            {writingFilePath || 'Document not saved yet'}{writingDirty ? ' • modified' : ''}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          <span className="text-xs text-lg-text-dim">{wordCount} words · {content.length} characters</span>
          {saveStatus && <span className="text-[10px] text-lg-text-dim">{saveStatus}</span>}
          {copyStatus === 'error' && <span className="text-[10px] text-lg-error">Copy failed</span>}
          <button
            onClick={() => void handleCopy()}
            disabled={!content}
            className="px-2 py-1.5 text-xs bg-lg-surface2 text-lg-text rounded hover:bg-lg-border disabled:opacity-40"
            title="Copy the complete generated document"
          >
            {copyStatus === 'copied' ? '✓ Copied' : '📋 Copy'}
          </button>
          <button
            onClick={handleNewDocument}
            className="px-2 py-1.5 text-xs text-lg-text-dim hover:text-lg-text rounded"
            title="New document"
           >
            New
          </button>
          <button
            onClick={() => void handleSave(true)}
            disabled={isSaving}
            className="px-2 py-1.5 text-xs bg-lg-surface2 text-lg-text rounded hover:bg-lg-border disabled:opacity-40"
            title="Save As (Cmd/Ctrl+Shift+S)"
           >
            Save As
          </button>
          <button
            onClick={() => void handleSave(false)}
            disabled={isSaving || (!writingDirty && !!writingFilePath)}
            className="px-3 py-1.5 text-xs bg-lg-accent text-white rounded hover:bg-lg-accent-hover disabled:opacity-40"
            title="Save (Cmd/Ctrl+S)"
          >
            {isSaving ? 'Saving…' : '💾 Save'}
          </button>
        </div>
      </div>

      <textarea
        value={content}
        onChange={(e) => setContent(e.target.value)}
        readOnly={writingAssistantLoading}
        placeholder="Start writing..."
        className="flex-1 w-full min-h-[180px] p-8 bg-lg-bg text-lg text-lg-text placeholder-lg-text-dim resize-none outline-none border-none focus:ring-0 read-only:opacity-80"
        style={{ fontFamily: 'Georgia, serif', lineHeight: '1.8' }}
      />

      <div className="border-t border-lg-border h-[150px] flex-shrink-0 bg-lg-surface">
        <WritingAssistant content={content} />
      </div>
    </div>
  )
}

function WritingAssistant({ content }: { content: string }): JSX.Element {
  const {
    workspacePath,
    showToast,
    writingAssistantInput: input,
    writingAssistantText: response,
    writingAssistantLoading: isLoading,
    writingAssistantError: error,
    setWritingAssistantInput: setInput,
    beginWritingGeneration,
    stopWritingGeneration,
    failWritingGeneration
  } = useAppStore()

  const handleAsk = useCallback(async (): Promise<void> => {
    const request = input.trim()
    if (!request || isLoading) return
    if (!workspacePath) {
      showToast('Open a folder in the left file tree before starting a Writing task.', 'warning')
      return
    }

    setInput('')
    const appendMode = !!content.trim() && /\b(continua|prosegui|aggiungi|completa|sviluppa|scrivi (?:ancora|altre|altri))\b/i.test(request)
    beginWritingGeneration(appendMode ? 'append' : 'replace')

    const MAX_CONTEXT_CHARS = 12000
    const writingContext = content.length > MAX_CONTEXT_CHARS
      ? `... (beginning omitted)\n${content.slice(-MAX_CONTEXT_CHARS)}`
      : content

    const formatConstraint = /\bhaiku\b/i.test(request)
      ? [
          'HAIKU CONSTRAINT:',
          '- Write exactly the requested number of haiku.',
          '- Each haiku must contain exactly 3 lines.',
          '- Follow a 5-7-5 syllable structure.',
          '- Separate haiku with a blank line.',
          '- Do not add titles, numbering, or introductions.',
          '- Silently verify the syllable count before replying.'
        ].join('\n')
      : ''

    const writingSystemPrompt = [
      'You are a professional proofreader and editor.',
      'Follow the user instruction exactly.',
      'Preserve the source language, voice, tone, meaning, and approximate length unless instructed otherwise.',
      'Correct spelling, grammar, agreement, punctuation, improper word choice, and unnatural expressions.',
      'When a precise format is requested, enforce its structure and constraints and verify the result before replying.',
      'Do not add explanations, introductions, comments, quotation wrappers, separators, XML tags, or Markdown fences.',
      'Return only the final text ready to insert.'
    ].join(' ')

    const messages = [{
      role: 'user',
      content: `TEXT TO PROCESS:\n${writingContext || '(empty text)'}\n\nINSTRUCTION:\n${request}${formatConstraint ? `\n\n${formatConstraint}` : ''}\n\nReturn only the final text, without separators.`
    }]

    try {
      const result = await window.iuman.sendWritingRequest(messages, {
        systemPrompt: writingSystemPrompt,
        temperature: 0.1,
        topP: 0.85,
        maxTokens: 4096
      })
      if (!result.success) failWritingGeneration(result.error || 'Unable to contact the model')
    } catch (cause) {
      failWritingGeneration(cause instanceof Error ? cause.message : 'Generation error')
    }
  }, [beginWritingGeneration, content, failWritingGeneration, input, isLoading, setInput, showToast, workspacePath])

  const handleStop = async (): Promise<void> => {
    if (!isLoading) return
    stopWritingGeneration()
    await window.iuman.cancelGeneration()
    showToast('Writing stopped. The generated text has been kept in the editor.', 'warning')
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-4 py-2 border-b border-lg-border">
        <span className="text-xs font-medium text-lg-text-dim">✍ Writing Command</span>
        <div className="flex items-center gap-2 text-[10px]">
          {isLoading ? (
            <span className="text-lg-accent animate-pulse">writing in the upper editor in the background…</span>
          ) : response ? (
            <span className="text-lg-text-dim">{response.length} generated characters · edit them above, then save</span>
          ) : null}
          {error && <span className="text-lg-error">{error}</span>}
          {isLoading && (
            <button onClick={() => void handleStop()} className="px-3 py-1 rounded bg-lg-error text-white text-[10px] font-medium hover:bg-lg-error/80">■ Stop writing</button>
          )}
        </div>
      </div>

      <div className="flex-1 flex items-center p-3">
        <div className="flex gap-2 w-full">
          <input
            type="text"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                void handleAsk()
              }
            }}
            placeholder="Write, continue, correct, or rewrite the text above…"
            disabled={isLoading}
            className="flex-1 px-3 py-2 bg-lg-bg border border-lg-border rounded-lg text-sm text-lg-text placeholder-lg-text-dim outline-none focus:border-lg-accent disabled:opacity-50"
          />
          {isLoading ? (
            <button onClick={() => void handleStop()} className="px-4 py-2 bg-lg-error text-white text-sm rounded-lg hover:bg-lg-error/80">■ Stop</button>
          ) : (
            <button
              onClick={() => void handleAsk()}
              disabled={!input.trim()}
              className="px-4 py-2 bg-lg-accent text-white text-sm rounded-lg hover:bg-lg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Send
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
