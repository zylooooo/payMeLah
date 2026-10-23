import { expect, type Page } from '@playwright/test'
import { TONE_RGB } from './fixtures'

// docs/design/miniapp-brief.md (the same values as web/src/styles/tokens.css)
export const TONES = {
  light: { owed: TONE_RGB.owed.light, owe: TONE_RGB.owe.light, 'brand-text': 'rgb(168, 90, 0)' },
  dark: { owed: TONE_RGB.owed.dark, owe: TONE_RGB.owe.dark, 'brand-text': 'rgb(255, 176, 89)' },
} as const
export type Tone = keyof (typeof TONES)['light']

/** Every `.text-<tone>` renders the brief's colour; each tone in `present` appears at least once. */
export async function expectToneColours(page: Page, theme: 'light' | 'dark', present: Tone[]) {
  for (const tone of Object.keys(TONES[theme]) as Tone[]) {
    const colours = await page
      .locator(`.text-${tone}`)
      .evaluateAll((els) => els.map((e) => getComputedStyle(e).color))
    if (present.includes(tone)) expect(colours.length, `.text-${tone} on screen`).toBeGreaterThan(0)
    expect(
      colours.filter((c) => c !== TONES[theme][tone]),
      `.text-${tone} colour in ${theme}`,
    ).toEqual([])
  }
}

/** Text nodes painted #FFB059 on an effectively white background (brief: never). */
export async function mangoOnWhite(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const bgOf = (start: Element | null): number[] => {
      for (let el = start; el; el = el.parentElement) {
        const bg = getComputedStyle(el).backgroundColor
        if (bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return (bg.match(/\d+/g) ?? []).slice(0, 3).map(Number)
      }
      return [255, 255, 255]
    }
    const hits: string[] = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement
      const text = n.textContent?.trim()
      if (el && text && getComputedStyle(el).color === 'rgb(255, 176, 89)' && bgOf(el).every((c) => c >= 240)) {
        hits.push(text)
      }
    }
    return hits
  })
}

/** Screenshot for the manual side-by-side against a Figma dark frame. */
export async function compareShot(page: Page, frame: string) {
  await page.screenshot({ path: `test-results/figma-compare/${frame}.png`, fullPage: true })
}
