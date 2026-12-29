export interface AppInfo {
  platform: NodeJS.Platform
  appVersion: string
  elevated: boolean
  canRelaunchAsAdmin: boolean
}

export const APP_CHANNELS = {
  info: 'xtools:app:info',
  relaunchAsAdmin: 'xtools:app:relaunchAsAdmin',
} as const
