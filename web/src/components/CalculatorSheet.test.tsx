import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CalculatorSheet } from './CalculatorSheet'

const NAMES: Record<string, string> = { '.': 'point', '+': 'plus', '÷': 'divide', '×': 'times' }
function setup(initial = '', currency = 'SGD') {
  const onUse = vi.fn()
  const onUseSvc = vi.fn()
  render(
    <CalculatorSheet open onOpenChange={() => {}} currency={currency} initial={initial} onUse={onUse} rates={{ svc: '10', tax: '9' }} onUseSvc={onUseSvc} />,
  )
  const tap = (keys: string) => [...keys].forEach((k) => fireEvent.click(screen.getByRole('button', { name: NAMES[k] ?? k })))
  return { onUse, onUseSvc, tap }
}

describe('CalculatorSheet', () => {
  it('yen: Use hands over the nearest whole yen, = keeps the exact sum going', () => {
    const { onUse, tap } = setup('', 'JPY')
    tap('1000÷3')
    expect(screen.getByRole('button', { name: 'Use ¥333' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'equals' }))
    tap('×3')
    fireEvent.click(screen.getByRole('button', { name: 'Use ¥1,000' }))
    expect(onUse).toHaveBeenCalledWith('1000.00')
  })

  it('builds an expression, shows the live result and uses it', () => {
    const { onUse, tap } = setup()
    tap('45.8+12')
    expect(screen.getByTestId('calc-expression')).toHaveTextContent('45.8+12')
    fireEvent.click(screen.getByRole('button', { name: 'Use S$57.80' }))
    expect(onUse).toHaveBeenCalledWith('57.80')
  })

  it('disables Use while incomplete, backspace removes one char, AC clears', () => {
    const { tap } = setup()
    tap('5+')
    expect(screen.getByRole('button', { name: 'Use' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'backspace' }))
    expect(screen.getByTestId('calc-expression')).toHaveTextContent('5')
    expect(screen.getByRole('button', { name: 'Use S$5.00' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'AC, clear' }))
    expect(screen.getByTestId('calc-expression')).toBeEmptyDOMElement()
  })

  it('shows operator glyphs and rejects a zero result', () => {
    const { tap } = setup('0')
    expect(screen.getByRole('button', { name: 'Use' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'times' }))
    tap('3')
    expect(screen.getByTestId('calc-expression')).toHaveTextContent('0×3')
  })

  it('a first digit replaces the seeded amount, an operator continues from it', () => {
    const a = setup('88')
    a.tap('12')
    expect(screen.getByTestId('calc-expression')).toHaveTextContent(/^12$/)
  })

  it('continues from the seeded amount on an operator', () => {
    const { tap } = setup('88')
    tap('+2')
    expect(screen.getByTestId('calc-expression')).toHaveTextContent('88+2')
  })

  it('disables Use above the 1,000,000,000.00 limit', () => {
    const { tap } = setup('1000000000')
    tap('+1')
    expect(screen.getByRole('button', { name: 'Use' })).toBeDisabled()
  })

  it('= settles the sum: shows it above the result, a digit then starts fresh, an operator continues', () => {
    const { tap } = setup()
    tap('45.8+12')
    fireEvent.click(screen.getByRole('button', { name: 'equals' }))
    expect(screen.getByTestId('calc-expression')).toHaveTextContent('45.8+12 =')
    expect(screen.getByRole('button', { name: 'Use S$57.80' })).toBeEnabled()
    tap('+2')
    expect(screen.getByTestId('calc-expression')).toHaveTextContent(/^57\.80\+2$/)
    fireEvent.click(screen.getByRole('button', { name: 'equals' }))
    tap('9')
    expect(screen.getByTestId('calc-expression')).toHaveTextContent(/^9$/)
  })

  it('= on an unfinished sum leaves it as is', () => {
    const { tap } = setup()
    tap('5+')
    fireEvent.click(screen.getByRole('button', { name: 'equals' }))
    expect(screen.getByTestId('calc-expression')).toHaveTextContent(/^5\+$/)
  })

  it('the bracket key opens, then closes once there is an operand', () => {
    const { onUse, tap } = setup()
    const br = () => fireEvent.click(screen.getByRole('button', { name: 'brackets' }))
    br()
    tap('2+3')
    br()
    fireEvent.click(screen.getByRole('button', { name: 'times' }))
    tap('2')
    expect(screen.getByTestId('calc-expression')).toHaveTextContent('(2+3)×2')
    fireEvent.click(screen.getByRole('button', { name: 'Use S$10.00' }))
    expect(onUse).toHaveBeenCalledWith('10.00')
  })

  it('the bracket key after a number multiplies, and = on an unfinished sum says why', () => {
    const { tap } = setup()
    const br = () => fireEvent.click(screen.getByRole('button', { name: 'brackets' }))
    tap('5')
    br()
    tap('3')
    br()
    expect(screen.getByTestId('calc-expression')).toHaveTextContent('5×(3)')
    expect(screen.getByRole('button', { name: 'Use S$15.00' })).toBeEnabled()
    tap('+')
    fireEvent.click(screen.getByRole('button', { name: 'equals' }))
    expect(screen.getByText('Finish the sum first (max 1,000,000,000.00)')).toBeInTheDocument()
    tap('1')
    expect(screen.queryByText(/Finish the sum first/)).toBeNull()
  })
  it('backspace after = brings the sum back instead of editing the result', () => {
    const { tap } = setup()
    tap('12+3')
    fireEvent.click(screen.getByRole('button', { name: 'equals' }))
    fireEvent.click(screen.getByRole('button', { name: 'backspace' }))
    expect(screen.getByTestId('calc-expression')).toHaveTextContent('12+3')
    fireEvent.click(screen.getByRole('button', { name: 'backspace' }))
    expect(screen.getByTestId('calc-expression')).toHaveTextContent('12+')
  })

  it('takes a hardware keyboard: digits, operators, Enter, Backspace, Delete', () => {
    const { onUse } = setup()
    for (const key of ['4', '5', 'x', '2', '-', '1', '0']) fireEvent.keyDown(window, { key })
    expect(screen.getByTestId('calc-expression')).toHaveTextContent('45×2−10')
    fireEvent.keyDown(window, { key: 'Backspace' })
    fireEvent.keyDown(window, { key: 'Enter' })
    expect(screen.getByTestId('calc-expression')).toHaveTextContent('45×2−1 =')
    fireEvent.keyDown(window, { key: 'Shift' }) // ignored
    fireEvent.keyDown(window, { key: 'c', ctrlKey: true }) // ignored
    fireEvent.click(screen.getByRole('button', { name: 'Use S$89.00' }))
    expect(onUse).toHaveBeenCalledWith('89.00')
    fireEvent.keyDown(window, { key: 'Delete' })
    expect(screen.getByTestId('calc-expression')).toBeEmptyDOMElement()
  })

  it('Enter after clicking a key works out the sum instead of pressing that key again', () => {
    const { tap } = setup()
    tap('5+3')
    const three = screen.getByRole('button', { name: '3' })
    three.focus() // a mouse click focuses the key, but not :focus-visible
    vi.spyOn(three, 'matches').mockReturnValue(false)
    fireEvent.keyDown(three, { key: 'Enter' })
    expect(screen.getByTestId('calc-expression')).toHaveTextContent('5+3 =')
  })

  it('Enter on a Tab-focused button is left to that button', () => {
    const { tap } = setup()
    tap('7+')
    const use = screen.getByRole('button', { name: 'Use' })
    vi.spyOn(use, 'matches').mockReturnValue(true) // jsdom has no :focus-visible
    fireEvent.keyDown(use, { key: 'Enter' })
    expect(screen.getByTestId('calc-expression')).toHaveTextContent('7+')
  })

  it('a typed ( after a number multiplies, like the bracket key', () => {
    setup()
    for (const key of ['5', '(', '2', ')']) fireEvent.keyDown(window, { key })
    expect(screen.getByTestId('calc-expression')).toHaveTextContent('5×(2)')
    expect(screen.getByRole('button', { name: 'Use S$10.00' })).toBeEnabled()
  })

  const svcButton = () => screen.getByRole('button', { name: 'Add service charge & GST' })
  const subtotal = () => screen.getByLabelText('Subtotal before service & tax')

  it('carries the sum into service charge & GST', () => {
    const { onUseSvc, tap } = setup()
    tap('80+8')
    fireEvent.click(svcButton())
    expect(subtotal()).toHaveValue('88.00')
    expect(screen.getByText('Service charge & GST')).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Use S$105.51' }))
    expect(onUseSvc).toHaveBeenCalledWith('88.00', '105.51', { svc: '10', tax: '9' })
  })

  it('a plain amount arrives as typed, and no sum arrives empty', () => {
    setup('88')
    fireEvent.click(svcButton())
    expect(subtotal()).toHaveValue('88')
  })

  it('works from an empty sum', () => {
    setup()
    fireEvent.click(svcButton())
    expect(subtotal()).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Enter the subtotal' })).toBeDisabled()
  })

  it('an unfinished sum is not passed on', () => {
    const { tap } = setup()
    tap('12+')
    expect(svcButton()).toBeDisabled()
    tap('1')
    expect(svcButton()).toBeEnabled()
  })
})
