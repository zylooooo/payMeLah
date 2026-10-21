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

test('plain names still give uppercase initials', () => {
  expect(render(<Avatar name="ash lim" id={1} round />).container.textContent).toBe('AL')
  expect(render(<Avatar name="   " id={1} round />).container.textContent).toBe('?')
})
