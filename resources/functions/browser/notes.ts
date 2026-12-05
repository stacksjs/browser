/**
 * Per-Space quick notes / scratchpad client, persisted in `Browser.sqlite`
 * through `/api/notes`.
 */

export interface SpaceNote {
  spaceId: string
  body: string
  updatedAt: number
}

export function createNotesClient(options: { base: string, fetch?: (input: string, init?: RequestInit) => Promise<Response> }) {
  const send = options.fetch ?? ((input, init) => fetch(input, init))
  const base = options.base.replace(/\/+$/, '')
  return {
    async all(): Promise<Record<string, SpaceNote>> {
      try {
        const res = await send(`${base}/api/notes`)
        if (!res.ok) return {}
        const rows = ((await res.json()) as { data: SpaceNote[] }).data
        return Object.fromEntries(rows.map(note => [note.spaceId, note]))
      }
      catch { return {} }
    },
    async save(note: SpaceNote): Promise<void> {
      try {
        await send(`${base}/api/notes`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(note),
        })
      }
      catch {}
    },
  }
}

/** Format a clipped quote from a web page or Buddy reply to append cleanly to a Space note. */
export function formatNoteClip(text: string, source?: { title?: string, url?: string }): string {
  const clean = text.trim()
  if (!clean) return ''
  const header = source?.title || source?.url
    ? `\n\n--- ${source.title || source.url}${source.url && source.title ? ` (${source.url})` : ''} ---\n`
    : '\n\n'
  return `${header}${clean}`
}
