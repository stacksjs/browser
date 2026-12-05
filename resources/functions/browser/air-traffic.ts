/**
 * Arc's Air Traffic Control: routes incoming links automatically to a chosen
 * Space based on host or path rules (e.g., `github.com` -> Work, `*.figma.com` -> Design).
 */

import type { Space } from './sidebar'

export interface AirTrafficRule {
  id: string
  /** Host or host/path pattern, optionally with `*` wildcards (e.g. `github.com`, `*.linear.app`, `docs.google.com/spreadsheets/*`). */
  pattern: string
  /** Space id or case-insensitive Space name. */
  space: string
  enabled: boolean
}

/** Normalize a user-typed Air Traffic pattern (`https://www.GitHub.com/` -> `github.com`). */
export function normalizePattern(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/+$/, '')
}

/** True when `url` matches an Air Traffic Control `pattern`. */
export function matchesAirTraffic(url: string, rawPattern: string): boolean {
  const pattern = normalizePattern(rawPattern)
  if (!pattern) return false
  let parsed: URL
  try { parsed = new URL(url) }
  catch { return false }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '')
  const path = parsed.pathname.toLowerCase().replace(/\/+$/, '')
  const slash = pattern.indexOf('/')
  const hostPattern = slash >= 0 ? pattern.slice(0, slash) : pattern
  const pathPattern = slash >= 0 ? pattern.slice(slash) : ''

  const hostMatch = matchGlob(host, hostPattern)
    || (hostPattern.startsWith('*.') && (host === hostPattern.slice(2) || host.endsWith(hostPattern.slice(1))))
    || (!hostPattern.includes('*') && host.endsWith(`.${hostPattern}`))
  if (!hostMatch) return false
  if (!pathPattern) return true
  return matchGlob(path || '/', pathPattern) || (!pathPattern.includes('*') && (path === pathPattern || path.startsWith(`${pathPattern}/`)))
}

function matchGlob(value: string, pattern: string): boolean {
  if (!pattern.includes('*')) return value === pattern
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
  return new RegExp(`^${escaped}$`, 'i').test(value)
}

/**
 * Find the Space id a URL should open in according to `rules`, or null when no
 * enabled rule matches an existing space.
 */
export function routeUrlToSpace(url: string, rules: AirTrafficRule[], spaces: Space[]): string | null {
  for (const rule of rules) {
    if (!rule.enabled || !matchesAirTraffic(url, rule.pattern)) continue
    const target = spaces.find(space => space.id === rule.space)
      ?? spaces.find(space => space.name.toLowerCase() === rule.space.trim().toLowerCase())
    if (target) return target.id
  }
  return null
}

/** Parse multiline `pattern -> Space` text from Settings into validated rules. */
export function parseAirTrafficLines(text: string): AirTrafficRule[] {
  const out: AirTrafficRule[] = []
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const parts = trimmed.split(/\s*(?:->|=>|=)\s*/)
    if (parts.length < 2) continue
    const pattern = normalizePattern(parts[0]!)
    const space = parts.slice(1).join(' ').trim()
    if (!pattern || !space) continue
    out.push({ id: `atc-${index + 1}`, pattern, space, enabled: true })
  }
  return out
}

export function formatAirTrafficLines(rules: AirTrafficRule[]): string {
  return rules.filter(r => r.pattern && r.space).map(r => `${r.pattern} -> ${r.space}`).join('\n')
}
