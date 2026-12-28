import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Maximize, Minimize, Clock3, ArrowRight, Languages } from 'lucide-react'
import { getBoard } from '../api/queue'
import { Contact, Identity, Notice } from '../components/UI'
import { formatClock } from '../lib/datetime'
import { boardMessages } from '../lib/board'
import { tokenNumber, validBoard } from '../lib/publicQueue'
import usePublicQueue from '../hooks/usePublicQueue'
import '../styles/board.css'

const nextDelay = () => 10000

function LookupResult({ lookup, t }) {
  if (!lookup) return <p role="status">{t.checking}</p>
  if (!lookup.found) return <p role="status">{t.unknown(lookup.token_number)}</p>
  if (lookup.paused_until && lookup.status === 'waiting')
    return <p role="status">{t.pause(formatClock(lookup.paused_until))}</p>
  const ahead = lookup.patients_ahead
  const time = formatClock(lookup.estimated_ready_at)
  return (
    <div role="status">
      <strong>
        #{lookup.token_number} · {t[lookup.status]}
      </strong>
      {lookup.status === 'waiting' && (
        <p>
          {ahead === 0 ? (lookup.estimate_after_closing ? '' : t.next) : t.ahead(ahead)}
          {lookup.estimate_after_closing
            ? (ahead ? ' · ' : '') + t.late
            : ahead && time
              ? ' · ' + t.around(time)
              : null}
        </p>
      )}
    </div>
  )
}

export default function BoardPage() {
  const { slug } = useParams()
  const [input, setInput] = useState('')
  const [lookup, setLookup] = useState('')
  const [invalid, setInvalid] = useState(false)
  const [full, setFull] = useState(false)
  const [language, setLanguage] = useState('en')
  const inputRef = useRef(null)
  const t = boardMessages[language]
  const other = language === 'en' ? 'hi' : 'en'
  const read = useCallback(
    async (options) => {
      const data = await getBoard(slug, lookup, options)
      if (!validBoard(data, lookup, slug)) throw new Error('Invalid board')
      return data
    },
    [slug, lookup],
  )
  const {
    data: board,
    error,
    updated,
    retrying,
    retry,
    loading,
    current: matches,
  } = usePublicQueue(read, nextDelay, { keepSchedule: !lookup })

  useEffect(() => {
    const sync = () => setFull(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  function edit(value) {
    setInput(value)
    setInvalid(false)
    setLookup('')
  }

  function submit(e) {
    e.preventDefault()
    const number = tokenNumber(input)
    if (!number) {
      setInvalid(true)
      inputRef.current?.focus()
      return
    }
    if (board?.queue_read_only) return
    if (number === lookup) retry()
    else setLookup(number)
  }

  async function toggle() {
    if (full) {
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
      setFull(false)
    } else {
      // Clear the individual inquiry before handing a screen back to the room.
      edit('')
      setFull(true)
      if (document.fullscreenEnabled)
        await document.documentElement.requestFullscreen().catch(() => {})
    }
  }

  const current = board?.current_token_number
  const recent = board?.recently_called?.filter((n) => n !== current) || []
  const readOnly = board?.queue_read_only
  const stale = error || retrying || readOnly
  const result = matches ? board?.lookup : null
  const modeLabel = full ? t.exit : t.enter
  const status =
    error === 404 || readOnly
      ? t.unavailable
      : error === 'offline'
        ? t.offline
        : stale
          ? t.retrying
          : board
            ? t.live
            : t.connecting
  return (
    <main className={full ? 'board-page tv' : 'board-page'} lang={language}>
      <header className="board-header">
        <Identity
          name={board?.clinic?.name || 'QueueLite'}
          doctor={board?.clinic?.doctor_name}
        />
        <div className="board-controls">
          <span className={stale ? 'badge warning' : 'badge'} role="status">
            {status}
          </span>
          <button className="board-language" lang={other} onClick={() => setLanguage(other)}>
            <Languages />
            {t.language}
          </button>
          <button
            className="board-mode"
            onClick={toggle}
            aria-label={modeLabel}
            title={modeLabel}
          >
            {full ? <Minimize /> : <Maximize />}
            <span>{full ? t.close : t.tv}</span>
          </button>
        </div>
      </header>
      {stale && (
        <Notice label={t.retry} retry={loading || error === 'offline' ? null : retry}>
          {error === 404 ? t.missing : readOnly ? t.maintenance : t.stale(formatClock(updated))}
        </Notice>
      )}
      <div className="board-stage">
        <section className="board-now" aria-live="polite">
          <h2>
            {stale
              ? t.last
              : board?.paused_until
                ? t.pause(formatClock(board.paused_until))
                : t.now}
          </h2>
          <strong className="board-figure" data-digits={String(current || '').length}>
            {current ? `#${current}` : '—'}
          </strong>
          <p>
            {stale
              ? t.wait
              : !board
                ? t.loading
                : board.paused_until
                  ? t.wait
                  : current
                    ? t.called
                    : board.waiting_count
                      ? t.between
                      : t.empty}
          </p>
        </section>
        <section className="board-info">
          {!stale && board?.registration_closed && <p role="status">{t.closed}</p>}
          <h2>
            <Clock3 />
            {t.recent}
          </h2>
          <div className="recent">
            {recent.length ? (
              recent.map((n) => <strong key={n}>#{n}</strong>)
            ) : (
              <span>{board ? t.none : '—'}</span>
            )}
          </div>
          <dl>
            <div>
              <dt>{t.waiting}</dt>
              <dd>{board?.waiting_count ?? '—'}</dd>
            </div>
            <div>
              <dt>{t.seen}</dt>
              <dd>{board?.seen_count ?? '—'}</dd>
            </div>
          </dl>
        </section>
      </div>
      {!full && (
        <footer className="board-footer">
          <section className="lookup">
            <form onSubmit={submit} noValidate autoComplete="off">
              <label htmlFor="number">{t.label}</label>
              <input
                id="number"
                ref={inputRef}
                type="text"
                inputMode="numeric"
                placeholder={t.number}
                value={input}
                aria-invalid={invalid}
                aria-describedby={invalid ? 'number-error' : undefined}
                onChange={(e) => edit(e.target.value)}
              />
              <button
                className="primary-button"
                disabled={readOnly || !input.trim() || (loading && lookup === tokenNumber(input))}
              >
                {t.check} <ArrowRight />
              </button>
            </form>
            {invalid && (
              <p className="form-error" role="alert" id="number-error">
                {t.invalid}
              </p>
            )}
            {lookup && (
              <div className="result">
                {!stale && <LookupResult lookup={result} t={t} />}
                <button
                  className="link-button"
                  onClick={() => {
                    edit('')
                    inputRef.current?.focus()
                  }}
                >
                  {t.clear}
                </button>
              </div>
            )}
          </section>
          <Contact clinic={board?.clinic} call={t.call} directions={t.directions} />
        </footer>
      )}
    </main>
  )
}
