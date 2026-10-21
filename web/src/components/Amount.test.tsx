import { render, screen } from '@testing-library/react'
import { Amount } from './Amount'

test.each([
  ['126.40', "you're owed", 'owed'],
  ['-18.20', 'you owe', 'owe'],
  ['0.00', 'all settled', 'settled'],
])('%s shows "%s" with tone %s', (amount, label, tone) => {
  render(<Amount amount={amount} currency="SGD" labels={{ owed: "you're owed", owe: 'you owe', settled: 'all settled' }} />)
  const el = screen.getByTestId('amount')
  expect(el).toHaveAttribute('data-tone', tone)
  expect(el).toHaveTextContent(label)
  if (tone !== 'settled') expect(el).toHaveTextContent(/S\$\d/)
})
