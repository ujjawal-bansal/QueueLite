import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Maximize, Minimize, Clock3, ArrowRight } from 'lucide-react'
import { getBoard, onRetry } from '../api/queue'
import { Contact, Identity, Notice } from '../components/UI'
import { formatClock } from '../lib/datetime'
import '../styles/board.css'

const POLL_INTERVAL_MS = 10000
const labels = {
  waiting: 'Waiting',
  in_progress: 'Your turn. Please go in.',
  no_show: 'Missed turn. Please speak to the desk.',
  done: 'Visit complete',
}

function LookupResult({ lookup }) {
  if (!lookup) return <p role="status">Checking your number…</p>
  if (!lookup.found)
    return (
      <p role="status">No token #{lookup.token_number} today. Please check with the desk.</p>
    )
  const ahead = lookup.patients_ahead
  const time = formatClock(lookup.estimated_ready_at)
  return (
    <div role="status">
      <strong>
        #{lookup.token_number} · {labels[lookup.status]}
      </strong>
      {lookup.status === 'waiting' && (
        <p>
          {ahead === 0 ? (
            'You’re next. Stay nearby.'
          ) : (
            <>
              {ahead} {ahead === 1 ? 'patient' : 'patients'} ahead
              {lookup.estimate_after_closing
                ? ' · May be after closing. Check with the desk.'
                : time
                  ? ` · Around ${time}`
                  : ''}
            </>
          )}
        </p>
      )}
    </div>
  )
}

export default function BoardPage() {
  const { slug } = useParams()
  const [board, setBoard] = useState(null)
  const [error, setError] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [input, setInput] = useState('')
  const [lookup, setLookup] = useState('')
  const [full, setFull] = useState(false)
  const [updated, setUpdated] = useState('')

  useEffect(() => onRetry((state) => setRetrying(state.retrying)), [])
  useEffect(() => {
    const sync = () => setFull(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  // Each lookup owns one timer. Ignore any late reply for the previous number.
  useEffect(() => {
    let cancelled = false
    let timer
    async function tick() {
      if (document.visibilityState === 'visible') {
        try {
          const data = await getBoard(slug, lookup)
          if (cancelled) return
          setBoard(data)
          setUpdated(formatClock(Date.now()))
          setError(false)
        } catch {
          if (!cancelled) setError(true)
        }
      }
      if (!cancelled) timer = window.setTimeout(tick, POLL_INTERVAL_MS)
    }
    timer = window.setTimeout(tick, 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [slug, lookup])

  async function toggle() {
    if (full) {
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
      setFull(false)
    } else {
      // TV mode also works in browsers that don't implement fullscreen.
      setFull(true)
      if (document.fullscreenEnabled)
        await document.documentElement.requestFullscreen().catch(() => {})
    }
  }
  const current = board?.current_token_number
  const recent = board?.recently_called?.filter((n) => n !== current) || []
  const stale = error || retrying
  const result = board?.lookup?.token_number === Number(lookup) ? board.lookup : null
  return (
    <main className={full ? 'board-page tv' : 'board-page'}>
      <header className="board-header">
        <Identity
          name={board?.clinic?.name || 'QueueLite'}
          doctor={board?.clinic?.doctor_name}
        />
        <div className="board-controls">
          <span className={stale ? 'badge warning' : 'badge'} role="status">
            {stale ? 'Reconnecting' : board ? 'Live board' : 'Connecting'}
          </span>
          <button
            onClick={toggle}
            aria-label={full ? 'Exit TV mode' : 'Enter TV mode'}
            title={full ? 'Exit TV mode' : 'Enter TV mode'}
          >
            {full ? <Minimize /> : <Maximize />}
            <span>{full ? 'Exit' : 'TV mode'}</span>
          </button>
        </div>
      </header>
      {stale && (
        <Notice>
          Updates paused. {updated && `Last update at ${updated}. `}Please check with the desk.
        </Notice>
      )}
      <div className="board-stage">
        <section className="board-now" aria-live="polite">
          <h2>{stale ? 'Last shown' : 'Now serving'}</h2>
          <strong className="board-figure" data-digits={String(current || '').length}>
            {current ? `#${current}` : '—'}
          </strong>
          <p>
            {!board
              ? 'Connecting to the clinic. This can take a minute.'
              : stale
                ? 'Waiting for an update'
                : current
                  ? 'Please go in when your number is called'
                  : board.waiting_count
                    ? 'Waiting for the next call'
                    : 'No active consultation'}
          </p>
        </section>
        <section className="board-info">
          <h2>
            <Clock3 />
            Recently called
          </h2>
          <div className="recent">
            {recent.length ? (
              recent.map((n) => <strong key={n}>#{n}</strong>)
            ) : (
              <span>{board ? 'No earlier calls today' : '—'}</span>
            )}
          </div>
          <dl>
            <div>
              <dt>Waiting</dt>
              <dd>{board?.waiting_count ?? '—'}</dd>
            </div>
            <div>
              <dt>Seen today</dt>
              <dd>{board?.seen_count ?? '—'}</dd>
            </div>
          </dl>
        </section>
      </div>
      {!full && (
        <footer className="board-footer">
          <section className="lookup">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                setLookup(String(Number(input)))
              }}
            >
              <label htmlFor="number">Check your token</label>
              <input
                id="number"
                type="text"
                inputMode="numeric"
                placeholder="Token number"
                value={input}
                onChange={(e) => setInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
              />
              <button className="primary-button" disabled={!Number(input)}>
                Check <ArrowRight />
              </button>
            </form>
            {lookup && (
              <div className="result">
                {!stale && <LookupResult lookup={result} />}
                <button
                  className="link-button"
                  onClick={() => {
                    setInput('')
                    setLookup('')
                  }}
                >
                  Clear
                </button>
              </div>
            )}
          </section>
          <Contact clinic={board?.clinic} />
        </footer>
      )}
    </main>
  )
}
