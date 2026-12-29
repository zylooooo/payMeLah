import { render } from '@testing-library/react'
import { Avatar } from './Avatar'

test('group tile keeps a whole emoji code point, not half a surrogate pair', () => {
  const { container } = render(<Avatar name="🏝 Bali Trip" id={1} />)
  expect(container.textContent).toBe('🏝')
})

test('user avatar takes the first code point of each of the first two words', () => {
  const { container } = render(<Avatar name="🏝 bali" id={1} round />)
  expect(container.textContent).toBe('🏝B')
})

test('group tile honours size', () => {
  expect(render(<Avatar name="Bali" id={1} />).container.firstElementChild).toHaveClass('size-12')
  expect(render(<Avatar name="Bali" id={1} size="lg" />).container.firstElementChild).toHaveClass('size-13')
  expect(render(<Avatar name="Bali" id={1} size="xl" />).container.firstElementChild).toHaveClass('size-18')
})

test('plain names still give uppercase initials', () => {
  expect(render(<Avatar name="ash lim" id={1} round />).container.textContent).toBe('AL')
  expect(render(<Avatar name="   " id={1} round />).container.textContent).toBe('?')
})

test('eight neighbouring ids get eight different user fills, none the old light orange', () => {
  const fills = Array.from({ length: 8 }, (_, id) => {
    const { container } = render(<Avatar name="Ash" id={id} round />)
    return (container.firstElementChild as HTMLElement).style.backgroundColor
  })
  expect(new Set(fills).size).toBe(8)
  expect(fills).not.toContain('rgb(254, 187, 91)')
})
