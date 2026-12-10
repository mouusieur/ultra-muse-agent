import type { UltraMuseAPI } from '@shared/types'

declare global {
  interface Window {
    ultraMuse?: UltraMuseAPI
  }
}

export {}
