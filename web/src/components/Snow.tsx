import { useEffect, useRef } from 'react'
import { reducedMotion } from '../lib/motion'
import { brush, COL, createLedge, createWorld, dropLedge, footOf, moveLedge, step, type Ledge, type Snowman, type World } from '../lib/snow'

/** Everything card-like is painted with bg-section, so new screens catch snow without opting in. */
const CARDS = 'main .bg-section'
const MIN_WIDTH = 80
const RESCAN = 0.4 // s

// White barely shows on the light theme's #f1f1f4, so snow there is an icy blue.
const LIGHT = { flake: '#a9c6e6', pile: '#c6daef', body: '#e3eefa', edge: '#8fb0d3', dark: '#3d4a5c' }
const DARK = { flake: '#ffffff', pile: '#e9f1fa', body: '#f6faff', edge: '#a9bdd3', dark: '#2b3442' }
type Palette = typeof LIGHT

/** What snow must stay clear of: visible words and pictures, and other cards. */
function obstacles(cards: HTMLElement[]): DOMRect[] {
  const rects = cards.map((c) => c.getBoundingClientRect())
  const main = document.querySelector('main')
  if (!main) return rects
  const range = document.createRange()
  const words = document.createTreeWalker(main, NodeFilter.SHOW_TEXT)
  while (words.nextNode()) {
    if (!words.currentNode.nodeValue?.trim()) continue
    range.selectNodeContents(words.currentNode)
    rects.push(...Array.from(range.getClientRects()))
  }
  main.querySelectorAll('svg, img, button, input').forEach((el) => rects.push(el.getBoundingClientRect()))
  return rects
}

function scan(world: World, known: Map<HTMLElement, Ledge>) {
  const cards = Array.from(document.querySelectorAll<HTMLElement>(CARDS)).filter((el) => !el.parentElement?.closest('.bg-section') && el.offsetWidth >= MIN_WIDTH)
  for (const [el, ledge] of known) {
    if (cards.includes(el)) continue
    dropLedge(world, ledge)
    known.delete(el)
  }
  const rects = obstacles(cards)
  for (const el of cards) {
    const box = el.getBoundingClientRect()
    let ledge = known.get(el)
    if (!ledge || ledge.h.length !== Math.floor(box.width / COL)) {
      if (ledge) dropLedge(world, ledge)
      const radius = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, box.height / 2, box.width / 2)
      ledge = createLedge(box.left, box.top, box.width, radius)
      known.set(el, ledge)
      world.ledges.add(ledge)
    }
    ledge.room.fill(60)
    for (const r of rects) {
      if (r.top >= box.top || r.bottom < box.top - 60 || r.right < box.left || r.left > box.right) continue
      const room = Math.max(0, box.top - r.bottom - 2)
      const to = Math.min(ledge.room.length - 1, Math.ceil((r.right + 4 - box.left) / COL))
      for (let i = Math.max(0, Math.floor((r.left - 4 - box.left) / COL)); i <= to; i++) ledge.room[i] = Math.min(ledge.room[i], room)
    }
    ledge.h.forEach((h, i) => (ledge.h[i] = Math.min(h, ledge.room[i])))
  }
}

function drawSnowman(c: CanvasRenderingContext2D, m: Snowman, foot: { x: number; y: number }, p: Palette) {
  const s = (m.size / 38) * (1 - (1 - m.grow) ** 3)
  if (s <= 0) return
  c.save()
  c.translate(foot.x, foot.y)
  c.rotate(m.lean)
  c.scale(s, s)
  const dot = (x: number, y: number, r: number, fill: string, stroke = false) => {
    c.beginPath()
    c.arc(x, y, r, 0, Math.PI * 2)
    c.fillStyle = fill
    c.fill()
    if (stroke) c.stroke()
  }
  c.lineCap = 'round'
  c.lineWidth = 1.4
  c.strokeStyle = '#8a5a34' // twig arms
  c.beginPath()
  c.moveTo(-8, -14)
  c.lineTo(-16, -20)
  c.moveTo(8, -14)
  c.lineTo(16, -21)
  c.stroke()
  c.lineWidth = 1
  c.strokeStyle = p.edge
  dot(0, -9, 10, p.body, true)
  dot(0, -23, 7, p.body, true)
  c.strokeStyle = '#ff9a2e' // scarf, in the brand's doodle orange
  c.lineWidth = 2.6
  c.beginPath()
  c.moveTo(-5.5, -17.5)
  c.quadraticCurveTo(0, -15, 5.5, -17.5)
  c.moveTo(4, -17)
  c.lineTo(6, -11.5)
  c.stroke()
  dot(-2.4, -24.5, 0.9, p.dark)
  dot(2.4, -24.5, 0.9, p.dark)
  dot(0, -10, 0.9, p.dark)
  dot(0, -6, 0.9, p.dark)
  c.fillStyle = '#f0762b' // carrot
  c.beginPath()
  c.moveTo(0, -23.4)
  c.lineTo(5.5, -22)
  c.lineTo(0, -21)
  c.fill()
  c.fillStyle = p.dark // hat
  c.fillRect(-7, -30.5, 14, 2)
  c.fillRect(-4.5, -38, 9, 8)
  c.restore()
}

