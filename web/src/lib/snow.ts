/**
 * Snow physics, no DOM: components/Snow.tsx feeds in card positions and draws the result.
 * All positions are viewport px, y down; speeds are px/s. Each card ("Ledge") carries its snow as a row of
 * column heights, so a pile moves with its card and slumps like sand when it gets too steep.
 */
export const COL = 3 // px per snow column

// Tuning knobs.
const DENSITY = 1 / 5500 // ambient flakes per px² of screen
const MAX_FLAKES = 90
const MAX_GRAINS = 260 // loose snow in the air; keeps cheap phones smooth
const PILE_RATE = 4 // how much bigger a flake gets when it settles
const CATCH = 0.4 // chance a flake lands on a card instead of drifting behind it
const DRIFT = 13 // tallest pile, px
const GRAVITY = 900
const JOLT = 220 // change in card speed that disturbs its snow
const SAMPLE = 0.05 // s; scroll updates arrive unevenly, so card speed is measured over this window
const TIP = 0.5 // lean (rad) past which a snowman can't recover
const MAX_SNOWMEN = 2
const SNOWMAN_EVERY = 9 // s between new snowmen
const SNOWMAN_MIN = 20
const SNOWMAN_MAX = 38

export type Flake = { x: number; y: number; r: number; vy: number; sway: number }
export type Grain = { x: number; y: number; r: number; vx: number; vy: number }
export type Snowman = {
  x: number // from the ledge's left edge while standing, viewport px once falling
  y: number // only used once falling
  size: number // full height, px
  grow: number // 0..1
  lean: number
  spin: number
  vx: number
  vy: number
}
export type Ledge = {
  left: number
  top: number
  vx: number
  vy: number
  lastTop: number // one frame ago
  sample: { left: number; top: number; t: number } // since speed was last measured
  /** How far the card's rounded corner sits below its top, per column. */
  base: number[]
  h: number[]
  /** Free space above each column, so snow never sits behind text. */
  room: number[]
  loosened: number // 1 just after a jolt, decays to 0
  spill: [number, number] // snow waiting to fall off the left / right end
  snowman?: Snowman
}
export type World = { w: number; h: number; t: number; nextSnowman: number; flakes: Flake[]; grains: Grain[]; ledges: Set<Ledge>; falling: Snowman[] }

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo)

export const createWorld = (w: number, h: number): World => ({ w, h, t: 0, nextSnowman: SNOWMAN_EVERY, flakes: [], grains: [], ledges: new Set(), falling: [] })

export function createLedge(left: number, top: number, width: number, radius: number): Ledge {
  const n = Math.max(1, Math.floor(width / COL))
  const base = Array.from({ length: n }, (_, i) => {
    const dx = Math.min(i + 0.5, n - i - 0.5) * COL
    return dx >= radius ? 0 : radius - Math.sqrt(radius ** 2 - (radius - dx) ** 2)
  })
  return { left, top, vx: 0, vy: 0, lastTop: top, sample: { left, top, t: 0 }, base, h: base.map(() => 0), room: base.map(() => DRIFT), loosened: 0, spill: [0, 0] }
}

/** Gentle uneven drifts instead of a flat slab. */
const driftAt = (i: number, n: number) => DRIFT * (0.72 + 0.28 * Math.sin(i * 0.11 + n) * Math.cos(i * 0.043))

function addGrain(world: World, x: number, y: number, area: number, vx: number, vy: number) {
  if (world.grains.length >= MAX_GRAINS) return
  world.grains.push({ x, y, r: Math.sqrt(area / PILE_RATE), vx, vy, })
}

/** Lift a share of one column's snow into the air. */
function toss(world: World, l: Ledge, i: number, share: number, vx: number, vy: number) {
  const area = l.h[i] * share * COL
  if (area < 1.5) return
  const y = l.top + l.base[i] - l.h[i]
  l.h[i] *= 1 - share
  addGrain(world, l.left + (i + 0.5) * COL, y, area, vx + rand(-40, 40), vy + rand(-60, 10))
}

function land(l: Ledge, x: number, r: number) {
  const mid = Math.floor((x - l.left) / COL)
  const height = (r * r * PILE_RATE) / COL
  for (const [d, part] of [[-1, 0.25], [0, 0.5], [1, 0.25]]) {
    const i = clamp(mid + d, 0, l.h.length - 1)
    l.h[i] = Math.max(l.h[i], Math.min(l.h[i] + height * part, l.room[i], driftAt(i, l.h.length)))
  }
}

