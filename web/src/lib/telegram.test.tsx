import { act, render, renderHook, screen } from '@testing-library/react'
import { backButton } from '@tma.js/sdk-react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { vi } from 'vitest'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'
import {
  BottomBarStandIn,
  type BottomButtonSpec,
  isMockEnv,
  useBackButton,
  useBackLayer,
  useClosingConfirmation,
  useMainButton,
} from './telegram'

test('useClosingConfirmation mirrors the flag in the mock env and clears it on unmount', () => {
  const flag = () => document.documentElement.dataset.closingConfirmation
  const { rerender, unmount } = renderHook(({ on }) => useClosingConfirmation(on), { initialProps: { on: false } })
  expect(flag()).toBe('false')
  rerender({ on: true })
  expect(flag()).toBe('true')
  unmount()
  expect(flag()).toBe('false')
})

function Page({ spec, back }: { spec: BottomButtonSpec | null; back?: string | null }) {
  useMainButton(spec)
  useBackButton(back ?? null)
  return null
}

function setup(ui: React.ReactNode, path = '/groups/12') {
  const loc = memoryLocation({ path, record: true })
  render(
    <Router hook={loc.hook}>
      {ui}
      <BottomBarStandIn />
    </Router>,
  )
  return loc
}

test('vitest runs in the mock environment', () => {
  expect(isMockEnv()).toBe(true)
})

test('shows the main button with its label and fires the latest onClick', async () => {
  const first = vi.fn()
  const second = vi.fn()
  function Flip() {
    const [n, setN] = useState(0)
    return (
      <>
        <button onClick={() => setN(1)}>flip</button>
        <Page spec={{ text: 'Save', onClick: n ? second : first }} />
      </>
    )
  }
  setup(<Flip />)
  await userEvent.click(screen.getByText('flip'))
  await userEvent.click(screen.getByTestId('main-button'))
  expect(screen.getByTestId('main-button')).toHaveTextContent('Save')
  expect(first).not.toHaveBeenCalled()
  expect(second).toHaveBeenCalledOnce()
})

test('disabled and loading states block clicks', async () => {
  const onClick = vi.fn()
  const { rerender } = render(
    <Router hook={memoryLocation().hook}>
      <Page spec={{ text: 'Save', onClick, enabled: false }} />
      <BottomBarStandIn />
    </Router>,
  )
  expect(screen.getByTestId('main-button')).toBeDisabled()
  rerender(
    <Router hook={memoryLocation().hook}>
      <Page spec={{ text: 'Save', onClick, loading: true }} />
      <BottomBarStandIn />
    </Router>,
  )
  expect(screen.getByTestId('main-button')).toHaveAttribute('aria-busy', 'true')
  expect(screen.getByTestId('main-button')).toBeDisabled()
})

test('null spec hides the main button; unmount clears it', () => {
  const { hook } = memoryLocation()
  const { unmount, rerender } = render(
    <Router hook={hook}>
      <Page spec={{ text: 'Go', onClick: () => {} }} />
    </Router>,
  )
  render(<BottomBarStandIn />)
  expect(screen.getByTestId('main-button')).toBeInTheDocument()
  rerender(
    <Router hook={hook}>
      <Page spec={null} />
    </Router>,
  )
  expect(screen.queryByTestId('main-button')).toBeNull()
  rerender(
    <Router hook={hook}>
      <Page spec={{ text: 'Go', onClick: () => {} }} />
    </Router>,
  )
  expect(screen.getByTestId('main-button')).toBeInTheDocument()
  act(() => unmount())
  expect(screen.queryByTestId('main-button')).toBeNull()
})

test('back button navigates to the declared parent (replace)', async () => {
  const loc = setup(<Page spec={null} back="/" />)
  await userEvent.click(screen.getByTestId('back-button'))
  expect(loc.history).toEqual(['/'])
})

test('no back button when parent is null (Home → Telegram shows Close)', () => {
  setup(<Page spec={null} back={null} />, '/')
  expect(screen.queryByTestId('back-button')).toBeNull()
})

function Layer({ name }: { name: string }) {
  const [open, setOpen] = useState(true)
  useBackLayer(open, () => setOpen(false))
  return open ? <p>{name}</p> : null
}

function Screen({ to, mayLeave, layers = [] }: { to: string | null; mayLeave?: () => Promise<boolean>; layers?: string[] }) {
  useBackButton(to, mayLeave)
  return layers.map((name) => <Layer key={name} name={name} />)
}

const pressBack = () => userEvent.click(screen.getByTestId('back-button'))

function deferred() {
  let resolve!: (ok: boolean) => void
  const promise = new Promise<boolean>((r) => (resolve = r))
  return { promise, resolve }
}

