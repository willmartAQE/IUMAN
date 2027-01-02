import { useState, useEffect } from 'react'
import { useAppStore } from '../../store'
import type { McpConfigFile, McpConfigurationResult, McpServerStatus } from '@shared/mcp'
import type { HookEvent, HooksConfigFile, HooksConfigurationResult, HookStatus } from '@shared/hooks'
import type { AgentExtensionsConfiguration, AgentSkill, ExtensionStatus, SkillsConfigFile, SubagentsConfigFile } from '@shared/agents'
import type { ValidationConfig, ValidationConfigurationResult } from '@shared/validation'

interface ModelInfo {
  name: string
  size?: number
  modified_at?: string
  backend?: 'ollama' | 'llamacpp'
  port?: number
}

interface Qwen4Status {
  installed: boolean
  modelReady: boolean
  downloadedBytes: number
  totalBytes: number
  serverRunning: boolean
  modelPath: string
}

interface RoutingStat {
  model: string
  task: string
  samples: number
  successes: number
  failures: number
  averageTokensPerSecond: number
  averageDurationSeconds: number
}

/**
 * Modal per le impostazioni dell'engine.
 */
export function SettingsModal(): JSX.Element | null {
  const { settingsModalOpen, setSettingsModalOpen, engineStatus, showToast } = useAppStore()
  const [port, setPort] = useState('11434')
  const [modelName, setModelName] = useState('')
  const [contextLength, setContextLength] = useState('16384')
  const [maxTokens, setMaxTokens] = useState('4096')
  const [temperature, setTemperature] = useState('0.7')
  const [topP, setTopP] = useState('0.9')
  const [systemPrompt, setSystemPrompt] = useState('')
  const [routingMode, setRoutingMode] = useState<'auto' | 'speed' | 'quality' | 'fixed'>('auto')
  const [availableModels, setAvailableModels] = useState<ModelInfo[]>([])
  const [loadingModels, setLoadingModels] = useState(false)
  const [qwen4Status, setQwen4Status] = useState<Qwen4Status | null>(null)
  const [qwen4Busy, setQwen4Busy] = useState(false)
  const [qwen4Error, setQwen4Error] = useState<string | null>(null)
  const [routingStats, setRoutingStats] = useState<RoutingStat[]>([])
  const [activeTab, setActiveTab] = useState<'general' | 'model' | 'advanced' | 'mcp' | 'hooks' | 'agents'>('general')
  const [mcpConfiguration, setMcpConfiguration] = useState<McpConfigurationResult | null>(null)
  const [mcpConfigText, setMcpConfigText] = useState('{\n  "mcpServers": {}\n}')
  const [mcpBusy, setMcpBusy] = useState<string | null>(null)
  const [mcpError, setMcpError] = useState<string | null>(null)
  const [showMcpWizard, setShowMcpWizard] = useState(false)
  const [mcpWizardName, setMcpWizardName] = useState('local-tools')
  const [mcpWizardType, setMcpWizardType] = useState<'stdio' | 'http'>('stdio')
  const [mcpWizardCommand, setMcpWizardCommand] = useState('node')
  const [mcpWizardArgs, setMcpWizardArgs] = useState('${workspaceFolder}/tools/mcp-server.mjs')
  const [mcpWizardUrl, setMcpWizardUrl] = useState('http://127.0.0.1:3000/mcp')
  const [mcpWizardEnv, setMcpWizardEnv] = useState('{}')
  const [mcpWizardAllowRemote, setMcpWizardAllowRemote] = useState(false)
  const [hooksConfiguration, setHooksConfiguration] = useState<HooksConfigurationResult | null>(null)
  const [hooksConfigText, setHooksConfigText] = useState('{\n  "hooks": []\n}')
  const [hooksBusy, setHooksBusy] = useState<string | null>(null)
  const [hooksError, setHooksError] = useState<string | null>(null)
  const [agentExtensions, setAgentExtensions] = useState<AgentExtensionsConfiguration | null>(null)
  const [skillsConfigText, setSkillsConfigText] = useState('{\n  "skills": []\n}')
  const [agentsConfigText, setAgentsConfigText] = useState('{\n  "agents": []\n}')
  const [extensionsBusy, setExtensionsBusy] = useState<string | null>(null)
  const [extensionsError, setExtensionsError] = useState<string | null>(null)
  const [skillPreviewPrompt, setSkillPreviewPrompt] = useState('')
  const [skillPreviewResult, setSkillPreviewResult] = useState('')
  const [subagentTask, setSubagentTask] = useState('Review the workspace architecture and identify the highest-risk issue.')
  const [subagentResult, setSubagentResult] = useState('')
  const [showSkillWizard, setShowSkillWizard] = useState(false)
  const [skillWizardTemplate, setSkillWizardTemplate] = useState('code-review')
  const [skillWizardName, setSkillWizardName] = useState('Code review')
  const [skillWizardDescription, setSkillWizardDescription] = useState('Review code for correctness and maintainability.')
  const [skillWizardActivation, setSkillWizardActivation] = useState<'auto' | 'manual'>('auto')
  const [skillWizardTriggers, setSkillWizardTriggers] = useState('review, audit')
  const [skillWizardPatterns, setSkillWizardPatterns] = useState('src/**/*.ts\nsrc/**/*.tsx')
  const [skillWizardInstructions, setSkillWizardInstructions] = useState('Inspect behavior, edge cases, security, regressions, and tests. Report concrete findings by severity with file paths.')
  const [validationConfiguration, setValidationConfiguration] = useState<ValidationConfigurationResult | null>(null)
  const [validationConfigText, setValidationConfigText] = useState(JSON.stringify({ enabled: false, runReview: true, testCommands: [], failTaskOnReviewFindings: true, failTaskOnTestFailure: true }, null, 2))
  const [validationBusy, setValidationBusy] = useState(false)
  const [validationError, setValidationError] = useState<string | null>(null)

  // Carica settings esistenti
  useEffect(() => {
    if (settingsModalOpen) {
      window.iuman.getSettings().then((settings) => {
        setPort(settings.port.toString())
        setModelName(settings.modelName || '')
        setContextLength(settings.contextLength?.toString() || '16384')
        setMaxTokens(settings.maxTokens?.toString() || '4096')
        setTemperature(settings.temperature?.toString() || '0.7')
        setTopP(settings.topP?.toString() || '0.9')
        setSystemPrompt(settings.systemPrompt || '')
        setRoutingMode(settings.routingMode || 'auto')
      })
      // Carica modelli e statistiche router
      loadModels()
      window.iuman.getRoutingStats().then(result => setRoutingStats(result.entries))
      void loadMcpConfiguration()
      void loadHooksConfiguration()
      void loadAgentExtensions()
      void loadValidationConfiguration()
    }
  }, [settingsModalOpen])

  // Carica modelli disponibili da Ollama tramite IPC
  const loadModels = async (): Promise<void> => {
    setLoadingModels(true)
    console.log('[Settings] Loading models via IPC...')
    try {
      const result = await window.iuman.listModels()
      console.log('[Settings] IPC result:', result)
      if (result.success && result.models) {
        console.log('[Settings] Models found:', result.models.length)
        setAvailableModels(result.models)
      } else {
        console.error('[Settings] Failed to load models:', result.error)
        setAvailableModels([])
      }
    } catch (error) {
      console.error('[Settings] Error loading models:', error)
      setAvailableModels([])
    }
    setLoadingModels(false)
  }

  // Refresh periodicamente download e stato server Qwen4 mentre il modal è aperto.
  useEffect(() => {
    if (!settingsModalOpen) return
    void loadQwen4Status()
    const interval = setInterval(() => void loadQwen4Status(), 3000)
    return () => clearInterval(interval)
  }, [settingsModalOpen])

  const loadQwen4Status = async (): Promise<void> => {
    try {
      setQwen4Status(await window.iuman.getQwen4Status())
    } catch (error) {
      console.error('[Settings] Qwen4 status error:', error)
    }
  }

  const handleQwen4Toggle = async (): Promise<void> => {
    if (!qwen4Status || qwen4Busy) return
    setQwen4Busy(true)
    setQwen4Error(null)
    try {
      const result: { success: boolean; error?: string } = qwen4Status.serverRunning
        ? await window.iuman.stopQwen4()
        : await window.iuman.startQwen4()
      if (!result.success) setQwen4Error(result.error || 'Qwen4 operation failed')
      await loadQwen4Status()
      if (result.success && !qwen4Status.serverRunning) {
        setPort('8080')
        setModelName('qwen4-35b-a3b')
        setContextLength('8192')
      }
    } catch (error) {
      setQwen4Error(error instanceof Error ? error.message : 'Qwen4 error')
    } finally {
      setQwen4Busy(false)
    }
  }

  const loadMcpConfiguration = async (): Promise<void> => {
    const result = await window.iuman.getMcpConfiguration()
    if (!result.success || !result.configuration) {
      setMcpError(result.error || 'Unable to load MCP configuration')
      return
    }
    setMcpConfiguration(result.configuration)
    setMcpConfigText(JSON.stringify(result.configuration.workspaceConfig, null, 2))
    setMcpError(null)
  }

  const saveMcpConfiguration = async (): Promise<void> => {
    setMcpBusy('save')
    setMcpError(null)
    try {
      const parsed = JSON.parse(mcpConfigText) as unknown
      const result = await window.iuman.saveMcpWorkspaceConfig(parsed as McpConfigFile)
      if (!result.success || !result.configuration) throw new Error(result.error || 'Unable to save MCP configuration')
      setMcpConfiguration(result.configuration)
      setMcpConfigText(JSON.stringify(result.configuration.workspaceConfig, null, 2))
    } catch (error) {
      setMcpError((error as Error).message)
    } finally {
      setMcpBusy(null)
    }
  }

  const addMcpFromWizard = async (): Promise<void> => {
    setMcpBusy('wizard')
    setMcpError(null)
    try {
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(mcpWizardName)) throw new Error('Server name may contain letters, numbers, underscore, and hyphen')
      const config = JSON.parse(mcpConfigText) as McpConfigFile
      config.mcpServers ||= {}
      config.mcpServers[mcpWizardName] = mcpWizardType === 'stdio'
        ? {
            type: 'stdio',
            command: mcpWizardCommand.trim(),
            args: mcpWizardArgs.split('\n').map(value => value.trim()).filter(Boolean),
            env: JSON.parse(mcpWizardEnv || '{}') as Record<string, string>,
            enabled: true
          }
        : { type: 'http', url: mcpWizardUrl.trim(), allowRemote: mcpWizardAllowRemote, enabled: true }
      const result = await window.iuman.saveMcpWorkspaceConfig(config)
      if (!result.success || !result.configuration) throw new Error(result.error || 'Unable to add MCP server')
      setMcpConfiguration(result.configuration)
      setMcpConfigText(JSON.stringify(result.configuration.workspaceConfig, null, 2))
      setShowMcpWizard(false)
    } catch (error) { setMcpError((error as Error).message) }
    finally { setMcpBusy(null) }
  }

  const createMcpStarterPack = async (): Promise<void> => {
    setMcpBusy('starter')
    const result = await window.iuman.createMcpStarterPack()
    if (result.success && result.configuration) {
      setMcpConfiguration(result.configuration)
      setMcpConfigText(JSON.stringify(result.configuration.workspaceConfig, null, 2))
      setMcpError(null)
    } else setMcpError(result.error || 'Unable to create MCP starter pack')
    setMcpBusy(null)
  }

  const updateMcpServers = (servers: McpServerStatus[]): void => {
    setMcpConfiguration(current => current ? { ...current, effectiveServers: servers } : current)
  }

  const connectMcpServer = async (server: McpServerStatus): Promise<void> => {
    if (!server.trusted) {
      const approved = window.confirm(
        `Trust and start MCP server “${server.name}”?\n\n${server.summary}\n\nMCP servers can execute code and access data with your user permissions.`
      )
      if (!approved) return
    }
    setMcpBusy(server.name)
    setMcpError(null)
    const result = server.trusted
      ? await window.iuman.connectMcp(server.name)
      : await window.iuman.trustAndConnectMcp(server.name)
    updateMcpServers(result.servers)
    if (!result.success) setMcpError(result.error || `Unable to connect ${server.name}`)
    setMcpBusy(null)
  }

  const disconnectMcpServer = async (name: string): Promise<void> => {
    setMcpBusy(name)
    const result = await window.iuman.disconnectMcp(name)
    updateMcpServers(result.servers)
    if (!result.success) setMcpError(result.error || `Unable to disconnect ${name}`)
    setMcpBusy(null)
  }

  const loadHooksConfiguration = async (): Promise<void> => {
    const result = await window.iuman.getHooksConfiguration()
    if (!result.success || !result.configuration) {
      setHooksError(result.error || 'Unable to load Hooks configuration')
      return
    }
    setHooksConfiguration(result.configuration)
    setHooksConfigText(JSON.stringify(result.configuration.workspaceConfig, null, 2))
    setHooksError(null)
  }

  const saveHooksConfiguration = async (): Promise<void> => {
    setHooksBusy('save')
    setHooksError(null)
    try {
      const parsed = JSON.parse(hooksConfigText) as HooksConfigFile
      const result = await window.iuman.saveHooksWorkspaceConfig(parsed)
      if (!result.success || !result.configuration) throw new Error(result.error || 'Unable to save Hooks configuration')
      setHooksConfiguration(result.configuration)
      setHooksConfigText(JSON.stringify(result.configuration.workspaceConfig, null, 2))
    } catch (error) {
      setHooksError((error as Error).message)
    } finally {
      setHooksBusy(null)
    }
  }

  const updateHooks = (hooks: HookStatus[]): void => {
    setHooksConfiguration(current => current ? { ...current, effectiveHooks: hooks } : current)
  }

  const trustConfiguredHook = async (hook: HookStatus): Promise<void> => {
    const approved = window.confirm(
      `Trust hook “${hook.name}”?\n\nEvent: ${hook.event}\nType: ${hook.type}\n\n${hook.summary}\n\nCommand hooks run with your user permissions.`
    )
    if (!approved) return
    setHooksBusy(hook.id)
    const result = await window.iuman.trustHook(hook.id)
    updateHooks(result.hooks)
    if (!result.success) setHooksError(result.error || `Unable to trust ${hook.name}`)
    setHooksBusy(null)
  }

  const testConfiguredHook = async (hook: HookStatus): Promise<void> => {
    if (!hook.trusted) {
      setHooksError('Trust the hook before testing it.')
      return
    }
    if (hook.type === 'command' && !window.confirm(`Run hook “${hook.name}” now with a test payload?`)) return
    setHooksBusy(hook.id)
    const result = await window.iuman.testHookEvent(hook.event as HookEvent)
    updateHooks(result.hooks)
    setHooksError(result.success
      ? result.result?.allowed === false ? result.result.reason || 'The hook blocked the test event.' : null
      : result.error || 'Hook test failed')
    setHooksBusy(null)
  }

  const loadAgentExtensions = async (): Promise<void> => {
    const result = await window.iuman.getAgentExtensions()
    if (!result.success || !result.configuration) {
      setExtensionsError(result.error || 'Unable to load Skills and sub-agents')
      return
    }
    setAgentExtensions(result.configuration)
    setSkillsConfigText(JSON.stringify(result.configuration.workspaceSkills, null, 2))
    setAgentsConfigText(JSON.stringify(result.configuration.workspaceAgents, null, 2))
    setExtensionsError(null)
  }

  const exportWorkspaceSetup = async (): Promise<void> => {
    const result = await window.iuman.exportWorkspaceSetup()
    if (result.canceled) return
    if (!result.success) {
      setExtensionsError(result.error || 'Unable to export workspace setup')
      return
    }
    showToast(`Workspace setup exported${result.warnings?.length ? ` with ${result.warnings.length} secret placeholder replacement${result.warnings.length === 1 ? '' : 's'}` : ''}.`, 'success')
  }

  const importWorkspaceSetup = async (): Promise<void> => {
    if (!window.confirm('Import and replace the workspace MCP, Hooks, Skills, Agents, validation, and Steering configuration? Imported extensions will require approval.')) return
    const result = await window.iuman.importWorkspaceSetup()
    if (result.canceled) return
    if (!result.success) {
      setExtensionsError(result.error || 'Unable to import workspace setup')
      return
    }
    await Promise.all([loadAgentExtensions(), loadMcpConfiguration(), loadHooksConfiguration(), loadValidationConfiguration()])
    showToast('Workspace setup imported. Review and trust each extension before use.', 'success')
  }

  const saveSkills = async (): Promise<void> => {
    setExtensionsBusy('skills')
    try {
      const result = await window.iuman.saveWorkspaceSkills(JSON.parse(skillsConfigText) as SkillsConfigFile)
      if (!result.success || !result.configuration) throw new Error(result.error || 'Unable to save Skills')
      setAgentExtensions(result.configuration)
      setSkillsConfigText(JSON.stringify(result.configuration.workspaceSkills, null, 2))
      setExtensionsError(null)
    } catch (error) { setExtensionsError((error as Error).message) }
    finally { setExtensionsBusy(null) }
  }

  const applySkillTemplate = (template: string): void => {
    const templates: Record<string, Omit<AgentSkill, 'id'>> = {
      'code-review': { name: 'Code review', description: 'Review code for correctness and maintainability.', activation: 'auto', triggers: ['review', 'audit'], fileMatch: ['src/**/*.ts', 'src/**/*.tsx'], instructions: 'Inspect behavior, edge cases, security, regressions, and tests. Report concrete findings by severity with file paths.' },
      'test-writer': { name: 'Test writer', description: 'Create focused regression tests for changed behavior.', activation: 'auto', triggers: ['test', 'coverage', 'regression'], fileMatch: ['src/**/*', 'tests/**/*'], instructions: 'Identify observable behavior and write focused tests using the project’s existing test framework. Cover success, failure, and edge cases without over-mocking.' },
      documentation: { name: 'Documentation', description: 'Write accurate project documentation.', activation: 'manual', triggers: [], fileMatch: ['**/*.md'], instructions: 'Write concise documentation that matches actual behavior and commands. Do not invent APIs or capabilities.' },
      security: { name: 'Security audit', description: 'Audit trust boundaries and dangerous operations.', activation: 'manual', triggers: ['security', 'audit'], fileMatch: [], instructions: 'Inspect input validation, command execution, filesystem boundaries, secrets, network requests, and authorization. Report exploitable mechanisms with concrete mitigations.' },
      release: { name: 'Release safety', description: 'Validate release readiness and artifacts.', activation: 'manual', triggers: ['release'], fileMatch: [], instructions: 'Verify version consistency, tests, signatures, checksums, tags, release notes, and uploaded artifacts before publication.' },
      'ui-review': { name: 'UI and UX review', description: 'Review usability, accessibility, and responsive behavior.', activation: 'auto', triggers: ['ui', 'ux', 'interface'], fileMatch: ['src/**/*.tsx', 'src/**/*.css'], instructions: 'Review hierarchy, states, keyboard access, contrast, labels, overflow, responsiveness, and error feedback. Tie findings to concrete components.' }
    }
    const selected = templates[template]
    if (!selected) return
    setSkillWizardTemplate(template)
    setSkillWizardName(selected.name)
    setSkillWizardDescription(selected.description)
    setSkillWizardActivation(selected.activation)
    setSkillWizardTriggers(selected.triggers.join(', '))
    setSkillWizardPatterns(selected.fileMatch.join('\n'))
    setSkillWizardInstructions(selected.instructions)
  }

  const addSkillFromWizard = async (): Promise<void> => {
    setExtensionsBusy('skill-wizard')
    try {
      const config = JSON.parse(skillsConfigText) as SkillsConfigFile
      const id = skillWizardName.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64)
      if (!id) throw new Error('Skill name must produce a valid identifier')
      const skill: AgentSkill = {
        id,
        name: skillWizardName.trim(),
        description: skillWizardDescription.trim(),
        activation: skillWizardActivation,
        triggers: skillWizardTriggers.split(',').map(value => value.trim()).filter(Boolean),
        fileMatch: skillWizardPatterns.split(/[\n,]/).map(value => value.trim()).filter(Boolean),
        instructions: skillWizardInstructions.trim()
      }
      config.skills = [...(config.skills || []).filter(existing => existing.id !== id), skill]
      const result = await window.iuman.saveWorkspaceSkills(config)
      if (!result.success || !result.configuration) throw new Error(result.error || 'Unable to create Skill')
      setAgentExtensions(result.configuration)
      setSkillsConfigText(JSON.stringify(result.configuration.workspaceSkills, null, 2))
      setShowSkillWizard(false)
      setExtensionsError(null)
    } catch (error) { setExtensionsError((error as Error).message) }
    finally { setExtensionsBusy(null) }
  }

  const saveAgents = async (): Promise<void> => {
    setExtensionsBusy('agents')
    try {
      const result = await window.iuman.saveWorkspaceAgents(JSON.parse(agentsConfigText) as SubagentsConfigFile)
      if (!result.success || !result.configuration) throw new Error(result.error || 'Unable to save sub-agents')
      setAgentExtensions(result.configuration)
      setAgentsConfigText(JSON.stringify(result.configuration.workspaceAgents, null, 2))
      setExtensionsError(null)
    } catch (error) { setExtensionsError((error as Error).message) }
    finally { setExtensionsBusy(null) }
  }

  const trustExtension = async (extension: ExtensionStatus): Promise<void> => {
    if (!window.confirm(`Trust ${extension.kind} “${extension.name}”?\n\n${extension.description}\n\n${extension.summary}`)) return
    setExtensionsBusy(extension.id)
    const result = await window.iuman.trustAgentExtension(extension.kind, extension.id)
    if (result.success && result.configuration) setAgentExtensions(result.configuration)
    else setExtensionsError(result.error || `Unable to trust ${extension.name}`)
    setExtensionsBusy(null)
  }

  const previewSkillActivation = async (): Promise<void> => {
    const state = useAppStore.getState()
    const paths = [state.activeFilePath, ...state.openFiles.map(file => file.path)].filter((path): path is string => Boolean(path))
    const result = await window.iuman.previewSkills(skillPreviewPrompt, paths)
    if (!result.success || !result.context) setExtensionsError(result.error || 'Unable to preview Skills')
    else setSkillPreviewResult(`${result.context.activated.length ? `Activated: ${result.context.activated.join(', ')}\n\n` : 'No Skills activated.\n\n'}${result.context.content}`)
  }

  const runSubagentTest = async (extension: ExtensionStatus): Promise<void> => {
    setExtensionsBusy(extension.id)
    setSubagentResult('')
    const result = await window.iuman.testSubagent(extension.id, subagentTask)
    setSubagentResult(result.success ? JSON.stringify(result.data, null, 2) : result.error || 'Sub-agent failed')
    setExtensionsBusy(null)
  }

  const loadValidationConfiguration = async (): Promise<void> => {
    const result = await window.iuman.getValidationConfiguration()
    if (!result.success || !result.configuration) {
      setValidationError(result.error || 'Unable to load automatic validation')
      return
    }
    setValidationConfiguration(result.configuration)
    setValidationConfigText(JSON.stringify(result.configuration.config, null, 2))
    setValidationError(null)
  }

  const saveValidation = async (): Promise<void> => {
    setValidationBusy(true)
    try {
      const result = await window.iuman.saveValidationConfiguration(JSON.parse(validationConfigText) as ValidationConfig)
      if (!result.success || !result.configuration) throw new Error(result.error || 'Unable to save automatic validation')
      setValidationConfiguration(result.configuration)
      setValidationConfigText(JSON.stringify(result.configuration.config, null, 2))
      setValidationError(null)
    } catch (error) { setValidationError((error as Error).message) }
    finally { setValidationBusy(false) }
  }

  const trustValidation = async (): Promise<void> => {
    if (!validationConfiguration) return
    const commands = validationConfiguration.config.testCommands.map(command => `${command.command} ${command.args.join(' ')}`).join('\n') || 'No commands; review agent only.'
    if (!window.confirm(`Trust automatic validation for this workspace?\n\n${commands}\n\nCommands run automatically after successful Spec tasks.`)) return
    const result = await window.iuman.trustValidationConfiguration()
    if (result.success && result.configuration) setValidationConfiguration(result.configuration)
    else setValidationError(result.error || 'Unable to trust automatic validation')
  }

  const discoverValidation = async (): Promise<void> => {
    const result = await window.iuman.discoverValidationCommands()
    if (!result.success) {
      setValidationError(result.error || 'Unable to discover validation commands')
      return
    }
    const current = JSON.parse(validationConfigText) as ValidationConfig
    current.testCommands = result.commands
    setValidationConfigText(JSON.stringify(current, null, 2))
  }

  if (!settingsModalOpen) return null

  const handleClose = (): void => {
    setSettingsModalOpen(false)
  }

  const handleSave = async (): Promise<void> => {
    const portNum = parseInt(port) || 11434
    const contextNum = parseInt(contextLength) || 16384
    const maxTokensNum = parseInt(maxTokens) || 4096
    const tempNum = parseFloat(temperature) || 0.7
    const topPNum = parseFloat(topP) || 0.9
    
    await window.iuman.saveSettings({
      baseUrl: 'http://127.0.0.1',
      port: portNum,
      modelName: modelName || 'default',
      contextLength: contextNum,
      maxTokens: maxTokensNum,
      temperature: tempNum,
      topP: topPNum,
      systemPrompt: systemPrompt.trim(),
      routingMode
    })
    
    handleClose()
  }

  const formatSize = (bytes?: number): string => {
    if (!bytes) return ''
    const gb = bytes / (1024 * 1024 * 1024)
    return `${gb.toFixed(1)} GB`
  }

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
      onClick={(e) => e.target === e.currentTarget && handleClose()}
    >
      <div className={`bg-lg-surface border border-lg-border rounded-xl max-h-[86vh] flex flex-col ${activeTab === 'mcp' || activeTab === 'hooks' || activeTab === 'agents' ? 'w-[760px]' : 'w-[500px]'}`}>
        <div className="flex justify-between items-center p-4 border-b border-lg-border">
          <h2 className="text-lg font-semibold text-lg-text">Settings</h2>
          <button onClick={handleClose} className="text-lg-text-dim hover:text-lg-text">✕</button>
        </div>
        
        {/* Tabs */}
        <div className="flex border-b border-lg-border">
          <button
            onClick={() => setActiveTab('general')}
            className={`px-4 py-2 text-xs font-medium ${
              activeTab === 'general' 
                ? 'text-lg-accent border-b-2 border-lg-accent' 
                : 'text-lg-text-dim hover:text-lg-text'
            }`}
          >
            General
          </button>
          <button
            onClick={() => setActiveTab('model')}
            className={`px-4 py-2 text-xs font-medium ${
              activeTab === 'model' 
                ? 'text-lg-accent border-b-2 border-lg-accent' 
                : 'text-lg-text-dim hover:text-lg-text'
            }`}
          >
            Model
          </button>
          <button
            onClick={() => setActiveTab('advanced')}
            className={`px-4 py-2 text-xs font-medium ${
              activeTab === 'advanced' 
                ? 'text-lg-accent border-b-2 border-lg-accent' 
                : 'text-lg-text-dim hover:text-lg-text'
            }`}
          >
            Advanced
          </button>
          <button
            onClick={() => setActiveTab('mcp')}
            className={`px-4 py-2 text-xs font-medium ${
              activeTab === 'mcp'
                ? 'text-lg-accent border-b-2 border-lg-accent'
                : 'text-lg-text-dim hover:text-lg-text'
            }`}
          >
            MCP
          </button>
          <button
            onClick={() => setActiveTab('hooks')}
            className={`px-4 py-2 text-xs font-medium ${
              activeTab === 'hooks'
                ? 'text-lg-accent border-b-2 border-lg-accent'
                : 'text-lg-text-dim hover:text-lg-text'
            }`}
          >
            Hooks
          </button>
          <button
            onClick={() => setActiveTab('agents')}
            className={`px-4 py-2 text-xs font-medium ${
              activeTab === 'agents'
                ? 'text-lg-accent border-b-2 border-lg-accent'
                : 'text-lg-text-dim hover:text-lg-text'
            }`}
          >
            Agents
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {/* Tab General */}
          {activeTab === 'general' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs text-lg-text-dim mb-1">Automatic model routing</label>
                <select
                  value={routingMode}
                  onChange={(event) => setRoutingMode(event.target.value as typeof routingMode)}
                  className="w-full bg-lg-bg border border-lg-border rounded-lg px-3 py-2 text-sm text-lg-text"
                >
                  <option value="auto">Auto — best model for each task</option>
                  <option value="speed">Fast — prefer 3B models</option>
                  <option value="quality">Quality — use Qwen4 for complex tasks</option>
                  <option value="fixed">Fixed — always use the selected model</option>
                </select>
                <p className="text-[10px] text-lg-text-dim mt-1">
                  Auto keeps one model in memory and switches between Coding, Writing, tools, and review.
                </p>
              </div>

              <div>
                <label className="block text-xs text-lg-text-dim mb-1">Local server port</label>
                <input
                  type="text"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  className="w-full bg-lg-bg border border-lg-border rounded-lg px-3 py-2 text-sm text-lg-text"
                  placeholder="11434"
                />
              </div>
              
              <div>
                <label className="block text-xs text-lg-text-dim mb-1">Context Length</label>
                <select
                  value={contextLength}
                  onChange={(e) => setContextLength(e.target.value)}
                  className="w-full bg-lg-bg border border-lg-border rounded-lg px-3 py-2 text-sm text-lg-text"
                >
                  <option value="4096">4K token</option>
                  <option value="8192">8K token</option>
                  <option value="16384">16K token</option>
                  <option value="32768">32K token</option>
                  <option value="65536">64K token</option>
                </select>
              </div>
              
              <div>
                <label className="block text-xs text-lg-text-dim mb-1">Max Token Output</label>
                <input
                  type="text"
                  value={maxTokens}
                  onChange={(e) => setMaxTokens(e.target.value)}
                  className="w-full bg-lg-bg border border-lg-border rounded-lg px-3 py-2 text-sm text-lg-text"
                  placeholder="4096"
                />
              </div>
            </div>
          )}

          {/* Tab Model */}
          {activeTab === 'model' && (
            <div className="space-y-4">
              {/* Qwen4 preset optimized for this M2 Pro 16 GB */}
              <div className="p-3 bg-lg-bg border border-lg-border rounded-lg">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-lg-text">Qwen4 35B-A3B · llama.cpp</div>
                    <div className="text-xs text-lg-text-dim mt-1">
                      UD-IQ2_XXS · lazy Engram on SSD · Metal 35 layer · 8K context
                    </div>
                  </div>
                  <span className={`text-[10px] px-2 py-1 rounded-full ${
                    qwen4Status?.serverRunning
                      ? 'bg-lg-success/20 text-lg-success'
                      : qwen4Status?.modelReady
                        ? 'bg-lg-accent/20 text-lg-accent'
                        : 'bg-lg-surface2 text-lg-text-dim'
                  }`}>
                    {qwen4Status?.serverRunning ? 'ACTIVE' : qwen4Status?.modelReady ? 'READY' : 'DOWNLOADING'}
                  </span>
                </div>

                {qwen4Status && !qwen4Status.modelReady && (
                  <div className="mt-3">
                    <div className="w-full h-2 bg-lg-surface2 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-lg-accent transition-all"
                        style={{ width: `${Math.min(100, (qwen4Status.downloadedBytes / qwen4Status.totalBytes) * 100)}%` }}
                      />
                    </div>
                    <div className="text-[10px] text-lg-text-dim mt-1">
                      {formatSize(qwen4Status.downloadedBytes)} / {formatSize(qwen4Status.totalBytes)}
                    </div>
                  </div>
                )}

                {qwen4Error && <p className="text-xs text-lg-error mt-2">{qwen4Error}</p>}

                <button
                  onClick={() => void handleQwen4Toggle()}
                  disabled={!qwen4Status?.modelReady || qwen4Busy}
                  className={`mt-3 w-full px-3 py-2 text-xs rounded-lg text-white disabled:opacity-40 disabled:cursor-not-allowed ${
                    qwen4Status?.serverRunning ? 'bg-lg-error hover:bg-lg-error/80' : 'bg-lg-accent hover:bg-lg-accent-hover'
                  }`}
                >
                  {qwen4Busy ? 'Please wait…' : qwen4Status?.serverRunning ? 'Stop Qwen4' : 'Start Qwen4'}
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-lg-text-dim">Available Models</label>
                  <button 
                    onClick={loadModels}
                    className="text-xs text-lg-accent hover:text-lg-accent-hover"
                  >
                    Refresh
                  </button>
                </div>
                
                {loadingModels ? (
                  <div className="text-xs text-lg-text-dim py-4 text-center">Loading...</div>
                ) : availableModels.length > 0 ? (
                  <div className="border border-lg-border rounded-lg max-h-48 overflow-y-auto">
                    {availableModels.map((model) => (
                      <div
                        key={model.name}
                        onClick={() => {
                          setModelName(model.name)
                          if (model.backend === 'llamacpp') {
                            setPort(String(model.port || 8080))
                            setContextLength('8192')
                          } else if (model.backend === 'ollama') {
                            setPort('11434')
                          }
                        }}
                        className={`flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-lg-surface2 ${
                          modelName === model.name ? 'bg-lg-accent/20' : ''
                        }`}
                      >
                        <span className="text-sm text-lg-text">
                          {model.name}
                          {model.backend && <span className="ml-2 text-[10px] text-lg-text-dim">{model.backend}</span>}
                        </span>
                        {model.size && (
                          <span className="text-xs text-lg-text-dim">{formatSize(model.size)}</span>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-lg-text-dim py-4 text-center border border-lg-border rounded-lg">
                    No models found. Make sure Ollama is running.
                  </div>
                )}
              </div>
              
              <div>
                <label className="block text-xs text-lg-text-dim mb-1">Model Name (manual)</label>
                <input
                  type="text"
                  value={modelName}
                  onChange={(e) => setModelName(e.target.value)}
                  className="w-full bg-lg-bg border border-lg-border rounded-lg px-3 py-2 text-sm text-lg-text"
                  placeholder="llama3.2:3b"
                />
              </div>
            </div>
          )}

          {/* Tab Advanced */}
          {activeTab === 'advanced' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs text-lg-text-dim mb-1">
                  Temperature: {temperature}
                </label>
                <input
                  type="range"
                  min="0"
                  max="2"
                  step="0.1"
                  value={temperature}
                  onChange={(e) => setTemperature(e.target.value)}
                  className="w-full"
                />
                <div className="flex justify-between text-xs text-lg-text-dim mt-1">
                  <span>Precise (0)</span>
                  <span>Creative (2)</span>
                </div>
              </div>
              
              <div>
                <label className="block text-xs text-lg-text-dim mb-1">
                  Top P: {topP}
                </label>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={topP}
                  onChange={(e) => setTopP(e.target.value)}
                  className="w-full"
                />
                <div className="flex justify-between text-xs text-lg-text-dim mt-1">
                  <span>Focused (0)</span>
                  <span>Diverse (1)</span>
                </div>
              </div>
              
              <div>
                <label className="block text-xs text-lg-text-dim mb-1">
                  Custom System Prompt
                </label>
                <textarea
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  className="w-full bg-lg-bg border border-lg-border rounded-lg px-3 py-2 text-sm text-lg-text min-h-[100px] resize-y"
                  placeholder="Leave blank to use the default system prompt..."
                />
              </div>
              
              {/* Statistiche adattive del router */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs text-lg-text-dim">Observed performance on this Mac</label>
                  <button
                    onClick={() => window.iuman.getRoutingStats().then(result => setRoutingStats(result.entries))}
                    className="text-xs text-lg-accent hover:text-lg-accent-hover"
                  >
                    Refresh
                  </button>
                </div>
                {routingStats.length === 0 ? (
                  <p className="text-xs text-lg-text-dim bg-lg-bg border border-lg-border rounded-lg p-3">
                    Statistics will appear after at least one completed task.
                  </p>
                ) : (
                  <div className="max-h-44 overflow-y-auto border border-lg-border rounded-lg divide-y divide-lg-border">
                    {routingStats.map((stat, index) => (
                      <div key={`${stat.model}-${stat.task}-${index}`} className="px-3 py-2 bg-lg-bg text-xs">
                        <div className="flex justify-between gap-2">
                          <span className="text-lg-text font-mono truncate">{stat.model}</span>
                          <span className="text-lg-accent">{stat.averageTokensPerSecond > 0 ? `${stat.averageTokensPerSecond.toFixed(1)} tok/s` : '— tok/s'}</span>
                        </div>
                        <div className="text-lg-text-dim mt-1">
                          {stat.task} · {stat.successes}/{stat.samples} successes · {stat.averageDurationSeconds.toFixed(1)}s average
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Template prompts */}
              <div>
                <label className="block text-xs text-lg-text-dim mb-2">Prompt Templates</label>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => setSystemPrompt('Sei un assistente AI che risponde in italiano. Sii conciso e preciso.')}
                    className="px-2 py-1 bg-lg-bg border border-lg-border rounded text-xs text-lg-text hover:bg-lg-surface2"
                  >
                    🇮🇹 Italian
                  </button>
                  <button
                    onClick={() => setSystemPrompt('You are a helpful AI assistant. Be concise and accurate.')}
                    className="px-2 py-1 bg-lg-bg border border-lg-border rounded text-xs text-lg-text hover:bg-lg-surface2"
                  >
                    🇬🇧 English
                  </button>
                  <button
                    onClick={() => setSystemPrompt('You are an expert software engineer. Produce clean, maintainable code and follow best practices. Reply in English.')}
                    className="px-2 py-1 bg-lg-bg border border-lg-border rounded text-xs text-lg-text hover:bg-lg-surface2"
                  >
                    💻 Coding
                  </button>
                  <button
                    onClick={() => setSystemPrompt('You are a creative writing assistant. Help write stories, novels, and creative content while preserving the requested language and tone.')}
                    className="px-2 py-1 bg-lg-bg border border-lg-border rounded text-xs text-lg-text hover:bg-lg-surface2"
                  >
                    ✍️ Writing
                  </button>
                </div>
              </div>
            </div>
          )}
          {/* Tab MCP */}
          {activeTab === 'mcp' && (
            <div className="space-y-4">
              <div className="p-3 bg-lg-bg border border-lg-border rounded-lg">
                <h3 className="text-sm font-medium text-lg-text">Model Context Protocol</h3>
                <p className="mt-1 text-xs text-lg-text-dim">MCP servers remain disconnected until you explicitly trust and start them. Every MCP tool call still requires confirmation.</p>
                <div className="mt-2 text-[10px] font-mono text-lg-text-dim break-all">Workspace: {mcpConfiguration?.workspaceConfigPath || 'Open a workspace to configure MCP'}</div>
                <div className="text-[10px] font-mono text-lg-text-dim break-all">User defaults: {mcpConfiguration?.userConfigPath || '~/.iuman/mcp.json'}</div>
              </div>

              {mcpError && <div className="p-3 rounded-lg border border-lg-error bg-lg-error/10 text-xs text-lg-error">{mcpError}</div>}
              <div className="flex gap-2">
                <button onClick={() => setShowMcpWizard(value => !value)} className="px-3 py-1.5 rounded bg-lg-accent text-white text-xs">+ Add MCP Server</button>
                <button onClick={() => void createMcpStarterPack()} disabled={!mcpConfiguration?.workspaceConfigPath || mcpBusy === 'starter'} className="px-3 py-1.5 rounded bg-lg-success text-white text-xs disabled:opacity-40">{mcpBusy === 'starter' ? 'Creating…' : 'Create local Git/Workspace Starter Pack'}</button>
              </div>
              {showMcpWizard && (
                <div className="p-3 border border-lg-accent/40 rounded-lg bg-lg-accent/5 space-y-3">
                  <div className="grid grid-cols-2 gap-3"><label className="text-[10px] text-lg-text-dim">Server name<input value={mcpWizardName} onChange={event => setMcpWizardName(event.target.value)} className="mt-1 w-full bg-lg-bg border border-lg-border rounded px-2 py-1.5 text-xs text-lg-text" /></label><label className="text-[10px] text-lg-text-dim">Transport<select value={mcpWizardType} onChange={event => setMcpWizardType(event.target.value as 'stdio' | 'http')} className="mt-1 w-full bg-lg-bg border border-lg-border rounded px-2 py-1.5 text-xs text-lg-text"><option value="stdio">Local stdio</option><option value="http">Streamable HTTP</option></select></label></div>
                  {mcpWizardType === 'stdio' ? <><label className="block text-[10px] text-lg-text-dim">Command<input value={mcpWizardCommand} onChange={event => setMcpWizardCommand(event.target.value)} className="mt-1 w-full bg-lg-bg border border-lg-border rounded px-2 py-1.5 text-xs text-lg-text font-mono" /></label><label className="block text-[10px] text-lg-text-dim">Arguments, one per line<textarea value={mcpWizardArgs} onChange={event => setMcpWizardArgs(event.target.value)} rows={3} className="mt-1 w-full bg-lg-bg border border-lg-border rounded p-2 text-xs text-lg-text font-mono resize-none" /></label><label className="block text-[10px] text-lg-text-dim">Environment JSON<textarea value={mcpWizardEnv} onChange={event => setMcpWizardEnv(event.target.value)} rows={3} className="mt-1 w-full bg-lg-bg border border-lg-border rounded p-2 text-xs text-lg-text font-mono resize-none" /></label></> : <><label className="block text-[10px] text-lg-text-dim">MCP URL<input value={mcpWizardUrl} onChange={event => setMcpWizardUrl(event.target.value)} className="mt-1 w-full bg-lg-bg border border-lg-border rounded px-2 py-1.5 text-xs text-lg-text font-mono" /></label><label className="flex items-center gap-2 text-xs text-lg-text"><input type="checkbox" checked={mcpWizardAllowRemote} onChange={event => setMcpWizardAllowRemote(event.target.checked)} />Allow non-local HTTPS server</label></>}
                  <div className="flex justify-end gap-2"><button onClick={() => setShowMcpWizard(false)} className="px-2 py-1 text-xs text-lg-text-dim">Cancel</button><button onClick={() => void addMcpFromWizard()} disabled={mcpBusy === 'wizard'} className="px-3 py-1.5 rounded bg-lg-accent text-white text-xs">Save server</button></div>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs text-lg-text-dim">Workspace MCP configuration</label>
                  <div className="flex gap-2">
                    <button onClick={() => setMcpConfigText(JSON.stringify({ mcpServers: { 'local-tools': { type: 'stdio', command: 'node', args: ['${workspaceFolder}/tools/mcp-server.mjs'], enabled: true } } }, null, 2))} className="text-xs text-lg-text-dim hover:text-lg-text">Insert local example</button>
                    <button onClick={() => void loadMcpConfiguration()} className="text-xs text-lg-accent hover:text-lg-accent-hover">Reload</button>
                  </div>
                </div>
                <textarea value={mcpConfigText} onChange={event => setMcpConfigText(event.target.value)} spellCheck={false} className="w-full h-52 bg-[#0b0b0d] border border-lg-border rounded-lg p-3 font-mono text-[11px] leading-5 text-lg-text resize-y outline-none focus:border-lg-accent" />
                <button onClick={() => void saveMcpConfiguration()} disabled={!mcpConfiguration?.workspaceConfigPath || mcpBusy === 'save'} className="mt-2 px-3 py-1.5 rounded bg-lg-accent text-white text-xs disabled:opacity-40">{mcpBusy === 'save' ? 'Saving…' : 'Save and reload servers'}</button>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2"><label className="text-xs text-lg-text-dim">Configured servers</label><span className="text-[10px] text-lg-text-dim">Workspace entries override user entries with the same name.</span></div>
                <div className="space-y-2">
                  {(mcpConfiguration?.effectiveServers || []).length === 0 && <div className="p-4 text-center text-xs text-lg-text-dim border border-lg-border rounded-lg">No MCP servers configured.</div>}
                  {(mcpConfiguration?.effectiveServers || []).map(server => (
                    <div key={server.name} className="p-3 bg-lg-bg border border-lg-border rounded-lg">
                      <div className="flex items-start gap-3">
                        <span className={`mt-1 w-2.5 h-2.5 rounded-full ${server.state === 'connected' ? 'bg-lg-success' : server.state === 'error' ? 'bg-lg-error' : server.state === 'connecting' ? 'bg-lg-warning animate-pulse' : 'bg-lg-text-dim'}`} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2"><span className="text-sm font-medium text-lg-text">{server.name}</span><span className="text-[9px] px-1.5 py-0.5 rounded bg-lg-surface2 text-lg-text-dim">{server.source}</span><span className="text-[9px] text-lg-accent">{server.transport}</span>{!server.trusted && <span className="text-[9px] text-lg-warning">approval required</span>}</div>
                          <div className="mt-1 text-[10px] font-mono text-lg-text-dim truncate" title={server.summary}>{server.summary}</div>
                          {server.state === 'connected' && <div className="mt-1 text-[10px] text-lg-text-dim">{server.toolCount} tools · {server.resourceCount} resources · {server.promptCount} prompts</div>}
                          {server.tools.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{server.tools.slice(0, 12).map(tool => <span key={tool.name} title={tool.description} className="px-1.5 py-0.5 rounded bg-lg-surface2 text-[9px] text-lg-text">{tool.name}{tool.destructive ? ' ⚠' : ''}</span>)}</div>}
                          {server.error && <div className="mt-2 text-xs text-lg-error">{server.error}</div>}
                          {server.logs && <pre className="mt-2 max-h-20 overflow-auto p-2 bg-lg-surface rounded text-[9px] text-lg-text-dim whitespace-pre-wrap">{server.logs}</pre>}
                        </div>
                        {server.state === 'connected' ? <button onClick={() => void disconnectMcpServer(server.name)} disabled={mcpBusy === server.name} className="px-2 py-1 rounded bg-lg-error text-white text-[10px] disabled:opacity-40">Disconnect</button> : <button onClick={() => void connectMcpServer(server)} disabled={mcpBusy === server.name} className="px-2 py-1 rounded bg-lg-accent text-white text-[10px] disabled:opacity-40">{mcpBusy === server.name ? 'Connecting…' : server.trusted ? 'Connect' : 'Trust & connect'}</button>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
          {/* Tab Hooks */}
          {activeTab === 'hooks' && (
            <div className="space-y-4">
              <div className="p-3 bg-lg-bg border border-lg-border rounded-lg">
                <h3 className="text-sm font-medium text-lg-text">Workspace Hooks</h3>
                <p className="mt-1 text-xs text-lg-text-dim">Run trusted commands or inject trusted prompt context on workspace, agent, tool, file, and Spec task events.</p>
                <div className="mt-2 text-[10px] font-mono text-lg-text-dim break-all">Workspace: {hooksConfiguration?.workspaceConfigPath || 'Open a workspace to configure Hooks'}</div>
                <div className="text-[10px] font-mono text-lg-text-dim break-all">User defaults: {hooksConfiguration?.userConfigPath || '~/.iuman/hooks.json'}</div>
              </div>

              {hooksError && <div className="p-3 rounded-lg border border-lg-error bg-lg-error/10 text-xs text-lg-error">{hooksError}</div>}

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs text-lg-text-dim">Workspace Hooks configuration</label>
                  <div className="flex gap-2">
                    <button onClick={() => setHooksConfigText(JSON.stringify({ hooks: [{ id: 'project-rules', name: 'Project rules', event: 'beforeAgentTask', type: 'prompt', prompt: 'Follow workspace conventions and run the relevant tests before completion.', enabled: true }] }, null, 2))} className="text-xs text-lg-text-dim hover:text-lg-text">Insert prompt example</button>
                    <button onClick={() => void loadHooksConfiguration()} className="text-xs text-lg-accent hover:text-lg-accent-hover">Reload</button>
                  </div>
                </div>
                <textarea value={hooksConfigText} onChange={event => setHooksConfigText(event.target.value)} spellCheck={false} className="w-full h-52 bg-[#0b0b0d] border border-lg-border rounded-lg p-3 font-mono text-[11px] leading-5 text-lg-text resize-y outline-none focus:border-lg-accent" />
                <button onClick={() => void saveHooksConfiguration()} disabled={!hooksConfiguration?.workspaceConfigPath || hooksBusy === 'save'} className="mt-2 px-3 py-1.5 rounded bg-lg-accent text-white text-xs disabled:opacity-40">{hooksBusy === 'save' ? 'Saving…' : 'Save and reload hooks'}</button>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2"><label className="text-xs text-lg-text-dim">Configured hooks</label><span className="text-[10px] text-lg-text-dim">Configuration changes invalidate trust.</span></div>
                <div className="space-y-2">
                  {(hooksConfiguration?.effectiveHooks || []).length === 0 && <div className="p-4 text-center text-xs text-lg-text-dim border border-lg-border rounded-lg">No Hooks configured.</div>}
                  {(hooksConfiguration?.effectiveHooks || []).map(hook => (
                    <div key={hook.id} className="p-3 bg-lg-bg border border-lg-border rounded-lg">
                      <div className="flex items-start gap-3">
                        <span className={`mt-1 w-2.5 h-2.5 rounded-full ${hook.lastRun?.blocked ? 'bg-lg-error' : hook.lastRun?.success ? 'bg-lg-success' : hook.trusted ? 'bg-lg-accent' : 'bg-lg-warning'}`} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2"><span className="text-sm font-medium text-lg-text">{hook.name}</span><span className="text-[9px] px-1.5 py-0.5 rounded bg-lg-surface2 text-lg-text-dim">{hook.source}</span><span className="text-[9px] text-lg-accent">{hook.event}</span><span className="text-[9px] text-lg-text-dim">{hook.type}</span>{!hook.trusted && <span className="text-[9px] text-lg-warning">approval required</span>}</div>
                          <div className="mt-1 text-[10px] font-mono text-lg-text-dim break-all">{hook.summary}</div>
                          {hook.lastRun && <div className={`mt-2 text-[10px] ${hook.lastRun.blocked ? 'text-lg-error' : 'text-lg-text-dim'}`}>{hook.lastRun.blocked ? 'Blocked' : hook.lastRun.success ? 'Passed' : 'Failed'} · {hook.lastRun.durationMs} ms{hook.lastRun.message ? ` · ${hook.lastRun.message}` : ''}</div>}
                        </div>
                        <div className="flex gap-2">
                          {!hook.trusted && <button onClick={() => void trustConfiguredHook(hook)} disabled={hooksBusy === hook.id} className="px-2 py-1 rounded bg-lg-warning text-black text-[10px] disabled:opacity-40">Trust</button>}
                          <button onClick={() => void testConfiguredHook(hook)} disabled={!hook.trusted || hooksBusy === hook.id} className="px-2 py-1 rounded bg-lg-accent text-white text-[10px] disabled:opacity-40">{hooksBusy === hook.id ? 'Running…' : 'Test'}</button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
          {/* Tab Agents */}
          {activeTab === 'agents' && (
            <div className="space-y-4">
              <div className="p-3 bg-lg-bg border border-lg-border rounded-lg">
                <div className="flex items-start justify-between gap-3"><div><h3 className="text-sm font-medium text-lg-text">Skills and Sub-agents</h3><p className="mt-1 text-xs text-lg-text-dim">Skills inject trusted specialist instructions. Sub-agents run isolated, read-only investigations with fresh context and return findings to the parent agent.</p></div><div className="flex gap-2"><button onClick={() => void importWorkspaceSetup()} className="px-2 py-1 rounded bg-lg-surface2 text-xs text-lg-text">Import setup</button><button onClick={() => void exportWorkspaceSetup()} className="px-2 py-1 rounded bg-lg-surface2 text-xs text-lg-text">Export setup</button></div></div>
                <div className="mt-2 text-[10px] font-mono text-lg-text-dim break-all">Skills: {agentExtensions?.skillsPath || 'Open a workspace'}</div>
                <div className="text-[10px] font-mono text-lg-text-dim break-all">Agents: {agentExtensions?.agentsPath || 'Open a workspace'}</div>
              </div>
              {extensionsError && <div className="p-3 rounded-lg border border-lg-error bg-lg-error/10 text-xs text-lg-error">{extensionsError}</div>}

              <div className="p-3 bg-lg-bg border border-lg-border rounded-lg">
                <div className="flex items-start justify-between gap-3">
                  <div><h3 className="text-sm font-medium text-lg-text">Automatic Test & Review Agent</h3><p className="mt-1 text-xs text-lg-text-dim">Runs trusted commands and an independent read-only review after each successful Spec task. A failing verdict keeps the task open.</p><div className="mt-1 text-[10px] font-mono text-lg-text-dim">{validationConfiguration?.configPath || 'Open a workspace'}</div></div>
                  <span className={`px-2 py-1 rounded text-[10px] ${validationConfiguration?.config.enabled ? validationConfiguration.trusted ? 'bg-lg-success/20 text-lg-success' : 'bg-lg-warning/20 text-lg-warning' : 'bg-lg-surface2 text-lg-text-dim'}`}>{validationConfiguration?.config.enabled ? validationConfiguration.trusted ? 'ACTIVE' : 'APPROVAL REQUIRED' : 'DISABLED'}</span>
                </div>
                {validationError && <div className="mt-2 text-xs text-lg-error">{validationError}</div>}
                <div className="mt-3 flex gap-3">
                  <textarea value={validationConfigText} onChange={event => setValidationConfigText(event.target.value)} spellCheck={false} className="flex-1 h-44 bg-[#0b0b0d] border border-lg-border rounded-lg p-3 font-mono text-[10px] leading-4 text-lg-text resize-y outline-none focus:border-lg-accent" />
                  <div className="w-40 flex flex-col gap-2">
                    <button onClick={() => void discoverValidation()} className="px-2 py-1.5 rounded bg-lg-surface2 text-lg-text text-xs">Discover commands</button>
                    <button onClick={() => void saveValidation()} disabled={!validationConfiguration?.configPath || validationBusy} className="px-2 py-1.5 rounded bg-lg-accent text-white text-xs disabled:opacity-40">{validationBusy ? 'Saving…' : 'Save validation'}</button>
                    {validationConfiguration?.config.enabled && !validationConfiguration.trusted && <button onClick={() => void trustValidation()} className="px-2 py-1.5 rounded bg-lg-warning text-black text-xs">Trust & enable</button>}
                  </div>
                </div>
              </div>

              <div className="flex gap-2"><button onClick={() => setShowSkillWizard(value => !value)} className="px-3 py-1.5 rounded bg-lg-accent text-white text-xs">+ Create Skill</button></div>
              {showSkillWizard && (
                <div className="p-3 border border-lg-accent/40 rounded-lg bg-lg-accent/5 space-y-3">
                  <div className="grid grid-cols-3 gap-3"><label className="text-[10px] text-lg-text-dim">Template<select value={skillWizardTemplate} onChange={event => applySkillTemplate(event.target.value)} className="mt-1 w-full bg-lg-bg border border-lg-border rounded px-2 py-1.5 text-xs text-lg-text"><option value="code-review">Code Review</option><option value="test-writer">Test Writer</option><option value="documentation">Documentation</option><option value="security">Security Audit</option><option value="release">Release Safety</option><option value="ui-review">UI/UX Review</option></select></label><label className="text-[10px] text-lg-text-dim">Name<input value={skillWizardName} onChange={event => setSkillWizardName(event.target.value)} className="mt-1 w-full bg-lg-bg border border-lg-border rounded px-2 py-1.5 text-xs text-lg-text" /></label><label className="text-[10px] text-lg-text-dim">Activation<select value={skillWizardActivation} onChange={event => setSkillWizardActivation(event.target.value as 'auto' | 'manual')} className="mt-1 w-full bg-lg-bg border border-lg-border rounded px-2 py-1.5 text-xs text-lg-text"><option value="auto">Automatic</option><option value="manual">Manual</option></select></label></div>
                  <label className="block text-[10px] text-lg-text-dim">Description<input value={skillWizardDescription} onChange={event => setSkillWizardDescription(event.target.value)} className="mt-1 w-full bg-lg-bg border border-lg-border rounded px-2 py-1.5 text-xs text-lg-text" /></label>
                  <div className="grid grid-cols-2 gap-3"><label className="text-[10px] text-lg-text-dim">Triggers, comma separated<input value={skillWizardTriggers} onChange={event => setSkillWizardTriggers(event.target.value)} className="mt-1 w-full bg-lg-bg border border-lg-border rounded px-2 py-1.5 text-xs text-lg-text" /></label><label className="text-[10px] text-lg-text-dim">File globs, one per line<textarea value={skillWizardPatterns} onChange={event => setSkillWizardPatterns(event.target.value)} rows={2} className="mt-1 w-full bg-lg-bg border border-lg-border rounded p-2 text-xs text-lg-text font-mono resize-none" /></label></div>
                  <label className="block text-[10px] text-lg-text-dim">Instructions<textarea value={skillWizardInstructions} onChange={event => setSkillWizardInstructions(event.target.value)} rows={5} className="mt-1 w-full bg-lg-bg border border-lg-border rounded p-2 text-xs text-lg-text resize-y" /></label>
                  <div className="flex justify-end gap-2"><button onClick={() => setShowSkillWizard(false)} className="px-2 py-1 text-xs text-lg-text-dim">Cancel</button><button onClick={() => void addSkillFromWizard()} disabled={extensionsBusy === 'skill-wizard'} className="px-3 py-1.5 rounded bg-lg-accent text-white text-xs">Create Skill</button></div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="flex justify-between mb-2"><label className="text-xs text-lg-text-dim">Workspace Skills</label><button onClick={() => setSkillsConfigText(JSON.stringify({ skills: [{ id: 'code-review', name: 'Code review', description: 'Review code for correctness and maintainability.', activation: 'auto', triggers: ['review', 'audit'], fileMatch: ['src/**/*.ts', 'src/**/*.tsx'], instructions: 'Inspect behavior, edge cases, security, and tests. Report findings by severity with file paths.' }] }, null, 2))} className="text-xs text-lg-accent">Example</button></div>
                  <textarea value={skillsConfigText} onChange={event => setSkillsConfigText(event.target.value)} spellCheck={false} className="w-full h-64 bg-[#0b0b0d] border border-lg-border rounded-lg p-3 font-mono text-[10px] leading-4 text-lg-text resize-y outline-none focus:border-lg-accent" />
                  <button onClick={() => void saveSkills()} disabled={!agentExtensions?.skillsPath || extensionsBusy === 'skills'} className="mt-2 px-3 py-1.5 rounded bg-lg-accent text-white text-xs disabled:opacity-40">{extensionsBusy === 'skills' ? 'Saving…' : 'Save Skills'}</button>
                </div>
                <div>
                  <div className="flex justify-between mb-2"><label className="text-xs text-lg-text-dim">Workspace Sub-agents</label><button onClick={() => setAgentsConfigText(JSON.stringify({ agents: [{ id: 'reviewer', name: 'Reviewer', description: 'Independent architecture and code reviewer.', systemPrompt: 'Find concrete correctness, security, and maintainability problems. Prioritize evidence over style.', modelProfile: 'quality', allowedTools: ['read_file', 'list_directory', 'search_code'], maxIterations: 6, enabled: true }] }, null, 2))} className="text-xs text-lg-accent">Example</button></div>
                  <textarea value={agentsConfigText} onChange={event => setAgentsConfigText(event.target.value)} spellCheck={false} className="w-full h-64 bg-[#0b0b0d] border border-lg-border rounded-lg p-3 font-mono text-[10px] leading-4 text-lg-text resize-y outline-none focus:border-lg-accent" />
                  <button onClick={() => void saveAgents()} disabled={!agentExtensions?.agentsPath || extensionsBusy === 'agents'} className="mt-2 px-3 py-1.5 rounded bg-lg-accent text-white text-xs disabled:opacity-40">{extensionsBusy === 'agents' ? 'Saving…' : 'Save Sub-agents'}</button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="p-3 bg-lg-bg border border-lg-border rounded-lg">
                  <label className="text-xs font-medium text-lg-text">Skill activation preview</label>
                  <input value={skillPreviewPrompt} onChange={event => setSkillPreviewPrompt(event.target.value)} placeholder="Try: review the active file or @skill:code-review" className="mt-2 w-full bg-lg-surface border border-lg-border rounded px-2 py-1.5 text-xs text-lg-text" />
                  <button onClick={() => void previewSkillActivation()} className="mt-2 px-2 py-1 rounded bg-lg-surface2 text-xs text-lg-text">Preview</button>
                  {skillPreviewResult && <pre className="mt-2 max-h-40 overflow-auto text-[9px] text-lg-text-dim whitespace-pre-wrap">{skillPreviewResult}</pre>}
                </div>
                <div className="p-3 bg-lg-bg border border-lg-border rounded-lg">
                  <label className="text-xs font-medium text-lg-text">Sub-agent test task</label>
                  <textarea value={subagentTask} onChange={event => setSubagentTask(event.target.value)} rows={4} className="mt-2 w-full bg-lg-surface border border-lg-border rounded p-2 text-xs text-lg-text resize-none" />
                  {subagentResult && <pre className="mt-2 max-h-40 overflow-auto text-[9px] text-lg-text-dim whitespace-pre-wrap">{subagentResult}</pre>}
                </div>
              </div>

              <div className="space-y-2">
                {(agentExtensions?.effectiveExtensions || []).length === 0 && <div className="p-4 text-center text-xs text-lg-text-dim border border-lg-border rounded-lg">No Skills or Sub-agents configured.</div>}
                {(agentExtensions?.effectiveExtensions || []).map(extension => (
                  <div key={`${extension.kind}-${extension.id}`} className="p-3 bg-lg-bg border border-lg-border rounded-lg flex items-start gap-3">
                    <span className={`mt-1 w-2.5 h-2.5 rounded-full ${extension.trusted ? 'bg-lg-success' : 'bg-lg-warning'}`} />
                    <div className="flex-1 min-w-0"><div className="flex items-center gap-2"><span className="text-sm font-medium text-lg-text">{extension.name}</span><span className="text-[9px] text-lg-accent">{extension.kind}</span><span className="text-[9px] text-lg-text-dim">{extension.source}</span>{!extension.trusted && <span className="text-[9px] text-lg-warning">approval required</span>}</div><p className="mt-1 text-xs text-lg-text-dim">{extension.description}</p><div className="mt-1 text-[9px] font-mono text-lg-text-dim">{extension.summary}</div></div>
                    <div className="flex gap-2">{!extension.trusted && <button onClick={() => void trustExtension(extension)} disabled={extensionsBusy === extension.id} className="px-2 py-1 rounded bg-lg-warning text-black text-[10px]">Trust</button>}{extension.kind === 'subagent' && <button onClick={() => void runSubagentTest(extension)} disabled={!extension.trusted || extensionsBusy === extension.id || !subagentTask.trim()} className="px-2 py-1 rounded bg-lg-accent text-white text-[10px] disabled:opacity-40">{extensionsBusy === extension.id ? 'Running…' : 'Test'}</button>}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 p-4 border-t border-lg-border">
          <button
            type="button"
            onClick={handleClose}
            className="px-3 py-1.5 text-xs text-lg-text-dim hover:text-lg-text"
          >
            Cancel
          </button>
          {activeTab !== 'mcp' && activeTab !== 'hooks' && activeTab !== 'agents' && (
            <button
              type="button"
              onClick={handleSave}
              className="px-3 py-1.5 bg-lg-accent hover:bg-lg-accent-hover text-white text-xs rounded-lg"
            >
              Save
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
