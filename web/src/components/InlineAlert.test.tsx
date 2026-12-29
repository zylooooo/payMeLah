import { render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { InlineAlert } from './InlineAlert'

afterEach(() => {
  delete (Element.prototype as Partial<Element>).scrollIntoView // jsdom has none of its own
})

test('scrolls to the middle once when it appears, even under StrictMode', () => {
  const scroll = vi.fn()
  Element.prototype.scrollIntoView = scroll
  const { rerender } = render(<StrictMode><InlineAlert>Could not save</InlineAlert></StrictMode>)
  rerender(<StrictMode><InlineAlert>Could not save</InlineAlert></StrictMode>)
  expect(scroll.mock.calls).toEqual([[{ block: 'center' }]])
  expect(scroll.mock.contexts[0]).toBe(screen.getByRole('alert'))
})

test('still shows where scrollIntoView is missing', () => {
  render(<InlineAlert>Could not save</InlineAlert>)
  expect(screen.getByRole('alert')).toHaveTextContent('Could not save')
})
