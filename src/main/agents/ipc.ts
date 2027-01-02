import { ipcMain } from 'electron'
import { homedir } from 'os'
import { join } from 'path'
import { skillManager } from './skills'
import { subagentManager } from './subagents'
import { exportExtensionBundle, restoreExtensionBundle } from '../extensions/bundle'
import { toolsManager } from '../tools'
import type { AgentExtensionsConfiguration, SkillsConfigFile } from '@shared/agents'

async function configuration(): Promise<AgentExtensionsConfiguration> {
  const [workspaceSkills, workspaceAgents, skillStatuses, agentStatuses] = await Promise.all([
    skillManager.getWorkspaceConfig(),
    subagentManager.getWorkspaceConfig(),
    skillManager.listStatuses(),
    subagentManager.listStatuses()
  ])
  const workspace = toolsManager.getWorkspace()
  return {
    workspaceSkills,
    workspaceAgents,
    effectiveExtensions: [...skillStatuses, ...agentStatuses],
    skillsPath: workspace ? join(workspace, '.iuman', 'skills') : null,
    agentsPath: workspace ? join(workspace, '.iuman', 'agents.json') : null,
    userSkillsPath: join(homedir(), '.iuman', 'skills'),
    userAgentsPath: join(homedir(), '.iuman', 'agents.json')
  }
}

export function registerAgentExtensionIpcHandlers(): void {
  ipcMain.handle('extensions:getConfiguration', async () => {
    try { return { success: true, configuration: await configuration() } }
    catch (error) { return { success: false, error: (error as Error).message } }
  })

  ipcMain.handle('extensions:saveSkills', async (_event, config: SkillsConfigFile) => {
    try {
      await skillManager.saveWorkspaceConfig(config)
      return { success: true, configuration: await configuration() }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('extensions:saveAgents', async (_event, config: unknown) => {
    try {
      await subagentManager.saveWorkspaceConfig(config)
      return { success: true, configuration: await configuration() }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('extensions:trust', async (_event, kind: 'skill' | 'subagent', id: string) => {
    try {
      if (kind === 'skill') await skillManager.trust(String(id))
      else await subagentManager.trust(String(id))
      return { success: true, configuration: await configuration() }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('extensions:previewSkills', async (_event, prompt: string, filePaths: string[]) => {
    try {
      return { success: true, context: await skillManager.buildContext(String(prompt || ''), Array.isArray(filePaths) ? filePaths.map(String) : []) }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  ipcMain.handle('extensions:exportBundle', async () => exportExtensionBundle())
  ipcMain.handle('extensions:importBundle', async () => restoreExtensionBundle())

  ipcMain.handle('extensions:testAgent', async (_event, id: string, task: string) => {
    try {
      const definition = subagentManager.getToolDefinitions().find(tool => tool.function.name === `delegate__${String(id).replace(/-/g, '_')}`)
      if (!definition) throw new Error('Trust and enable the sub-agent before testing it')
      return await subagentManager.execute(definition.function.name, { task: String(task) })
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })
}
