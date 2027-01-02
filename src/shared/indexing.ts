export interface IndexStatus {
  state: 'idle' | 'indexing' | 'ready' | 'error' | 'disabled'
  workspace: string | null
  files: number
  chunks: number
  indexedCharacters: number
  updatedAt?: number
  durationMs?: number
  error?: string
}

export interface SemanticSearchResult {
  path: string
  startLine: number
  endLine: number
  score: number
  excerpt: string
  matchedTerms: string[]
}

export interface SemanticSearchResponse {
  query: string
  results: SemanticSearchResult[]
  status: IndexStatus
}
