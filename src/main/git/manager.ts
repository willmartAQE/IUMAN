import { promises as fs } from 'fs'
import { dirname, join, relative, resolve } from 'path'
import simpleGit, { type SimpleGit, type StatusResult } from 'simple-git'
import { checkpointManager, type CheckpointManager } from '../checkpoints/manager'
import type { GitFileChange, GitWorkspaceStatus } from '@shared/workspace'

function defaultGitBinary(): string {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') return 'git'
  const electronProcess = process as NodeJS.Process & { resourcesPath?: string; defaultApp?: boolean }
  return electronProcess.resourcesPath && !electronProcess.defaultApp
    ? join(electronProcess.resourcesPath, 'bin', 'git-native')
    : resolve(process.cwd(), 'resources', 'bin', 'git-native')
}

export class GitWorkspaceManager {
  private workspace: string | null = null
  private readonly checkpoints: CheckpointManager
  private readonly gitBinary: string

  constructor(checkpoints: CheckpointManager = checkpointManager, gitBinary = defaultGitBinary()) {
    this.checkpoints = checkpoints
    this.gitBinary = gitBinary
  }

  setWorkspace(workspace: string | null): void {
    this.workspace = workspace ? resolve(workspace) : null
  }

  async status(): Promise<GitWorkspaceStatus> {
    if (!this.workspace) return this.empty('No workspace is open')
    const git = simpleGit({ baseDir: this.workspace }).customBinary(this.gitBinary)
    try {
      if (!await git.checkIsRepo()) return this.empty('The workspace is not a Git repository')
      const [status, branches, remotes, log] = await Promise.all([
        git.status(),
        git.branchLocal(),
        git.getRemotes(true),
        git.log({ maxCount: 30 })
      ])
      return {
        isRepository: true,
        branch: status.current || '(detached)',
        ahead: status.ahead,
        behind: status.behind,
        tracking: status.tracking || undefined,
        files: status.files.map(file => this.mapFile(file.path, file.index, file.working_dir)),
        branches: branches.all,
        remotes: remotes.map(remote => ({ name: remote.name, url: remote.refs.fetch || remote.refs.push })),
        commits: log.all.map(commit => ({
          hash: commit.hash,
          message: commit.message,
          author: commit.author_name,
          date: commit.date,
          refs: commit.refs
        }))
      }
    } catch (error) {
      return this.empty((error as Error).message)
    }
  }

  async diff(path?: string, staged = false): Promise<string> {
    const { git } = await this.requireRepo()
    const args = ['--no-ext-diff', '--no-color']
    if (staged) args.push('--cached')
    if (path) args.push('--', this.validateKnownPath(path))
    return git.diff(args)
  }

  async stage(paths: string[]): Promise<GitWorkspaceStatus> {
    const { git, status } = await this.requireRepo()
    await git.add(this.validatePaths(paths, status))
    return this.status()
  }

  async unstage(paths: string[]): Promise<GitWorkspaceStatus> {
    const { git, status } = await this.requireRepo()
    await git.raw(['reset', '--', ...this.validatePaths(paths, status)])
    return this.status()
  }

  async commit(message: string): Promise<GitWorkspaceStatus> {
    const trimmed = message.trim()
    if (!trimmed || trimmed.length > 500) throw new Error('Commit message must contain 1–500 characters')
    const { git } = await this.requireRepo()
    const current = await git.status()
    if (current.staged.length === 0) throw new Error('Stage at least one file before committing')
    await git.commit(trimmed)
    return this.status()
  }

  async createBranch(name: string): Promise<GitWorkspaceStatus> {
    const branch = this.validateBranch(name)
    const { git } = await this.requireRepo()
    await git.checkoutLocalBranch(branch)
    return this.status()
  }

  async checkoutBranch(name: string): Promise<GitWorkspaceStatus> {
    const branch = this.validateBranch(name)
    const { git } = await this.requireRepo()
    const current = await git.status()
    if (!current.isClean()) throw new Error('Commit or stash workspace changes before switching branches')
    await git.checkout(branch)
    return this.status()
  }