test('Back closes the newest layer first, then navigates', async () => {
  const loc = setup(<Screen to="/" layers={['first', 'second']} />)
  await pressBack()
  expect(screen.queryByText('second')).toBeNull()
  expect(screen.getByText('first')).toBeInTheDocument()
  await pressBack()
  expect(screen.queryByText('first')).toBeNull()
  expect(loc.history).toEqual(['/groups/12'])
  await pressBack()
  expect(loc.history).toEqual(['/'])
})

test('a layer shows Back on a screen without one, and hides it once closed', async () => {
  function Wrapper() {
    useBackButton(null) // must not disturb the inner screen
    return <Screen to={null} layers={['sheet']} />
  }
  const loc = setup(<Wrapper />, '/')
  await pressBack()
  expect(screen.queryByText('sheet')).toBeNull()
  expect(screen.queryByTestId('back-button')).toBeNull()
  expect(loc.history).toEqual(['/'])
})

test('Back stays put when mayLeave resolves false', async () => {
  const mayLeave = vi.fn(async () => false)
  const loc = setup(<Screen to="/" mayLeave={mayLeave} />)
  await pressBack()
  await pressBack() // the first question is over, so it asks again
  expect(mayLeave).toHaveBeenCalledTimes(2)
  expect(loc.history).toEqual(['/groups/12'])
})

test('a rejected mayLeave counts as stay, and the next press asks again', async () => {
  const mayLeave = vi.fn(async () => true).mockRejectedValueOnce(new Error('popup failed'))
  const loc = setup(<Screen to="/" mayLeave={mayLeave} />)
  await pressBack()
  expect(loc.history).toEqual(['/groups/12'])
  await pressBack()
  expect(mayLeave).toHaveBeenCalledTimes(2)
  expect(loc.history).toEqual(['/'])
})

test('a second press while mayLeave is pending asks once and navigates once', async () => {
  const answer = deferred()
  const mayLeave = vi.fn(() => answer.promise)
  const loc = memoryLocation({ path: '/groups/12', record: true })
  const navigated = vi.fn()
  render(
    <Router
      hook={loc.hook}
      aroundNav={(navigate, to, options) => {
        navigated(to)
        navigate(to, options)
      }}
    >
      <Screen to="/" mayLeave={mayLeave} />
      <BottomBarStandIn />
    </Router>,
  )
  await pressBack()
  await pressBack()
  await act(async () => answer.resolve(true))
  await pressBack() // after a yes, the screen is on its way out
  expect(mayLeave).toHaveBeenCalledOnce()
  expect(navigated).toHaveBeenCalledOnce()
  expect(loc.history).toEqual(['/'])
})

test('a mayLeave that settles after the screen has gone does not navigate', async () => {
  const answer = deferred()
  const loc = memoryLocation({ path: '/groups/12', record: true })
  const ui = (mounted: boolean) => (
    <Router hook={loc.hook}>
      {mounted && <Screen to="/" mayLeave={() => answer.promise} />}
      <BottomBarStandIn />
    </Router>
  )
  const { rerender } = render(ui(true))
  await pressBack()
  rerender(ui(false))
  await act(async () => answer.resolve(true))
  expect(loc.history).toEqual(['/groups/12'])
})

test('in Telegram the native Back handler is registered once across re-renders', () => {
  vi.stubEnv('MODE', 'production')
  const off = vi.fn()
  const onClick = vi.spyOn(backButton, 'onClick').mockImplementation(() => off)
  const show = vi.spyOn(backButton, 'show').mockImplementation(() => undefined as never)
  const hide = vi.spyOn(backButton, 'hide').mockImplementation(() => undefined as never)
  const loc = memoryLocation({ path: '/groups/12', record: true })
  const mayLeave = vi.fn(async () => true)
  const close = vi.fn()
  const { rerender, unmount } = renderHook(({ open }) => {
    useBackButton('/', mayLeave)
    useBackLayer(open, close)
  }, { initialProps: { open: false }, wrapper: ({ children }) => <Router hook={loc.hook}>{children}</Router> })
  rerender({ open: true })
  act(() => (onClick.mock.calls[0][0] as () => void)())
  expect(close).toHaveBeenCalledOnce()
  expect(mayLeave).not.toHaveBeenCalled()
  expect(loc.history).toEqual(['/groups/12'])
  rerender({ open: false })
  expect(onClick).toHaveBeenCalledOnce()
  expect(show).toHaveBeenCalledOnce()
  expect(hide).not.toHaveBeenCalled()
  unmount()
  expect(off).toHaveBeenCalledOnce()
  expect(hide).toHaveBeenCalledOnce()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})
