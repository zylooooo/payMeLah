// The SDK's later reads come from the browser's navigation record, which can hold an old login.
const retrieve = vi.hoisted(() => vi.fn<() => string | undefined>())
vi.mock('@tma.js/sdk-react', async (original) => ({
  ...(await original<typeof import('@tma.js/sdk-react')>()),
  retrieveRawInitData: retrieve,
}))

// The kept login is module state: a fresh module is a fresh page load.
const load = () => import('./telegram')

beforeEach(() => {
  vi.resetModules()
  retrieve.mockReset()
})

test('keeps the launch login after the URL changes', async () => {
  retrieve.mockReturnValueOnce('NEW').mockReturnValue('OLD')
  const { getRawInitData } = await load()
  expect(getRawInitData()).toBe('NEW')
  expect(getRawInitData()).toBe('NEW')
})

test('an empty read is not kept', async () => {
  retrieve
    .mockReturnValueOnce('')
    .mockImplementationOnce(() => {
      throw new Error('no launch params')
    })
    .mockReturnValue('NEW')
  const { getRawInitData } = await load()
  expect(getRawInitData()).toBeUndefined()
  expect(getRawInitData()).toBeUndefined()
  expect(getRawInitData()).toBe('NEW')
})

test('initTelegram reads the login at boot, before any navigation', async () => {
  retrieve.mockReturnValueOnce('NEW').mockReturnValue('OLD')
  const { initTelegram, getRawInitData } = await load()
  initTelegram()
  expect(retrieve).toHaveBeenCalled()
  expect(getRawInitData()).toBe('NEW')
})
