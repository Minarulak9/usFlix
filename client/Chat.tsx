import { memo, useEffect, useRef, useState, type RefObject } from 'react'
import {
  ArrowClockwise,
  Bell,
  BellSlash,
  CaretLeft,
  ImageSquare,
  Microphone,
  PaperPlaneTilt,
  Smiley,
  Trash,
  X,
} from '@phosphor-icons/react'
import { TEXT_LIMIT, same, type Author, type Emoji, type Gift, type Note } from '../shared/room'
import type { Content, Entry } from './conversation'
import { Avatar, list } from './people'
import { Keepsake } from './Gifts'
import { Photo } from './Photo'
import { shrink, upload } from './picture'
import { HoldMic, VoiceNote } from './Voice'
import { GIF_PAGE, GifImage, QuickEmoji } from './Reactions'

const host: Author = { id: 'host', name: 'Host', host: true }
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

// Safari slides the page under its keyboard instead of resizing it. Follow the visible area.
export function useVisibleArea() {
  useEffect(() => {
    const view = window.visualViewport,
      root = document.documentElement.style
    if (!view) return
    const fit = () => {
      const zoomed = view.scale > 1.01
      root.setProperty('--visible-height', Math.round(view.height * view.scale) + 'px')
      root.setProperty('--visible-top', (zoomed ? 0 : Math.round(view.offsetTop)) + 'px')
    }
    fit()
    view.addEventListener('resize', fit)
    view.addEventListener('scroll', fit)
    return () => {
      view.removeEventListener('resize', fit)
      view.removeEventListener('scroll', fit)
      root.removeProperty('--visible-height')
      root.removeProperty('--visible-top')
    }
  }, [])
}
type Props = {
  me: Author
  // Names of the people a surprise was for.
  nameOf: (id: string) => string
  entries: Entry[]
  notes: Note[]
  gifts: Gift[]
  gifs: string[]
  online: boolean
  // Whether the host allows photos, GIFs and voice messages.
  extras: boolean
  quiet: boolean
  draft: RefObject<string>
  setQuiet: (v: boolean) => void
  send: (content: Content) => boolean
  retry: (id: string) => void
  discard: (id: string) => void
  react: (e: Emoji) => void
  loadGifs: () => void
  close: () => void
}
// Memoized because the player around it renders several times a second.
export const Chat = memo(function Chat(p: Props) {
  const [text, write] = useState(p.draft.current),
    [tray, openTray] = useState<'' | 'emoji' | 'gifs'>(''),
    [full, warn] = useState(false),
    [shown, showGifs] = useState(GIF_PAGE)
  useVisibleArea()
  function type(value: string) {
    p.draft.current = value
    write(value)
  }
  const [picked, pick] = useState<{ url: string; blob: Blob } | null>(null),
    [work, setWork] = useState<'' | 'opening' | 'sending'>(''),
    [problem, setProblem] = useState('')
  const live = useRef(true),
    extras = useRef(p.extras)
  extras.current = p.extras
  const tab = p.extras ? tray : tray && 'emoji'
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  useEffect(() => {
    if (picked) return () => URL.revokeObjectURL(picked.url)
  }, [picked])
  async function choose(file: File) {
    setProblem('')
    setWork('opening')
    openTray('')
    try {
      const blob = await shrink(file)
      if (live.current) pick({ blob, url: URL.createObjectURL(blob) })
    } catch {
      setProblem('Could not open that photo. Try a JPEG or PNG picture.')
    }
    setWork('')
  }
  async function sendPhoto() {
    if (!picked || work) return
    setProblem('')
    setWork('sending')
    try {
      const photo = await upload('/api/pictures', picked.blob)
      if (!live.current) return
      if (send({ photo, text: text.trim() })) {
        type('')
        pick(null)
      }
    } catch {
      setProblem(
        extras.current
          ? 'Photo not sent. Check your connection and tap send again.'
          : 'Photo not sent. The host turned photos off.',
      )
    }
    setWork('')
  }
  function send(content: Content) {
    const sent = p.send(content)
    warn(!sent)
    return sent
  }
  function show(tab: 'emoji' | 'gifs') {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    openTray(tab)
    if (tab === 'gifs') p.loadGifs()
  }
  const thread = [
    ...p.entries.filter((e) => !e.status),
    ...p.notes.map((note) => ({ ...note, note: true as const })),
    ...p.gifts.map((gift) => ({ id: gift.id, time: gift.time, present: gift })),
  ].sort((a, b) => a.time - b.time)
  const unsent = p.entries.filter((e) => e.status)
  const mine = (e: { by: Author }) => same(e.by, p.me)
  const who = (e: { by: Author }) =>
    mine(e) ? <span className="sr-only">You: </span> : <span className="by">{e.by.name}</span>
  const bubble = (e: Entry) => (
    <div key={e.id} className={'message ' + (mine(e) ? 'mine ' : '') + (e.status ?? '')}>
      {!mine(e) && <Avatar by={e.by} />}
      <div>
        {who(e)}
        {e.photo && <Photo path={'/api/pictures/' + e.photo.id} size={e.photo} caption={e.text} />}
        {e.gif && <GifImage id={e.gif} label="Shared GIF" />}
        {e.text && <p>{e.text}</p>}
        {e.status === 'failed' ? (
          <div className="failed">
            Not sent
            <button onClick={() => p.retry(e.id)}>
              <ArrowClockwise />
              Retry
            </button>
            <button aria-label="Discard message" onClick={() => p.discard(e.id)}>
              <Trash />
            </button>
          </div>
        ) : (
          <time>{e.status ? (p.online ? 'Sending…' : 'Waiting for connection') : clock(e.time)}</time>
        )}
      </div>
    </div>
  )
  return (
    <section className="chat" aria-label="Chat">
      <div className="chatTop">
        <button aria-label="Close chat" onClick={p.close}>
          <CaretLeft />
        </button>
        <h2>
          Chat
          <i className={p.online ? 'live' : ''} />
        </h2>
        <button
          aria-label="Quiet mode"
          aria-pressed={p.quiet}
          title="Hide messages and reactions over the movie on this device"
          onClick={() => p.setQuiet(!p.quiet)}
        >
          {p.quiet ? <BellSlash weight="fill" /> : <Bell />}
        </button>
      </div>
      {p.quiet && <p className="quietNote">Quiet mode is on. Nothing pops up over your movie.</p>}
      <div className="thread" role="log" aria-label="Messages">
        <div>
          {!thread.length && !unsent.length && (
            <p className="empty">
              No messages yet. Everything here is deleted when the host ends the room.
            </p>
          )}
          {thread.map((e) =>
            'present' in e ? (
              <div key={e.id} className={'message ' + (p.me.host ? 'mine' : '')}>
                {!p.me.host && <Avatar by={host} />}
                <div>
                  {p.me.host && (
                    <span className="by">For {list(e.present.to.map(p.nameOf).sort())}</span>
                  )}
                  <Keepsake gift={e.present} />
                  <time>{clock(e.time)}</time>
                </div>
              </div>
            ) : 'note' in e ? (
              <div key={e.id} className={'message ' + (mine(e) ? 'mine' : '')}>
                {!mine(e) && <Avatar by={e.by} />}
                <div className="noteBubble">
                  {who(e)}
                  <VoiceNote note={e} mine={mine(e)} />
                  <time>{clock(e.time)}</time>
                </div>
              </div>
            ) : (
              bubble(e)
            ),
          )}
          {unsent.map(bubble)}
        </div>
      </div>
      {full && <p role="alert">Several messages are still waiting to send.</p>}
      {problem && <p role="alert">{problem}</p>}
      {(picked || work === 'opening') && (
        <div className="picked">
          {picked ? <img src={picked.url} alt="Photo to send" /> : <span className="loading" />}
          <p>
            {work === 'opening'
              ? 'Opening…'
              : work === 'sending'
                ? 'Sending…'
                : 'Add a message, or just send it'}
          </p>
          {picked && (
            <button aria-label="Remove photo" disabled={!!work} onClick={() => pick(null)}>
              <X weight="bold" />
            </button>
          )}
        </div>
      )}
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault()
          if (picked) return void sendPhoto()
          if (text.trim() && send({ text: text.trim() })) type('')
        }}
      >
        <div className="field">
          <button
            type="button"
            aria-label={p.extras ? 'Emoji and GIFs' : 'Emoji'}
            aria-expanded={!!tray}
            onClick={() => (tray ? openTray('') : show('emoji'))}
          >
            <Smiley />
          </button>
          <input
            aria-label="Message"
            placeholder="Message"
            value={text}
            maxLength={TEXT_LIMIT}
            autoComplete="off"
            enterKeyHint="send"
            onFocus={() => openTray('')}
            onChange={(e) => type(e.target.value)}
          />
          {!text && !picked && p.extras && (
            <label className="addPhoto">
              <ImageSquare aria-hidden="true" />
              <span className="sr-only">Send a photo</span>
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                disabled={!p.online || !!work}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) void choose(file)
                }}
              />
            </label>
          )}
        </div>
        {text.trim() || picked || !p.extras ? (
          <button
            className="round"
            aria-label={picked ? 'Send photo' : 'Send message'}
            disabled={picked ? !!work || !p.online : !text.trim()}
            // Keep the keyboard open between messages.
            onMouseDown={(e) => e.preventDefault()}
          >
            <PaperPlaneTilt weight="fill" />
          </button>
        ) : (
          <HoldMic className="round" disabled={!p.online}>
            <Microphone weight="fill" />
          </HoldMic>
        )}
      </form>
      {tray && (
        <div className="tray">
          {p.extras && (
            <div className="tabs">
              <button aria-pressed={tab === 'emoji'} onClick={() => show('emoji')}>
                Emoji
              </button>
              <button aria-pressed={tab === 'gifs'} onClick={() => show('gifs')}>
                GIFs
              </button>
            </div>
          )}
          {tab === 'emoji' ? (
            <>
              <QuickEmoji react={p.react} disabled={!p.online} />
              <p className="empty">Floats over the movie for everyone. Hold to send many.</p>
            </>
          ) : p.gifs.length ? (
            <div className="gifs">
              {p.gifs.slice(0, shown).map((id, i) => (
                <button
                  key={id}
                  aria-label={'Send GIF ' + (i + 1)}
                  onClick={() => {
                    if (send({ gif: id })) openTray('')
                  }}
                >
                  <GifImage id={id} label="" still />
                </button>
              ))}
              {p.gifs.length > shown && (
                <button className="more" onClick={() => showGifs(shown + GIF_PAGE)}>
                  Show more
                </button>
              )}
            </div>
          ) : (
            <p className="empty">
              {p.me.host
                ? 'No GIFs yet. Add .gif files to media/gifs on the PC, then reopen this tab.'
                : 'No GIFs in this room yet.'}
            </p>
          )}
        </div>
      )}
    </section>
  )
})
