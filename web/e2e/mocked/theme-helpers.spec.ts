import { expect, test } from '../support/test'
import { expectToneColours, mangoOnWhite } from '../support/theme'

test('mangoOnWhite finds #FFB059 text on white, ignores it on dark', async ({ page }) => {
  test.info().annotations.push({ type: 'skip-axe' })
  await page.setContent(`
    <div style="background:#fff"><span style="color:#FFB059">bad</span></div>
    <div style="background:#212121"><span style="color:#FFB059">fine</span></div>`)
  expect(await mangoOnWhite(page)).toEqual(['bad'])
})

test('expectToneColours fails on a wrong colour and passes on the right one', async ({ page }) => {
  test.info().annotations.push({ type: 'skip-axe' })
  await page.setContent(`<style>.text-owed{color:#62D6A2}.text-owe{color:#123456}</style>
    <span class="text-owed">+1</span><span class="text-owe">-1</span>`)
  await expect(expectToneColours(page, 'dark', ['owed'])).rejects.toThrow(/text-owe colour/)
  await page.setContent(`<style>.text-owed{color:#62D6A2}</style><span class="text-owed">+1</span>`)
  await expectToneColours(page, 'dark', ['owed'])
})
