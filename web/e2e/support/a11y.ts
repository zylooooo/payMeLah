import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'

// Mock-only DOM for Telegram's native buttons; the real ones are drawn by Telegram.
const STAND_INS = ['[data-testid="main-button"]', '[data-testid="back-button"]', '[data-testid="secondary-button"]']
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

// AxeBuilder.exclude(string[]) means one selector path through iframes, so exclude one at a time.
const axe = (page: Page, exclude: string[]) => exclude.reduce((b, sel) => b.exclude(sel), new AxeBuilder({ page }))

/** Serious/critical axe violations as "rule: selector". */
export async function a11yViolations(page: Page): Promise<string[]> {
  // Text still fading in reads as low contrast, so let entrances finish (endless ones, like skeletons, never do).
  await page.evaluate(async () => {
    const entrances = document
      .getAnimations()
      .filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity)
    await Promise.allSettled(entrances.map((a) => a.finished))
  })
  // Base UI focus guards are aria-hidden tab sentinels that bounce focus back into a sheet; axe catches them when it scans mid-close.
  const all = await axe(page, [...STAND_INS, '[data-base-ui-focus-guard]']).withTags(TAGS).disableRules(['color-contrast']).analyze()
  // On Auto, hint/subtitle/destructive/link colours are the user's Telegram theme (§5.2), not ours to change.
  // A forced Appearance (data-appearance) paints them from our palette, so then they're checked too.
  // [data-avatar]: aria-hidden initials always beside the visible full name, so decorative under 1.4.3.
  const forced = await page.evaluate(() => ['light', 'dark'].includes(document.documentElement.dataset.appearance ?? ''))
  const telegramOwned = forced ? [] : ['.text-hint', '.text-subtitle', '.text-destructive', '.text-link']
  const contrast = await axe(page, [...STAND_INS, ...telegramOwned, '[data-avatar]'])
    .withRules(['color-contrast'])
    .analyze()
  return [...all.violations, ...contrast.violations]
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`))
}

/**
 * Focusable controls whose hit area is under 24×24 px (WCAG 2.2 AA 2.5.8). Controls inside a text block
 * (2.5.8's inline exception) are exempt. 44px (HIG / 2.5.5 AAA) stays a manual review item.
 */
export async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate((standIns) => {
    const out: string[] = []
    const sel = 'button, a[href], [role="button"], [role="switch"], [role="tab"], input:not([type="hidden"]), select, textarea'
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      if (el.closest(standIns.join(',')) || el.closest('[aria-hidden="true"]') || el.tabIndex < 0) continue
      if (el.parentElement?.closest('p')) continue
      const cs = getComputedStyle(el)
      if (cs.display === 'inline' || cs.visibility === 'hidden') continue
      const r = (el.closest('label') ?? el).getBoundingClientRect() // a switch's hit area is its whole label row
      if (r.width === 0 && r.height === 0) continue
      if (r.width < 24 || r.height < 24) {
        const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)
        out.push(`${el.tagName.toLowerCase()} "${name}" ${Math.round(r.width)}x${Math.round(r.height)}`)
      }
    }
    return out
  }, STAND_INS)
}
