import { vi } from 'vitest'
import { ApiError, client, unwrap } from './api'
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
  await expect(p).rejects.toMatchObject({ status: 502, code: 'internal' })
})
