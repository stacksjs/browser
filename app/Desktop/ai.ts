import type { Database } from 'bun:sqlite'
import type { AiChatRequest, AiConfig, AiProvider, AiSkill, PageContext } from '../../resources/functions/browser/ai'
import { buildAiMessages, DEFAULT_AI_MODELS, localPageAnswer, normalizeSkillSlug } from '../../resources/functions/browser/ai'

interface SkillRow { uid: string, slug: string, name: string, prompt: string, symbol: string }

/** Custom Dia-style AI Skills persisted in `Browser.sqlite`. */
export function createAiSkills(db: Database) {
  const put = db.query(`INSERT INTO ai_skills (uid, slug, name, prompt, symbol) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (uid) DO UPDATE SET slug = excluded.slug, name = excluded.name, prompt = excluded.prompt, symbol = excluded.symbol`)
  const rows = db.query<SkillRow, []>('SELECT uid, slug, name, prompt, symbol FROM ai_skills ORDER BY name')
  return {
    all: (): AiSkill[] => rows.all().map(row => ({ id: row.uid, slug: row.slug, name: row.name, prompt: row.prompt, symbol: row.symbol || 'sparkles' })),
    save: (skill: AiSkill) => void put.run(skill.id, skill.slug, skill.name, skill.prompt, skill.symbol || 'sparkles'),
    remove: (id: string) => void db.query('DELETE FROM ai_skills WHERE uid = ?').run(id),
  }
}
export type AiSkills = ReturnType<typeof createAiSkills>

export function skillFrom(value: unknown): AiSkill | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  if (typeof raw.id !== 'string' || !raw.id || raw.id.length > 64) return null
  if (typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 120) return null
  if (typeof raw.prompt !== 'string' || !raw.prompt.trim() || raw.prompt.length > 8000) return null
  const slug = normalizeSkillSlug(typeof raw.slug === 'string' && raw.slug ? raw.slug : raw.name)
  if (!slug) return null
  const symbol = typeof raw.symbol === 'string' && raw.symbol.length <= 64 ? raw.symbol : 'sparkles'
  return { id: raw.id, slug, name: raw.name.trim(), prompt: raw.prompt.trim(), symbol }
}

const VALID_PROVIDERS = new Set<AiProvider>(['local', 'ollama', 'openai', 'anthropic'])

function parseConfig(raw: unknown): AiConfig {
  const obj = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const provider: AiProvider = typeof obj.provider === 'string' && VALID_PROVIDERS.has(obj.provider as AiProvider) ? obj.provider as AiProvider : 'local'
  const model = typeof obj.model === 'string' && obj.model.trim() ? obj.model.trim() : DEFAULT_AI_MODELS[provider]
  const apiKey = typeof obj.apiKey === 'string' ? obj.apiKey.trim() : ''
  const baseUrl = typeof obj.baseUrl === 'string' ? obj.baseUrl.trim().replace(/\/+$/, '') : ''
  const instructions = typeof obj.instructions === 'string' ? obj.instructions.trim().slice(0, 1500) : ''
  return { provider, model, apiKey, baseUrl, instructions }
}

function parseContexts(raw: unknown): PageContext[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, 6).flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return []
    const item = entry as Record<string, unknown>
    return [{
      tabId: typeof item.tabId === 'string' ? item.tabId : '',
      title: typeof item.title === 'string' ? item.title.slice(0, 500) : '',
      url: typeof item.url === 'string' ? item.url.slice(0, 2000) : '',
      text: typeof item.text === 'string' ? item.text.slice(0, 16000) : '',
      selection: typeof item.selection === 'string' ? item.selection.slice(0, 4000) : undefined,
      headings: Array.isArray(item.headings) ? item.headings.filter((h): h is string => typeof h === 'string').slice(0, 12) : [],
      wordCount: typeof item.wordCount === 'number' ? item.wordCount : undefined,
      linksCount: typeof item.linksCount === 'number' ? item.linksCount : undefined,
    }]
  })
}

