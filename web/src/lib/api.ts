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

export const client = createClient<paths>({ baseUrl: globalThis.location?.origin ?? 'http://localhost' })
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
    e?.message ?? (response.statusText || 'Request failed'),
    e?.details ?? null,
  )
}
