import { existsSync, realpathSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import type { MalwareDriverName, MalwareScanResult } from '@stacksjs/malware'
import { configureMalware, isClean, quarantine, scan } from '@stacksjs/malware'
import type { DownloadScanVerdict } from '../../resources/functions/browser/library'

export interface DownloadScanRequest {
  id: string
  partialPath: string
  path?: string
  name?: string
  url?: string
}

export interface DownloadScanOptions {
  /** Directory downloads are staged in; defaults to `~/Downloads`. */
  downloadsDir?: string
  /** Directory quarantined files are stored in; defaults to `~/Library/Application Support/Browser/quarantine`. */
  quarantineDir?: string
  /** Malware driver (`auto` probes zavd/clamd and falls back to built-in EICAR check). */
  driver?: MalwareDriverName | string
  /** Whether a scanner error blocks the download (default true, fail-closed). */
  failClosed?: boolean
  /** Override scanner for tests. */
  scanFn?: (bytes: Uint8Array, options?: { driver?: MalwareDriverName | string }) => Promise<MalwareScanResult>
  /** Override quarantine storage for tests. */
  quarantineFn?: typeof quarantine
}

/** Verify `partialPath` resolves strictly inside `downloadsDir` and ends with `.part`. */
export function resolveStagedDownloadPath(partialPath: string, downloadsDir: string): string | null {
  if (!partialPath || !partialPath.endsWith('.part')) return null
  if (!existsSync(downloadsDir) || !existsSync(partialPath)) return null
  try {
    const root = realpathSync(resolve(downloadsDir))
    const target = realpathSync(resolve(partialPath))
    if (!target.startsWith(`${root}/`)) return null
    return target
  }
  catch {
    return null
  }
}

/**
 * Scan a staged `.part` download through Guardian (`@stacksjs/malware`).
 * Infected or suspicious files are copied into Guardian quarantine and answered
 * `'block'` so Craft discards the `.part` file and never reveals it in Downloads.
 */
export async function scanStagedDownload(
  input: DownloadScanRequest,
  options: DownloadScanOptions = {},
): Promise<DownloadScanVerdict> {
  const downloadsDir = options.downloadsDir ?? join(homedir(), 'Downloads')
  const filePath = resolveStagedDownloadPath(input.partialPath, downloadsDir)
  if (!filePath) return { verdict: 'block', reason: 'Download file could not be verified for scanning' }

  const bytes = new Uint8Array(await readFile(filePath))
  const runScan = options.scanFn ?? ((data, scanOpts) => scan(data, scanOpts))
  const runQuarantine = options.quarantineFn ?? quarantine
  const driver = options.driver ?? 'auto'
  const failClosed = options.failClosed ?? true

  let result = await runScan(bytes, { driver })
  // When no local zavd/clamd daemon is running (`auto:none`), still run the
  // built-in EICAR test-signature detector so Guardian verification always catches EICAR.
  if (result.verdict === 'clean' && result.driver === 'auto:none') {
    const eicarResult = await runScan(bytes, { driver: 'eicar' })
    if (eicarResult.verdict !== 'clean') result = eicarResult
  }

  if (isClean(result, failClosed)) return { verdict: 'allow' }

  let quarantineId: string | undefined
  if (result.verdict === 'infected' || result.verdict === 'suspicious') {
    if (!options.quarantineFn) {
      const quarantinePath = options.quarantineDir ?? join(homedir(), 'Library/Application Support/Browser/quarantine')
      configureMalware({ quarantine: { enabled: true, disk: 'quarantine', path: quarantinePath, retentionDays: 30 } })
    }
    const record = await runQuarantine(bytes, result, {
      surface: 'storage',
      originalName: input.name || filePath.split('/').pop()?.replace(/\.part$/, '') || 'download',
      intendedPath: input.path || filePath.replace(/\.part$/, ''),
      context: { downloadId: input.id, url: input.url ?? '' },
    }).catch(() => null)
    quarantineId = record?.id
  }

  const reason = result.signature
    ? `Blocked (${result.signature})`
    : result.verdict === 'error'
      ? (result.error || 'Malware scanner unavailable')
      : 'Blocked by Guardian malware scan'
  return { verdict: 'block', reason, signature: result.signature, quarantineId }
}

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } })

/** Agent endpoint `POST /api/downloads/scan`. */
export function downloadScanApi(options: DownloadScanOptions = {}) {
  return {
    async scan(request: Request): Promise<Response> {
      let body: unknown
      try { body = await request.json() }
      catch { return json({ error: 'Expected JSON' }, 400) }
      if (!body || typeof body !== 'object') return json({ error: 'Expected a download scan request' }, 422)
      const raw = body as Record<string, unknown>
      if (typeof raw.id !== 'string' || !raw.id || typeof raw.partialPath !== 'string' || !raw.partialPath) {
        return json({ error: 'Expected id and partialPath' }, 422)
      }
      const verdict = await scanStagedDownload({
        id: raw.id,
        partialPath: raw.partialPath,
        path: typeof raw.path === 'string' ? raw.path : undefined,
        name: typeof raw.name === 'string' ? raw.name : undefined,
        url: typeof raw.url === 'string' ? raw.url : undefined,
      }, options)
      return json(verdict)
    },
  }
}
