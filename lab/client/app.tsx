import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowClockwise, Copy, PaperPlaneTilt } from '@phosphor-icons/react'
import '../../client/style.css'
import './lab.css'
import { ApiError, getMovie, key, saveResult } from './api.ts'
import { Brand } from './brand.tsx'
import { Away, Device, LocalFile, Practice, Storage, WatchStep } from './steps.tsx'
import { Facts, megabytes, Step, useAction, type Outcome } from './ui.tsx'
import { Watch } from './watch.ts'
import type { Movie, Result } from '../shared/api.ts'

const names = ['device', 'local', 'storage', 'watch', 'away', 'call'] as const
type Name = (typeof names)[number]
const titles: Record<Name, string> = {
  device: 'This device',
  local: 'A movie you already have',
  storage: 'Storage',
  watch: 'Download & Watch',
  away: 'Leave and come back',
  call: 'Practice call',
}
const networks = ['Same computer', 'Same Wi-Fi', 'Different Wi-Fi', 'Mobile data', 'Work, school or hotel network']
window.addEventListener('hashchange', () => location.reload())

function Lab({ movie }: { movie: Movie }) {
  const video = useRef<HTMLVideoElement>(null),
    [, redraw] = useState(0),
    [open, setOpen] = useState<Name | 'send'>('local'),
    [outcomes, setOutcomes] = useState<Partial<Record<Name, Outcome>>>({}),
    [network, setNetwork] = useState(''),
    [device, setDevice] = useState(''),
    [sent, setSent] = useState(''),
    send = useAction()
  const watch = useMemo(() => new Watch(() => video.current!, () => redraw((n) => n + 1)), [])
  useEffect(() => () => void watch.stop(), [])
  const finish = (name: Name) => (outcome: Outcome) => {
    setOutcomes((o) => ({ ...o, [name]: outcome }))
    setSent('')
    if (name !== 'device' && outcome.status === 'passed') setOpen(names[names.indexOf(name) + 1] ?? 'send')
  }
  const toggle = (name: Name | 'send') => () => setOpen(name)
  const result = (): Result => ({
    version: 1,
    device: device.trim(),
    network,
    agent: navigator.userAgent,
    steps: outcomes as Result['steps'],
  })
  const step = (name: Name) => ({
    number: names.indexOf(name) + 1,
    title: titles[name],
    open: open === name,
    toggle: toggle(name),
    outcome: outcomes[name],
  })
  const given = (name: Name) => ({ outcome: outcomes[name], finish: finish(name) })
  return (
    <main className="lab">
      <section className="stage">
        <video ref={video} playsInline controls aria-label="Test movie" />
        <div className="cover">
          <Brand />
          <h1>
            Check this
            <br />
            device
          </h1>
        </div>
      </section>
      <section className="list">
        <p className="sub">
          Six short checks show what movie night can do here. The test movie is {megabytes(movie.size)}.
        </p>
        <ol>
          <Step {...step('device')}>
            <Device {...given('device')} />
          </Step>
          <Step {...step('local')}>
            <LocalFile {...given('local')} video={video} take={() => void watch.stop()} />
          </Step>
          <Step {...step('storage')}>
            <Storage {...given('storage')} />
          </Step>
          <Step {...step('watch')}>
            <WatchStep {...given('watch')} watch={watch} />
          </Step>
          <Step {...step('away')}>
            <Away {...given('away')} watch={watch} video={video} />
          </Step>
          <Step {...step('call')}>
            <Practice {...given('call')} watch={watch} video={video} />
          </Step>
          <Step number={7} title="Send the result" open={open === 'send'} toggle={toggle('send')}>
            <p>Saved only on the PC. It contains no addresses, links or file names.</p>
            <label className="field">
              Device
              <input value={device} maxLength={60} placeholder="iPhone 15, iOS 19" onChange={(e) => setDevice(e.target.value)} />
            </label>
            <label className="field">
              Connection
              <select value={network} onChange={(e) => setNetwork(e.target.value)}>
                <option value="" disabled>
                  Choose one
                </option>
                {networks.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <Facts
              items={names.map((n) => [
                titles[n],
                outcomes[n] ? (outcomes[n].status === 'passed' ? 'Works' : 'Problem') : 'Not checked',
              ])}
            />
            {send.error && <p role="alert">{send.error}</p>}
            {sent && (
              <p role="status" className="good">
                {sent}
              </p>
            )}
            <button
              className="main"
              disabled={send.busy || !network || !device.trim()}
              onClick={() =>
                send.run(async () => {
                  await saveResult(result())
                  setSent('Sent to the PC. Thank you.')
                })
              }
            >
              <PaperPlaneTilt weight="fill" />
              {send.busy ? 'Sending…' : 'Send to the PC'}
            </button>
            <button
              className="second"
              onClick={() =>
                send.run(async () => {
                  await navigator.clipboard.writeText(JSON.stringify(result(), null, 2))
                  setSent('Copied.')
                })
              }
            >
              <Copy />
              Copy instead
            </button>
          </Step>
        </ol>
      </section>
    </main>
  )
}

function App() {
  const [movie, setMovie] = useState<Movie>(),
    [problem, setProblem] = useState(key ? '' : 'link')
  const load = () => {
    setProblem('')
    getMovie()
      .then(setMovie)
      .catch((err) => setProblem(err instanceof ApiError && err.status === 401 ? 'link' : 'offline'))
  }
  useEffect(() => void (key && load()), [])
  if (movie) return <Lab movie={movie} />
  return (
    <main>
      <section className="card">
        <div className="art">
          <Brand />
        </div>
        <div className="content">
          <small>DEVICE CHECK</small>
          <h1>Is this device ready?</h1>
          <p className="sub" role={problem ? 'alert' : undefined}>
            {problem === 'link'
              ? 'Open the complete link again, or scan the QR code on the PC once more.'
              : problem
                ? 'The PC did not answer. Check that the device check is still running there.'
                : 'Connecting to the PC…'}
          </p>
          {problem === 'offline' && (
            <button className="main" onClick={load}>
              <ArrowClockwise />
              Try again
            </button>
          )}
        </div>
      </section>
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
