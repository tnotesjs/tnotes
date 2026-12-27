export const SITE_THEME_KEY = 'tnotes-theme'
export const SITE_THEME_QUERY = '(prefers-color-scheme: dark)'

export type ThemeMode = 'light' | 'dark' | 'auto'

export const themeLabel: Record<ThemeMode, string> = {
  light: '浅色',
  dark: '深色',
  auto: '自动'
}

export function readThemeMode(value: string | null): ThemeMode {
  return value === 'light' || value === 'dark' ? value : 'auto'
}

export function nextThemeMode(mode: ThemeMode): ThemeMode {
  return mode === 'light' ? 'dark' : mode === 'dark' ? 'auto' : 'light'
}
