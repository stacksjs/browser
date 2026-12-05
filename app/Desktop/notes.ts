import type { Database } from 'bun:sqlite'
import type { SpaceNote } from '../../resources/functions/browser/notes'

interface Row { space: string, body: string, updated_at: number }

export function createNotes(db: Database) {
  const put = db.query(`INSERT INTO space_notes (space, body, updated_at) VALUES (?, ?, ?)
    ON CONFLICT (space) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`)
  const rows = db.query<Row, []>('SELECT space, body, updated_at FROM space_notes')
  return {
    all: (): SpaceNote[] => rows.all().map(row => ({ spaceId: row.space, body: row.body, updatedAt: row.updated_at })),
    save: (note: SpaceNote) => void put.run(note.spaceId, note.body, note.updatedAt),
  }
}
export type Notes = ReturnType<typeof createNotes>

export function noteFrom(value: unknown): SpaceNote | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  if (typeof raw.spaceId !== 'string' || !raw.spaceId || raw.spaceId.length > 64) return null
  if (typeof raw.body !== 'string' || raw.body.length > 200_000) return null
  const updatedAt = Number.isFinite(raw.updatedAt) ? Number(raw.updatedAt) : Date.now()
  return { spaceId: raw.spaceId, body: raw.body, updatedAt }
}

export function notesApi(notes: () => Notes) {
  const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } })
  return {
    all: (): Response => json({ data: notes().all() }),
    async save(request: Request): Promise<Response> {
      let body: unknown
      try { body = await request.json() }
      catch { return json({ error: 'Expected JSON' }, 400) }
      const note = noteFrom(body)
      if (!note) return json({ error: 'Expected a space note' }, 422)
      notes().save(note)
      return new Response(null, { status: 204 })
    },
  }
}
