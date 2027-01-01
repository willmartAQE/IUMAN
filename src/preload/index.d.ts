import type { IUMANAPI } from './index'

declare global {
  interface Window {
    iuman: IUMANAPI
  }
}

export {}
