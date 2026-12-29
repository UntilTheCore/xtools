export const DIALOG_CHANNELS = {
  pickPaths: 'xtools:dialog:pickPaths',
} as const

export interface PickPathsResult {
  paths: string[]
  canceled: boolean
}
