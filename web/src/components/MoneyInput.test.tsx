import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { MoneyInput } from './MoneyInput'

function setup(initial = '') {
  const onChange = vi.fn()
  function Host({ v }: { v: string }) {
    const [value, setValue] = useState(v)
    return (
      <>
        <MoneyInput aria-label="Amount" value={value} currency="SGD" onChange={(m) => { onChange(m); setValue(m) }} />
        <button onClick={() => setValue('')}>reset</button>
      </>
    )
  }
  render(<Host v={initial} />)
  return { onChange, input: screen.getByLabelText('Amount') as HTMLInputElement }
}

describe('MoneyInput', () => {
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

  it('adopts an external value change', () => {
    const { input } = setup()
    fireEvent.change(input, { target: { value: '12+3' } })
    fireEvent.click(screen.getByText('reset'))
    expect(input).toHaveValue('')
  })
})
