export interface GitFileChange {
  path: string
  index: string
  workingTree: string
  staged: boolean
  conflicted: boolean
  untracked: boolean
}

export interface GitCommitSummary {
  hash: string
  message: string
  author: string
  date: string
  refs: string
}

export interface GitWorkspaceStatus {
  isRepository: boolean
  branch: string
  ahead: number
  behind: number
  tracking?: string
  files: GitFileChange[]
  branches: string[]
  remotes: Array<{ name: string; url: string }>
  commits: GitCommitSummary[]
  error?: string
}

export interface WorkspaceDiagnostic {
  id: string
  path?: string
  line?: number
  column?: number
  endLine?: number
  endColumn?: number
  severity: 'error' | 'warning' | 'info'
  source: 'typescript' | 'eslint' | 'test' | 'build' | 'workspace'
  code?: string
  message: string
  raw?: string
}

export interface DiagnosticsRunResult {
  success: boolean
  diagnostics: WorkspaceDiagnostic[]
  commands: Array<{
    name: string
    success: boolean
    exitCode: number | null
    durationMs: number
    output: string
  }>
  error?: string
}

export type CodingAttachmentKind = 'image' | 'text' | 'document' | 'data' | 'binary'

export interface CodingAttachment {
  id: string
  name: string
  mimeType: string
  size: number
  kind: CodingAttachmentKind
  context: string
  imageBase64?: string
  previewDataUrl?: string
}

export interface AttachmentAnalysisResult {
  success: boolean
  context: string
  model?: string
  error?: string
}
