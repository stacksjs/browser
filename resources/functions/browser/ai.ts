/**
 * Dia-style page-aware AI assistant: extracts clean readable context from the
 * active tab and any @mentioned open tabs, runs built-in and custom `/skills`,
 * and answers through OpenAI, Anthropic, local Ollama, or an offline
 * extractive summary engine when no model is configured.
 */

export type AiProvider = 'local' | 'ollama' | 'openai' | 'anthropic'

export interface AiConfig {
  provider: AiProvider
  model: string
  apiKey: string
  baseUrl: string
  /** Personalization / memory instructions for Buddy (like Dia's Personalization). */
  instructions?: string
}

export interface PageContext {
  tabId: string
  title: string
  url: string
  text: string
  selection?: string
  headings?: string[]
  wordCount?: number
  linksCount?: number
}

export interface AiSkill {
  id: string
  slug: string
  name: string
  prompt: string
  symbol: string
  builtin?: boolean
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  createdAt: number
  tabs?: Array<{ id: string, title: string, url: string }>
  skill?: string
}

export const AI_PROVIDER_CHOICES: Array<{ label: string, value: AiProvider }> = [
  { label: 'Built-in Offline', value: 'local' },
  { label: 'Ollama (Local)', value: 'ollama' },
  { label: 'OpenAI', value: 'openai' },
  { label: 'Anthropic (Claude)', value: 'anthropic' },
]

export const DEFAULT_AI_MODELS: Record<AiProvider, string> = {
  local: 'extractive',
  ollama: 'llama3.2',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
}

export const DEFAULT_AI_CONFIG: AiConfig = {
  provider: 'local',
  model: DEFAULT_AI_MODELS.local,
  apiKey: '',
  baseUrl: '',
  instructions: '',
}

export const BUILTIN_SKILLS: AiSkill[] = [
  {
    id: 'builtin:summarize',
    slug: 'summarize',
    name: 'Summarize Page',
    prompt: 'Summarize this page in 4 to 6 crisp bullet points covering the main thesis and key takeaways.',
    symbol: 'text.alignleft',
    builtin: true,
  },
  {
    id: 'builtin:explain',
    slug: 'explain',
    name: 'Explain Simply',
    prompt: 'Explain the highlighted text or main topic on this page in plain, clear language with a concrete example.',
    symbol: 'lightbulb',
    builtin: true,
  },
  {
    id: 'builtin:key-points',
    slug: 'key-points',
    name: 'Key Takeaways',
    prompt: 'Extract the most important facts, figures, decisions, and actionable takeaways from this page.',
    symbol: 'list.bullet',
    builtin: true,
  },
  {
    id: 'builtin:compare',
    slug: 'compare',
    name: 'Compare Tabs',
    prompt: 'Compare the attached tabs side by side: highlight similarities, key differences, strengths, and trade-offs.',
    symbol: 'rectangle.split.2x1',
    builtin: true,
  },
  {
    id: 'builtin:translate',
    slug: 'translate',
    name: 'Translate',
    prompt: 'Translate the selected text or main content into clear, natural English while preserving structure.',
    symbol: 'globe',
    builtin: true,
  },
  {
    id: 'builtin:critique',
    slug: 'critique',
    name: 'Fact-Check & Critique',
    prompt: 'Identify the main claims, unstated assumptions, potential gaps, and questions worth verifying.',
    symbol: 'checkmark.shield',
    builtin: true,
  },
]

/** Runs in a tab's isolated world to extract clean text, selection, and outline for AI context. */
export const PAGE_CONTEXT_SCRIPT = `(() => {
  const title = document.title || '';
  const url = location.href || '';
  const selection = (window.getSelection ? String(window.getSelection()) : '').trim().slice(0, 4000);
  const root = document.querySelector('article, main, [role="main"]') || document.body;
  const headings = [...document.querySelectorAll('h1, h2, h3')]
    .map(el => (el.textContent || '').replace(/\\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 12);
  const linksCount = document.querySelectorAll('a[href]').length;
  let text = '';
  if (root) {
    const clone = root.cloneNode(true);
    for (const el of clone.querySelectorAll('script, style, noscript, svg, nav, footer, aside, [aria-hidden="true"]')) el.remove();
    text = (clone.textContent || '').replace(/\\s+/g, ' ').trim();
  }
  const wordCount = text ? text.split(/\\s+/).length : 0;
  return JSON.stringify({ title, url, selection, headings, linksCount, wordCount, text: text.slice(0, 16000) });
})()`

