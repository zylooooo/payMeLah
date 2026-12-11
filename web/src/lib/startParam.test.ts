import { startParamToPath } from './startParam'

test.each([
  ['g12', '/groups/12'],
  ['g12_bal', '/groups/12/balances'],
  ['e5', '/expenses/5'],
  ['p7', '/payments/7'],
  ['j3', '/join/3'],
  ['n12', '/groups/12/expenses/new'],
  ['n', '/'],
  ['n12_x', '/'],
  [undefined, '/'],
  ['', '/'],
  ['debug', '/'],
  ['g12_bal_x', '/'],
  ['g-1', '/'],
  ['g12/../admin', '/'],
  ['join_group_3', '/'],
])('startParamToPath(%s) = %s', (p, path) => {
  expect(startParamToPath(p)).toBe(path)
})
