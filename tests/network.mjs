import { createServer, request } from 'node:http'

// A local stand-in for a phone's connection. Delays both directions and can stall.
// It keeps the order of the data, as a real connection does.
export function slowLink(port, target, settings) {
  const link = { ...settings, stalledUntil: 0 }
  const local = '127.0.0.1:' + target
  const sockets = new Set()
  const rewrite = (headers) => ({
    ...headers,
    host: local,
    ...(headers.origin ? { origin: 'http://' + local } : {}),
  })
  const wait = () => Math.max(link.delay + Math.random() * link.jitter, link.stalledUntil - Date.now())
  function relay(from, to) {
    let last = 0,
      timer
    const queue = []
    // One timer for the whole queue. Separate timers can fire out of order.
    function drain() {
      timer = undefined
      while (queue.length && queue[0].due <= Date.now()) {
        const { chunk } = queue.shift()
        if (to.writable) to.write(chunk)
      }
      if (queue.length) timer = setTimeout(drain, Math.max(1, queue[0].due - Date.now()))
    }
    from.on('data', (chunk) => {
      last = Math.max(last, Date.now() + wait())
      queue.push({ chunk, due: last })
      timer ??= setTimeout(drain, last - Date.now())
    })
    from.on('close', () => setTimeout(() => to.destroy(), Math.max(0, last - Date.now())))
    from.on('error', () => to.destroy())
  }
  const server = createServer((req, res) => {
    const out = request(
      { port: target, method: req.method, path: req.url, headers: rewrite(req.headers) },
      (r) =>
        setTimeout(() => {
          res.writeHead(r.statusCode, r.headers)
          r.pipe(res)
        }, wait()),
    )
    out.on('error', () => res.destroy())
    req.pipe(out)
  })
  server.on('upgrade', (req, socket, head) => {
    const out = request({ port: target, path: req.url, headers: rewrite(req.headers) })
    out.on('upgrade', (r, upstream, first) => {
      const lines = Object.entries(r.headers).map(([k, v]) => k + ': ' + v)
      socket.write('HTTP/1.1 101 Switching Protocols\r\n' + lines.join('\r\n') + '\r\n\r\n')
      if (first.length) socket.write(first)
      if (head.length) upstream.write(head)
      socket.setNoDelay(true)
      upstream.setNoDelay(true)
      sockets.add(socket)
      socket.on('close', () => sockets.delete(socket))
      relay(socket, upstream)
      relay(upstream, socket)
    })
    out.on('response', () => socket.destroy())
    out.on('error', () => socket.destroy())
    out.end()
  })
  return new Promise((done) =>
    server.listen(port, '127.0.0.1', () =>
      done({
        set: (more) => Object.assign(link, more),
        stall: (ms) => (link.stalledUntil = Date.now() + ms),
        drop: () => sockets.forEach((s) => s.destroy()),
        close: () => {
          sockets.forEach((s) => s.destroy())
          server.closeAllConnections()
          server.close()
        },
      }),
    ),
  )
}
