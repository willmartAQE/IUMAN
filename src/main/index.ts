import { app, BrowserWindow, shell } from 'electron'
import { join, dirname } from 'path'
import { homedir } from 'os'
import { existsSync, renameSync, symlinkSync, mkdirSync } from 'fs'
import { fileURLToPath } from 'url'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { registerIpcHandlers } from './ipc/handlers'
import { initDatabase, getSettings } from './database'
import { engineManager } from './engine'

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

// Cattura errori non gestiti
process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error)
})

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Rejection:', reason)
})

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    backgroundColor: '#0f0f11',
    icon: join(__dirname, '../../build/icon.png'),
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
    mainWindow.show()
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

  // Registra handler IPC
  registerIpcHandlers()

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  // Ferma health check
  engineManager.stopHealthCheck()
  
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
