import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { client } from '../lib/api'
import { filterCurrencies } from '../lib/currencies'
import { CurrencyPicker } from './CurrencyPicker'

const DATA = {
  default: 'SGD',
  recent: [{ code: 'IDR', rate: '11765.12' }, { code: 'JPY', rate: null }],
  all: ['AED', 'IDR', 'JPY', 'SGD'],
}

function renderPicker(groupId?: number) {
  const onPick = vi.fn()
  const get = vi.spyOn(client, 'GET').mockResolvedValue({ data: DATA, response: new Response() } as never)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CurrencyPicker groupId={groupId} value="IDR" onPick={onPick} />
    </QueryClientProvider>,
  )
  return { onPick, get }
}

afterEach(() => vi.restoreAllMocks())

test('group default, recent with rates, all; current pick marked (Figma 31)', async () => {
  const { get } = renderPicker(12)
  expect(await screen.findByPlaceholderText('Search 4 currencies')).toBeInTheDocument()
  expect(get).toHaveBeenCalledWith('/api/currencies', { params: { query: { group_id: 12 } } })
  expect(screen.getByText('Group default')).toBeInTheDocument()
  expect(screen.getByText('Recent')).toBeInTheDocument()
  expect(screen.getByText('1 SGD ≈ 11,765 IDR')).toBeInTheDocument()
  expect(screen.queryByText(/≈ .* JPY/)).not.toBeInTheDocument() // rate unavailable → no line
  for (const b of screen.getAllByRole('button', { name: /IDR/ })) expect(b).toHaveAttribute('aria-current', 'true')
})

test('without a group: "Your default", no recent', async () => {
  const { get } = renderPicker()
  await screen.findByText('Your default')
  expect(get).toHaveBeenCalledWith('/api/currencies', { params: { query: {} } })
})

test('search by name, pick', async () => {
  const user = userEvent.setup()
  const { onPick } = renderPicker(12)
  await user.type(await screen.findByRole('searchbox', { name: 'Search currencies' }), 'yen')
  expect(screen.getByText('Results')).toBeInTheDocument()
  expect(screen.getAllByRole('button')).toHaveLength(1)
  await user.click(screen.getByRole('button', { name: /JPY/ }))
  expect(onPick).toHaveBeenCalledWith('JPY')
})

test('no match', async () => {
  const user = userEvent.setup()
  renderPicker(12)
  await user.type(await screen.findByRole('searchbox', { name: 'Search currencies' }), 'zzz')
  expect(screen.getByText('No currency matches “zzz”.')).toBeInTheDocument()
})

test('filterCurrencies matches code or English name, ignoring case and spaces', () => {
  expect(filterCurrencies(['SGD', 'JPY', 'IDR'], 'dollar')).toEqual(['SGD'])
  expect(filterCurrencies(['SGD', 'JPY'], ' jp ')).toEqual(['JPY'])
  expect(filterCurrencies(['SGD'], '')).toEqual(['SGD'])
})
