import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import type { Schemas } from '../../lib/api'
import { SplitEditor } from './SplitEditor'
import type { SplitMode } from './expenseFormState'
import { resolveItems, type Item } from './itemsMath'
import { resolveSplit, type SplitType } from './splitMath'
import { itemsStatus, splitStatus } from './splitStatus'

const MEMBERS: Schemas['MemberOut'][] = [
  { id: 1001, display_name: 'Ash Loo', username: 'ash', role: 'owner', balance: '0.00', is_me: true, actions: [] },
  { id: 1002, display_name: 'Mei Ling', username: 'mei', role: 'member', balance: '0.00', is_me: false, actions: [] },
  { id: 1003, display_name: 'Jun Wei', username: null, role: 'member', balance: '0.00', is_me: false, actions: [] },
  { id: 1004, display_name: 'Kai', username: null, role: 'member', balance: '0.00', is_me: false, actions: [] },
]
const IDS = MEMBERS.map((m) => m.id)
const all = (v: string) => Object.fromEntries(IDS.map((id) => [id, v]))

function Harness({ start, amount: initialAmount = '84.00', onPending }: { start: SplitMode; amount?: string; onPending?: (n: string | null) => void }) {
  const [type, setType] = useState<SplitMode>(start)
  const [amount, setAmount] = useState(initialAmount)
  const [items, setItems] = useState<Item[]>([])
  const [seen, setSeen] = useState(initialAmount)
  if (seen !== initialAmount) {
    setSeen(initialAmount)
    setAmount(initialAmount) // rerender with a new total
  }
  const [values, setValues] = useState<Record<SplitType, Record<number, string>>>({
    equal: all('on'), exact: {}, percentage: {}, custom: all('1'),
  })
  const itemsResult = type === 'items' ? resolveItems(amount, IDS, items) : null
  const result = itemsResult ?? resolveSplit(type as SplitType, amount, IDS, values[type as SplitType])
  return (
    <SplitEditor
      amount={amount} currency="SGD" members={MEMBERS} meId={1001} type={type} values={type === 'items' ? {} : values[type]} items={items}
      result={result} status={itemsResult ? itemsStatus(amount, 'SGD', itemsResult) : splitStatus(type as SplitType, amount, 'SGD', result)}
      onTypeChange={setType} onValuesChange={(v) => setValues((s) => ({ ...s, [type]: v }))}
      onItemsChange={setItems} onAmountChange={setAmount} onFillWithSvc={(_, total) => setAmount(total)} onPendingChange={onPending}
    />
  )
}

const status = () => screen.getByRole('status')

