import { AgentOrchestrator } from '../agent/orchestrator'
import { modelRouter } from '../routing/modelRouter'
import type { SubagentConfig } from '@shared/agents'
import type { SubagentExecutionResult } from './subagents'

export async function runSubagent(agent: SubagentConfig, task: string, context: string): Promise<SubagentExecutionResult> {
  await modelRouter.route(`${agent.modelProfile || 'auto'} specialized task: ${task}`, 'coding')
  const runner = new AgentOrchestrator({
    rolePrompt: [
      agent.systemPrompt,
      'You are a delegated read-only specialist. Investigate and return precise findings to the parent agent.',
      'Do not claim to edit files or execute commands. Cite workspace file paths when relevant.'
    ].join('\n'),
    allowedTools: agent.allowedTools || ['read_file', 'list_directory', 'search_code', 'semantic_search', 'web_fetch', 'github_fetch'],
    includeDelegates: false,
    enableHooks: false,
    maxIterations: agent.maxIterations || 6
  })
  runner.setConfig({ requireConfirmation: false })
  let output = ''
  let executionError: string | undefined
  const result = await runner.execute(
    [{ role: 'user', content: `${task}${context ? `\n\nParent context:\n${context}` : ''}` }],
    {},
    token => { output = `${output}${token}`.slice(-50000) },
    () => {},
    error => { executionError = error },
    () => {},
    () => {},
    undefined,
    undefined
  )
  return {
    success: result.success && !executionError,
    response: output,
    error: result.error || executionError
  }
}
