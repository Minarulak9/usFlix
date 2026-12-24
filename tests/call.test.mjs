import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Call } from '../dist/server/call.js'

function setup() {
  const closed = [],
    peers = []
  const engine = {
    listen: (event, lost) => Object.assign(engine, { event, lost }),
    close: (peer) => closed.push(peer),
    get: () => ({ answer: async (peer) => (peers.push(peer), 'answer') }),
  }
  const call = new Call(engine, () => {})
  const join = async (id) => {
    await call.join(id, 'offer')
    engine.event({ ev: 'state', peer: peers.at(-1), state: 'connected' })
  }
  return { call, engine, closed, peers, join }
}
test('nobody is listed before the connection stands', async () => {
  const { call, engine, peers } = setup()
  await call.join('a', 'offer')
  assert.deepEqual(call.people, [])
  engine.event({ ev: 'state', peer: peers[0], state: 'connected' })
  assert.deepEqual(call.people, [{ id: 'a', mic: false, camera: false }])
  engine.event({ ev: 'state', peer: peers[0], state: 'interrupted' })
  assert.equal(call.people.length, 1)
  engine.event({ ev: 'state', peer: peers[0], state: 'unreachable' })
  assert.deepEqual(call.people, [])
})
test('at most four cameras, and wrong wishes change nothing', async () => {
  const { call, join } = setup()
  for (const id of 'abcde') await join(id)
  for (const id of 'abcd') assert.equal(call.change(id, { camera: true }), null)
  assert.equal(call.change('e', { camera: true }), 'cameras')
  assert.equal(call.change('e', { mic: true }), null)
  assert.equal(call.change('a', { camera: 'yes' }), 'invalid')
  assert.equal(call.change('stranger', { mic: true }), 'gone')
  call.leave('a')
  assert.equal(call.change('e', { camera: true }), null)
})
test('joining again replaces the old connection, and ending closes all', async () => {
  const { call, closed, peers, join } = setup()
  await join('a')
  call.change('a', { mic: true })
  await join('a')
  assert.deepEqual(closed, [peers[0]])
  assert.deepEqual(call.people, [{ id: 'a', mic: false, camera: false }])
  call.end()
  assert.deepEqual(closed, peers)
  assert.deepEqual(call.people, [])
})
