import { app, BrowserWindow, ipcMain } from 'electron'
import { createHash } from 'crypto'
import { promises as fs } from 'fs'
import { dirname, join, resolve } from 'path'
import { homedir } from 'os'
import { execFile, spawn } from 'child_process'
import { promisify } from 'util'
import {
  MAX_UPDATE_ARCHIVE_BYTES,
  selectRelease,
  type AvailableRelease,
  type GitHubAsset,
  type GitHubRelease
} from './release'
import { buildInstallerScripts } from './installer'

const execFileAsync = promisify(execFile)
const RELEASE_API = 'https://api.github.com/repos/willmartAQE/IUMAN/releases/latest'
const UPDATE_ROOT = join(homedir(), '.iuman', 'updates')
const CHECK_INTERVAL_MS = 15 * 60 * 1000
const FOCUS_CHECK_MIN_AGE_MS = 5 * 60 * 1000

export type UpdatePhase = 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'installing' | 'error'

export interface UpdateStatus {
  phase: UpdatePhase
  currentVersion: string
  latestVersion?: string
  progress?: number
  message: string
  releaseUrl?: string
}

class UpdateManager {
  private status: UpdateStatus = {
    phase: 'idle',
    currentVersion: app.getVersion(),
    message: 'Update check has not started'
  }
  private availableRelease: AvailableRelease | null = null
  private checkPromise: Promise<UpdateStatus> | null = null
  private installPromise: Promise<{ success: boolean; error?: string }> | null = null
  private interval: NodeJS.Timeout | null = null
  private lastCheckedAt = 0

  registerIpcHandlers(): void {
    ipcMain.handle('updates:status', async () => this.status)
    ipcMain.handle('updates:check', async () => this.checkForUpdates())
    ipcMain.handle('updates:install', async () => this.installAvailableUpdate())
  }

  startPeriodicChecks(): void {
    setTimeout(() => void this.checkForUpdates(), 5000)
    this.interval = setInterval(() => void this.checkForUpdates(), CHECK_INTERVAL_MS)
    this.interval.unref()
  }

  stopPeriodicChecks(): void {
    if (this.interval) clearInterval(this.interval)
    this.interval = null
  }

  async checkIfDue(): Promise<UpdateStatus> {
    if (Date.now() - this.lastCheckedAt < FOCUS_CHECK_MIN_AGE_MS) return this.status
    return this.checkForUpdates()
  }

  async checkForUpdates(): Promise<UpdateStatus> {
    if (this.checkPromise) return this.checkPromise
    if (this.status.phase === 'downloading' || this.status.phase === 'installing') return this.status

    this.checkPromise = this.performCheck().finally(() => {
      this.checkPromise = null
    })
    return this.checkPromise
  }

