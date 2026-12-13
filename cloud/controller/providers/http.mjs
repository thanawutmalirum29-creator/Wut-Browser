import { setTimeout as delay } from 'node:timers/promises'

// Only adapters choose the origin and route. Never echo upstream response
// bodies, SDK errors, auth headers, template environment or user data.
export class Failure extends Error {
  constructor(code, status = 409) {
    super(code)
    this.status = status
  }
}
export function requireValue(value, code = 'invalid') {
  if (!value) throw new Failure(code, 400)
  return value
}
export const segment = value => encodeURIComponent(requireValue(
  typeof value === 'string' && /^[\w-]+$/.test(value) && value
))
export const finite = n => Number.isFinite(n) && n >= 0 ? n : null

export async function json(url, token, { method = 'GET', body, fetcher = fetch, sleep = delay } = {}) {
  for (let attempt = 0; ; attempt++) {
    let response
    try {
      response = await fetcher(url, { method, redirect: 'error', signal: AbortSignal.timeout(7000),
        headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}),
          ...(body ? { 'Content-Type': body instanceof URLSearchParams ? 'application/x-www-form-urlencoded' : 'application/json' } : {}) },
        body: body instanceof URLSearchParams ? body : JSON.stringify(body) })
      if (response.ok) return response.status === 204 ? {} : await response.json()
      await response.body?.cancel()
    } catch {
      if (method !== 'GET' || attempt >= 2) throw new Failure('unavailable', 503)
    }
    const status = response?.status
    if (status === 401 || status === 403) throw new Failure('permission', 403)
    const limited = status === 429
    const retry = response?.headers.get('retry-after')
    const ms = retry ? (/^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now()) : 0
    if (method !== 'GET' || attempt >= 2 || (status && !limited && status < 500) || !Number.isFinite(ms) || ms > 3000) {
      throw new Failure(limited ? 'rate' : 'upstream', limited ? 429 : 502)
    }
    await sleep(Math.max(ms, 250 * 2 ** attempt + Math.random() * 100))
  }
}

export async function pages(read) {
  const result = []
  const seen = new Set()
  let cursor
  do {
    const { items, next } = await read(cursor)
    requireValue(Array.isArray(items) && (!next || (typeof next === 'string' && !seen.has(next))), 'pagination')
    for (const item of items) result.push(item)
    if (next) seen.add(next)
    cursor = next
  } while (cursor)
  return result
}
export function actions(running, stopped) {
  return running ? ['stop', 'restart'] : stopped ? ['start', 'delete'] : []
}
