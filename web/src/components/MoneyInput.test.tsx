import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { MoneyInput } from './MoneyInput'

function setup(initial = '', currency = 'SGD') {
  const onChange = vi.fn()
  function Host({ v }: { v: string }) {
    const [value, setValue] = useState(v)
    return (
      <>
        <MoneyInput aria-label="Amount" value={value} currency={currency} onChange={(m) => { onChange(m); setValue(m) }} />
        <button onClick={() => setValue('')}>reset</button>
      </>
    )
  }
  render(<Host v={initial} />)
  return { onChange, input: screen.getByLabelText('Amount') as HTMLInputElement }
}

describe('MoneyInput', () => {
  it('yen with sen: holds it back and offers the whole amounts either side', () => {
    const { onChange, input } = setup('', 'JPY')
    fireEvent.change(input, { target: { value: '333.4' } })
    expect(onChange).toHaveBeenLastCalledWith('')
    fireEvent.blur(input)
    expect(screen.getByText(/No decimals in JPY/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '¥334' }))
    expect(onChange).toHaveBeenLastCalledWith('334.00')
    fireEvent.change(input, { target: { value: '1000/3' } })
    expect(onChange).toHaveBeenLastCalledWith('')
    fireEvent.change(input, { target: { value: '1200' } })
    expect(onChange).toHaveBeenLastCalledWith('1200')
    fireEvent.change(input, { target: { value: '12,5' } })
    fireEvent.blur(input)
    expect(screen.queryByRole('button', { name: '¥13' })).toBeNull() // 12.50 isn't a yen amount
    fireEvent.click(screen.getByRole('button', { name: '¥125' }))
    expect(onChange).toHaveBeenLastCalledWith('125.00')
  })

  it('asks about an ambiguous comma instead of guessing', () => {
    const { onChange, input } = setup()
    fireEvent.change(input, { target: { value: '12,' } })
    expect(input).toHaveValue('12,')
    fireEvent.change(input, { target: { value: '12,5' } })
    expect(onChange).toHaveBeenLastCalledWith('')
    expect(screen.queryByText(/Did you mean/)).toBeNull() // not while typing
    fireEvent.blur(input)
    expect(screen.getByText(/Did you mean/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'S$125.00' }))
    expect(onChange).toHaveBeenLastCalledWith('125.00')
    expect(input).toHaveValue('125.00')
    expect(screen.queryByText(/Did you mean/)).toBeNull()
  })

  it('waits for a typing pause before asking, so "1,2" on the way to "1,234" stays quiet', () => {
    vi.useFakeTimers()
    try {
      const { input } = setup()
      fireEvent.change(input, { target: { value: '1,2' } })
      act(() => vi.advanceTimersByTime(500))
      fireEvent.change(input, { target: { value: '1,23' } })
      act(() => vi.advanceTimersByTime(500))
      fireEvent.change(input, { target: { value: '1,234' } })
      act(() => vi.advanceTimersByTime(1000))
      expect(screen.queryByText(/Did you mean/)).toBeNull()
      fireEvent.change(input, { target: { value: '12,5' } })
      act(() => vi.advanceTimersByTime(1000))
      expect(screen.getByText(/Did you mean/)).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('treats other commas and stray letters as not an amount yet, like the bot', () => {
    const { onChange, input } = setup()
    for (const t of ['12,', '1,234,5', '1,2345', '1e3', '12 sgd']) {
      fireEvent.change(input, { target: { value: t } })
      expect(onChange).toHaveBeenLastCalledWith('')
      expect(input).toHaveValue(t)
    }
  })

  it('takes the decimal reading too', () => {
    const { onChange, input } = setup()
    fireEvent.change(input, { target: { value: '12,5+3' } })
    fireEvent.blur(input)
    fireEvent.click(screen.getByRole('button', { name: 'S$15.50' }))
    expect(onChange).toHaveBeenLastCalledWith('15.50')
  })

  it('reads thousands commas without asking and tidies on blur', () => {
    const { onChange, input } = setup()
    fireEvent.change(input, { target: { value: '1,234' } })
    expect(onChange).toHaveBeenLastCalledWith('1234')
    expect(screen.queryByText(/Did you mean/)).toBeNull()
    fireEvent.blur(input)
    expect(input).toHaveValue('1234')
  })

  it('evaluates a typed sum, previews it and tidies on blur', () => {
    const { onChange, input } = setup()
    fireEvent.change(input, { target: { value: '12+3' } })
    expect(onChange).toHaveBeenLastCalledWith('15.00')
    expect(input).toHaveValue('12+3')
    expect(screen.getByText('= S$15.00')).toBeInTheDocument()
    expect(input.getAttribute('aria-describedby')).toBe(screen.getByText('= S$15.00').id)
    fireEvent.blur(input)
    expect(input).toHaveValue('15.00')
    expect(screen.queryByText(/^=/)).toBeNull()
  })

  it('commits on Enter', () => {
    const { input } = setup()
    fireEvent.change(input, { target: { value: '2*5' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(input).toHaveValue('10.00')
  })

  it('emits empty and shows no preview for an incomplete expression', () => {
    const { onChange, input } = setup()
    fireEvent.change(input, { target: { value: '12+' } })
    expect(onChange).toHaveBeenLastCalledWith('')
    expect(input).toHaveValue('12+')
    expect(screen.queryByText(/^=/)).toBeNull()
  })

  it('treats plain numbers like before', () => {
    const { onChange, input } = setup()
    fireEvent.change(input, { target: { value: '12.5' } })
    expect(onChange).toHaveBeenLastCalledWith('12.5')
    expect(screen.queryByText(/^=/)).toBeNull()
    fireEvent.change(input, { target: { value: '12.567' } })
    expect(onChange).toHaveBeenLastCalledWith('12.56')
    expect(input).toHaveValue('12.56')
  })

  it('only describes the field while a preview exists', () => {
    const { input } = setup()
    fireEvent.change(input, { target: { value: '12.5' } })
    expect(input).not.toHaveAttribute('aria-describedby')
    fireEvent.change(input, { target: { value: '12+' } })
    expect(input).not.toHaveAttribute('aria-describedby')
  })

  it('maps invalid to aria-invalid', () => {
    render(<MoneyInput aria-label="Amount" value="" currency="SGD" onChange={() => {}} invalid />)
    expect(screen.getByLabelText('Amount')).toHaveAttribute('aria-invalid', 'true')
  })

  it('caps the auto width so a long sum cannot outgrow its row', () => {
    render(<MoneyInput aria-label="Amount" value="" currency="SGD" onChange={() => {}} autoWidth />)
    const input = screen.getByLabelText('Amount')
    fireEvent.change(input, { target: { value: '45.80+12.30+8.90+22+45.80+12.30+8.90+22' } })
    expect(input.style.maxWidth).toBe('100%')
  })

  it('takes the limit typed with spaces, with no message', () => {
    const { onChange, input } = setup()
    fireEvent.change(input, { target: { value: '1 000 000 000' } })
    expect(onChange).toHaveBeenLastCalledWith('1000000000')
    expect(screen.queryByText(/^Max /)).toBeNull()
  })

  it.each(['1000000001', '999999999+2', '10000000000', '1,000,000,000.01', '10 000 000 000', '1 000 000 001'])(
    '%s says it is over the limit at once and keeps it as typed',
    (typed) => {
      const { onChange, input } = setup()
      fireEvent.change(input, { target: { value: typed } })
      expect(input).toHaveValue(typed)
      expect(onChange).toHaveBeenLastCalledWith('')
      const message = screen.getByText('Max S$1,000,000,000.00 a bill') // no typing pause
      expect(input).toHaveAttribute('aria-invalid', 'true')
      expect(input.getAttribute('aria-describedby')).toBe(message.parentElement!.id)
      fireEvent.blur(input)
      expect(input).toHaveValue(typed)
      expect(screen.queryByText(/^=|Did you mean|No decimals/)).toBeNull()
    },
  )

  it('the over-limit message wins over "Did you mean" and "No decimals in"', () => {
    const { input } = setup('', 'JPY')
    for (const t of ['1000000000.5', '12,5+999999999']) {
      fireEvent.change(input, { target: { value: t } })
      fireEvent.blur(input)
      expect(screen.getByText('Max ¥1,000,000,000 a bill')).toBeInTheDocument()
      expect(screen.queryByText(/Did you mean|No decimals/)).toBeNull()
    }
  })

  it('accepts the limit itself with no message', () => {
    const { onChange, input } = setup()
    fireEvent.change(input, { target: { value: '1000000000.00' } })
    expect(onChange).toHaveBeenLastCalledWith('1000000000.00')
    expect(screen.queryByText(/^Max /)).toBeNull()
    expect(input).not.toHaveAttribute('aria-invalid')
  })

  it('adopts an external value change', () => {
    const { input } = setup()
    fireEvent.change(input, { target: { value: '12+3' } })
    fireEvent.click(screen.getByText('reset'))
    expect(input).toHaveValue('')
  })
})
