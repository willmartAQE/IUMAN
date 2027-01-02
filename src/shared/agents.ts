export type SkillActivation = 'auto' | 'manual'

export interface AgentSkill {
  id: string
  name: string
  description: string
  activation: SkillActivation
  triggers: string[]
  fileMatch: string[]
  instructions: string
  source?: 'user' | 'workspace'
  trusted?: boolean
}

export interface SkillsConfigFile {
  skills: AgentSkill[]
}

export interface SubagentConfig {
  id: string
  name: string
  description: string
  systemPrompt: string
  modelProfile?: 'auto' | 'speed' | 'quality'
  allowedTools?: Array<'read_file' | 'list_directory' | 'search_code' | 'semantic_search' | 'web_fetch' | 'github_fetch'>
  maxIterations?: number
  enabled?: boolean
}

export interface SubagentsConfigFile {
  agents: SubagentConfig[]
}

export interface ExtensionStatus {
  id: string
  name: string
  description: string
  source: 'user' | 'workspace'
  trusted: boolean
  enabled: boolean
  kind: 'skill' | 'subagent'
  summary: string
}

export interface AgentExtensionsConfiguration {
  workspaceSkills: SkillsConfigFile
  workspaceAgents: SubagentsConfigFile
  effectiveExtensions: ExtensionStatus[]
  skillsPath: string | null
  agentsPath: string | null
  userSkillsPath: string
  userAgentsPath: string
}
