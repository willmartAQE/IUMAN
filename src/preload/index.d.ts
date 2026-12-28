interface Settings { baseUrl: string; port: number; modelName: string; contextLength: number; maxTokens: number }
interface AppInfo { name: string; version: string; platform: string; arch: string }
interface EngineStatus { running: boolean; endpoint: string | null; modelName: string | null; modelLoaded: boolean; error: string | null; lastCheck: number | null }
interface FileInfo { name: string; path: string; type: 'file' | 'directory'; size?: number; modified?: number }
interface SearchResult { path: string; line: number; column: number; content: string }

interface LocalGravityAPI {
  getSettings: () => Promise<Settings>
  saveSettings: (s: Settings) => Promise<{ success: boolean; error?: string }>
  getAppInfo: () => Promise<AppInfo>
  openWorkspace: () => Promise<{ canceled: boolean; path: string | null }>
  getEngineStatus: () => Promise<EngineStatus>
  sendChat: (m: Array<{ role: string; content: string }>) => Promise<{ success: boolean; error?: string }>
  onChatToken: (cb: (t: string) => void) => () => void
  onChatComplete: (cb: () => void) => () => void
  onChatError: (cb: (e: string) => void) => () => void
  listDirectory: (path?: string) => Promise<{ success: boolean; data?: FileInfo[]; error?: string }>
  readFile: (path: string) => Promise<{ success: boolean; data?: { path: string; content: string }; error?: string }>
  writeFile: (path: string, content: string) => Promise<{ success: boolean; data?: { path: string; size: number }; error?: string }>
  searchCode: (query: string, path?: string) => Promise<{ success: boolean; data?: SearchResult[]; error?: string }>
  runCommand: (cmd: string, timeout?: number) => Promise<{ success: boolean; data?: { stdout: string; stderr: string }; error?: string }>
  getWorkspace: () => Promise<{ path: string | null }>
}

declare global { interface Window { localgravity: LocalGravityAPI } }
export {}
