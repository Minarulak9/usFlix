import { memo, useEffect, useState, type RefObject } from 'react'
import {
  ArrowClockwise,
  Bell,
  BellSlash,
  CaretLeft,
  Microphone,
  PaperPlaneTilt,
  Smiley,
  Trash,
} from '@phosphor-icons/react'
import { TEXT_LIMIT, type Emoji, type Gift, type Note, type Role } from '../shared/room'
import type { Entry } from './conversation'
import { Keepsake } from './Gifts'
import { GIF_PAGE, GifImage, QuickEmoji } from './Reactions'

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
  role: Role
  entries: Entry[]
  notes: Note[]
  gifts: Gift[]
  gifs: string[]
  online: boolean
  quiet: boolean
  draft: RefObject<string>
  setQuiet: (v: boolean) => void
  send: (content: { text?: string; gif?: string }) => boolean
  retry: (id: string) => void
  discard: (id: string) => void
  react: (e: Emoji) => void
  loadGifs: () => void
  record: () => void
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
  function send(content: { text?: string; gif?: string }) {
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
  const bubble = (e: Entry) => (
    <div key={e.id} className={'message ' + (e.role === p.role ? 'mine' : '')}>
      {e.role !== p.role && <div className={'avatar ' + e.role} aria-hidden="true" />}
      <div>
        <span className="sr-only">{e.role === p.role ? 'You' : 'Partner'}: </span>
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
    <section className="chat" aria-label="Movie chat">
      <div className="chatTop">
        <button aria-label="Close chat" onClick={p.close}>
          <CaretLeft />
        </button>
        <h2>
          Movie chat
          <i className={p.online ? 'live' : ''} />
        </h2>
        <button
          aria-label="Quiet mode"
          aria-pressed={p.quiet}
          title="Hide messages and reactions over the movie on this phone"
          onClick={() => p.setQuiet(!p.quiet)}
        >
          {p.quiet ? <BellSlash weight="fill" /> : <Bell />}
        </button>
      </div>
      {p.quiet && <p className="quietNote">Quiet mode · Nothing pops up over your movie</p>}
      <div className="thread" role="log" aria-label="Messages">
        <div>
          {!thread.length && !unsent.length && (
            <p className="empty">Say something sweet. Messages disappear when the room ends.</p>
          )}
          {thread.map((e) =>
            'present' in e ? (
              <div key={e.id} className={'message ' + (p.role === 'host' ? 'mine' : '')}>
                {p.role !== 'host' && <div className="avatar host" aria-hidden="true" />}
                <div>
                  <Keepsake gift={e.present} />
                  <time>{clock(e.time)}</time>
                </div>
              </div>
            ) : 'note' in e ? (
              <div key={e.id} className={'message ' + (e.role === p.role ? 'mine' : '')}>
                {e.role !== p.role && <div className={'avatar ' + e.role} aria-hidden="true" />}
                <div className="noteBubble">
                  <audio
                    controls
                    preload="metadata"
                    src={'/api/notes/' + e.id}
                    aria-label={(e.role === p.role ? 'Your' : 'Partner’s') + ' voice note'}
                  />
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
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault()
          if (text.trim() && send({ text: text.trim() })) type('')
        }}
      >
        <div className="field">
          <button
            type="button"
            aria-label="Emoji and GIFs"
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
        </div>
        {text.trim() ? (
          <button
            className="round"
            aria-label="Send message"
            // Keep the keyboard open between messages.
            onMouseDown={(e) => e.preventDefault()}
          >
            <PaperPlaneTilt weight="fill" />
          </button>
        ) : (
          <button
            type="button"
            className="round"
            aria-label="Record a voice note"
            disabled={!p.online}
            onClick={p.record}
          >
            <Microphone weight="fill" />
          </button>
        )}
      </form>
      {tray && (
        <div className="tray">
          <div className="tabs">
            <button aria-pressed={tray === 'emoji'} onClick={() => show('emoji')}>
              Emoji
            </button>
            <button aria-pressed={tray === 'gifs'} onClick={() => show('gifs')}>
              GIFs
            </button>
          </div>
          {tray === 'emoji' ? (
            <>
              <QuickEmoji react={p.react} disabled={!p.online} />
              <p className="empty">Floats over the movie on both phones</p>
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
              {p.role === 'host'
                ? 'No GIFs yet. Add .gif files to media/gifs on the PC, then reopen this tab.'
                : 'No GIFs in this room yet.'}
            </p>
          )}
        </div>
      )}
    </section>
  )
})
