import { describe, expect, it } from 'bun:test'
import { aiApi, createAiSkills } from '../../../app/Desktop/ai'
import { openBrowserDatabase } from '../../../app/Desktop/database'
import {
  BUILTIN_SKILLS,
  buildAiMessages,
  createAiClient,
  DEFAULT_AI_CONFIG,
  localPageAnswer,
  normalizeSkillSlug,
  PAGE_CONTEXT_SCRIPT,
  parsePageContext,
  resolveSkillInvocation,
  resolveTabMentions,
  shouldOfferAiInCommandBar,
} from '../../../resources/functions/browser/ai'
import type { PageContext } from '../../../resources/functions/browser/ai'

const samplePage: PageContext = {
  tabId: 't1',
  title: 'Stacks Native Desktop Architecture',
  url: 'https://stacksjs.com/docs/desktop',
  headings: ['Overview', 'Native Screens', 'WebKit Tabs'],
  wordCount: 440,
  linksCount: 12,
  text: 'Stacks compiles stx screens directly into AppKit views driven by Craft. Every browser tab runs in its own WKWebView with isolated profiles and content blockers. Performance stays fast because tabs hibernate when unseen.',
}

describe('Dia AI assistant', () => {
  it('parses the page context extraction script and its output', () => {
    // eslint-disable-next-line no-new-func
    expect(() => new Function(PAGE_CONTEXT_SCRIPT)).not.toThrow()
    const parsed = parsePageContext('tab-1', JSON.stringify({
      title: 'Hello',
      url: 'https://example.com',
      text: 'Body content here.',
      selection: 'Body',
      headings: ['Main'],
      wordCount: 3,
      linksCount: 1,
    }))
    expect(parsed).toMatchObject({ tabId: 'tab-1', title: 'Hello', selection: 'Body', headings: ['Main'] })
    expect(parsePageContext('tab-1', 'not-json')).toBeNull()
  })

  it('resolves /skill slash invocations and @tab mentions', () => {
    expect(normalizeSkillSlug('  /Draft Email! ')).toBe('draft-email')
    const sum = resolveSkillInvocation('/summarize focus on speed', BUILTIN_SKILLS)
    expect(sum.skill?.slug).toBe('summarize')
    expect(sum.rest).toBe('focus on speed')

    const prefix = resolveSkillInvocation('/exp', BUILTIN_SKILLS)
    expect(prefix.skill?.slug).toBe('explain')

    const mentioned = resolveTabMentions('compare @stacks and @github please', [
      { id: 'a', title: 'Stacks Docs', url: 'https://stacksjs.com' },
      { id: 'b', title: 'GitHub PR', url: 'https://github.com/stacksjs/browser' },
    ])
    expect(mentioned.tabIds).toEqual(['a', 'b'])
    expect(mentioned.cleaned).toBe('compare Stacks Docs and GitHub PR please')
  })

  it('detects Buddy prompts in the command bar', () => {
    expect(shouldOfferAiInCommandBar('? what is this page about')).toEqual({ offer: true, prompt: 'what is this page about' })
    expect(shouldOfferAiInCommandBar('ask summarize this article')).toEqual({ offer: true, prompt: 'summarize this article' })
    expect(shouldOfferAiInCommandBar('buddy explain this API')).toEqual({ offer: true, prompt: 'explain this API' })
    expect(shouldOfferAiInCommandBar('how does WebKit hibernation work?')).toEqual({ offer: true, prompt: 'how does WebKit hibernation work?' })
    expect(shouldOfferAiInCommandBar('/summarize')).toEqual({ offer: true, prompt: '/summarize' })
    expect(shouldOfferAiInCommandBar('github.com').offer).toBe(false)
    expect(shouldOfferAiInCommandBar('weather').offer).toBe(false)
  })

  it('produces grounded offline summaries and multi-tab comparisons without an API key', () => {
    const answer = localPageAnswer('how does hibernation work?', [samplePage])
    expect(answer).toContain('Stacks Native Desktop Architecture')
    expect(answer).toContain('hibernat')
    expect(answer).toContain('Outline: Overview · Native Screens · WebKit Tabs')

    const other: PageContext = {
      tabId: 't2',
      title: 'Arc Browser Notes',
      url: 'https://arc.net',
      headings: ['Spaces', 'Boosts'],
      wordCount: 300,
      text: 'Arc organizes tabs into Spaces, Pinned tabs, and Today with Boosts for custom styles.',
    }
    const comparison = localPageAnswer('compare these tabs', [samplePage, other], BUILTIN_SKILLS.find(s => s.slug === 'compare'))
    expect(comparison).toContain('Comparison across 2 tabs')
    expect(comparison).toContain('Arc Browser Notes')
  })

  it('builds chat messages with Buddy persona, custom instructions, context, and history', () => {
    const messages = buildAiMessages(
      'Key points?',
      [samplePage],
      [{ role: 'user', text: 'Hi' }, { role: 'assistant', text: 'Hello' }],
      BUILTIN_SKILLS[0],
      'Always reply in 3 short bullets.',
    )
    expect(messages[0]!.role).toBe('system')
    expect(messages[0]!.content).toContain('Buddy')
    expect(messages[0]!.content).toContain('Always reply in 3 short bullets.')
    expect(messages[0]!.content).toContain('Stacks Native Desktop Architecture')
    expect(messages[0]!.content).toContain('Summarize Page')
    expect(messages.at(-1)).toEqual({ role: 'user', content: 'Key points?' })
  })

  it('persists custom skills and serves chat requests over the agent API', async () => {
    const db = openBrowserDatabase(':memory:')
    const skills = createAiSkills(db)
    const received: Array<{ url: string, body: string }> = []
    const api = aiApi(() => skills, {
      fetch: (async (input: string | URL | Request, init?: RequestInit) => {
        received.push({ url: String(input), body: String(init?.body ?? '') })
        return Response.json({ choices: [{ message: { content: 'Fast native browser summary.' } }] })
      }) as typeof fetch,
    })

    const client = createAiClient({
      base: 'http://127.0.0.1',
      fetch: async (url, init) => {
        const req = new Request(url, init)
        if (url.includes('/api/ai/chat')) return api.chat(req)
        if (init?.method === 'PUT') return api.saveSkill(req)
        if (init?.method === 'DELETE') return api.removeSkill(req)
        return api.skills()
      },
    })

    // Custom skills CRUD
    await client.saveSkill({ id: 'sk-1', slug: 'tldr', name: 'TL;DR', prompt: 'Give a 1-sentence TL;DR.', symbol: 'bolt' })
    expect(await client.skills()).toEqual([{ id: 'sk-1', slug: 'tldr', name: 'TL;DR', prompt: 'Give a 1-sentence TL;DR.', symbol: 'bolt' }])
    await client.removeSkill('sk-1')
    expect(await client.skills()).toEqual([])

    // Local offline mode
    const localReply = await client.chat({ prompt: 'summarize', contexts: [samplePage], config: DEFAULT_AI_CONFIG })
    expect(localReply.provider).toBe('local')
    expect(localReply.reply).toContain('Stacks Native Desktop Architecture')

    // External OpenAI provider
    const remoteReply = await client.chat({
      prompt: 'summarize',
      contexts: [samplePage],
      config: { provider: 'openai', model: 'gpt-4o-mini', apiKey: 'sk-test', baseUrl: '' },
    })
    expect(remoteReply.reply).toBe('Fast native browser summary.')
    expect(received[0]!.url).toBe('https://api.openai.com/v1/chat/completions')
  })
})
