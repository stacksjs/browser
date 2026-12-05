import type { Database } from 'bun:sqlite'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { desktopResource } from '@stacksjs/desktop-build'
import { response, route } from '@stacksjs/router'
import desktop from '../../config/desktop'
import { aiApi, createAiSkills } from './ai'
import type { AiSkills } from './ai'
import { arcApi } from './arc'
import { blockerApi } from './blocker'
import { boostsApi, createBoosts } from './boosts'
import type { Boosts } from './boosts'
import { openBrowserDatabase } from './database'
import { createDownloads } from './downloads'
import type { Downloads } from './downloads'
import { downloadScanApi } from './download-scan'
import { downloadsApi } from './downloads-api'
import { createHistory } from './history'
import type { History } from './history'
import { historyApi } from './history-api'
import { createNotes, notesApi } from './notes'
import type { Notes } from './notes'
import { createSession } from './session'
import type { Session } from './session'
import { sessionApi } from './session-api'
import { createSites, sitesApi } from './sites'
import type { Sites } from './sites'
import { createSuggestions, suggestApi } from './suggest'

/**
 * Routes only the desktop app serves. They run inside the app, on 127.0.0.1,
 * next to everything in routes/ - which is mounted as `app/Routes.ts` says
 * (`routes/api.ts` under /api). These are not prefixed: write the full path.
 *
 * Whatever this file imports is compiled into the built app.
 */

/** `~/Library/Application Support/<App>`, where the agent keeps its port and lock too. */
const dataDir = process.env.STACKS_DESKTOP_DATA_DIR || join(homedir(), 'Library', 'Application Support', desktop.macos!.appName)

// One database for everything the app keeps, opened on the first request.
let db: Database | undefined
let history: History | undefined
let session: Session | undefined
let downloads: Downloads | undefined
let sites: Sites | undefined
let boosts: Boosts | undefined
let aiSkills: AiSkills | undefined
let notes: Notes | undefined
const database = () => (db ??= openBrowserDatabase(join(dataDir, 'Browser.sqlite')))
const aiRoutes = aiApi(() => (aiSkills ??= createAiSkills(database())))
const notesRoutes = notesApi(() => (notes ??= createNotes(database())))
const suggestRoutes = suggestApi(createSuggestions())
const siteRoutes = sitesApi(() => (sites ??= createSites(database())))
const arcRoutes = arcApi(() => (history ??= createHistory(database())))
// very-good-adblock loads on the first request, so launch never waits for its rules. The built app carries
// its WebKit lists and scripts in Resources (config/desktop.ts), since a compiled agent has no node_modules.
const blockerRoutes = blockerApi(() => import('very-good-adblock'), { dir: desktopResource('very-good-adblock') })
const boostRoutes = boostsApi(() => (boosts ??= createBoosts(database())))
const downloadRoutes = downloadsApi(() => (downloads ??= createDownloads(database())))
const downloadScanRoutes = downloadScanApi()
const historyRoutes = historyApi(() => (history ??= createHistory(database())))
const sessionRoutes = sessionApi(() => {
  if (!session) {
    session = createSession(database())
    session.prune()
  }
  return session
})

route.get('/api/desktop/status', () => response.json({ app: 'Browser', ok: true }))

// The agent only answers its own window (session cookie and Host check), which
// is stronger than a CSRF token, so these writes skip it.
route.get('/api/history', request => historyRoutes.search(request))
route.post('/api/history', request => historyRoutes.record(request)).skipCsrf()
route.delete('/api/history', request => historyRoutes.forget(request)).skipCsrf()
route.get('/api/session', () => sessionRoutes.load())
route.put('/api/session', request => sessionRoutes.save(request)).skipCsrf()
route.get('/api/session/archive', request => sessionRoutes.archived(request))
route.get('/api/suggest', request => suggestRoutes.get(request))
route.get('/api/sites', () => siteRoutes.all())
route.put('/api/sites', request => siteRoutes.save(request)).skipCsrf()
route.get('/api/import/arc', () => arcRoutes.preview())
route.post('/api/import/arc', () => arcRoutes.run()).skipCsrf()
route.post('/api/import/arc/cookies', () => arcRoutes.cookies()).skipCsrf()
route.get('/api/blocker', request => blockerRoutes.manifest(request))
route.get('/api/blocker/list', request => blockerRoutes.list(request))
route.get('/api/boosts', () => boostRoutes.all())
route.put('/api/boosts', request => boostRoutes.save(request)).skipCsrf()
route.delete('/api/boosts', request => boostRoutes.remove(request)).skipCsrf()
route.get('/api/downloads', request => downloadRoutes.list(request))
route.post('/api/downloads', request => downloadRoutes.record(request)).skipCsrf()
route.post('/api/downloads/scan', request => downloadScanRoutes.scan(request)).skipCsrf()
route.delete('/api/downloads', () => downloadRoutes.clear()).skipCsrf()
route.post('/api/ai/chat', request => aiRoutes.chat(request)).skipCsrf()
route.get('/api/ai/skills', () => aiRoutes.skills())
route.put('/api/ai/skills', request => aiRoutes.saveSkill(request)).skipCsrf()
route.delete('/api/ai/skills', request => aiRoutes.removeSkill(request)).skipCsrf()
route.get('/api/notes', () => notesRoutes.all())
route.put('/api/notes', request => notesRoutes.save(request)).skipCsrf()
