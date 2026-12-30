import { CATEGORY_ORDER } from './categories'
import { suggestCategory } from './suggestCategory'

test.each([
  ['Chicken rice & kopi', 'food_and_drink'],
  ['Hotpot', 'food_and_drink'],
  ['bubble tea', 'food_and_drink'],
  ['McDonald’s', 'food_and_drink'],
  ['NTUC eggs', 'groceries'],
  ['Grab to airport', 'transport'],
  ['Hotel, 2 nights', 'accommodation'],
  ['Movie tickets', 'entertainment'],
  ['Souvenirs', 'shopping'],
  ['eSIM', 'utilities'],
  ['Panadol', 'health'],
])('%s → %s', (text, category) => expect(suggestCategory(text)).toBe(category))

test('the thing bought wins over where or what it was for', () => {
  expect(suggestCategory('Taxi to dinner')).toBe('transport')
  expect(suggestCategory('Lunch at the airport')).toBe('food_and_drink')
  expect(suggestCategory('Airport lunch')).toBe('food_and_drink')
  expect(suggestCategory('Hotel breakfast')).toBe('food_and_drink')
  expect(suggestCategory('Train tickets')).toBe('transport')
  expect(suggestCategory('Stuff for the hotel')).toBe('accommodation') // nothing known before "for": use the rest
})

test('whole words only, and nothing when unsure', () => {
  for (const text of ['', '   ', 'taxidermy', 'business', 'Ah Hock', '123', 'constructor', '成都'])
    expect(suggestCategory(text), text).toBeNull()
})

test('never suggests Other', () => {
  expect(suggestCategory('other')).toBeNull()
  expect(CATEGORY_ORDER).toContain('other')
})
