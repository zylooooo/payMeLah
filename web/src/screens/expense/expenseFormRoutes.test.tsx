import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AddExpenseScreen } from './expenseFormRoutes'

vi.mock('./ExpenseFormScreen', () => ({
  AddExpenseScreen: () => <input aria-label="Amount" />,
  EditExpenseScreen: () => null,
}))

// main.tsx refreshes every query when the app comes back; the mock env never fires that, so e2e can't.
test('refreshing every query keeps the open form and what was typed', async () => {
  const qc = new QueryClient()
  render(
    <QueryClientProvider client={qc}>
      <AddExpenseScreen />
    </QueryClientProvider>,
  )
  await userEvent.type(await screen.findByLabelText('Amount'), '84')
  await act(() => qc.invalidateQueries())
  expect(screen.getByLabelText('Amount')).toHaveValue('84')
})
