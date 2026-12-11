import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CalculatorSheet } from './CalculatorSheet'

const NAMES: Record<string, string> = { '.': 'point', '+': 'plus' }
function setup(initial = '') {
  const onUse = vi.fn()
  render(<CalculatorSheet open onOpenChange={() => {}} currency="SGD" initial={initial} onUse={onUse} />)
  const tap = (keys: string) => [...keys].forEach((k) => fireEvent.click(screen.getByRole('button', { name: NAMES[k] ?? k })))
  return { onUse, tap }
}

describe('CalculatorSheet', () => {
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

  it('disables Use above the 1,000,000.00 limit', () => {
    const { tap } = setup('1000000')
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
    expect(screen.getByText('Finish the sum first (max 1,000,000.00)')).toBeInTheDocument()
    tap('1')
    expect(screen.queryByText(/Finish the sum first/)).toBeNull()
  })
})
