export const pagePaths = {
  Today: '/',
  Library: '/library',
  Activity: '/activity',
  Capture: '/capture',
  Settings: '/settings',
} as const

export const settingsPaths = {
  devices: '/settings/devices',
  notifications: '/settings/notifications',
  bookorbit: '/settings/bookorbit',
  transfer: '/settings/transfer',
  accounts: '/settings/accounts',
} as const

export type Page = keyof typeof pagePaths
export type SettingsPanel = keyof typeof settingsPaths

export const appPaths = [...Object.values(pagePaths), ...Object.values(settingsPaths)]
const pageEntries = Object.entries(pagePaths) as [Page, string][]
const panelEntries = Object.entries(settingsPaths) as [SettingsPanel, string][]

export function resolveRoute(path: string): {page: Page; panel?: SettingsPanel} {
  const panel = panelEntries.find(([, url]) => url === path)?.[0]
  return panel ? {page: 'Settings', panel} :
    {page: pageEntries.find(([, url]) => url === path)?.[0] ?? 'Today'}
}

export function signInDestination(search: string): string {
  const destination = new URLSearchParams(search).get('next')
  return destination && appPaths.some(path => path === destination) ? destination : pagePaths.Today
}
