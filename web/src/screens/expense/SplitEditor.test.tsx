import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import type { Schemas } from '../../lib/api'
import { SplitEditor } from './SplitEditor'
import { resolveSplit, type SplitType } from './splitMath'
import { splitStatus } from './splitStatus'

const MEMBERS: Schemas['MemberOut'][] = [
  { id: 1001, display_name: 'Ash Loo', username: 'ash', role: 'owner', balance: '0.00', is_me: true, actions: [] },
  { id: 1002, display_name: 'Mei Ling', username: 'mei', role: 'member', balance: '0.00', is_me: false, actions: [] },
  { id: 1003, display_name: 'Jun Wei', username: null, role: 'member', balance: '0.00', is_me: false, actions: [] },
  { id: 1004, display_name: 'Kai', username: null, role: 'member', balance: '0.00', is_me: false, actions: [] },
]
const IDS = MEMBERS.map((m) => m.id)
const all = (v: string) => Object.fromEntries(IDS.map((id) => [id, v]))

function Harness({ start }: { start: SplitType }) {
  const [type, setType] = useState(start)
  const [values, setValues] = useState<Record<SplitType, Record<number, string>>>({
    equal: all('on'), exact: {}, percentage: {}, custom: all('1'),
  })
  const result = resolveSplit(type, '84.00', IDS, values[type])
  return (
    <SplitEditor
      amount="84.00" currency="SGD" members={MEMBERS} meId={1001} type={type} values={values[type]}
      result={result} status={splitStatus(type, '84.00', 'SGD', result)}
      onTypeChange={setType} onValuesChange={(v) => setValues((s) => ({ ...s, [type]: v }))}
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
