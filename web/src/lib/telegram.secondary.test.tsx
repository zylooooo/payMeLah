import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'
import { BottomBarStandIn, type BottomButtonSpec, confirmPopup, useMainButton, useSecondaryButton } from './telegram'

function Page({ main, secondary }: { main: BottomButtonSpec | null; secondary: BottomButtonSpec | null }) {
  useMainButton(main)
  useSecondaryButton(secondary)
  return null
}

function setup(main: BottomButtonSpec | null, secondary: BottomButtonSpec | null) {
  return render(
    <Router hook={memoryLocation().hook}>
      <Page main={main} secondary={secondary} />
      <BottomBarStandIn />
    </Router>,
  )
}

test('secondary stand-in sits beside the main one and fires its own click', async () => {
  const undo = vi.fn()
  const back = vi.fn()
  setup({ text: 'Back to Flat 12-34', onClick: back }, { text: 'Undo', onClick: undo })
  await userEvent.click(screen.getByTestId('secondary-button'))
  expect(screen.getByTestId('secondary-button')).toHaveTextContent('Undo')
  expect(screen.getByTestId('main-button')).toHaveTextContent('Back to Flat 12-34')
  expect(undo).toHaveBeenCalledOnce()
  expect(back).not.toHaveBeenCalled()
})

test('a null spec hides only the secondary button', () => {
  setup({ text: 'Record payment', onClick: () => {} }, null)
  expect(screen.queryByTestId('secondary-button')).toBeNull()
  expect(screen.getByTestId('main-button')).toBeInTheDocument()
})

test('spec → null and unmount both remove the secondary stand-in', () => {
  const spec = { text: 'Undo', onClick: () => {} }
  const view = setup(null, spec)
  expect(screen.getByTestId('secondary-button')).toBeInTheDocument()
  view.rerender(
    <Router hook={memoryLocation().hook}>
      <Page main={null} secondary={null} />
      <BottomBarStandIn />
    </Router>,
  )
  expect(screen.queryByTestId('secondary-button')).toBeNull()
  view.rerender(
    <Router hook={memoryLocation().hook}>
      <Page main={null} secondary={spec} />
      <BottomBarStandIn />
    </Router>,
  )
  expect(screen.getByTestId('secondary-button')).toBeInTheDocument()
  view.unmount()
  expect(screen.queryByTestId('secondary-button')).toBeNull()
})

test('a loading secondary button is busy and disabled', () => {
  setup(null, { text: 'Undo', onClick: () => {}, loading: true })
  expect(screen.getByTestId('secondary-button')).toHaveAttribute('aria-busy', 'true')
  expect(screen.getByTestId('secondary-button')).toBeDisabled()
})

test('confirmPopup uses window.confirm in the mock env and clips long titles', async () => {
  const spy = vi.spyOn(window, 'confirm').mockReturnValue(true)
  await expect(confirmPopup({ title: 'x'.repeat(80), message: 'Delete?', confirm: 'Delete' })).resolves.toBe(true)
  expect(spy.mock.calls[0][0]).toBe(`${'x'.repeat(63)}…\n\nDelete?`)
  spy.mockReturnValue(false)
  await expect(confirmPopup({ message: 'Delete?', confirm: 'Delete' })).resolves.toBe(false)
  spy.mockRestore()
})

test('confirmPopup resolves false when the native popup rejects', async () => {
  vi.stubEnv('MODE', 'production')
  vi.stubEnv('VITE_TG_MOCK', '')
  try {
    await expect(confirmPopup({ message: 'Delete?', confirm: 'Delete' })).resolves.toBe(false)
  } finally {
    vi.unstubAllEnvs()
  }
})
