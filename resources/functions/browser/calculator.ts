/**
 * Instant calculator and unit converter for the command bar, inspired by Arc
 * and Raycast: evaluates arithmetic expressions safely without eval, plus
 * common temperature, length, weight, data, and CSS unit conversions.
 */

export interface CalcResult {
  expression: string
  answer: string
  copyText: string
}

const LENGTH_TO_METERS: Record<string, number> = {
  mm: 0.001,
  cm: 0.01,
  m: 1,
  meter: 1,
  meters: 1,
  km: 1000,
  in: 0.0254,
  inch: 0.0254,
  inches: 0.0254,
  ft: 0.3048,
  foot: 0.3048,
  feet: 0.3048,
  yd: 0.9144,
  mi: 1609.344,
  mile: 1609.344,
  miles: 1609.344,
}

const WEIGHT_TO_GRAMS: Record<string, number> = {
  mg: 0.001,
  g: 1,
  gram: 1,
  grams: 1,
  kg: 1000,
  oz: 28.349523125,
  lb: 453.59237,
  lbs: 453.59237,
}

const DATA_TO_BYTES: Record<string, number> = {
  b: 1,
  kb: 1024,
  mb: 1024 ** 2,
  gb: 1024 ** 3,
  tb: 1024 ** 4,
}

const CSS_TO_PX: Record<string, number> = {
  px: 1,
  rem: 16,
  em: 16,
  pt: 4 / 3,
}

function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return ''
  if (Math.abs(n) < 1e-12) return '0'
  const rounded = Math.round(n * 1e8) / 1e8
  if (Number.isInteger(rounded)) return rounded.toLocaleString('en-US')
  const fixed = rounded.toFixed(6).replace(/\.?0+$/, '')
  const [intPart, decPart] = fixed.split('.')
  const formattedInt = Number(intPart).toLocaleString('en-US')
  return decPart ? `${formattedInt}.${decPart}` : formattedInt
}

function rawNumber(n: number): string {
  const rounded = Math.round(n * 1e8) / 1e8
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(6).replace(/\.?0+$/, '')
}

function tryUnitConversion(input: string): CalcResult | null {
  const match = /^(-?\d+(?:\.\d+)?)\s*([a-z°]+)\s+(?:to|in)\s+([a-z°]+)$/i.exec(input.trim())
  if (!match) return null
  const value = Number(match[1])
  if (!Number.isFinite(value)) return null
  const from = match[2]!.toLowerCase().replace(/^°/, '')
  const to = match[3]!.toLowerCase().replace(/^°/, '')
  if (from === to) return null

  // Temperature
  const tempUnit = (u: string) => (u === 'c' || u === 'celsius' ? 'C' : u === 'f' || u === 'fahrenheit' ? 'F' : u === 'k' || u === 'kelvin' ? 'K' : null)
  const tf = tempUnit(from)
  const tt = tempUnit(to)
  if (tf && tt && tf !== tt) {
    const celsius = tf === 'C' ? value : tf === 'F' ? (value - 32) * 5 / 9 : value - 273.15
    const result = tt === 'C' ? celsius : tt === 'F' ? celsius * 9 / 5 + 32 : celsius + 273.15
    const suffix = tt === 'K' ? 'K' : `°${tt}`
    return { expression: input.trim(), answer: `${formatNumber(result)} ${suffix}`, copyText: `${rawNumber(result)} ${suffix}` }
  }

  for (const table of [LENGTH_TO_METERS, WEIGHT_TO_GRAMS, DATA_TO_BYTES, CSS_TO_PX]) {
    if (from in table && to in table) {
      const result = value * table[from]! / table[to]!
      const label = to.length <= 3 ? to : to
      return { expression: input.trim(), answer: `${formatNumber(result)} ${label}`, copyText: `${rawNumber(result)} ${label}` }
    }
  }
  return null
}

function tryPercentOf(input: string): CalcResult | null {
  const match = /^(-?\d+(?:\.\d+)?)\s*%\s+of\s+(-?\d+(?:\.\d+)?)$/i.exec(input.trim())
  if (!match) return null
  const pct = Number(match[1])
  const base = Number(match[2])
  const result = (pct / 100) * base
  if (!Number.isFinite(result)) return null
  return { expression: input.trim(), answer: formatNumber(result), copyText: rawNumber(result) }
}

