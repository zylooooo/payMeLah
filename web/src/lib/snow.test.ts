import { brush, createLedge, createWorld, dropLedge, moveLedge, relax, step, type World } from './snow'

const DT = 1 / 60
const run = (world: World, seconds: number) => {
  for (let i = 0; i < seconds * 60; i++) step(world, DT)
}
const total = (h: number[]) => h.reduce((a, b) => a + b, 0)

function scene(snow = 0) {
  const world = createWorld(390, 800)
  const ledge = createLedge(16, 300, 358, 16)
  ledge.h = ledge.h.map((_, i) => (ledge.base[i] ? 0 : snow))
  world.ledges.add(ledge)
  return { world, ledge }
}

function withSnowman() {
  const s = scene(6)
  s.ledge.snowman = { x: 180, y: 0, size: 30, grow: 1, lean: 0, spin: 0, vx: 0, vy: 0 }
  return s
}

test('falling snow piles up on a card, but never into the space its text needs', () => {
  const { world, ledge } = scene()
  ledge.room = ledge.room.map((_, i) => (i < 60 ? 2 : 40))
  run(world, 90)
  expect(total(ledge.h.slice(60))).toBeGreaterThan(60)
  expect(Math.max(...ledge.h.slice(0, 60))).toBeLessThanOrEqual(2)
})

test('a steep heap slumps outwards without losing snow', () => {
  const { world, ledge } = scene()
  ledge.room = ledge.room.map(() => 100)
  ledge.h[60] = 60
  for (let i = 0; i < 300; i++) relax(world, ledge)
  expect(ledge.h[60]).toBeLessThan(20)
  expect(total(ledge.h)).toBeCloseTo(60)
})

test('steady scrolling keeps the snow, an abrupt stop throws it off', () => {
  const { world, ledge } = scene(8)
  ledge.vy = -900
  const before = total(ledge.h)
  // 60Hz scroll updates on a 120Hz screen: moves every other frame
  for (let i = 0; i < 24; i++) moveLedge(world, ledge, 16, ledge.top - (i % 2 ? 900 * DT : 0), DT / 2)
  expect(total(ledge.h)).toBeCloseTo(before)
  for (let i = 0; i < 6; i++) moveLedge(world, ledge, 16, ledge.top, DT)
  expect(total(ledge.h)).toBeLessThan(before)
  expect(world.grains.some((g) => g.vy < -300)).toBe(true) // carries on upwards
})

test('a jolted pile slides off the ends of the card', () => {
  const { world, ledge } = scene(8)
  ledge.loosened = 1
  for (let i = 0; i < 60; i++) relax(world, ledge)
  expect(world.grains.some((g) => g.x < 16)).toBe(true)
  expect(world.grains.some((g) => g.x > 16 + 354)).toBe(true)
})

test('brushing throws only the snow under the finger', () => {
  const { world, ledge } = scene(8)
  brush(world, 195, 298, 600, 0)
  expect(ledge.h[60]).toBeLessThan(1)
  expect(ledge.h[20]).toBe(8)
  expect(world.grains.length).toBeGreaterThan(0)
})

test('a snowman grows on a deep drift with headroom', () => {
  const { world, ledge } = scene(8)
  run(world, 12)
  expect(ledge.snowman).toBeUndefined() // default headroom is too low
  ledge.room = ledge.room.map(() => 40)
  run(world, 12)
  expect(ledge.snowman).toBeDefined()
})

test('a snowman rocks back from a nudge, topples from a shove and falls off the screen', () => {
  const { world, ledge } = withSnowman()
  ledge.snowman!.spin = 2
  run(world, 3)
  expect(Math.abs(ledge.snowman!.lean)).toBeLessThan(0.05)
  ledge.snowman!.spin = 8
  run(world, 1)
  expect(ledge.snowman).toBeUndefined()
  dropLedge(world, ledge)
  run(world, 3)
  expect(world.falling).toHaveLength(0)
})

test('when a card disappears its snow and snowman fall', () => {
  const { world, ledge } = withSnowman()
  dropLedge(world, ledge)
  expect(world.ledges.size).toBe(0)
  expect(world.falling).toHaveLength(1)
  expect(world.grains.length).toBeGreaterThan(50)
})
