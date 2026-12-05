import { describe, expect, it } from 'bun:test'
import { openBrowserDatabase } from '../../../app/Desktop/database'
import { createNotes, notesApi } from '../../../app/Desktop/notes'
import { actionShortcut } from '../../../resources/functions/browser/actions'
import { resolveInput } from '../../../resources/functions/browser/address'
import { formatAirTrafficLines, matchesAirTraffic, parseAirTrafficLines, routeUrlToSpace } from '../../../resources/functions/browser/air-traffic'
import { evaluateQuickCalc } from '../../../resources/functions/browser/calculator'
import { SHORTCUT_GROUPS } from '../../../resources/functions/browser/keymap'
import { rowMenu, runRowAction } from '../../../resources/functions/browser/menus'
import { createNotesClient, formatNoteClip } from '../../../resources/functions/browser/notes'
import { LINK_PREVIEW_SCRIPT, READER_TOGGLE_SCRIPT } from '../../../resources/functions/browser/reader'
import {
  closeOtherToday,
  closeTodayBelow,
  createSpace,
  createState,
  duplicateTab,
  filterRows,
  moveTabToSpace,
  openTab,
  pinTab,
  rows,
  splitOf,
  splitTabs,
  swapSplitPanes,
  tidyToday,
} from '../../../resources/functions/browser/sidebar'

describe('search bangs', () => {
  it('resolves !gh, !yt, !w, !npm, and !mdn shortcuts directly to site searches', () => {
    const gh = resolveInput('!gh stacksjs/browser')
    expect(gh).toMatchObject({ kind: 'search', query: 'stacksjs/browser', url: 'https://github.com/search?q=stacksjs%2Fbrowser' })
    expect(gh?.kind === 'search' && gh.bang?.name).toBe('GitHub')

    const npm = resolveInput('!npm craft-native')
    expect(npm?.url).toBe('https://www.npmjs.com/search?q=craft-native')

    const yt = resolveInput('!yt arc browser review')
    expect(yt?.url).toBe('https://www.youtube.com/results?search_query=arc%20browser%20review')

    // Unknown bangs fall back to the default search engine.
    const unknown = resolveInput('!nope query', 'duckduckgo')
    expect(unknown).toEqual({ kind: 'search', query: '!nope query', url: 'https://duckduckgo.com/?q=!nope%20query' })
  })
})

describe('quick calculator and unit converter', () => {
  it('evaluates arithmetic, percentages, and functions safely', () => {
    expect(evaluateQuickCalc('24 * 60')).toMatchObject({ answer: '1,440', copyText: '1440' })
    expect(evaluateQuickCalc('(10 + 5) * 2 / 3')).toMatchObject({ answer: '10', copyText: '10' })
    expect(evaluateQuickCalc('2^10')).toMatchObject({ answer: '1,024', copyText: '1024' })
    expect(evaluateQuickCalc('sqrt(144)')).toMatchObject({ answer: '12', copyText: '12' })
    expect(evaluateQuickCalc('25% of 400')).toMatchObject({ answer: '100', copyText: '100' })
    // Bare numbers and dates stay normal searches.
    expect(evaluateQuickCalc('42')).toBeNull()
    expect(evaluateQuickCalc('2026-12-04')).toBeNull()
    expect(evaluateQuickCalc('hello world')).toBeNull()
  })

  it('converts temperature, length, weight, data, and CSS units', () => {
    expect(evaluateQuickCalc('68 f to c')).toMatchObject({ answer: '20 °C' })
    expect(evaluateQuickCalc('0 c to f')).toMatchObject({ answer: '32 °F' })
    expect(evaluateQuickCalc('10 km to mi')?.answer).toContain('6.213712 mi')
    expect(evaluateQuickCalc('2 gb to mb')).toMatchObject({ answer: '2,048 mb', copyText: '2048 mb' })
    expect(evaluateQuickCalc('24 px to rem')).toMatchObject({ answer: '1.5 rem', copyText: '1.5 rem' })
  })
})