async function callProvider(
  config: AiConfig,
  messages: Array<{ role: 'system' | 'user' | 'assistant', content: string }>,
  send: typeof fetch,
): Promise<string> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 45_000)
  try {
    if (config.provider === 'ollama') {
      const endpoint = `${config.baseUrl || 'http://127.0.0.1:11434'}/api/chat`
      const res = await send(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: config.model || DEFAULT_AI_MODELS.ollama, messages, stream: false }),
        signal: controller.signal,
      })
      if (!res.ok) throw new Error(`Ollama returned ${res.status}. Make sure Ollama is running locally.`)
      const data = await res.json() as { message?: { content?: string } }
      return (data.message?.content ?? '').trim()
    }
    if (config.provider === 'openai') {
      if (!config.apiKey) throw new Error('Add an OpenAI API key in Settings → Buddy to use OpenAI.')
      const endpoint = `${config.baseUrl || 'https://api.openai.com/v1'}/chat/completions`
      const res = await send(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apiKey}` },
        body: JSON.stringify({ model: config.model || DEFAULT_AI_MODELS.openai, messages, temperature: 0.4 }),
        signal: controller.signal,
      })
      if (!res.ok) throw new Error(`OpenAI returned ${res.status}. Check your API key and model in Settings.`)
      const data = await res.json() as { choices?: Array<{ message?: { content?: string } }> }
      return (data.choices?.[0]?.message?.content ?? '').trim()
    }
    if (config.provider === 'anthropic') {
      if (!config.apiKey) throw new Error('Add an Anthropic API key in Settings → Buddy to use Claude.')
      const endpoint = `${config.baseUrl || 'https://api.anthropic.com'}/v1/messages`
      const system = messages.find(m => m.role === 'system')?.content ?? ''
      const turns = messages.filter(m => m.role !== 'system').map(m => ({ role: m.role, content: m.content }))
      const res = await send(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': config.apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: config.model || DEFAULT_AI_MODELS.anthropic, max_tokens: 1200, system, messages: turns }),
        signal: controller.signal,
      })
      if (!res.ok) throw new Error(`Anthropic returned ${res.status}. Check your API key and model in Settings.`)
      const data = await res.json() as { content?: Array<{ type?: string, text?: string }> }
      return (data.content ?? []).filter(part => part.type === 'text' && typeof part.text === 'string').map(part => part.text!).join('\n').trim()
    }
    return ''
  }
  finally {
    clearTimeout(timeout)
  }
}

/** Agent endpoints for Dia AI chat and custom Skills. */
export function aiApi(skills: () => AiSkills, options: { fetch?: typeof fetch } = {}) {
  const send = options.fetch ?? fetch
  const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } })
  return {
    async chat(request: Request): Promise<Response> {
      let body: Partial<AiChatRequest>
      try { body = await request.json() as Partial<AiChatRequest> }
      catch { return json({ error: 'Expected JSON' }, 400) }
      const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 8000) : ''
      const contexts = parseContexts(body.contexts)
      const config = parseConfig(body.config)
      const history = Array.isArray(body.history)
        ? body.history.filter((m): m is { role: 'user' | 'assistant', text: string } =>
            Boolean(m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string')).slice(-10)
        : []
      const skill = body.skill && typeof body.skill === 'object' ? body.skill as AiSkill : null

      if (config.provider === 'local') {
        return json({ reply: localPageAnswer(prompt, contexts, skill), provider: 'local', model: DEFAULT_AI_MODELS.local })
      }
      const messages = buildAiMessages(prompt, contexts, history, skill, config.instructions)
      try {
        const reply = await callProvider(config, messages, send)
        return json({ reply: reply || localPageAnswer(prompt, contexts, skill), provider: config.provider, model: config.model })
      }
      catch (error) {
        const message = error instanceof Error ? error.message : 'AI request failed.'
        return json({ error: message, reply: `${message}\n\n${localPageAnswer(prompt, contexts, skill)}`, provider: config.provider, model: config.model }, 502)
      }
    },
    skills: (): Response => json({ data: skills().all() }),
    async saveSkill(request: Request): Promise<Response> {
      let body: unknown
      try { body = await request.json() }
      catch { return json({ error: 'Expected JSON' }, 400) }
      const skill = skillFrom(body)
      if (!skill) return json({ error: 'Expected a valid skill' }, 422)
      skills().save(skill)
      return new Response(null, { status: 204 })
    },
    removeSkill(request: Request): Response {
      const id = new URL(request.url).searchParams.get('id')
      if (id) skills().remove(id)
      return new Response(null, { status: 204 })
    },
  }
}
