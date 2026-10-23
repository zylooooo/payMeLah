import { isSettled, leaveBlockedCopy, memberSubline, removeHint, shareUrl } from './memberCopy'

const mei = { id: 1002, display_name: 'Mei Ling' }

test('settled means zero to the cent', () => {
  expect(isSettled('0.00')).toBe(true)
  expect(isSettled('-0.00')).toBe(true)
  expect(isSettled('-18.20')).toBe(false)
})

test('member subline (screen 20)', () => {
  expect(memberSubline('meiling', '-30.00', 'SGD')).toBe('@meiling · owes S$30.00 in this group')
  expect(memberSubline('ash', '126.40', 'SGD')).toBe('@ash · gets back S$126.40 in this group')
  expect(memberSubline(null, '0.00', 'SGD')).toBe('settled up')
})

test('remove hint explains the settle-first rule', () => {
  expect(removeHint(mei, '-30.00', 'SGD')).toBe('Can’t yet: Mei still owes S$30.00. Settle first.')
  expect(removeHint(mei, '12.00', 'SGD')).toBe('Can’t yet: Mei is still owed S$12.00. Settle first.')
  expect(removeHint(mei, '0.00', 'SGD')).toBe('They can rejoin later with the invite link.')
})

test('leave blocked copy (screen 21), both directions', () => {
  expect(leaveBlockedCopy('-18.20', 'SGD', 'Flat 12-34')).toEqual({
    owe: true,
    body: 'You still owe S$18.20 in Flat 12-34. Clear it before leaving so nobody’s left hanging.',
    chip: 'You owe S$18.20',
    action: 'Settle up S$18.20',
  })
  expect(leaveBlockedCopy('5.00', 'SGD', 'Flat')).toMatchObject({
    owe: false,
    chip: 'You’re owed S$5.00',
    action: 'See balances',
  })
})

test('share link goes through Telegram’s share sheet', () => {
  const url = shareUrl('https://t.me/payMeLahzDevBot/app?startapp=j12')
  expect(url.startsWith('https://t.me/share/url?url=https%3A%2F%2Ft.me%2FpayMeLahzDevBot%2Fapp%3Fstartapp%3Dj12&text=')).toBe(true)
})