/** Parse what `PAGE_CONTEXT_SCRIPT` returns into a `PageContext`, or null if unreadable. */
export function parsePageContext(tabId: string, raw: unknown): PageContext | null {
  if (typeof raw !== 'string' || !raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<PageContext>
    if (!parsed || typeof parsed !== 'object') return null
    return {
      tabId,
      title: typeof parsed.title === 'string' ? parsed.title : '',
      url: typeof parsed.url === 'string' ? parsed.url : '',
      text: typeof parsed.text === 'string' ? parsed.text.slice(0, 16000) : '',
      selection: typeof parsed.selection === 'string' && parsed.selection ? parsed.selection.slice(0, 4000) : undefined,
      headings: Array.isArray(parsed.headings) ? parsed.headings.filter((h): h is string => typeof h === 'string').slice(0, 12) : [],
      wordCount: typeof parsed.wordCount === 'number' ? parsed.wordCount : 0,
      linksCount: typeof parsed.linksCount === 'number' ? parsed.linksCount : 0,
    }
  }
  catch {
    return null
  }
}

/** Normalize a skill slug (`Summarize Docs` -> `summarize-docs`). */
export function normalizeSkillSlug(raw: string): string {
  return raw.toLowerCase().replace(/^\/+/, '').replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)
}

/** Match a leading `/slug` command against built-in and custom skills. */
export function resolveSkillInvocation(input: string, skills: AiSkill[]): { skill: AiSkill | null, rest: string } {
  const trimmed = input.trim()
  if (!trimmed.startsWith('/')) return { skill: null, rest: trimmed }
  const match = /^\/([a-z0-9-]+)(?:\s+([\s\S]*))?$/i.exec(trimmed)
  if (!match) return { skill: null, rest: trimmed }
  const slug = match[1]!.toLowerCase()
  const found = skills.find(skill => skill.slug.toLowerCase() === slug)
    ?? skills.find(skill => skill.slug.toLowerCase().startsWith(slug))
  return found ? { skill: found, rest: (match[2] ?? '').trim() } : { skill: null, rest: trimmed }
}

/**
 * Find open tabs referenced with `@query` in a prompt (Dia's tab mentions).
 * Returns the matched tab ids (deduplicated) and the cleaned prompt.
 */
export function resolveTabMentions(
  input: string,
  tabs: Array<{ id: string, title: string, url?: string }>,
): { tabIds: string[], cleaned: string } {
  const matched: string[] = []
  const cleaned = input.replace(/(^|\s)@([a-z0-9._-]{2,40})/gi, (full, prefix: string, token: string) => {
    const needle = token.toLowerCase()
    const found = tabs.find(tab =>
      tab.title.toLowerCase().includes(needle)
      || (tab.url ?? '').toLowerCase().includes(needle),
    )
    if (!found) return full
    if (!matched.includes(found.id)) matched.push(found.id)
    return `${prefix}${found.title}`
  }).trim()
  return { tabIds: matched, cleaned }
}

const QUESTION_STARTERS = /^(?:what|why|how|who|when|where|which|can|could|should|is|are|does|do|explain|summarize|compare|translate|rewrite|draft|list|find|tell\s+me)\b/i