test('equal: untick, select all, clear (Figma 04)', async () => {
  const user = userEvent.setup()
  render(<Harness start="equal" />)
  expect(status()).toHaveTextContent('4 people · S$84.00 covered')
  await user.click(screen.getByRole('checkbox', { name: /Kai/ }))
  expect(status()).toHaveTextContent('3 people · S$84.00 coveredS$28.00 each')
  expect(screen.getByText('not in this one')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Clear' }))
  expect(status()).toHaveTextContent('Nobody’s in this one yet')
  await user.click(screen.getByRole('button', { name: 'Select all' }))
  expect(status()).toHaveTextContent('4 people')
})

test('exact: short, then "Put the rest on Kai" (Figma 05)', async () => {
  const user = userEvent.setup()
  render(<Harness start="exact" />)
  await user.type(screen.getByLabelText('Amount for You'), '30')
  await user.type(screen.getByLabelText('Amount for Mei Ling'), '20')
  await user.type(screen.getByLabelText('Amount for Jun Wei'), '21.60')
  expect(status()).toHaveTextContent('S$71.60 of S$84.00 assignedS$12.40 left')
  await user.click(screen.getByLabelText('Amount for Kai'))
  await user.click(screen.getByRole('button', { name: 'Put the rest on Kai' }))
  expect(screen.getByLabelText('Amount for Kai')).toHaveValue('12.40')
  expect(status()).toHaveTextContent('4 people · S$84.00 covered')
  expect(screen.queryByRole('button', { name: /Put the rest/ })).not.toBeInTheDocument()
})

test('percent: previews and "skipped" (Figma 06)', async () => {
  const user = userEvent.setup()
  render(<Harness start="percentage" />)
  await user.type(screen.getByLabelText('Percent for You'), '40')
  await user.type(screen.getByLabelText('Percent for Mei Ling'), '30')
  await user.type(screen.getByLabelText('Percent for Jun Wei'), '30')
  expect(status()).toHaveTextContent('100% · S$84.00 covered')
  expect(screen.getByText('= S$33.60')).toBeInTheDocument()
  expect(screen.getByText('skipped')).toBeInTheDocument()
})

test('shares: stepper (Figma 07)', async () => {
  const user = userEvent.setup()
  render(<Harness start="custom" />)
  expect(status()).toHaveTextContent('4 shares · S$21.00 per share')
  await user.click(screen.getByRole('button', { name: 'More shares for You' }))
  expect(status()).toHaveTextContent('5 shares · S$16.80 per share')
  expect(screen.getByText('= S$33.60')).toBeInTheDocument()
  expect(screen.getAllByText('= S$16.80')).toHaveLength(3)
})

test('each tab keeps its own inputs', async () => {
  const user = userEvent.setup()
  render(<Harness start="exact" />)
  await user.type(screen.getByLabelText('Amount for You'), '30')
  await user.click(screen.getByRole('radio', { name: 'Percent' }))
  await user.click(screen.getByRole('radio', { name: 'Exact' }))
  expect(screen.getByLabelText('Amount for You')).toHaveValue('30')
})

test('exact: spread the leftover as tax & service, then a new total shows the gap again (spec §4)', async () => {
  const user = userEvent.setup()
  const { rerender } = render(<Harness start="exact" amount="105.51" />)
  await user.type(screen.getByLabelText('Amount for You'), '50')
  await user.type(screen.getByLabelText('Amount for Mei Ling'), '38')
  expect(screen.getByText('+19.9% · matches 10% service + 9% GST')).toBeInTheDocument()
  await user.click(screen.getByLabelText('Amount for Kai'))
  expect(screen.getByRole('button', { name: 'Put the rest on Kai' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Spread S$17.51 as tax & service' }))
  expect(screen.getByLabelText('Amount for You')).toHaveValue('59.95')
  expect(screen.getByLabelText('Amount for Mei Ling')).toHaveValue('45.56')
  expect(screen.getByLabelText('Amount for Kai')).toHaveValue('')
  expect(status()).toHaveTextContent('2 people · S$105.51 covered')
  expect(screen.queryByRole('button', { name: /Spread/ })).not.toBeInTheDocument()
  rerender(<Harness start="exact" amount="120.00" />)
  expect(status()).toHaveTextContent('S$105.51 of S$120.00 assignedS$14.49 left')
})

test('exact: a tax-sized gap leads with Spread; a big gap leads with Put the rest on', async () => {
  const user = userEvent.setup()
  render(<Harness start="exact" amount="105.51" />)
  expect(screen.getByText(/before tax is fine/)).toBeInTheDocument()
  await user.type(screen.getByLabelText('Amount for You'), '50')
  await user.click(screen.getByLabelText('Amount for Kai'))
  const names = () => screen.getAllByRole('button', { name: /^(Spread|Put the rest)/ }).map((b) => b.textContent)
  expect(names()[0]).toMatch(/^Put the rest on Kai/) // S$55.51 short of S$50: not tax
  await user.type(screen.getByLabelText('Amount for Mei Ling'), '38')
  await user.click(screen.getByLabelText('Amount for Kai'))
  expect(names()[0]).toBe('Spread S$17.51 as tax & service') // +19.9%: reads as a receipt
  expect(screen.getByRole('button', { name: 'Spread S$17.51 as tax & service' })).toHaveClass('bg-brand-tint')
})

test('exact: a row still asking "12,5?" blocks Spread and Put the rest on, and is named to the parent', async () => {
  const user = userEvent.setup()
  const onPending = vi.fn()
  render(<Harness start="exact" amount="52.50" onPending={onPending} />)
  await user.type(screen.getByLabelText('Amount for You'), '40')
  await user.type(screen.getByLabelText('Amount for Mei Ling'), '12,5')
  await user.click(screen.getByLabelText('Amount for Kai'))
  expect(screen.queryByRole('button', { name: /^(Spread|Put the rest)/ })).toBeNull() // would drop Mei Ling
  expect(onPending).toHaveBeenLastCalledWith('Mei Ling')
  await user.click(screen.getByRole('button', { name: 'S$12.50' }))
  expect(onPending).toHaveBeenLastCalledWith(null)
  expect(status()).toHaveTextContent('S$52.50 covered')
})

test('exact: over the total offers a discount spread', async () => {
  const user = userEvent.setup()
  render(<Harness start="exact" amount="90.00" />)
  await user.type(screen.getByLabelText('Amount for You'), '60')
  await user.type(screen.getByLabelText('Amount for Mei Ling'), '40')
  expect(screen.getByText('−10.0% · Discount')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Spread S$10.00 discount' }))
  expect(screen.getByLabelText('Amount for You')).toHaveValue('54.00')
  expect(screen.getByLabelText('Amount for Mei Ling')).toHaveValue('36.00')
})

test('items: tag, see the spread, and survive a trip to Exact (spec §5)', async () => {
  const user = userEvent.setup()
  render(<Harness start="items" amount="" />)
  expect(status()).toHaveTextContent('Add the first item')
  const add = async (name: string, price: string, who: string[]) => {
    await user.click(screen.getByRole('button', { name: '+ Add item' }))
    const n = screen.getAllByLabelText(/^Name of item/).length
    await user.type(screen.getByLabelText(`Name of item ${n}`), name)
    await user.type(screen.getByLabelText(`Price of ${name}`), price)
    const group = screen.getByRole('group', { name: `Who had ${name}` })
    for (const w of who) await user.click(within(group).getByRole('button', { name: w }))
  }
  await add('Chilli crab', '68', ['All'])
  await add('Fried rice', '18', [])
  expect(status()).toHaveTextContent('Tag someone on Fried rice')
  expect(screen.queryByText(/Big gap|Tax, service &/)).not.toBeInTheDocument() // no gap until the bill is complete
  expect(screen.getByRole('button', { name: 'Use S$86.00 as total' })).toBeInTheDocument() // untagged item still counted
  await user.click(within(screen.getByRole('group', { name: 'Who had Fried rice' })).getByRole('button', { name: 'You' }))
  expect(status()).toHaveTextContent('Enter the bill total')
  await user.click(screen.getByRole('button', { name: 'Use S$103.11 (+ 10% service + 9% GST)' }))
  expect(status()).toHaveTextContent('4 people · S$103.11 covered')
  expect(screen.getByText('+19.9%')).toBeInTheDocument()
  expect(screen.getByText('matches 10% service + 9% GST')).toBeInTheDocument()
  expect(screen.getByText('You S$41.97 · Mei Ling S$20.38 · Jun Wei S$20.38 · Kai S$20.38')).toBeInTheDocument()

  await user.click(screen.getByRole('radio', { name: 'Exact' }))
  expect(screen.getByLabelText('Amount for You')).toHaveValue('')
  await user.click(screen.getByRole('radio', { name: 'Items' }))
  expect(screen.getByLabelText('Price of Fried rice')).toHaveValue('18')
  await user.click(screen.getByRole('button', { name: 'Remove Fried rice' }))
  expect(screen.queryByLabelText('Price of Fried rice')).not.toBeInTheDocument()
})

test('items: a big gap warns', async () => {
  const user = userEvent.setup()
  render(<Harness start="items" amount="158.45" />)
  await user.click(screen.getByRole('button', { name: '+ Add item' }))
  await user.type(screen.getByLabelText('Price of Item 1'), '112')
  await user.click(screen.getByRole('button', { name: 'All' }))
  expect(screen.getByText('+41.5%')).toBeInTheDocument()
  expect(screen.getByText('Big gap — missed an item?')).toBeInTheDocument()
})

test('percent: the input over 100 is described by the status bar, the others are not', async () => {
  const user = userEvent.setup()
  render(<Harness start="percentage" />)
  const you = screen.getByLabelText('Percent for You')
  await user.type(you, '120')
  expect(you).toHaveAttribute('aria-invalid', 'true')
  expect(you).toHaveAccessibleDescription(status().textContent!)
  expect(screen.getByLabelText('Percent for Mei Ling')).not.toHaveAttribute('aria-describedby')
  await user.clear(you)
  expect(you).not.toHaveAttribute('aria-describedby')
})

test('exact: an unreadable field is described by the status bar, on top of its own message', async () => {
  const result = { ...resolveSplit('exact', '84.00', IDS, {}), issue: 'invalid' as const, invalidId: 1001 }
  render(
    <SplitEditor
      amount="84.00" currency="SGD" members={MEMBERS} meId={1001} type="exact" values={{}} items={[]}
      result={result} status={splitStatus('exact', '84.00', 'SGD', result)}
      onTypeChange={() => {}} onValuesChange={() => {}} onItemsChange={() => {}} onAmountChange={() => {}} onFillWithSvc={() => {}}
    />,
  )
  const you = screen.getByLabelText('Amount for You')
  expect(you).toHaveAccessibleDescription('One of these doesn’t look right')
  expect(screen.getByLabelText('Amount for Mei Ling')).not.toHaveAttribute('aria-describedby')
  fireEvent.change(you, { target: { value: '1000000001' } }) // one change: `values` is fixed here
  expect(you).toHaveAccessibleDescription('Max S$1,000,000,000.00 a bill One of these doesn’t look right')
})
