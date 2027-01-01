import { ApiError } from './api'
import { loadError, retryUnlessNotFound } from './notFound'

const down = new ApiError(500, 'internal', 'down')
const unauthorized = new ApiError(401, 'session_expired', 'old')

test('loadError ignores a failed refresh when data is loaded', () => {
  expect(loadError({ data: [], error: down }, { data: 1, error: null })).toBeNull()
  expect(loadError({ data: 0, error: new TypeError('offline') })).toBeNull()
})

test('loadError reports a first-load failure', () => {
  expect(loadError({ data: 1, error: null }, { data: undefined, error: down })).toBe(down)
})

test('loadError reports 401 even with data', () => {
  expect(loadError({ data: 1, error: down }, { data: 1, error: unauthorized })).toBe(unauthorized)
})

test('401 is not retried', () => {
  expect(retryUnlessNotFound(0, unauthorized)).toBe(false)
  expect(retryUnlessNotFound(0, new ApiError(429, 'too_many_requests', 'slow down'))).toBe(false)
  expect(retryUnlessNotFound(0, down)).toBe(true)
  expect(retryUnlessNotFound(1, down)).toBe(false)
})