/** Whether a command-bar query looks like a Buddy prompt rather than a plain URL. */
export function shouldOfferAiInCommandBar(query: string): { offer: boolean, prompt: string } {
  const trimmed = query.trim()
  if (!trimmed) return { offer: false, prompt: '' }
  if (trimmed.startsWith('?')) {
    const prompt = trimmed.slice(1).trim()
    return { offer: prompt.length > 0, prompt }
  }
  if (/^(?:ask|buddy)\s+/i.test(trimmed)) {
    const prompt = trimmed.replace(/^(?:ask|buddy)\s+/i, '').trim()
    return { offer: prompt.length > 0, prompt }
  }
  if (trimmed.startsWith('/')) return { offer: trimmed.length > 1, prompt: trimmed }
  if (trimmed.endsWith('?') && trimmed.split(/\s+/).length >= 2) return { offer: true, prompt: trimmed }
  if (QUESTION_STARTERS.test(trimmed) && trimmed.split(/\s+/).length >= 3) return { offer: true, prompt: trimmed }
  return { offer: false, prompt: '' }
}

/** Assemble system + context + conversation turns for Buddy across any chat model. */
export function buildAiMessages(
  prompt: string,
  contexts: PageContext[],
  history: Array<{ role: 'user' | 'assistant', text: string }> = [],
  skill?: AiSkill | null,
  instructions?: string,
): Array<{ role: 'system' | 'user' | 'assistant', content: string }> {
  const contextBlocks = contexts.map((ctx, index) => {
    const lines = [`[Tab ${index + 1}] ${ctx.title || 'Untitled'} (${ctx.url || 'about:blank'})`]
    if (ctx.selection) lines.push(`Selected text:\n${ctx.selection}`)
    if (ctx.headings?.length) lines.push(`Headings: ${ctx.headings.join(' | ')}`)
    if (ctx.text) lines.push(`Content:\n${ctx.text.slice(0, 6000)}`)
    return lines.join('\n')
  }).join('\n\n---\n\n')

  const system = [
    'You are Buddy, the built-in AI assistant inside Browser (inspired by Dia).',
    'Be concise, accurate, and grounded in the attached browser tab content.',
    'Cite specific headings, quotes, or tab titles when referencing a page. Never fabricate facts not present in the context.',
    instructions?.trim() ? `User preferences & memory:\n${instructions.trim().slice(0, 1500)}` : '',
    skill ? `Active skill (${skill.name}): ${skill.prompt}` : '',
    contextBlocks ? `\nAttached browser context:\n${contextBlocks}` : '',
  ].filter(Boolean).join('\n')

  const turns = history.slice(-8).map(msg => ({ role: msg.role, content: msg.text }))
  const userContent = skill && !prompt.trim() ? skill.prompt : prompt.trim() || 'Summarize the attached page.'
  return [{ role: 'system', content: system }, ...turns, { role: 'user', content: userContent }]
}

/**
 * Deterministic offline page intelligence when no external LLM is configured:
 * reading time, outline, selection highlight, multi-tab comparison, and
 * relevance-ranked extractive sentences from the attached tab(s).
 */
