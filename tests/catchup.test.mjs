import assert from 'node:assert/strict'
import test from 'node:test'
import { CatchUp } from '../dist/shared/catchup.js'

// Plays a movie on an imagined device and counts what it does to the picture.
function watch({ steady, jumpTakes, freeze = 0, gap, seconds = 60 }) {
  const catchUp = new CatchUp(steady)
  let jumps = 0,
    changes = 0,
    factor = 1
  for (let now = 0; now < seconds * 1000; now += 750) {
    const r = catchUp.look(gap, now)
    if (r.factor !== factor) {
      changes++
      gap += freeze
    }
    factor = r.factor
    if (r.jump) {
      jumps++
      const aimed = catchUp.jumped(now)
      gap = jumpTakes - aimed
      factor = 1
    } else gap -= (factor - 1) * 0.75
  }
  return { jumps, changes, gap }
}
test('a small error changes nothing, and one hiccup is no reason to jump', () => {
  assert.deepEqual(watch({ gap: 0.1 }), { jumps: 0, changes: 0, gap: 0.1 })
  const catchUp = new CatchUp()
  for (const gap of [2, 0, 2, 0, 2, 0])
    assert.deepEqual(catchUp.look(gap, 0), { jump: false, factor: 1 })
})
test('a gap closes with one long change of the speed', () => {
  for (const gap of [0.3, -0.3, 0.8, 1.1]) {
    const r = watch({ gap })
    assert.deepEqual([r.jumps, r.changes], [0, 2], 'from ' + gap)
    assert.ok(Math.abs(r.gap) < 0.05)
  }
})
test('a slow phone learns what a jump costs instead of jumping for ever', () => {
  for (const jumpTakes of [0.9, 2, 4]) {
    const r = watch({ gap: 3, jumpTakes, seconds: 120 })
    assert.ok(r.jumps <= 2, jumpTakes + ' s: ' + r.jumps)
    assert.ok(Math.abs(r.gap) < 0.2, jumpTakes + ' s: ' + r.gap)
  }
})
test('Safari keeps its speed, because every change stops the picture there', () => {
  const small = watch({ steady: true, freeze: 0.25, gap: 0.5 })
  assert.deepEqual(small, { jumps: 0, changes: 0, gap: 0.5 })
  const large = watch({ steady: true, freeze: 0.25, jumpTakes: 0.6, gap: 1 })
  assert.deepEqual([large.jumps, large.changes], [1, 0])
  assert.ok(large.gap < 0.5)
})
test('a device that never gets close rests longer and longer', () => {
  const catchUp = new CatchUp()
  let jumps = 0
  for (let now = 0; now < 600000; now += 750)
    if (catchUp.look(3 + (jumps % 2) * 5, now).jump) {
      jumps++
      catchUp.jumped(now)
    }
  assert.ok(jumps < 14, String(jumps))
})
test('after somebody chose another place, one quick correction follows', () => {
  for (const late of [0.8, 1.5]) {
    const catchUp = new CatchUp()
    catchUp.jumped(0, true, false)
    let jumpedAt = 0
    for (let now = 750; now < 20000 && !jumpedAt; now += 750)
      if (catchUp.look(late, now).jump) jumpedAt = now
    assert.ok(jumpedAt > 0 && jumpedAt < 3000, late + ' s: ' + jumpedAt)
    // Waiting for a download does not change where the next jump aims.
    assert.equal(catchUp.cost, 0.25)
  }
})
