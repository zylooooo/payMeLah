import { renderHook } from '@testing-library/react'
import { useGuardedRun } from './useGuardedRun'

const confirmPopup = vi.hoisted(() => vi.fn())
vi.mock('./telegram', () => ({ confirmPopup }))

const ask = { message: 'Sure?', confirm: 'Yes' }

beforeEach(() => confirmPopup.mockReset())

test('a double call runs send once', async () => {
  const { result } = renderHook(() => useGuardedRun())
  const send = vi.fn(() => Promise.resolve())
  await Promise.all([result.current(send), result.current(send)])
  expect(send).toHaveBeenCalledTimes(1)
})

test('a declined confirm sends nothing and releases the guard', async () => {
  confirmPopup.mockResolvedValueOnce(false)
  const { result } = renderHook(() => useGuardedRun())
  const send = vi.fn(() => Promise.resolve())
  await result.current(send, ask)
  expect(send).not.toHaveBeenCalled()
  await result.current(send)
  expect(send).toHaveBeenCalledTimes(1)
})

test('a rejecting send is swallowed and releases the guard', async () => {
  const { result } = renderHook(() => useGuardedRun())
  await result.current(() => Promise.reject(new Error('boom')))
  const send = vi.fn(() => Promise.resolve())
  await result.current(send)
  expect(send).toHaveBeenCalledTimes(1)
})
