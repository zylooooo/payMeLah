import { act, render, renderHook, screen } from '@testing-library/react'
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
