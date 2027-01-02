import { spawn } from 'child_process'
import { promises as fs } from 'fs'
import { join, relative, resolve } from 'path'
import { randomUUID } from 'crypto'
import type { DiagnosticsRunResult, WorkspaceDiagnostic } from '@shared/workspace'

interface DiagnosticCommand {
  name: string
  command: string
  args: string[]
  source: WorkspaceDiagnostic['source']
  timeoutMs: number
}

export function parseDiagnosticOutput(output: string, source: WorkspaceDiagnostic['source'], workspace: string): WorkspaceDiagnostic[] {
  const diagnostics: WorkspaceDiagnostic[] = []
  const lines = output.replace(/\r\n/g, '\n').split('\n')
  let eslintPath: string | undefined
  for (const line of lines) {
    if (/^\s*[>$]\s/.test(line)) continue
    const ts = line.match(/^(.+?)\((\d+),(\d+)\):\s+(error|warning)\s+([A-Z]+\d+):\s+(.+)$/)
      || line.match(/^(.+?):(\d+):(\d+)\s+-\s+(error|warning)\s+(.+?)(?:\s+([@\w/-]+))?$/)
    if (ts) {
      const candidate = ts[1].trim()
      const absolute = resolve(workspace, candidate)
      const path = relative(workspace, absolute)
      diagnostics.push({
        id: randomUUID(),
        path: path.startsWith('..') ? candidate : path,
        line: Number(ts[2]),
        column: Number(ts[3]),
        severity: ts[4] === 'warning' ? 'warning' : 'error',
        source,
        code: ts[5]?.match(/^[A-Z]+\d+$/) ? ts[5] : ts[6],
        message: ts[5]?.match(/^[A-Z]+\d+$/) ? ts[6] : ts[5],
        raw: line
      })
      continue
    }
    if (/^[/~.]?.+\.(?:[cm]?[jt]sx?|py|rs|go|java|swift|css|html)$/.test(line.trim())) {
      eslintPath = line.trim()
      continue
    }
    const eslint = line.match(/^\s*(\d+):(\d+)\s+(error|warning)\s+(.+?)\s{2,}([@\w/-]+)\s*$/)
    if (eslint && eslintPath) {
      const absolute = resolve(workspace, eslintPath)
      diagnostics.push({
        id: randomUUID(),
        path: relative(workspace, absolute),
        line: Number(eslint[1]),
        column: Number(eslint[2]),
        severity: eslint[3] === 'warning' ? 'warning' : 'error',
        source: 'eslint',
        code: eslint[5],
        message: eslint[4],
        raw: line
      })
      continue
    }
    const test = line.match(/^\s*(?:FAIL|✗|×)\s+(.+?)(?:\s+at\s+(.+?):(\d+):(\d+))?\s*$/i)
    if (test) {
      diagnostics.push({
        id: randomUUID(),
        path: test[2] ? relative(workspace, resolve(workspace, test[2])) : undefined,
        line: test[3] ? Number(test[3]) : undefined,
        column: test[4] ? Number(test[4]) : undefined,
        severity: 'error',
        source: 'test',
        message: test[1].trim(),
        raw: line
      })
    }
  }
  return diagnostics
}

export class DiagnosticsManager {
  private workspace: string | null = null
  private activeProcess: ReturnType<typeof spawn> | null = null
  private diagnostics: WorkspaceDiagnostic[] = []

  setWorkspace(workspace: string | null): void {
    this.workspace = workspace ? resolve(workspace) : null
    this.diagnostics = []
  }

  getDiagnostics(): WorkspaceDiagnostic[] {
    return this.diagnostics
  }

  async run(mode: 'problems' | 'tests' | 'build', onProgress?: (message: string) => void): Promise<DiagnosticsRunResult> {
    if (!this.workspace) return { success: false, diagnostics: [], commands: [], error: 'No workspace is open' }
    const commands = await this.discoverCommands(mode)
    if (commands.length === 0) return { success: false, diagnostics: [], commands: [], error: `No ${mode} command is configured in package.json` }
    const results: DiagnosticsRunResult['commands'] = []
    const diagnostics: WorkspaceDiagnostic[] = []
    for (const command of commands) {
      onProgress?.(`Running ${command.name}…`)
      const result = await this.runCommand(command)
      results.push(result)
      diagnostics.push(...parseDiagnosticOutput(result.output, command.source, this.workspace))
      if (!result.success && !diagnostics.some(item => item.source === command.source)) {
        diagnostics.push({
          id: randomUUID(),
          severity: 'error',
          source: command.source,
          message: `${command.name} failed with exit code ${result.exitCode ?? 'unknown'}`,
          raw: result.output.slice(-5000)
        })
      }
    }
    this.diagnostics = diagnostics
    return { success: results.every(result => result.success), diagnostics, commands: results }
  }

  cancel(): void {
    this.activeProcess?.kill('SIGTERM')
    this.activeProcess = null
  }

  private async discoverCommands(mode: 'problems' | 'tests' | 'build'): Promise<DiagnosticCommand[]> {
    const packagePath = join(this.workspace!, 'package.json')
    const packageJson = await fs.readFile(packagePath, 'utf-8').then(JSON.parse).catch(() => null) as { scripts?: Record<string, string> } | null
    const scripts = packageJson?.scripts || {}
    const commands: DiagnosticCommand[] = []
    const add = (script: string, source: WorkspaceDiagnostic['source'], timeoutMs: number): void => {
      if (scripts[script]) commands.push({ name: `npm run ${script}`, command: 'npm', args: ['run', script], source, timeoutMs })
    }
    if (mode === 'problems') {
      add('typecheck', 'typescript', 180000)
      add('lint', 'eslint', 180000)
    } else if (mode === 'tests') add('test', 'test', 10 * 60 * 1000)
    else add('build', 'build', 10 * 60 * 1000)
    return commands
  }

  private runCommand(command: DiagnosticCommand): Promise<DiagnosticsRunResult['commands'][number]> {
    const startedAt = Date.now()
    return new Promise(resolveResult => {
      const child = spawn(command.command, command.args, {
        cwd: this.workspace!,
        env: this.safeEnvironment(),
        stdio: ['ignore', 'pipe', 'pipe']
      })
      this.activeProcess = child
      let output = ''
      child.stdout.on('data', chunk => { output = `${output}${String(chunk)}`.slice(-200000) })
      child.stderr.on('data', chunk => { output = `${output}${String(chunk)}`.slice(-200000) })
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        child.kill('SIGTERM')
        setTimeout(() => child.kill('SIGKILL'), 1000).unref()
      }, command.timeoutMs)
      child.on('error', error => {
        clearTimeout(timer)
        this.activeProcess = null
        resolveResult({ name: command.name, success: false, exitCode: null, durationMs: Date.now() - startedAt, output: `${output}\n${error.message}` })
      })
      child.on('close', code => {
        clearTimeout(timer)
        this.activeProcess = null
        resolveResult({ name: command.name, success: code === 0 && !timedOut, exitCode: code, durationMs: Date.now() - startedAt, output: timedOut ? `${output}\nTimed out` : output })
      })
    })
  }

  private safeEnvironment(): NodeJS.ProcessEnv {
    const environment: NodeJS.ProcessEnv = {}
    for (const name of ['PATH', 'HOME', 'USER', 'SHELL', 'TMPDIR', 'LANG', 'LC_ALL', 'CI']) {
      if (process.env[name]) environment[name] = process.env[name]
    }
    environment.NO_COLOR = '1'
    environment.FORCE_COLOR = '0'
    return environment
  }
}

export const diagnosticsManager = new DiagnosticsManager()
