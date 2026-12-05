import { afterEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eicarBytes } from '@stacksjs/malware'
import { openBrowserDatabase } from '../../../app/Desktop/database'
import { downloadScanApi, resolveStagedDownloadPath, scanStagedDownload } from '../../../app/Desktop/download-scan'
import { createDownloads } from '../../../app/Desktop/downloads'
import { downloadsApi } from '../../../app/Desktop/downloads-api'
import { applyDownload, createLibraryClient } from '../../../resources/functions/browser/library'

const dirs: string[] = []
function scratchDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('Guardian download scanning (P12.10)', () => {
  it('catches and quarantines an EICAR staged .part download and blocks it', async () => {
    const downloadsDir = scratchDir('browser-dl-')
    const partial = join(downloadsDir, 'eicar.com.part')
    writeFileSync(partial, eicarBytes())

    const quarantined: Array<{ originalName?: string, signature?: string }> = []
    const verdict = await scanStagedDownload(
      { id: 'dl-eicar', partialPath: partial, path: join(downloadsDir, 'eicar.com'), name: 'eicar.com', url: 'http://127.0.0.1/eicar.com' },
      {
        downloadsDir,
        quarantineFn: async (_bytes, result, meta) => {
          quarantined.push({ originalName: meta?.originalName, signature: result.signature })
          return {
            id: 'q-eicar-1',
            quarantinedAt: new Date().toISOString(),
            verdict: result.verdict,
            signature: result.signature,
            driver: result.driver,
            bytes: result.bytes,
            sha256: 'abc',
            file: '/tmp/q-eicar-1',
          }
        },
      },
    )

    expect(verdict.verdict).toBe('block')
    expect(verdict.signature).toContain('Eicar')
    expect(verdict.reason).toContain('Blocked')
    expect(verdict.quarantineId).toBe('q-eicar-1')
    expect(quarantined).toHaveLength(1)
    expect(quarantined[0]!.originalName).toBe('eicar.com')
  })

  it('allows a clean staged download to be revealed in Downloads', async () => {
    const downloadsDir = scratchDir('browser-dl-')
    const partial = join(downloadsDir, 'notes.txt.part')
    writeFileSync(partial, 'Clean notes downloaded from the web.')

    const verdict = await scanStagedDownload(
      { id: 'dl-clean', partialPath: partial, path: join(downloadsDir, 'notes.txt'), name: 'notes.txt', url: 'https://example.com/notes.txt' },
      { downloadsDir },
    )
    expect(verdict).toEqual({ verdict: 'allow' })
  })

  it('refuses paths outside Downloads or without the .part suffix', async () => {
    const downloadsDir = scratchDir('browser-dl-')
    const outsideDir = scratchDir('browser-outside-')
    const outside = join(outsideDir, 'secret.txt.part')
    writeFileSync(outside, 'hello')
    const nonPart = join(downloadsDir, 'finished.txt')
    writeFileSync(nonPart, 'hello')

    expect(resolveStagedDownloadPath(outside, downloadsDir)).toBeNull()
    expect(resolveStagedDownloadPath(nonPart, downloadsDir)).toBeNull()

    const verdict = await scanStagedDownload({ id: 'dl-escape', partialPath: outside }, { downloadsDir })
    expect(verdict.verdict).toBe('block')
  })

  it('tracks scanning and blocked download states with reasons through the client and database', async () => {
    const downloadsDir = scratchDir('browser-dl-')
    const partial = join(downloadsDir, 'eicar.txt.part')
    writeFileSync(partial, eicarBytes())

    const db = openBrowserDatabase(':memory:')
    const store = createDownloads(db)
    const api = downloadsApi(() => store)
    const scanApi = downloadScanApi({
      downloadsDir,
      quarantineFn: async (_bytes, result) => ({
        id: 'q-1',
        quarantinedAt: new Date().toISOString(),
        verdict: result.verdict,
        signature: result.signature,
        driver: result.driver,
        bytes: result.bytes,
        sha256: 'abc',
        file: '/tmp/q-1',
      }),
    })

    const client = createLibraryClient({
      base: 'http://127.0.0.1',
      fetch: async (url, init) => {
        const req = new Request(url, init)
        if (url.endsWith('/api/downloads/scan')) return scanApi.scan(req)
        if (init?.method === 'POST') return api.record(req)
        if (init?.method === 'DELETE') return api.clear()
        return api.list(req)
      },
    })

    let record = applyDownload(undefined, { id: 'dl-1', state: 'started', name: 'eicar.txt', url: 'http://127.0.0.1/eicar.txt', path: join(downloadsDir, 'eicar.txt'), total: 68 }, 100)
    record = applyDownload(record, { id: 'dl-1', state: 'scanning', partialPath: partial }, 200)
    expect(record.state).toBe('scanning')
    await client.recordDownload(record)

    // Clear must keep an active scanning row.
    await client.clearDownloads()
    expect((await client.downloads()).map(d => d.id)).toEqual(['dl-1'])

    // Scan reports block + reason; recording blocked preserves the reason for the UI.
    const verdict = await client.scanDownload({ id: 'dl-1', partialPath: partial, name: 'eicar.txt', url: 'http://127.0.0.1/eicar.txt' })
    expect(verdict.verdict).toBe('block')

    record = applyDownload(record, { id: 'dl-1', state: 'blocked', message: verdict.reason }, 300)
    expect(record.state).toBe('blocked')
    expect(record.reason).toContain('Blocked')
    await client.recordDownload(record)

    const saved = await client.downloads()
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ id: 'dl-1', state: 'blocked', reason: verdict.reason })
  })
})