// Recursive descent parser for arithmetic: + - * / % ^ ( ) sqrt() pi
type Token = { kind: 'num', value: number } | { kind: 'op', value: string } | { kind: 'fn', value: string }

function tokenize(expr: string): Token[] | null {
  const tokens: Token[] = []
  let i = 0
  while (i < expr.length) {
    const ch = expr[i]!
    if (/\s/.test(ch)) { i++; continue }
    if (/[0-9.]/.test(ch)) {
      let end = i
      while (end < expr.length && /[0-9._]/.test(expr[end]!)) end++
      const value = Number(expr.slice(i, end).replace(/_/g, ''))
      if (!Number.isFinite(value)) return null
      tokens.push({ kind: 'num', value })
      i = end
      continue
    }
    if ('+-*/%^()'.includes(ch)) {
      tokens.push({ kind: 'op', value: ch })
      i++
      continue
    }
    if (/[a-z]/i.test(ch)) {
      let end = i
      while (end < expr.length && /[a-z]/i.test(expr[end]!)) end++
      const word = expr.slice(i, end).toLowerCase()
      if (word === 'pi') tokens.push({ kind: 'num', value: Math.PI })
      else if (word === 'sqrt' || word === 'abs' || word === 'round') tokens.push({ kind: 'fn', value: word })
      else return null
      i = end
      continue
    }
    return null
  }
  return tokens
}

function evaluateArithmetic(expr: string): number | null {
  // Require at least one operator or function so bare numbers ("42") stay searches.
  if (!/[+\-*/%^()]|\bsqrt\b|\babs\b|\bround\b|\bpi\b/i.test(expr)) return null
  const tokens = tokenize(expr)
  if (!tokens || !tokens.length) return null
  let pos = 0

  const peek = () => tokens[pos]
  const consume = () => tokens[pos++]

  function parseAddSub(): number {
    let left = parseMulDiv()
    while (peek()?.kind === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
      const op = consume()!.value
      const right = parseMulDiv()
      left = op === '+' ? left + right : left - right
    }
    return left
  }

  function parseMulDiv(): number {
    let left = parsePower()
    while (peek()?.kind === 'op' && (peek()!.value === '*' || peek()!.value === '/' || peek()!.value === '%')) {
      const op = consume()!.value
      const right = parsePower()
      if (op === '*') left *= right
      else if (op === '/') left = right === 0 ? Number.NaN : left / right
      else left = right === 0 ? Number.NaN : left % right
    }
    return left
  }

  function parsePower(): number {
    const base = parseUnary()
    if (peek()?.kind === 'op' && peek()!.value === '^') {
      consume()
      return base ** parsePower()
    }
    return base
  }

  function parseUnary(): number {
    if (peek()?.kind === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
      const op = consume()!.value
      const val = parseUnary()
      return op === '-' ? -val : val
    }
    return parsePrimary()
  }

  function parsePrimary(): number {
    const token = peek()
    if (!token) return Number.NaN
    if (token.kind === 'num') { consume(); return token.value }
    if (token.kind === 'fn') {
      consume()
      if (peek()?.kind !== 'op' || peek()!.value !== '(') return Number.NaN
      consume()
      const arg = parseAddSub()
      if (peek()?.kind !== 'op' || peek()!.value !== ')') return Number.NaN
      consume()
      if (token.value === 'sqrt') return Math.sqrt(arg)
      if (token.value === 'abs') return Math.abs(arg)
      return Math.round(arg)
    }
    if (token.kind === 'op' && token.value === '(') {
      consume()
      const val = parseAddSub()
      if (peek()?.kind !== 'op' || peek()!.value !== ')') return Number.NaN
      consume()
      return val
    }
    return Number.NaN
  }

  const value = parseAddSub()
  if (pos !== tokens.length || !Number.isFinite(value)) return null
  return value
}

/** Evaluate a math expression or unit conversion, or return null when the text is not one. */
export function evaluateQuickCalc(input: string): CalcResult | null {
  const trimmed = input.trim().replace(/^=\s*/, '')
  if (!trimmed || trimmed.length > 120) return null
  const pct = tryPercentOf(trimmed)
  if (pct) return pct
  const unit = tryUnitConversion(trimmed)
  if (unit) return unit
  // Avoid hijacking dates or hyphenated words like "2026-12-04" or "my-app".
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null
  const num = evaluateArithmetic(trimmed)
  if (num === null) return null
  return { expression: trimmed, answer: formatNumber(num), copyText: rawNumber(num) }
}
