import { render, screen } from '@testing-library/react'
import { ErrorBoundary } from './ErrorBoundary'

function Boom(): never {
  throw new TypeError(`<b>bad</b> ${'x'.repeat(200)}`)
}

test('crash screen shows the error', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  render(
    <ErrorBoundary>
      <Boom />
    </ErrorBoundary>,
  )
  const shown = `TypeError: ${`<b>bad</b> ${'x'.repeat(200)}`.slice(0, 120)}`
  expect(screen.getByText((t) => t.startsWith(shown))).toHaveTextContent(/\d{1,2} \w{3} \d\d:\d\d$/)
  expect(screen.queryByText((t) => t.includes('x'.repeat(121)))).toBeNull()
})
