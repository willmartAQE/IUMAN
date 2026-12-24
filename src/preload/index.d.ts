/// <reference types="electron" />

interface LocalGravityAPI {
  getSettings: () => Promise<{
    engineBaseUrl: string
    enginePort: number
    modelName: string
    contextLength: number
    maxTokens: number
  }>
  saveSettings: (settings: {
    engineBaseUrl: string
    enginePort: number
    modelName: string
    contextLength: number
    maxTokens: number
  }) => Promise<{ success: boolean; error?: string }>
  getAppInfo: () => Promise<{
    name: string
    version: string
    platform: string
    arch: string
  }>
  openWorkspace: () => Promise<{ canceled: boolean; path: string | null }>
  getEngineStatus: () => Promise<{
    running: boolean
    endpoint: string | null
    modelName: string | null
    error: string | null
  }>
}

declare global {
  interface Window {
    localgravity: LocalGravityAPI
  }
}

export {}
