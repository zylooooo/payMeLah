import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { Screen } from './Screen'

afterEach(cleanup)

const view = (title?: string) => (
  <Screen>
    {title && <h1>{title}</h1>}
    <input aria-label="Name" />
  </Screen>
)

test('focuses the heading, never a field', () => {
  render(view('Members'))
  expect(screen.getByRole('heading')).toHaveFocus()
})

test('a heading that arrives late takes focus from the waiting screen', () => {
  const { rerender } = render(view())
  expect(screen.getByRole('main')).toHaveFocus()
  rerender(view('Members'))
  expect(screen.getByRole('heading')).toHaveFocus()
})

test('a late heading leaves focus in a field', () => {
  const { rerender } = render(view())
  screen.getByLabelText('Name').focus()
  rerender(view('Members'))
  expect(screen.getByLabelText('Name')).toHaveFocus()
})

test.each(['button', 'dialog'])('a new screen leaves focus on a %s outside it', (kind) => {
  const outside = document.body.appendChild(document.createElement('div'))
  outside.innerHTML = kind === 'button' ? '<button>Stay</button>' : '<div role="dialog" tabindex="-1">Sheet</div>'
  const held = outside.firstElementChild as HTMLElement
  held.focus()
  render(view('Members'))
  expect(held).toHaveFocus()
  outside.remove()
})