describe('Arc tab power actions', () => {
  it('duplicates a Today or Pinned tab into Today', () => {
    let state = createState({ name: 'Personal' })
    const a = openTab(state, { id: 'a', url: 'https://stacksjs.com', title: 'Stacks' })
    state = a.state
    const dup = duplicateTab(state, 'a')
    expect(dup.tab).not.toBeNull()
    expect(dup.tab!.url).toBe('https://stacksjs.com')
    expect(dup.tab!.id).not.toBe('a')
    expect(dup.state.selected[dup.state.activeSpace]).toBe(dup.tab!.id)
    expect(rows(dup.state, 'today').map(r => r.item.id)).toEqual(['a', dup.tab!.id])

    // Duplicating a pinned tab places the clone at the top of Today.
    const pinned = pinTab(dup.state, 'a')
    const dupPinned = duplicateTab(pinned, 'a')
    expect(rows(dupPinned.state, 'today')[0]!.item.id).toBe(dupPinned.tab!.id)
  })

  it('moves tabs between spaces and swaps split panes', () => {
    let state = createState({ id: 'personal', name: 'Personal' })
    state = createSpace(state, { id: 'work', name: 'Work' }).state
    state = openTab(state, { id: 'a', url: 'https://a.test' }).state
    state = openTab(state, { id: 'b', url: 'https://b.test' }).state

    // Split a | b, then swap to b | a.
    state = splitTabs(state, 'a', 'b').state
    expect(splitOf(state, 'a')!.panes.map(p => p.id)).toEqual(['a', 'b'])
    state = swapSplitPanes(state, 'a')
    expect(splitOf(state, 'a')!.panes.map(p => p.id)).toEqual(['b', 'a'])

    // Move a single tab to Work space.
    state = openTab(state, { id: 'c', url: 'https://c.test' }).state
    const moved = moveTabToSpace(state, 'c', 'work')
    expect(moved.items.c!.space).toBe('work')
    expect(rows(moved, 'today', 'work').map(r => r.item.id)).toContain('c')
    expect(rows(moved, 'today', 'personal').map(r => r.item.id)).not.toContain('c')

    // Context menu offers Move to Work, Duplicate, Mute, and Ask Buddy.
    const menu = rowMenu(state, state.items.c!, 'c')
    const menuIds = menu.map(e => e.id).filter(Boolean)
    expect(menuIds).toEqual(expect.arrayContaining(['duplicate', 'mute', 'ask-ai', 'move-space:work']))
    expect(menu.find(e => e.id === 'ask-ai')?.title).toBe('Ask Buddy About Tab')
    expect(runRowAction(state, state.items.c!, 'mute', 'c').effect).toEqual({ kind: 'mute', id: 'c' })
    expect(runRowAction(state, state.items.c!, 'ask-ai', 'c').effect).toEqual({ kind: 'ask-ai', id: 'c' })
  })

  it('tidies Today tabs by clustering same-host tabs together', () => {
    let state = createState({ name: 'Personal' })
    for (const [id, url] of [
      ['t1', 'https://news.ycombinator.com/item?id=1'],
      ['t2', 'https://github.com/stacksjs/browser'],
      ['t3', 'https://stacksjs.com/docs'],
      ['t4', 'https://github.com/stacksjs/stx'],
      ['t5', 'https://github.com/craft-native/craft'],
      ['t6', 'https://stacksjs.com/blog'],
    ] as const) {
      state = openTab(state, { id, url, place: 'end' }).state
    }
    const tidied = tidyToday(state)
    expect(tidied.groups).toBe(3)
    expect(tidied.moved).toBeGreaterThan(0)
    const order = rows(tidied.state, 'today').map(r => r.item.id)
    // Largest cluster (3 github.com tabs) first, then 2 stacksjs.com tabs, then 1 singleton.
    expect(order).toEqual(['t2', 't4', 't5', 't3', 't6', 't1'])
  })
})

describe('reader mode and hover link preview scripts', () => {
  it('parse cleanly as JavaScript', () => {
    // eslint-disable-next-line no-new-func
    expect(() => new Function(READER_TOGGLE_SCRIPT)).not.toThrow()
    // eslint-disable-next-line no-new-func
    expect(() => new Function(LINK_PREVIEW_SCRIPT.js!)).not.toThrow()
  })
})

