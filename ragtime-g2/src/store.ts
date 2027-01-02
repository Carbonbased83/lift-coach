export const STORE_KEYS = {
  script: 'ragtimelines.scriptText',
  groq: 'ragtimelines.groqKey',
  settings: 'ragtimelines.settings',
  stats: 'ragtimelines.stats',
  selection: 'ragtimelines.selection',
} as const

export interface Settings {
  speakCue: boolean
  skipSung: boolean
  hideCue: boolean
  threshold: number
  silenceMs: number
}

export interface LineStat {
  attempts: number
  misses: number
  lastScore: number
}

export interface Selection {
  mode: 'all' | 'act' | 'scene'
  act?: string
  sceneId?: string
}

export const DEFAULT_SETTINGS: Settings = {
  speakCue: true,
  skipSung: false,
  hideCue: false,
  threshold: 0.85,
  silenceMs: 1400,
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(STORE_KEYS.settings)
    if (!raw) return { ...DEFAULT_SETTINGS }
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: Settings): void {
  localStorage.setItem(STORE_KEYS.settings, JSON.stringify(settings))
}

export function loadScriptText(): string {
  return localStorage.getItem(STORE_KEYS.script) || ''
}

export function saveScriptText(text: string): void {
  localStorage.setItem(STORE_KEYS.script, text)
}

export function loadGroqKey(): string {
  return localStorage.getItem(STORE_KEYS.groq) || ''
}

export function saveGroqKey(key: string): void {
  const trimmed = key.trim()
  if (trimmed) localStorage.setItem(STORE_KEYS.groq, trimmed)
  else localStorage.removeItem(STORE_KEYS.groq)
}

export function loadStats(): Record<string, LineStat> {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEYS.stats) || '{}')
  } catch {
    return {}
  }
}

export function saveStats(stats: Record<string, LineStat>): void {
  localStorage.setItem(STORE_KEYS.stats, JSON.stringify(stats))
}

export function recordAttempt(id: string, score: number, missed: boolean): Record<string, LineStat> {
  const stats = loadStats()
  const prev = stats[id] || { attempts: 0, misses: 0, lastScore: 0 }
  stats[id] = {
    attempts: prev.attempts + 1,
    misses: prev.misses + (missed ? 1 : 0),
    lastScore: score,
  }
  saveStats(stats)
  return stats
}

export function loadSelection(): Selection {
  try {
    const raw = localStorage.getItem(STORE_KEYS.selection)
    if (!raw) return { mode: 'all' }
    return JSON.parse(raw)
  } catch {
    return { mode: 'all' }
  }
}

export function saveSelection(selection: Selection): void {
  localStorage.setItem(STORE_KEYS.selection, JSON.stringify(selection))
}
