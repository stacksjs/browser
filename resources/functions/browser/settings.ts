/**
 * The browser's settings, kept in `craft.storage` (UserDefaults) so every
 * window reads them synchronously at launch. The Settings window writes them
 * and posts `{ type: 'settings' }` so open windows pick them up.
 */

import type { SearchEngineName } from './address'
import { SEARCH_ENGINES } from './address'
import type { AiConfig, AiProvider } from './ai'
import { AI_PROVIDER_CHOICES, DEFAULT_AI_CONFIG, DEFAULT_AI_MODELS } from './ai'
import type { AirTrafficRule } from './air-traffic'

export type ArchiveAfter = '12h' | '24h' | '7d' | '30d' | 'never'

export interface BrowserSettings {
  searchEngine: SearchEngineName
  /** Links other apps open go to a small floating window (Arc's Little Arc). */
  littleWindowForLinks: boolean
  /** Links out of pinned tabs and favorites open in Peek over the page. */
  peekLinks: boolean
  /** Show the hovered link destination in a bottom-left status pill. */
  linkPreview: boolean
  /** The ad blocker, everywhere. */
  blocking: boolean
  /** Cookie-consent banners hidden too. */
  cookieConsent: boolean
  /** Scan finished downloads with Guardian before revealing them in ~/Downloads. */
  scanDownloads: boolean
  /** Today's tabs left alone this long go to the archive. */
  archiveAfter: ArchiveAfter
  /** Buddy AI assistant provider, model, and personalization instructions. */
  ai: AiConfig
  /** Air Traffic Control: auto-route incoming URLs to specific Spaces. */
  airTraffic: AirTrafficRule[]
}

export const DEFAULT_SETTINGS: BrowserSettings = {
  searchEngine: 'google',
  littleWindowForLinks: true,
  peekLinks: true,
  linkPreview: true,
  blocking: true,
  cookieConsent: false,
  scanDownloads: true,
  archiveAfter: '24h',
  ai: { ...DEFAULT_AI_CONFIG },
  airTraffic: [],
}

export const ARCHIVE_CHOICES: Array<{ label: string, value: ArchiveAfter }> = [
  { label: 'After 12 hours', value: '12h' },
  { label: 'After 24 hours', value: '24h' },
  { label: 'After 7 days', value: '7d' },
  { label: 'After 30 days', value: '30d' },
  { label: 'Never', value: 'never' },
]

export const ENGINE_CHOICES: Array<{ label: string, value: SearchEngineName }> = (Object.keys(SEARCH_ENGINES) as SearchEngineName[]).map(value => ({ label: SEARCH_ENGINES[value].name, value }))

export { AI_PROVIDER_CHOICES, DEFAULT_AI_MODELS }

const HOUR = 3_600_000
/** How long a Today tab may sit before it is archived; null for never. */
export function archiveAfterMs(choice: ArchiveAfter): number | null {
  return { '12h': 12 * HOUR, '24h': 24 * HOUR, '7d': 7 * 24 * HOUR, '30d': 30 * 24 * HOUR, 'never': null }[choice]
}

const KEY = 'browser.settings'
const VALID_PROVIDERS = new Set<AiProvider>(AI_PROVIDER_CHOICES.map(choice => choice.value))

/** Settings as stored, any field missing or unreadable taking its default. */
export function readSettings(read: (key: string) => unknown): BrowserSettings {
  const stored = read(KEY)
  const raw = stored && typeof stored === 'object' ? stored as Partial<BrowserSettings> : {}
  const rawAi = raw.ai && typeof raw.ai === 'object' ? raw.ai as Partial<AiConfig> : {}
  const provider: AiProvider = rawAi.provider && VALID_PROVIDERS.has(rawAi.provider) ? rawAi.provider : DEFAULT_AI_CONFIG.provider
  const airTraffic = Array.isArray(raw.airTraffic)
    ? raw.airTraffic.filter((r): r is AirTrafficRule => Boolean(r && typeof r === 'object' && typeof r.id === 'string' && typeof r.pattern === 'string' && typeof r.space === 'string')).map(r => ({
        id: r.id,
        pattern: r.pattern,
        space: r.space,
        enabled: r.enabled !== false,
      }))
    : []
  return {
    searchEngine: raw.searchEngine && raw.searchEngine in SEARCH_ENGINES ? raw.searchEngine : DEFAULT_SETTINGS.searchEngine,
    littleWindowForLinks: typeof raw.littleWindowForLinks === 'boolean' ? raw.littleWindowForLinks : DEFAULT_SETTINGS.littleWindowForLinks,
    peekLinks: typeof raw.peekLinks === 'boolean' ? raw.peekLinks : DEFAULT_SETTINGS.peekLinks,
    linkPreview: typeof raw.linkPreview === 'boolean' ? raw.linkPreview : DEFAULT_SETTINGS.linkPreview,
    blocking: typeof raw.blocking === 'boolean' ? raw.blocking : DEFAULT_SETTINGS.blocking,
    cookieConsent: typeof raw.cookieConsent === 'boolean' ? raw.cookieConsent : DEFAULT_SETTINGS.cookieConsent,
    scanDownloads: typeof raw.scanDownloads === 'boolean' ? raw.scanDownloads : DEFAULT_SETTINGS.scanDownloads,
    archiveAfter: ARCHIVE_CHOICES.some(choice => choice.value === raw.archiveAfter) ? raw.archiveAfter! : DEFAULT_SETTINGS.archiveAfter,
    ai: {
      provider,
      model: typeof rawAi.model === 'string' && rawAi.model.trim() ? rawAi.model.trim() : DEFAULT_AI_MODELS[provider],
      apiKey: typeof rawAi.apiKey === 'string' ? rawAi.apiKey : '',
      baseUrl: typeof rawAi.baseUrl === 'string' ? rawAi.baseUrl : '',
      instructions: typeof rawAi.instructions === 'string' ? rawAi.instructions : '',
    },
    airTraffic,
  }
}

export function writeSettings(write: (key: string, value: unknown) => void, settings: BrowserSettings): void {
  write(KEY, settings)
}
