export interface ValidationCommand {
  name: string
  command: string
  args: string[]
  timeoutMs?: number
}

export interface ValidationConfig {
  enabled: boolean
  runReview: boolean
  testCommands: ValidationCommand[]
  failTaskOnReviewFindings: boolean
  failTaskOnTestFailure: boolean
}

export interface ValidationCommandResult {
  name: string
  command: string
  success: boolean
  exitCode: number | null
  durationMs: number
  output: string
  error?: string
}

export interface TaskValidationResult {
  status: 'skipped' | 'running' | 'passed' | 'failed' | 'error'
  startedAt: number
  completedAt?: number
  tests: ValidationCommandResult[]
  checkpointId?: string
  review?: {
    verdict: 'pass' | 'fail' | 'error'
    output: string
    error?: string
  }
  message?: string
}

export interface ValidationConfigurationResult {
  config: ValidationConfig
  trusted: boolean
  configPath: string | null
  trustPath: string
}
