export type HookEvent =
  | 'workspaceOpen'
  | 'beforeAgentTask'
  | 'afterAgentTask'
  | 'beforeTool'
  | 'afterTool'
  | 'beforeFileWrite'
  | 'afterFileWrite'
  | 'specTaskStart'
  | 'specTaskComplete'

export interface CommandHookConfig {
  id: string
  name: string
  event: HookEvent
  type: 'command'
  command: string
  enabled?: boolean
  timeoutMs?: number
  filePattern?: string
  injectOutput?: boolean
}

export interface PromptHookConfig {
  id: string
  name: string
  event: HookEvent
  type: 'prompt'
  prompt: string
  enabled?: boolean
  filePattern?: string
}

export type HookConfig = CommandHookConfig | PromptHookConfig

export interface HooksConfigFile {
  hooks: HookConfig[]
}

export interface HookStatus {
  id: string
  name: string
  event: HookEvent
  type: 'command' | 'prompt'
  source: 'user' | 'workspace'
  enabled: boolean
  trusted: boolean
  summary: string
  lastRun?: {
    timestamp: number
    success: boolean
    blocked: boolean
    durationMs: number
    message?: string
  }
}

export interface HooksConfigurationResult {
  workspaceConfig: HooksConfigFile
  effectiveHooks: HookStatus[]
  workspaceConfigPath: string | null
  userConfigPath: string
}
