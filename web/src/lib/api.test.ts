import { onlineManager } from '@tanstack/react-query'
import { vi } from 'vitest'
import { ApiError, OfflineError, TimeoutError, client, timedFetch, unwrap } from './api'
import { getRawInitData } from './telegram'

// ES module exports can't be spied on; mock the module instead.
vi.mock('./telegram', () => ({ getRawInitData: vi.fn() }))

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

test('adds the tma Authorization header', async () => {
  vi.mocked(getRawInitData).mockReturnValue('user=%7B%7D&hash=abc')
  const fetch = vi.fn(async (_req: Request) => json(200, { id: 1 }))
  await client.GET('/api/me', { fetch })
  expect(fetch.mock.calls[0][0].headers.get('Authorization')).toBe('tma user=%7B%7D&hash=abc')
})

test('omits the header when there is no initData', async () => {
  vi.mocked(getRawInitData).mockReturnValue(undefined)
  const fetch = vi.fn(async (_req: Request) => json(200, { id: 1 }))
  await client.GET('/api/me', { fetch })
  expect(fetch.mock.calls[0][0].headers.get('Authorization')).toBeNull()
})

test('unwrap returns data on success', async () => {
  await expect(unwrap(Promise.resolve({ data: { a: 1 }, response: json(200, {}) }))).resolves.toEqual({ a: 1 })
})

test('unwrap throws ApiError with the envelope fields', async () => {
  const error = { error: { code: 'not_found', message: 'Group not found', details: null } }
  const p = unwrap(Promise.resolve({ error, response: json(404, error) }))
  await expect(p).rejects.toBeInstanceOf(ApiError)
  await expect(p).rejects.toMatchObject({ status: 404, code: 'not_found', message: 'Group not found' })
})

test('unwrap tolerates a non-envelope error body (e.g. proxy 502 HTML)', async () => {
  const p = unwrap(Promise.resolve({ error: 'Bad Gateway', response: new Response('x', { status: 502, statusText: 'Bad Gateway' }) }))
  await expect(p).rejects.toMatchObject({ status: 502, code: 'internal', message: 'Something went wrong. Please try again.' })
})

describe('timedFetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    onlineManager.setOnline(true)
  })
  const URL_ = 'http://localhost/api/me'
  const aborted = () => new DOMException('aborted', 'AbortError')
  /** A request the server never answers: settles only when its signal aborts. */
  const stallHeaders = () =>
    vi.stubGlobal('fetch', vi.fn((_req: Request, init: RequestInit) =>
      new Promise<Response>((_, reject) => {
        if (init.signal!.aborted) reject(aborted())
        init.signal!.addEventListener('abort', () => reject(aborted()))
      })))

  test('timedFetch gives up on a stalled request', async () => {
    stallHeaders()
    await expect(timedFetch(20)(new Request(URL_))).rejects.toBeInstanceOf(TimeoutError)
  }, 1000)

  test('gives up when the headers arrive but the body stalls', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_req: Request, init: RequestInit) =>
      new Response(new ReadableStream({
        start(c) {
          init.signal!.addEventListener('abort', () => c.error(aborted()))
        },
      }))))
    await expect(timedFetch(20)(new Request(URL_))).rejects.toBeInstanceOf(TimeoutError)
  }, 1000)

  test('the reply body is still readable afterwards', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { id: 1 })))
    const res = await timedFetch()(new Request(URL_))
    await expect(res.json()).resolves.toEqual({ id: 1 })
  })

  test('a caller’s cancel is not a timeout, even if it came first', async () => {
    stallHeaders()
    for (const early of [true, false]) {
      const ctl = new AbortController()
      if (early) ctl.abort()
      const p = timedFetch(5000)(new Request(URL_, { signal: ctl.signal }))
      ctl.abort()
      await expect(p).rejects.toMatchObject({ name: 'AbortError' })
    }
  }, 1000)

  const UNREACHABLE = 'We couldn’t reach PayMeLah. Check your connection and try again.'

  test('a timeout and a dropped request both say so in plain words', async () => {
    stallHeaders()
    await expect(timedFetch(20)(new Request(URL_))).rejects.toThrow(UNREACHABLE)
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
    const dropped = timedFetch()(new Request(URL_))
    await expect(dropped).rejects.toThrow(UNREACHABLE)
    await expect(dropped).rejects.not.toBeInstanceOf(TimeoutError)
  }, 1000)

  test('offline: a save fails at once without being sent, a read still goes', async () => {
    const fetch = vi.fn(async () => json(200, {}))
    vi.stubGlobal('fetch', fetch)
    onlineManager.setOnline(false)
    await expect(client.PATCH('/api/expenses/{expense_id}', { params: { path: { expense_id: 7 } }, body: {} as never }))
      .rejects.toBeInstanceOf(OfflineError)
    expect(fetch).not.toHaveBeenCalled()
    await client.GET('/api/me')
    expect(fetch).toHaveBeenCalledOnce()
  })
})
