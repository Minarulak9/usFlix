import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Conversation } from '../dist/client/conversation.js'

globalThis.window = globalThis
const me = { id: 'p1', name: 'Mina', host: true }
function setup() {
  const socket = new EventEmitter(),
    calls = [],
    live = []
  socket.connected = true
  socket.timeout = () => ({ emit: (_, draft, done) => calls.push({ draft, done }) })
  let entries = []
  const talk = new Conversation(
    socket,
    me,
    (e) => (entries = e),
    (m) => live.push(m),
    () => {},
  )
  const sync = (items = [], epoch = 'one') => socket.emit('messages', { epoch, items })
  const posted = ({ draft }) => ({ id: 'p1-' + draft.id, by: me, time: 1, text: draft.text })
  return { socket, calls, live, talk, sync, posted, list: () => entries }
}
test('a lost reply can be retried with the same ID and shows once', () => {
  const { calls, live, talk, sync, posted, list } = setup()
  sync()
  talk.send({ text: 'hello' })
  talk.send({ text: 'second' })
  assert.equal(calls.length, 1)
  calls[0].done(new Error('timeout'))
  assert.deepEqual(
    list().map((e) => e.status),
    ['failed', 'pending'],
  )
  calls[1].done(null, { message: posted(calls[1]) })
  talk.retry(list().at(-1).id)
  assert.equal(calls[2].draft.id, calls[0].draft.id)
  calls[2].done(null, { message: posted(calls[2]) })
  assert.deepEqual(
    list().map((e) => [e.text, e.status]),
    [
      ['second', undefined],
      ['hello', undefined],
    ],
  )
  assert.equal(live.length, 2)
})
test('a dropped connection resends automatically and history settles delivered messages', () => {
  const { socket, calls, talk, sync, posted, list } = setup()
  sync()
  talk.send({ text: 'arrived' })
  talk.send({ text: 'still here' })
  socket.connected = false
  socket.emit('disconnect', 'transport close')
  calls[0].done(new Error('disconnected'))
  assert.ok(list().every((e) => e.status === 'pending'))
  socket.connected = true
  sync([posted(calls[0])])
  assert.equal(calls.length, 2)
  assert.equal(calls[1].draft.text, 'still here')
  assert.equal(list().length, 2)
})
test('unsent words never reach another room', () => {
  const { socket, calls, talk, sync, posted, list } = setup()
  sync()
  talk.send({ text: 'only for you' })
  sync([], 'two')
  assert.deepEqual(list(), [])
  calls[0].done(null, { message: posted(calls[0]) })
  assert.deepEqual(list(), [])
  talk.send({ text: 'hi' })
  socket.emit('disconnect', 'io server disconnect')
  assert.deepEqual(list(), [])
})