export function localPageAnswer(prompt: string, contexts: PageContext[], skill?: AiSkill | null): string {
  if (!contexts.length) {
    return 'Open a page first or attach a tab with @name to ask Buddy about it. You can also connect Ollama, OpenAI, or Anthropic in Settings → Buddy for full generative chat.'
  }

  const slug = skill?.slug ?? ''
  if ((slug === 'compare' || /\bcompare\b/i.test(prompt)) && contexts.length >= 2) {
    const rows = contexts.map((ctx, i) => {
      const words = ctx.wordCount ?? (ctx.text ? ctx.text.split(/\s+/).length : 0)
      const mins = Math.max(1, Math.round(words / 220))
      const topHeadings = (ctx.headings ?? []).slice(0, 4).join(', ') || 'No section headings'
      return `${i + 1}. ${ctx.title || ctx.url} (${words.toLocaleString()} words, ~${mins} min read)\n   Topics: ${topHeadings}`
    })
    return `Comparison across ${contexts.length} tabs:\n\n${rows.join('\n\n')}\n\nTip: Configure Ollama, OpenAI, or Anthropic in Settings → Buddy for deep semantic comparison.`
  }

  const primary = contexts[0]!
  const words = primary.wordCount ?? (primary.text ? primary.text.split(/\s+/).length : 0)
  const mins = Math.max(1, Math.round(words / 220))
  const sourceText = primary.selection || primary.text
  const sentences = sourceText
    .split(/(?<=[.!?])\s+/)
    .map(s => s.trim())
    .filter(s => s.length >= 30 && s.length <= 320)

  const queryTerms = prompt
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(word => word.length >= 3 && !STOP_WORDS.has(word))

  const scored = sentences.map((sentence, index) => {
    const lower = sentence.toLowerCase()
    let score = index < 3 ? 2 : 0
    for (const term of queryTerms) if (lower.includes(term)) score += 4
    for (const heading of primary.headings ?? []) {
      for (const word of heading.toLowerCase().split(/\s+/))
        if (word.length >= 4 && lower.includes(word)) score += 1
    }
    return { sentence, score, index }
  })

  const picked = scored
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 4)
    .sort((a, b) => a.index - b.index)
    .map(item => `• ${item.sentence}`)

  const parts: string[] = [
    `${primary.title || primary.url || 'Current Page'} (~${mins} min read · ${words.toLocaleString()} words)`,
  ]
  if (primary.selection) parts.push(`Selected excerpt:\n“${primary.selection.slice(0, 400)}”`)
  if (picked.length) parts.push(`Key points:\n${picked.join('\n')}`)
  if (primary.headings?.length) parts.push(`Outline: ${primary.headings.slice(0, 6).join(' · ')}`)
  if (contexts.length > 1) parts.push(`Also attached: ${contexts.slice(1).map(c => c.title || c.url).join(', ')}`)
  parts.push('Buddy is running in Offline mode. Connect Ollama, OpenAI, or Anthropic in Settings → Buddy for full generative answers.')
  return parts.join('\n\n')
}

const STOP_WORDS = new Set(['the', 'and', 'for', 'that', 'this', 'with', 'from', 'what', 'about', 'into', 'your', 'have', 'page', 'does', 'how', 'why', 'are'])

export interface AiChatRequest {
  prompt: string
  contexts: PageContext[]
  history?: Array<{ role: 'user' | 'assistant', text: string }>
  skill?: AiSkill | null
  config: AiConfig
}

export interface AiChatResponse {
  reply: string
  provider: AiProvider
  model: string
  error?: string
}

/** Browser-side client talking to the desktop agent's `/api/ai/*` routes. */
export function createAiClient(options: { base: string, fetch?: (input: string, init?: RequestInit) => Promise<Response> }) {
  const send = options.fetch ?? ((input, init) => fetch(input, init))
  const base = options.base.replace(/\/+$/, '')
  return {
    async chat(payload: AiChatRequest): Promise<AiChatResponse> {
      try {
        const res = await send(`${base}/api/ai/chat`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        })
        const data = await res.json() as Partial<AiChatResponse> & { error?: string }
        if (!res.ok) {
          return {
            reply: data.reply || data.error || 'Could not reach the AI assistant.',
            provider: payload.config.provider,
            model: payload.config.model,
            error: data.error || `HTTP ${res.status}`,
          }
        }
        return {
          reply: typeof data.reply === 'string' ? data.reply : '',
          provider: data.provider ?? payload.config.provider,
          model: data.model ?? payload.config.model,
        }
      }
      catch {
        return {
          reply: localPageAnswer(payload.prompt, payload.contexts, payload.skill),
          provider: 'local',
          model: DEFAULT_AI_MODELS.local,
        }
      }
    },
    async skills(): Promise<AiSkill[]> {
      try {
        const res = await send(`${base}/api/ai/skills`)
        return res.ok ? ((await res.json()) as { data: AiSkill[] }).data : []
      }
      catch { return [] }
    },
    async saveSkill(skill: AiSkill): Promise<void> {
      try {
        await send(`${base}/api/ai/skills`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(skill),
        })
      }
      catch {}
    },
    async removeSkill(id: string): Promise<void> {
      try { await send(`${base}/api/ai/skills?id=${encodeURIComponent(id)}`, { method: 'DELETE' }) }
      catch {}
    },
  }
}
