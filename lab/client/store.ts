import type { Commands } from './worker.ts'

type Result<K extends keyof Commands> = Awaited<ReturnType<Commands[K]>>
export type StoreEvent = { event: 'stored' | 'bad'; index: number } | { event: 'broken'; name: string; detail: string }
export class StoreError extends Error {
  problem?: string
}
// A typed front for the worker.
export class Store {
  private worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  private waiting = new Map<number, { done: (v: any) => void; fail: (e: Error) => void }>()
  private last = 0
  onEvent: (e: StoreEvent) => void = () => {}
  constructor() {
    this.worker.onmessage = ({ data }) => {
      if (data.event) return this.onEvent(data)
      const w = this.waiting.get(data.id)
      this.waiting.delete(data.id)
      if (!data.error) return w?.done(data.value)
      w?.fail(Object.assign(new StoreError(data.error.message), data.error))
    }
    this.worker.onerror = () => {
      for (const w of this.waiting.values()) w.fail(new StoreError('The storage worker stopped'))
      this.waiting.clear()
      this.onEvent({ event: 'broken', name: 'WorkerError', detail: 'The storage worker stopped' })
    }
  }
  ask<K extends keyof Commands>(name: K, ...input: Parameters<Commands[K]>): Promise<Result<K>> {
    return new Promise((done, fail) => {
      const id = ++this.last
      this.waiting.set(id, { done, fail })
      this.worker.postMessage({ id, name, input: input[0] })
    })
  }
  receive(message: ArrayBuffer) {
    this.worker.postMessage(message, [message])
  }
  stop() {
    this.worker.terminate()
    for (const w of this.waiting.values()) w.fail(new StoreError('Stopped'))
    this.waiting.clear()
  }
}
