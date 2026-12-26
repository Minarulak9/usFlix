import { useRef, useState } from 'react'
import { ArrowSquareOut, LinkSimple, Trash } from '@phosphor-icons/react'
import type { DeskFilm } from '../shared/desk'
import { siteName, sites } from '../shared/sites'
import { Button } from './parts'
import { act, post } from './room'
import { SiteIcon } from './SiteIcon'
import { explain } from './words'

// The host uploads the movie on one of these sites. UsFlix only passes the link on.
export function Website({ film }: { film: DeskFilm }) {
  const [draft, setDraft] = useState(''),
    [changing, change] = useState(false),
    [problem, setProblem] = useState(''),
    input = useRef<HTMLInputElement>(null)
  const { link } = film
  return (
    <>
      <p className="hint">
        Upload the movie there without converting it, then copy its download link. The site opens in your
        browser.
      </p>
      <ul className="sites">
        {sites.map((s) => {
          const small = s.most > 0 && film.bytes > s.most
          return (
            <li key={s.id}>
              <a href={s.url} target="_blank" rel="noreferrer">
                <i className={s.id}>
                  <SiteIcon id={s.id} />
                </i>
                <span>
                  <b>{s.name}</b>
                  <small className={small ? 'bad' : ''}>
                    {small ? 'This movie is too big for it' : s.note}
                  </small>
                </span>
                <ArrowSquareOut className="out" aria-hidden="true" />
              </a>
            </li>
          )
        })}
      </ul>
      {link && !changing ? (
        <div className="linked" role="status">
          <LinkSimple />
          <div>
            <b>Friends see a download button for {siteName(link)}</b>
            <a href={link} target="_blank" rel="noreferrer">
              {link}
            </a>
          </div>
          <div className="actions">
            <Button
              run={() => {
                setDraft(link)
                change(true)
              }}
            >
              Change link
            </Button>
            <Button look="plain" run={() => act('/film/link', { link: '' })}>
              <Trash />
              Remove link
            </Button>
          </div>
        </div>
      ) : (
        <form
          noValidate
          onSubmit={async (e) => {
            e.preventDefault()
            const { ok, error } = await post('/film/link', { link: draft.trim() || ' ' })
            setProblem(ok ? '' : explain(error))
            if (!ok) return input.current?.focus()
            setDraft('')
            change(false)
          }}
        >
          <div className="inline">
            <label className="field">
              Paste your download link
              <input
                ref={input}
                type="url"
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value)
                  setProblem('')
                }}
                placeholder="https://"
                aria-describedby="linkProblem linkHint"
                aria-invalid={!!problem}
                autoComplete="off"
                spellCheck={false}
                autoFocus={changing}
              />
            </label>
            <Button submit>Show to friends</Button>
            {changing && (
              <Button
                look="plain"
                run={() => {
                  setDraft('')
                  setProblem('')
                  change(false)
                }}
              >
                Cancel
              </Button>
            )}
          </div>
          <p id="linkProblem" className="problem" role="alert">
            {problem}
          </p>
          <p id="linkHint" className="hint">
            On Google Drive, first set the file to “Anyone with the link”. Everybody in the room can open
            this link.
          </p>
        </form>
      )}
    </>
  )
}
