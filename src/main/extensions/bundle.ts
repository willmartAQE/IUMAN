import { promises as fs } from 'fs'
import { basename, join } from 'path'
import { dialog, BrowserWindow } from 'electron'
import { toolsManager } from '../tools'
import { mcpManager } from '../mcp/manager'
import { hookManager } from '../hooks/manager'
import { skillManager } from '../agents/skills'
import { subagentManager } from '../agents/subagents'
import { steeringManager } from '../steering/manager'
import { validationManager } from '../validation/manager'
import { sanitizeMcp } from './sanitize'
import type { SkillsConfigFile } from '@shared/agents'
import type { McpConfigFile } from '@shared/mcp'
import type { SteeringDocument } from '@shared/steering'

interface ExtensionBundle {
  version: 1
  exportedAt: string
  sourceWorkspace: string
  mcp: McpConfigFile
  hooks: unknown
  skills: unknown
  agents: unknown
  validation: unknown
  steering: SteeringDocument[]
  warnings: string[]
}

export async function exportExtensionBundle(): Promise<{ success: boolean; canceled?: boolean; path?: string; warnings?: string[]; error?: string }> {
  try {
    const workspace = toolsManager.getWorkspace()
    if (!workspace) throw new Error('Open a workspace before exporting setup')
    const [mcp, hooks, skills, agents, validation, steeringSummaries] = await Promise.all([
      mcpManager.getConfiguration(),
      hookManager.getConfiguration(),
      skillManager.getWorkspaceConfig(),
      subagentManager.getWorkspaceConfig(),
      validationManager.getConfiguration(),
      steeringManager.list(workspace)
    ])
    const steering = await Promise.all(steeringSummaries.map(summary => steeringManager.get(workspace, summary.id)))
    const sanitized = sanitizeMcp(mcp.workspaceConfig)
    const bundle: ExtensionBundle = {
      version: 1,
      exportedAt: new Date().toISOString(),
      sourceWorkspace: basename(workspace),
      mcp: sanitized.config,
      hooks: hooks.workspaceConfig,
      skills,
      agents,
      validation: validation.config,
      steering,
      warnings: sanitized.warnings
    }
    const result = await dialog.showSaveDialog(BrowserWindow.getAllWindows()[0], {
      title: 'Export IUMAN workspace setup',
      defaultPath: `${basename(workspace)}-iuman-setup.json`,
      filters: [{ name: 'IUMAN Setup', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePath) return { success: false, canceled: true }
    await fs.writeFile(result.filePath, JSON.stringify(bundle, null, 2), { encoding: 'utf-8', mode: 0o600 })
    return { success: true, path: result.filePath, warnings: sanitized.warnings }
  } catch (error) {
    return { success: false, error: (error as Error).message }
  }
}

export async function restoreExtensionBundle(): Promise<{ success: boolean; canceled?: boolean; source?: string; error?: string }> {
  try {
    const workspace = toolsManager.getWorkspace()
    if (!workspace) throw new Error('Open a workspace before importing setup')
    const result = await dialog.showOpenDialog(BrowserWindow.getAllWindows()[0], {
      title: 'Import IUMAN workspace setup',
      properties: ['openFile'],
      filters: [{ name: 'IUMAN Setup', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePaths[0]) return { success: false, canceled: true }
    const bundle = JSON.parse(await fs.readFile(result.filePaths[0], 'utf-8')) as Partial<ExtensionBundle>
    if (bundle.version !== 1 || !bundle.mcp || !bundle.hooks || !bundle.skills || !bundle.agents || !bundle.validation || !Array.isArray(bundle.steering)) {
      throw new Error('Invalid or unsupported IUMAN setup bundle')
    }
    const [currentMcp, currentHooks, currentSkills, currentAgents, currentValidation, currentSteeringSummaries] = await Promise.all([
      mcpManager.getConfiguration(),
      hookManager.getConfiguration(),
      skillManager.getWorkspaceConfig(),
      subagentManager.getWorkspaceConfig(),
      validationManager.getConfiguration(),
      steeringManager.list(workspace)
    ])
    const currentSteering = await Promise.all(currentSteeringSummaries.map(summary => steeringManager.get(workspace, summary.id)))
    const backupPath = join(workspace, '.iuman', `setup-import-backup-${Date.now()}.json`)
    await fs.mkdir(join(workspace, '.iuman'), { recursive: true })
    const backupContent = JSON.stringify({
      version: 1,
      exportedAt: new Date().toISOString(),
      sourceWorkspace: basename(workspace),
      mcp: currentMcp.workspaceConfig,
      hooks: currentHooks.workspaceConfig,
      skills: currentSkills,
      agents: currentAgents,
      validation: currentValidation.config,
      steering: currentSteering,
      warnings: ['Automatic backup created before restoring setup']
    }, null, 2)
    await fs.writeFile(backupPath, backupContent, 'utf-8')
    await fs.chmod(backupPath, 0o600)
    await Promise.all([
      mcpManager.revokeWorkspaceTrust(),
      hookManager.revokeWorkspaceTrust(),
      skillManager.revokeWorkspaceTrust(),
      subagentManager.revokeWorkspaceTrust(),
      validationManager.revokeWorkspaceTrust()
    ])
    await mcpManager.saveWorkspaceConfig(bundle.mcp)
    await hookManager.saveWorkspaceConfig(bundle.hooks)
    await skillManager.saveWorkspaceConfig(bundle.skills as SkillsConfigFile)
    await subagentManager.saveWorkspaceConfig(bundle.agents)
    await validationManager.saveConfiguration(bundle.validation)
    for (const document of bundle.steering) await steeringManager.save(workspace, document)
    return { success: true, source: result.filePaths[0] }
  } catch (error) {
    return { success: false, error: (error as Error).message }
  }
}