  async push(): Promise<GitWorkspaceStatus> {
    const { git } = await this.requireRepo()
    const status = await git.status()
    if (!status.current) throw new Error('Cannot push from a detached HEAD')
    if (status.tracking) await git.push()
    else await git.push(['--set-upstream', 'origin', status.current])
    return this.status()
  }

  async pull(): Promise<GitWorkspaceStatus> {
    const { git } = await this.requireRepo()
    const status = await git.status()
    if (!status.isClean()) throw new Error('Commit or stash changes before pulling')
    await git.pull(['--ff-only'])
    return this.status()
  }

  async discard(path: string): Promise<{ status: GitWorkspaceStatus; checkpointId: string }> {
    const workspace = this.requireWorkspace()
    const { git, status } = await this.requireRepo()
    const safePath = this.validatePaths([path], status)[0]
    const file = status.files.find(item => item.path === safePath)
    if (!file) throw new Error('The file is no longer modified')
    const checkpointId = await this.checkpoints.begin(workspace, `Discard Git changes: ${safePath}`)
    await this.checkpoints.captureFile(checkpointId, safePath)
    try {
      if (file.index === '?' || file.working_dir === '?' || file.index === 'A') {
        if (file.index === 'A') await git.raw(['reset', 'HEAD', '--', safePath])
        const target = resolve(workspace, safePath)
        await fs.rm(target, { recursive: true, force: true })
        await this.removeEmptyParents(target, workspace)
      } else {
        await git.raw(['reset', 'HEAD', '--', safePath])
        await git.raw(['checkout', '--', safePath])
      }
      await this.checkpoints.finalize(checkpointId)
      return { status: await this.status(), checkpointId }
    } catch (error) {
      await this.checkpoints.rollback(checkpointId, workspace)
      throw error
    }
  }

  private mapFile(path: string, index: string, workingTree: string): GitFileChange {
    return {
      path,
      index,
      workingTree,
      staged: index !== ' ' && index !== '?' && index !== '!',
      conflicted: ['UU', 'AA', 'DD', 'AU', 'UA', 'DU', 'UD'].includes(`${index}${workingTree}`),
      untracked: index === '?' || workingTree === '?'
    }
  }

  private async requireRepo(): Promise<{ git: SimpleGit; status: StatusResult }> {
    const workspace = this.requireWorkspace()
    const git = simpleGit({ baseDir: workspace }).customBinary(this.gitBinary)
    if (!await git.checkIsRepo()) throw new Error('The workspace is not a Git repository')
    return { git, status: await git.status() }
  }

  private requireWorkspace(): string {
    if (!this.workspace) throw new Error('No workspace is open')
    return this.workspace
  }

  private validatePaths(paths: string[], status: StatusResult): string[] {
    if (!Array.isArray(paths) || paths.length === 0 || paths.length > 100) throw new Error('Select 1–100 changed files')
    const known = new Set(status.files.map(file => file.path))
    return [...new Set(paths.map(path => this.validateKnownPath(path)))].map(path => {
      if (!known.has(path)) throw new Error(`Path is not a current Git change: ${path}`)
      return path
    })
  }

  private validateKnownPath(path: string): string {
    const workspace = this.requireWorkspace()
    const target = resolve(workspace, path)
    const rel = relative(workspace, target)
    if (!rel || rel.startsWith('..') || rel.startsWith('/')) throw new Error('Git path is outside the workspace')
    return rel
  }

  private validateBranch(name: string): string {
    const branch = name.trim()
    if (!branch || branch.length > 120 || branch.startsWith('-') || /[\s~^:?*[\\]/.test(branch) || branch.includes('..') || branch.endsWith('/') || branch.endsWith('.lock')) {
      throw new Error('Invalid Git branch name')
    }
    return branch
  }

  private async removeEmptyParents(path: string, workspace: string): Promise<void> {
    let current = dirname(path)
    while (current !== workspace) {
      const entries = await fs.readdir(current).catch(() => ['keep'])
      if (entries.length > 0) break
      await fs.rmdir(current)
      current = dirname(current)
    }
  }

  private empty(error?: string): GitWorkspaceStatus {
    return { isRepository: false, branch: '', ahead: 0, behind: 0, files: [], branches: [], remotes: [], commits: [], error }
  }
}

export const gitWorkspaceManager = new GitWorkspaceManager()