function draw(c: CanvasRenderingContext2D, world: World, p: Palette) {
  c.clearRect(0, 0, world.w, world.h)
  c.fillStyle = p.flake
  c.beginPath()
  for (const f of [...world.flakes, ...world.grains]) {
    c.moveTo(f.x + f.r, f.y)
    c.arc(f.x, f.y, f.r, 0, Math.PI * 2)
  }
  c.fill()
  for (const l of world.ledges) {
    if (l.top < -60 || l.top > world.h + 60) continue
    if (l.snowman) drawSnowman(c, l.snowman, footOf(l, l.snowman), p)
    c.fillStyle = p.pile
    c.beginPath()
    c.moveTo(l.left, l.top + l.base[0] + 2)
    l.h.forEach((h, i) => c.lineTo(l.left + (i + 0.5) * COL, l.top + l.base[i] - h + (h < 0.3 ? 2 : 0)))
    c.lineTo(l.left + l.h.length * COL, l.top + l.base[l.h.length - 1] + 2)
    // Back along the card's own edge; the card is painted over this part.
    for (let i = l.h.length - 1; i >= 0; i--) c.lineTo(l.left + (i + 0.5) * COL, l.top + l.base[i] + 2)
    c.fill()
  }
  for (const m of world.falling) drawSnowman(c, m, m, p)
}

/** Decorative snowfall behind the app (lib/features.ts SNOW_ENABLED). Nothing at all under reduced motion. */
export function Snow() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const c = reducedMotion() ? null : canvas?.getContext('2d')
    if (!canvas || !c) return
    const world = createWorld(window.innerWidth, window.innerHeight)
    const known = new Map<HTMLElement, Ledge>()
    let raf = 0
    let last = performance.now()
    let nextScan = 0

    // ponytail: phones scroll off the main thread, so piles can trail their card by a frame in a fast fling.
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const elapsed = (now - last) / 1000
      const dt = Math.min(0.033, elapsed)
      last = now
      if (dt <= 0) return
      const scale = Math.min(2, window.devicePixelRatio || 1)
      const w = (world.w = window.innerWidth)
      const h = (world.h = window.innerHeight)
      if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
        canvas.width = Math.round(w * scale)
        canvas.height = Math.round(h * scale)
      }
      for (const [el, ledge] of known) {
        if (!el.isConnected) {
          dropLedge(world, ledge)
          known.delete(el)
          nextScan = 0
          continue
        }
        const box = el.getBoundingClientRect()
        moveLedge(world, ledge, box.left, box.top, elapsed)
      }
      if (now >= nextScan) {
        scan(world, known)
        nextScan = now + RESCAN * 1000
      }
      step(world, dt)
      c.setTransform(scale, 0, 0, scale, 0, 0)
      draw(c, world, document.documentElement.dataset.theme === 'dark' ? DARK : LIGHT)
    }
    raf = requestAnimationFrame(frame)

    // Passive listeners on the window: the canvas itself never takes a tap or blocks a scroll.
    let finger: { x: number; y: number; t: number } | undefined
    const drag = (x: number, y: number, t: number) => {
      if (finger && t > finger.t) {
        const s = (t - finger.t) / 1000
        const steps = Math.min(12, Math.ceil(Math.hypot(x - finger.x, y - finger.y) / 12))
        for (let i = 1; i <= steps; i++) {
          brush(world, finger.x + ((x - finger.x) * i) / steps, finger.y + ((y - finger.y) * i) / steps, (x - finger.x) / s, (y - finger.y) / s)
        }
      }
      finger = { x, y, t }
    }
    const onTouch = (e: TouchEvent) => drag(e.touches[0].clientX, e.touches[0].clientY, e.timeStamp)
    const onMouse = (e: MouseEvent) => {
      if (e.buttons & 1) drag(e.clientX, e.clientY, e.timeStamp)
      else finger = undefined
    }
    const onEnd = () => {
      finger = undefined
    }
    const off = new AbortController()
    const opts = { passive: true, signal: off.signal }
    window.addEventListener('touchstart', onTouch, opts)
    window.addEventListener('touchmove', onTouch, opts)
    window.addEventListener('touchend', onEnd, opts)
    window.addEventListener('touchcancel', onEnd, opts)
    window.addEventListener('mousemove', onMouse, opts)
    return () => {
      cancelAnimationFrame(raf)
      off.abort()
    }
  }, [])
  return <canvas ref={ref} aria-hidden className="pointer-events-none fixed inset-0 -z-10 h-full w-full" />
}