/** Slump: snow steeper than its angle of repose slides downhill, and off the ends of the card. */
export function relax(world: World, l: Ledge) {
  const { h, base, room } = l
  const last = h.length - 1
  const steepest = COL * (0.6 - 0.5 * l.loosened)
  const slide = (from: number, to: number) => {
    const over = h[from] - base[from] - (h[to] - base[to]) - steepest
    if (over <= 0) return
    const amount = Math.min(over / 2, h[from], Math.max(0, room[to] - h[to]))
    h[from] -= amount
    h[to] += amount
  }
  for (let i = 0; i < last; i++) slide(i, i + 1)
  for (let i = last; i > 0; i--) slide(i, i - 1)
  for (const side of [0, 1] as const) {
    const i = side ? last : 0
    const over = h[i] - steepest
    if (over > 0) {
      h[i] -= over
      l.spill[side] += over * COL
    }
    if (l.spill[side] > 8) {
      const dir = side ? 1 : -1
      addGrain(world, l.left + (side ? h.length * COL + 1 : -1), l.top + base[i], l.spill[side], l.vx + dir * rand(8, 30), Math.max(0, l.vy))
      l.spill[side] = 0
    }
  }
}

/** The card is at a new place this frame: snow has inertia, so a sudden change of speed shakes it off. */
export function moveLedge(world: World, l: Ledge, left: number, top: number, dt: number) {
  l.lastTop = l.top
  l.left = left
  l.top = top
  l.sample.t += dt
  if (l.sample.t < SAMPLE) return
  const was = { vx: l.vx, vy: l.vy }
  l.vx = (left - l.sample.left) / l.sample.t
  l.vy = (top - l.sample.top) / l.sample.t
  l.sample = { left, top, t: 0 }
  const dvx = l.vx - was.vx
  const dvy = l.vy - was.vy // > 0: the card drops away from (or brakes under) its snow
  const jolt = Math.hypot(dvx, dvy)
  if (jolt > JOLT) {
    l.loosened = Math.min(1, l.loosened + jolt / 2500)
    const share = clamp((Math.max(dvy, Math.abs(dvx)) - JOLT) / 1300, 0, 0.7)
    if (share > 0) {
      for (let i = 0; i < l.h.length; i++) {
        if (Math.random() < 0.5) toss(world, l, i, share * rand(0.5, 1.5), clamp(was.vx, -400, 400), clamp(was.vy, -420, 420))
      }
    }
    const m = l.snowman
    if (m) {
      m.spin += clamp(-dvx * 0.004 + (Math.random() < 0.5 ? -1 : 1) * Math.abs(dvy) * 0.003, -9, 9)
      if (dvy > 2600) knockOff(world, l, clamp(was.vx, -300, 300), clamp(was.vy, -420, 200))
    }
  }
}

function knockOff(world: World, l: Ledge, vx: number, vy: number) {
  const m = l.snowman
  if (!m) return
  l.snowman = undefined
  world.falling.push({ ...m, ...footOf(l, m), vx, vy, spin: m.spin + vx * 0.01 })
}

/** Where a standing snowman's feet are, in viewport px. */
export function footOf(l: Ledge, m: Snowman) {
  const i = clamp(Math.floor(m.x / COL), 0, l.h.length - 1)
  return { x: l.left + m.x, y: l.top + l.base[i] - l.h[i] * 0.5 }
}

/** The card is gone (closed, or the screen changed): everything on it falls. */
export function dropLedge(world: World, l: Ledge) {
  for (let i = 0; i < l.h.length; i++) toss(world, l, i, 1, 0, 0)
  knockOff(world, l, rand(-40, 40), 0)
  world.ledges.delete(l)
}

/** A finger or a held mouse moved from (x, y) at (vx, vy): it throws whatever snow it passes through. */
export function brush(world: World, x: number, y: number, vx: number, vy: number) {
  const REACH = 14
  for (const l of world.ledges) {
    const m = l.snowman
    if (m) {
      const foot = footOf(l, m)
      if (Math.abs(x - foot.x) < m.size * 0.5 && y < foot.y + 4 && y > foot.y - m.size - 6) {
        if (Math.hypot(vx, vy) > 500) knockOff(world, l, clamp(vx * 0.5, -400, 400), clamp(vy * 0.5 - 120, -420, 100))
        else m.spin += clamp(vx * 0.02, -4, 4)
      }
    }
    const from = Math.max(0, Math.floor((x - REACH - l.left) / COL))
    const to = Math.min(l.h.length - 1, Math.floor((x + REACH - l.left) / COL))
    for (let i = from; i <= to; i++) {
      const surface = l.top + l.base[i]
      if (y > surface - l.h[i] - REACH && y < surface + REACH) toss(world, l, i, 0.9, clamp(vx * 0.5, -500, 500), clamp(vy * 0.5 - 90, -500, 200))
    }
  }
}

