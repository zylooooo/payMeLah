import { onlineManager } from '@tanstack/react-query'
import createClient, { type Middleware } from 'openapi-fetch'
import type { components, paths } from './api-schema'
import { getRawInitData } from './telegram'

export type Schemas = components['schemas']

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details: Record<string, unknown> | null
  constructor(status: number, code: string, message: string, details: Record<string, unknown> | null = null) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

export class OfflineError extends Error {
  constructor() {
    super('You’re offline, so nothing was saved.')
  }
}
// Screens show error.message as it is, so no browser text such as "Failed to fetch" may get through.
const UNREACHABLE = 'We couldn’t reach PayMeLah. Check your connection and try again.'
export class TimeoutError extends Error {
  constructor() {
    super(UNREACHABLE)
  }
}

/**
 * fetch that gives up after `ms`, body included, and refuses to send a save while offline.
 * Hand-rolled: AbortSignal.timeout and .any are missing on older WebViews.
 */
export function timedFetch(ms = 30_000): (req: Request) => Promise<Response> {
  return async (req) => {
    if (!['GET', 'HEAD'].includes(req.method) && !onlineManager.isOnline()) throw new OfflineError()
    const ctl = new AbortController()
    const cancel = () => ctl.abort()
    if (req.signal.aborted) cancel()
    else req.signal.addEventListener('abort', cancel)
    let timedOut = false // a flag, because abort reasons are missing on old WebViews too
    const timer = setTimeout(() => {
      timedOut = true
      cancel()
    }, ms)
    try {
      const res = await globalThis.fetch(req, { signal: ctl.signal })
      await res.clone().arrayBuffer() // fetch resolves at the headers; the body can still stall
      return res
    } catch (e) {
      if (req.signal.aborted) throw e // the caller's own cancel
      throw timedOut ? new TimeoutError() : new Error(UNREACHABLE)
    } finally {
      clearTimeout(timer)
      req.signal.removeEventListener('abort', cancel)
    }
  }
}

/** Only a correctly signed but old initData; every other 401 is a generic "open from Telegram". */
export const isSessionExpired = (e: unknown): boolean =>
  e instanceof ApiError && e.status === 401 && e.code === 'session_expired'

const auth: Middleware = {
  onRequest({ request }) {
    const raw = getRawInitData()
    if (raw) request.headers.set('Authorization', `tma ${raw}`)
    return request
  },
}

export const client = createClient<paths>({
  baseUrl: globalThis.location?.origin ?? 'http://localhost',
  fetch: timedFetch(),
})
client.use(auth)

type Envelope = { error?: { code?: string; message?: string; details?: Record<string, unknown> | null } }

/** Resolve openapi-fetch's {data, error, response}; throw ApiError on non-2xx. */
export async function unwrap<T>(p: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  const { data, error, response } = await p
  if (response.ok) return data as T
  const e = (error as Envelope | undefined)?.error
  throw new ApiError(
    response.status,
    e?.code ?? 'internal',
    e?.message ?? 'Something went wrong. Please try again.', // never the raw statusText ("Bad Gateway")
    e?.details ?? null,
  )
}
