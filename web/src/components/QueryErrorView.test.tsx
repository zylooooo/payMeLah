import { render, screen } from '@testing-library/react'
import { TimeoutError } from '../lib/api'
import { QueryErrorView } from './QueryErrorView'

test.each([
  ['Timed out', new TimeoutError()],
  ['No connection', new Error('We couldn’t reach PayMeLah. Check your connection and try again.')],
])('says "%s"', (code, error) => {
  render(<QueryErrorView error={error} subject="this group" onRetry={() => {}} />)
  expect(screen.getByText(new RegExp(`${code} ·`))).toBeInTheDocument()
})