/** The ledge a thing falling from y0 to y1 comes down on, if any. */
function hit(world: World, x: number, y0: number, y1: number): Ledge | undefined {
  for (const l of world.ledges) {
    const i = Math.floor((x - l.left) / COL)
    if (i < 0 || i >= l.h.length) continue
    const surface = l.top + l.base[i] - l.h[i]
    // Compare against where the surface was last frame, so a card scrolling up scoops snow too.
    if (y0 <= surface - l.top + l.lastTop && y1 >= surface) return l
  }
}

function growSnowman(world: World) {
  world.nextSnowman = world.t + SNOWMAN_EVERY
  const ledges = [...world.ledges]
  if (ledges.filter((l) => l.snowman).length >= MAX_SNOWMEN) return
  const spots: { l: Ledge; i: number; room: number }[] = []
  for (const l of ledges) {
    if (l.snowman || l.top < 60 || l.top > world.h) continue
    const half = Math.ceil(SNOWMAN_MIN / 2 / COL)
    for (let i = half + 4; i < l.h.length - half - 4; i++) {
      if (l.h[i] < 3) continue
      const room = Math.min(...l.room.slice(i - half, i + half + 1))
      if (room >= SNOWMAN_MIN) spots.push({ l, i, room })
    }
  }
  const spot = spots[Math.floor(Math.random() * spots.length)]
  if (!spot) return
  spot.l.snowman = { x: (spot.i + 0.5) * COL, y: 0, size: Math.min(spot.room, SNOWMAN_MAX), grow: 0, lean: 0, spin: 0, vx: 0, vy: 0 }
}

function stepSnowman(world: World, l: Ledge, m: Snowman, dt: number) {
  m.grow = Math.min(1, m.grow + dt / 2.5)
  // Up to TIP he rocks back like a weeble; past it his own weight pulls him over.
  m.spin += (Math.abs(m.lean) < TIP ? -70 * m.lean - 3 * m.spin : 28 * Math.sin(m.lean)) * dt
  m.lean += m.spin * dt
  if (Math.abs(m.lean) > 1.3) knockOff(world, l, l.vx + Math.sign(m.lean) * 70, Math.min(0, l.vy) - 60)
}

export function step(world: World, dt: number) {
  world.t += dt
  const { w, h } = world

  const wanted = Math.min(MAX_FLAKES, Math.round(w * h * DENSITY))
  while (world.flakes.length < wanted) world.flakes.push(newFlake(w, world.t < 1 ? rand(-h, 0) : rand(-40, 0)))
  world.flakes = world.flakes.filter((f) => {
    const y0 = f.y
    f.y += f.vy * dt
    f.x += Math.sin(world.t * 0.8 + f.sway) * 14 * dt
    const l = hit(world, f.x, y0, f.y)
    if (l && Math.random() < CATCH) {
      land(l, f.x, f.r)
      return false
    }
    return f.y < h + 5
  })

  world.grains = world.grains.filter((g) => {
    const y0 = g.y
    g.vy = Math.min(g.vy + GRAVITY * dt, 620)
    g.vx *= 1 - 1.5 * dt
    g.x += g.vx * dt
    g.y += g.vy * dt
    const l = g.vy > 0 ? hit(world, g.x, y0, g.y) : undefined
    if (l) land(l, g.x, g.r)
    return !l && g.y < h + 10
  })

  world.falling = world.falling.filter((m) => {
    const y0 = m.y
    m.vy = Math.min(m.vy + GRAVITY * dt, 900)
    m.x += m.vx * dt
    m.y += m.vy * dt
    m.lean += m.spin * dt
    const l = m.vy > 0 ? hit(world, m.x, y0, m.y) : undefined
    if (l) {
      l.loosened = Math.min(1, l.loosened + 0.3)
      for (let i = 0; i < 16; i++) addGrain(world, m.x + rand(-6, 6), m.y - rand(4, m.size * 0.6), rand(8, 26), rand(-150, 150), rand(-240, -60))
    }
    return !l && m.y < h + m.size * 2
  })

  for (const l of world.ledges) {
    l.loosened = Math.max(0, l.loosened - dt * 1.2)
    relax(world, l)
    if (l.snowman) stepSnowman(world, l, l.snowman, dt)
  }
  if (world.t > world.nextSnowman) growSnowman(world)
}

function newFlake(w: number, y: number): Flake {
  const r = rand(0.9, 2.6)
  return { x: rand(-10, w + 10), y, r, vy: 26 + r * 18, sway: rand(0, Math.PI * 2), }
}
