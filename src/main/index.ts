import { app, BrowserWindow, shell, nativeImage } from 'electron'
import { join, dirname } from 'path'
import { homedir } from 'os'
import { existsSync, renameSync, symlinkSync, mkdirSync } from 'fs'
import { fileURLToPath } from 'url'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { registerIpcHandlers } from './ipc/handlers'
import { initDatabase, getSettings } from './database'
import { engineManager } from './engine'
import { updateManager } from './updater/manager'
import { registerSpecIpcHandlers } from './specs/ipc'
import { registerSteeringIpcHandlers } from './steering/ipc'
import { registerMcpIpcHandlers } from './mcp/ipc'
import { mcpManager } from './mcp/manager'
import { registerHookIpcHandlers } from './hooks/ipc'
import { hookManager } from './hooks/manager'
import { registerAgentExtensionIpcHandlers } from './agents/ipc'
import { skillManager } from './agents/skills'
import { subagentManager } from './agents/subagents'
import { runSubagent } from './agents/runner'
import { registerValidationIpcHandlers } from './validation/ipc'
import { validationManager } from './validation/manager'
import { runValidationReview } from './validation/reviewer'
import { registerGitIpcHandlers } from './git/ipc'
import { gitWorkspaceManager } from './git/manager'
import { registerDiagnosticsIpcHandlers } from './diagnostics/ipc'
import { diagnosticsManager } from './diagnostics/manager'
import { registerAttachmentIpcHandlers } from './attachments/ipc'
import { registerIndexingIpcHandlers } from './indexing/ipc'
import { semanticIndexManager } from './indexing/manager'

subagentManager.setExecutor(runSubagent)
validationManager.setReviewer(runValidationReview)

function migrateLegacyData(): void {
  try {
    const appData = app.getPath('appData')
    const legacyUserData = join(appData, 'localgravity')
    const iumanUserData = join(appData, 'IUMAN')
    if (!existsSync(iumanUserData) && existsSync(legacyUserData)) {
      renameSync(legacyUserData, iumanUserData)
    }
    mkdirSync(iumanUserData, { recursive: true })
    app.setPath('userData', iumanUserData)

    const legacyHome = join(homedir(), '.localgravity')
    const iumanHome = join(homedir(), '.iuman')
    if (!existsSync(iumanHome) && existsSync(legacyHome)) {
      renameSync(legacyHome, iumanHome)
    }
    mkdirSync(iumanHome, { recursive: true })
    if (!existsSync(legacyHome)) {
      symlinkSync(iumanHome, legacyHome, 'dir')
    }
  } catch (error) {
    console.error('[IUMAN] Legacy data migration failed:', error)
  }
}

migrateLegacyData()

// Qwen4 uses most of the Metal budget available on 16 GB Macs.
// Electron in GPU mode può perdere il device/command buffer e chiudere il
// renderer. L'interfaccia usa rendering software, lasciando Metal al modello.
app.disableHardwareAcceleration()

// In ES modules __dirname non esiste, lo ricaviamo da import.meta.url
const __dirname = dirname(fileURLToPath(import.meta.url))

function getAppIconPath(): string {
  return is.dev
    ? join(__dirname, '../../build/icon.png')
    : join(process.resourcesPath, 'icon.png')
}

function createSplashWindow(): { window: BrowserWindow; createdAt: number } {
  const icon = nativeImage.createFromPath(getAppIconPath()).resize({ width: 184, height: 184 })
  const iconDataUrl = icon.toDataURL()
  const splash = new BrowserWindow({
    width: 430,
    height: 430,
    frame: false,
    transparent: false,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    backgroundColor: '#0f0f11',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{box-sizing:border-box}html,body{width:100%;height:100%;margin:0}body{display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 35%,#25252b 0%,#151518 48%,#0f0f11 100%);color:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;-webkit-app-region:drag}.card{text-align:center}.logo{width:184px;height:184px;border-radius:38px;filter:drop-shadow(0 18px 38px rgba(0,0,0,.45));animation:rise .55s ease-out}.name{margin-top:22px;font-size:30px;font-weight:700;letter-spacing:8px}.tagline{margin-top:8px;color:#a9a9b2;font-size:12px;letter-spacing:1.5px}.loader{width:210px;height:3px;margin:28px auto 0;background:#2e2e35;border-radius:99px;overflow:hidden}.loader::after{content:"";display:block;width:42%;height:100%;background:linear-gradient(90deg,#8b5cf6,#d4af37);border-radius:99px;animation:load 1.05s ease-in-out infinite}@keyframes rise{from{opacity:0;transform:translateY(12px) scale(.96)}to{opacity:1;transform:none}}@keyframes load{0%{transform:translateX(-110%)}100%{transform:translateX(340%)}}</style>
</head>
<body><div class="card"><img class="logo" src="${iconDataUrl}" alt="IUMAN"><div class="name">IUMAN</div><div class="tagline">LOCAL INTELLIGENCE · HUMAN CONTROL</div><div class="loader"></div></div></body>
</html>`

  splash.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
  splash.once('ready-to-show', () => splash.show())
  return { window: splash, createdAt: Date.now() }
}

// Catch unhandled errors
process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error)
})

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Rejection:', reason)
})

function createWindow(splash?: { window: BrowserWindow; createdAt: number }): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    title: 'IUMAN',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    backgroundColor: '#0f0f11',
    icon: getAppIconPath(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
      // Blocca navigazione fuori dall'app
      webSecurity: true
    }
  })

  mainWindow.on('ready-to-show', () => {
    const minimumSplashTime = 2200
    const elapsed = splash ? Date.now() - splash.createdAt : minimumSplashTime
    setTimeout(() => {
      if (splash && !splash.window.isDestroyed()) splash.window.close()
      if (!mainWindow.isDestroyed()) mainWindow.show()
    }, Math.max(0, minimumSplashTime - elapsed))
  })

  mainWindow.on('focus', () => {
    void updateManager.checkIfDue()
  })

  // Apertura link esterni nel browser di sistema
  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // In dev usa la URL del dev server, in produzione carica il file HTML
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return mainWindow
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.iuman')

  // Scorciatoie dev: F12 per devtools, Ctrl+R per reload
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // Inizializza database
  initDatabase()

  // Carica settings e configura engine manager
  const settings = getSettings()
  engineManager.configure(settings)

  // Avvia health check periodico
  engineManager.startHealthCheck()

  // Register app IPC, including secure update checks.
  registerIpcHandlers()
  registerSpecIpcHandlers()
  registerSteeringIpcHandlers()
  registerMcpIpcHandlers()
  registerHookIpcHandlers()
  registerAgentExtensionIpcHandlers()
  registerValidationIpcHandlers()
  registerGitIpcHandlers()
  registerDiagnosticsIpcHandlers()
  registerAttachmentIpcHandlers()
  registerIndexingIpcHandlers()
  updateManager.registerIpcHandlers()

  const splash = createSplashWindow()
  createWindow(splash)
  updateManager.startPeriodicChecks()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => {
  updateManager.stopPeriodicChecks()
  void mcpManager.closeAll()
  void hookManager.closeAll()
  validationManager.cancel()
  diagnosticsManager.cancel()
  semanticIndexManager.close()
})

app.on('window-all-closed', () => {
  // Stop model health checks when no UI window remains.
  engineManager.stopHealthCheck()
  
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
