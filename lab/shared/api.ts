export type Movie = { title: string; size: number }
export type Kind = 'movie' | 'call'
export type Answer = { peer: string; sdp: string }
export type Result = {
  version: 1
  device: string
  network: string
  agent: string
  steps: Record<string, { status: 'passed' | 'failed'; facts: Record<string, unknown> }>
}
