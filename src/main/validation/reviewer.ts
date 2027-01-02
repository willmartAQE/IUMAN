import { AgentOrchestrator } from '../agent/orchestrator'
import { modelRouter } from '../routing/modelRouter'
import { parseReviewVerdict, type ValidationReviewer } from './manager'

export const runValidationReview: ValidationReviewer = async (spec, task, tests, onRunner) => {
  await modelRouter.route(`quality code review for ${task.title}`, 'coding')
  const runner = new AgentOrchestrator({
    rolePrompt: [
      'You are an independent code review and validation agent.',
      'Inspect the implemented task against its requirements and design using read-only tools.',
      'Report only concrete correctness, security, regression, and missing-test issues.',
      'End with exactly VERDICT: PASS or VERDICT: FAIL.'
    ].join('\n'),
    allowedTools: ['read_file', 'list_directory', 'search_code', 'semantic_search'],
    includeDelegates: false,
    enableHooks: false,
    maxIterations: 8
  })
  runner.setConfig({ requireConfirmation: false })
  onRunner(runner)
  let output = ''
  let errorMessage: string | undefined
  const testSummary = tests.map(test => `${test.command}: ${test.success ? 'PASS' : 'FAIL'}\n${test.output.slice(-2000)}`).join('\n\n')
  const result = await runner.execute(
    [{ role: 'user', content: [
      `Review task ${task.id}: ${task.title}`,
      task.description,
      `Requirements:\n${spec.requirements.slice(0, 3000)}`,
      `Design:\n${spec.design.slice(0, 3000)}`,
      `Validation command results:\n${testSummary || 'No commands configured.'}`
    ].join('\n\n') }],
    {},
    token => { output = `${output}${token}`.slice(-50000) },
    () => {},
    error => { errorMessage = error },
    () => {},
    () => {},
    undefined,
    undefined
  )
  onRunner(null)
  if (!result.success || errorMessage) return { verdict: 'error', output, error: result.error || errorMessage }
  const verdict = parseReviewVerdict(output)
  return verdict
    ? { verdict, output }
    : { verdict: 'error', output, error: 'Review agent did not return a verdict' }
}
