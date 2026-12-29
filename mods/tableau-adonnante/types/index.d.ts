export type Board = {
  issues: number; takeable: number; blocked: number
  queued: number; unstarted: number; running: number; queue: [string, number][]
  runners: [string, number][]
  prs: number; green: number; pending: number; red: number; conflict: number; held: number
}
export type View = { board?: Board; at?: string; error?: string; isBusy: boolean }

declare module 'claude-code' {
  interface PluginState {
    'tableau-adonnante': { view: Shaped<View> }
  }
}
