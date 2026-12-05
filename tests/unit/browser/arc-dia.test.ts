import { describe, expect, it } from 'bun:test'
import { resolveInput } from '../../../resources/functions/browser/address'
import { evaluateQuickCalc } from '../../../resources/functions/browser/calculator'
import { rowMenu, runRowAction } from '../../../resources/functions/browser/menus'
import { LINK_PREVIEW_SCRIPT, READER_TOGGLE_SCRIPT } from '../../../resources/functions/browser/reader'
import {
  createSpace,
  createState,
  duplicateTab,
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

    // Context menu offers Move to Work, Duplicate, Mute, and Ask AI.
    const menuIds = rowMenu(state, state.items.c!, 'c').map(e => e.id).filter(Boolean)
    expect(menuIds).toEqual(expect.arrayContaining(['duplicate', 'mute', 'ask-ai', 'move-space:work']))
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