  private async performCheck(): Promise<UpdateStatus> {
    this.lastCheckedAt = Date.now()
    this.setStatus({
      phase: 'checking',
      currentVersion: app.getVersion(),
      message: 'Checking for updates…'
    })

    try {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 15000)
      const response = await fetch(RELEASE_API, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `IUMAN/${app.getVersion()}`
        },
        signal: controller.signal
      }).finally(() => clearTimeout(timeout))
      if (!response.ok) throw new Error(`GitHub update check failed with HTTP ${response.status}`)

      const release = await response.json() as GitHubRelease
      const available = selectRelease(release, app.getVersion())
      this.availableRelease = available
      if (!available) {
        this.setStatus({
          phase: 'not-available',
          currentVersion: app.getVersion(),
          message: 'IUMAN is up to date'
        })
      } else {
        this.setStatus({
          phase: 'available',
          currentVersion: app.getVersion(),
          latestVersion: available.version,
          message: `IUMAN ${available.version} is available`,
          releaseUrl: available.releaseUrl
        })
      }
    } catch (error) {
      this.availableRelease = null
      this.setStatus({
        phase: 'error',
        currentVersion: app.getVersion(),
        message: error instanceof Error && error.name === 'AbortError'
          ? 'The update check timed out'
          : (error as Error).message
      })
    }
    return this.status
  }

  async installAvailableUpdate(): Promise<{ success: boolean; error?: string }> {
    if (this.installPromise) return this.installPromise
    this.installPromise = this.performInstall().finally(() => {
      this.installPromise = null
    })
    return this.installPromise
  }

  private async performInstall(): Promise<{ success: boolean; error?: string }> {
    try {
      if (!this.availableRelease) await this.checkForUpdates()
      const release = this.availableRelease
      if (!release) throw new Error('No IUMAN update is currently available')
      if (process.platform !== 'darwin' || process.arch !== 'arm64') {
        throw new Error('Automatic updates currently require macOS on Apple Silicon')
      }
      if (!app.isPackaged) throw new Error('Automatic installation is only available in the packaged app')

      const currentApp = this.getCurrentAppBundle()
      if (currentApp.includes('/AppTranslocation/') || currentApp.startsWith('/Volumes/')) {
        throw new Error('Move IUMAN to Applications and reopen it before updating')
      }

      await fs.mkdir(UPDATE_ROOT, { recursive: true })
      const versionRoot = join(UPDATE_ROOT, `v${release.version}`)
      const archivePath = join(versionRoot, release.archive.name)
      const extractPath = join(versionRoot, 'extracted')
      await fs.rm(versionRoot, { recursive: true, force: true })
      await fs.mkdir(versionRoot, { recursive: true })

      this.setStatus({
        phase: 'downloading',
        currentVersion: app.getVersion(),
        latestVersion: release.version,
        progress: 0,
        message: `Downloading IUMAN ${release.version}…`,
        releaseUrl: release.releaseUrl
      })

      const expectedHash = await this.fetchExpectedHash(release.checksums.browser_download_url, release.archive.name)
      const actualHash = await this.downloadArchive(release.archive, archivePath, release.version, release.releaseUrl)
      if (actualHash !== expectedHash) throw new Error('The downloaded update failed SHA-256 verification')

      await fs.mkdir(extractPath, { recursive: true })
      await execFileAsync('/usr/bin/ditto', ['-x', '-k', archivePath, extractPath])
      const stagedApp = join(extractPath, 'IUMAN.app')
      await this.verifyStagedApp(stagedApp, release.version)

      this.setStatus({
        phase: 'installing',
        currentVersion: app.getVersion(),
        latestVersion: release.version,
        progress: 100,
        message: 'Installing update and restarting IUMAN…',
        releaseUrl: release.releaseUrl
      })

      const launcher = await this.writeInstallerScripts(currentApp, stagedApp, versionRoot)
      const child = spawn('/bin/sh', [launcher, String(process.pid)], {
        detached: true,
        stdio: 'ignore'
      })
      child.unref()
      setTimeout(() => app.quit(), 300)
      return { success: true }
    } catch (error) {
      const message = (error as Error).message
      this.setStatus({
        phase: 'error',
        currentVersion: app.getVersion(),
        latestVersion: this.availableRelease?.version,
        message,
        releaseUrl: this.availableRelease?.releaseUrl
      })
      return { success: false, error: message }
    }
  }

  private async fetchExpectedHash(url: string, archiveName: string): Promise<string> {
    const response = await fetch(url, { headers: { 'User-Agent': `IUMAN/${app.getVersion()}` } })
    if (!response.ok) throw new Error(`Unable to download update checksum: HTTP ${response.status}`)
    const text = await response.text()
    if (text.length > 64 * 1024) throw new Error('The update checksum file is unexpectedly large')
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/)
      if (match && match[2].trim() === archiveName) return match[1].toLowerCase()
    }
    throw new Error(`No SHA-256 checksum was published for ${archiveName}`)
  }

  private async downloadArchive(asset: GitHubAsset, target: string, version: string, releaseUrl: string): Promise<string> {
    const response = await fetch(asset.browser_download_url, {
      headers: { 'User-Agent': `IUMAN/${app.getVersion()}` }
    })
    if (!response.ok || !response.body) throw new Error(`Unable to download update: HTTP ${response.status}`)

    const file = await fs.open(target, 'w')
    const hash = createHash('sha256')
    const reader = response.body.getReader()
    let downloaded = 0
    let lastProgress = -1
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        downloaded += value.byteLength
        if (downloaded > MAX_UPDATE_ARCHIVE_BYTES) throw new Error('The downloaded update exceeds the size limit')
        hash.update(value)
        await file.write(value)
        const progress = Math.min(99, Math.floor((downloaded / asset.size) * 100))
        if (progress !== lastProgress) {
          lastProgress = progress
          this.setStatus({
            phase: 'downloading',
            currentVersion: app.getVersion(),
            latestVersion: version,
            progress,
            message: `Downloading IUMAN ${version}… ${progress}%`,
            releaseUrl
          })
        }
      }
    } finally {
      await file.close()
    }
    if (downloaded !== asset.size) throw new Error('The update download was incomplete')
    return hash.digest('hex')
  }

  private async verifyStagedApp(stagedApp: string, expectedVersion: string): Promise<void> {
    const infoPlist = join(stagedApp, 'Contents', 'Info.plist')
    const [identifier, version] = await Promise.all([
      execFileAsync('/usr/bin/plutil', ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', infoPlist]),
      execFileAsync('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', infoPlist])
    ])
    if (identifier.stdout.trim() !== 'com.iuman.app') throw new Error('The update has an unexpected bundle identifier')
    if (version.stdout.trim() !== expectedVersion) throw new Error('The update version does not match the release')
    await execFileAsync('/usr/bin/codesign', ['--verify', '--deep', '--strict', stagedApp])
  }

  private getCurrentAppBundle(): string {
    const bundle = resolve(dirname(process.execPath), '../..')
    if (!bundle.endsWith('.app')) throw new Error('Unable to locate the current IUMAN application bundle')
    return bundle
  }

  private async writeInstallerScripts(currentApp: string, stagedApp: string, versionRoot: string): Promise<string> {
    const installer = join(versionRoot, 'install-update.sh')
    const launcher = join(versionRoot, 'launch-installer.sh')
    const log = join(UPDATE_ROOT, 'installer.log')
    const scripts = buildInstallerScripts({
      currentApp,
      stagedApp,
      installerPath: installer,
      logPath: log
    })

    await Promise.all([
      fs.writeFile(installer, scripts.installer, { mode: 0o700 }),
      fs.writeFile(launcher, scripts.launcher, { mode: 0o700 })
    ])
    return launcher
  }

  private setStatus(status: UpdateStatus): void {
    this.status = status
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send('updates:statusChanged', status)
    }
  }
}

export const updateManager = new UpdateManager()