describe('tab filtering, batch close, and shortcuts', () => {
  it('filters sidebar rows by title, custom name, URL, or split pane', () => {
    let state = createState({ name: 'Personal' })
    state = openTab(state, { id: 'a', url: 'https://github.com/stacksjs/browser', title: 'Browser Repo', place: 'end' }).state
    state = openTab(state, { id: 'b', url: 'https://news.ycombinator.com', title: 'Hacker News', place: 'end' }).state
    state = openTab(state, { id: 'c', url: 'https://figma.com/file/1', title: 'Design Spec', place: 'end' }).state
    state = splitTabs(state, 'b', 'c').state
    const todayRows = rows(state, 'today')
    expect(filterRows(todayRows, '')).toHaveLength(2)
    expect(filterRows(todayRows, 'stacksjs').map(r => r.item.id)).toEqual(['a'])
    expect(filterRows(todayRows, 'figma')).toHaveLength(1)
    expect(filterRows(todayRows, 'does-not-exist')).toEqual([])
  })

  it('closes other Today tabs and tabs below while keeping them reopenable', () => {
    let state = createState({ name: 'Personal' })
    for (const id of ['a', 'b', 'c', 'd']) state = openTab(state, { id, url: `https://${id}.test`, place: 'end' }).state
    const below = closeTodayBelow(state, 'b')
    expect(below.closed.map(t => t.id)).toEqual(['c', 'd'])
    expect(rows(below.state, 'today').map(r => r.item.id)).toEqual(['a', 'b'])
    expect(below.state.closed.map(t => t.id)).toEqual(['c', 'd'])

    const others = closeOtherToday(state, 'b')
    expect(others.closed.map(t => t.id)).toEqual(['a', 'c', 'd'])
    expect(rows(others.state, 'today').map(r => r.item.id)).toEqual(['b'])
    expect(others.state.selected[others.state.activeSpace]).toBe('b')

    const viaMenu = runRowAction(state, state.items.b!, 'close-below', 'd')
    expect(viaMenu.effect).toEqual({ kind: 'released', ids: ['c', 'd'] })
  })

  it('exposes command shortcut badges and shortcut groups', () => {
    expect(actionShortcut('ask-ai')).toBe('⌘E')
    expect(actionShortcut('space-notes')).toBe('⌘⇧E')
    expect(actionShortcut('shortcuts')).toBe('⌘/')
    expect(SHORTCUT_GROUPS.length).toBeGreaterThanOrEqual(4)
  })
})

describe('Air Traffic Control', () => {
  it('matches host, wildcard, and path patterns and routes to spaces', () => {
    expect(matchesAirTraffic('https://github.com/stacksjs/browser', 'github.com')).toBe(true)
    expect(matchesAirTraffic('https://gist.github.com/chris', 'github.com')).toBe(true)
    expect(matchesAirTraffic('https://app.figma.com/file/123', '*.figma.com')).toBe(true)
    expect(matchesAirTraffic('https://docs.google.com/spreadsheets/d/1', 'docs.google.com/spreadsheets/*')).toBe(true)
    expect(matchesAirTraffic('https://docs.google.com/document/d/1', 'docs.google.com/spreadsheets/*')).toBe(false)

    const rules = parseAirTrafficLines('# Comment\ngithub.com -> Work\n*.figma.com -> Design\n')
    expect(rules).toHaveLength(2)
    expect(formatAirTrafficLines(rules)).toBe('github.com -> Work\n*.figma.com -> Design')

    let state = createState({ id: 'p', name: 'Personal' })
    state = createSpace(state, { id: 'w', name: 'Work' }).state
    state = createSpace(state, { id: 'd', name: 'Design' }).state
    expect(routeUrlToSpace('https://github.com/stacksjs/browser', rules, state.spaces)).toBe('w')
    expect(routeUrlToSpace('https://www.figma.com/design/abc', rules, state.spaces)).toBe('d')
    expect(routeUrlToSpace('https://example.com', rules, state.spaces)).toBeNull()
  })
})

describe('Space Notes', () => {
  it('persists per-space notes in SQLite and formats clips cleanly', async () => {
    const db = openBrowserDatabase(':memory:')
    const store = createNotes(db)
    const api = notesApi(() => store)
    const client = createNotesClient({
      base: 'http://127.0.0.1',
      fetch: async (url, init) => {
        const req = new Request(url, init)
        return init?.method === 'PUT' ? api.save(req) : api.all()
      },
    })

    await client.save({ spaceId: 'sp-1', body: 'Hello space note', updatedAt: 1000 })
    const all = await client.all()
    expect(all['sp-1']).toEqual({ spaceId: 'sp-1', body: 'Hello space note', updatedAt: 1000 })

    expect(formatNoteClip('Important quote', { title: 'Docs', url: 'https://stacksjs.com' }))
      .toBe('\n\n--- Docs (https://stacksjs.com) ---\nImportant quote')
  })
})
