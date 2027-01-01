import { useState, useRef, useEffect } from 'react'
import { useAppStore } from '../../store'

/**
 * Pannello Browser: navigazione web con webview nativa Electron
 */
export function BrowserPanel(): JSX.Element {
  const { browserUrl: currentUrl, setBrowserUrl: setCurrentUrl } = useAppStore()
  const [url, setUrl] = useState(currentUrl)
  const [isLoading, setIsLoading] = useState(false)
  const [pageTitle, setPageTitle] = useState('')
  const webviewRef = useRef<Electron.WebviewTag | null>(null)

  useEffect(() => {
    const webview = webviewRef.current
    if (!webview) return

    const handleDidStartLoading = () => setIsLoading(true)
    const handleDidStopLoading = () => setIsLoading(false)
    const handleDidFinishLoad = () => {
      setIsLoading(false)
      setPageTitle(webview.getTitle() || '')
    }
    const handleDidNavigate = (e: Electron.DidNavigateEvent) => {
      setCurrentUrl(e.url)
      setUrl(e.url)
    }

    webview.addEventListener('did-start-loading', handleDidStartLoading)
    webview.addEventListener('did-stop-loading', handleDidStopLoading)
    webview.addEventListener('did-finish-load', handleDidFinishLoad)
    webview.addEventListener('did-navigate', handleDidNavigate)

    return () => {
      webview.removeEventListener('did-start-loading', handleDidStartLoading)
      webview.removeEventListener('did-stop-loading', handleDidStopLoading)
      webview.removeEventListener('did-finish-load', handleDidFinishLoad)
      webview.removeEventListener('did-navigate', handleDidNavigate)
    }
  }, [currentUrl])

  const handleNavigate = (): void => {
    if (url) {
      let fullUrl = url
      if (!url.startsWith('http://') && !url.startsWith('https://')) {
        fullUrl = 'https://' + url
      }
      setCurrentUrl(fullUrl)
      setUrl(fullUrl)
    }
  }

  const handleBack = (): void => {
    if (webviewRef.current) {
      webviewRef.current.goBack()
    }
  }

  const handleForward = (): void => {
    if (webviewRef.current) {
      webviewRef.current.goForward()
    }
  }

  const handleReload = (): void => {
    if (webviewRef.current) {
      webviewRef.current.reload()
    }
  }

  const openInExternal = async (): Promise<void> => {
    if (currentUrl) {
      await window.iuman.openExternal(currentUrl)
    }
  }

  return (
    <div className="flex flex-col h-full bg-lg-bg">
      {/* URL Bar */}
      <div className="flex items-center gap-2 px-3 py-2 bg-lg-surface border-b border-lg-border">
        <button 
          onClick={handleBack}
          className="text-lg-text-dim hover:text-lg-text px-2 py-1 rounded hover:bg-lg-bg"
          title="Back"
        >
          ←
        </button>
        <button 
          onClick={handleForward}
          className="text-lg-text-dim hover:text-lg-text px-2 py-1 rounded hover:bg-lg-bg"
          title="Forward"
        >
          →
        </button>
        <button 
          onClick={handleReload}
          className="text-lg-text-dim hover:text-lg-text px-2 py-1 rounded hover:bg-lg-bg"
          title="Reload"
        >
          ↻
        </button>
        <input
          type="text"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleNavigate()}
          placeholder="Search or enter a URL..."
          className="flex-1 px-3 py-1.5 bg-lg-bg border border-lg-border rounded-lg text-sm text-lg-text placeholder-lg-text-dim focus:outline-none focus:border-lg-accent"
        />
        <button 
          onClick={handleNavigate}
          className="px-3 py-1.5 bg-lg-accent text-white text-sm rounded-lg hover:bg-lg-accent-hover"
        >
          Go
        </button>
      </div>

      {/* Browser Content */}
      <div className="flex-1 overflow-hidden bg-white relative">
        {isLoading && (
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-lg-accent z-10">
            <div className="h-full bg-lg-accent animate-pulse" style={{ width: '60%' }} />
          </div>
        )}
        
        {currentUrl ? (
          <webview
            ref={webviewRef as React.RefObject<Electron.WebviewTag>}
            src={currentUrl}
            className="w-full h-full"
            style={{ border: 'none' }}
            allowpopups
          />
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-center px-8 bg-lg-bg">
            <div className="text-6xl mb-6">🌐</div>
            <h3 className="text-lg font-medium text-lg-text mb-2">Browser Mode</h3>
            <p className="text-sm text-lg-text-dim max-w-md mb-6">
              Browse the web directly in the app. Enter a URL to get started.
            </p>
            <div className="flex flex-col gap-2 text-sm">
              <button 
                onClick={() => { setCurrentUrl('https://www.google.com'); setUrl('https://www.google.com'); }}
                className="px-4 py-2 bg-lg-surface border border-lg-border rounded-lg text-lg-text hover:bg-lg-accent hover:text-white transition-colors"
              >
                🔍 Google
              </button>
              <button 
                onClick={() => { setCurrentUrl('https://github.com'); setUrl('https://github.com'); }}
                className="px-4 py-2 bg-lg-surface border border-lg-border rounded-lg text-lg-text hover:bg-lg-accent hover:text-white transition-colors"
              >
                🐙 GitHub
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Status Bar */}
      {currentUrl && (
        <div className="flex items-center justify-between px-3 py-1 bg-lg-surface border-t border-lg-border text-xs">
          <span className="text-lg-text-dim truncate flex-1 mr-4">
            {pageTitle || currentUrl}
          </span>
          <button 
            onClick={openInExternal}
            className="text-lg-accent hover:underline flex-shrink-0"
          >
            Open in browser →
          </button>
        </div>
      )}
    </div>
  )
}
