import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { getTokenStatus, onRetry } from '../api/queue'
import { Languages, RefreshCw } from 'lucide-react'
import { Brand, Contact, Identity, Loading, Notice } from '../components/UI'
import { earlierVisit, messages, patientView } from '../lib/patient'
import '../styles/patient.css'
import { formatClock } from '../lib/datetime'

// A missed turn can be restored by staff. Let the patient opt into
// rechecking it without continuing to poll closed visits all day.
const TERMINAL_STATUSES = new Set(['done', 'no_show', 'previous'])

/**
 * How often this page should ask again, by how close the patient is.
 *
 * A fixed nine seconds is what a ten-patient queue can afford. At a hundred it
 * is a hundred phones asking seven times a minute for an answer that, for most
 * of them, will not change for an hour. Someone at the front still gets a
 * near-live page; someone forty back does not need one, and gets a WhatsApp
 * when they do.
 */
function getPollIntervalMs(status, patientsAhead) {
  if (status === 'in_progress' || patientsAhead <= 2) {
    return 10000
  }

  if (patientsAhead <= 10) {
    return 25000
  }

  if (patientsAhead <= 30) {
    return 60000
  }

  return 120000
}

function PatientPage() {
  const { slug, tokenId } = useParams()
  const [language, setLanguage] = useState('en')
  const mountedRef = useRef(false)
  const [status, setStatus] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [revision, setRevision] = useState(0)
  const [retrying, setRetrying] = useState(false)
  useEffect(() => onRetry((state) => setRetrying(state.retrying)), [])
  const running = useRef(false)
  const statusRef = useRef(null)
  const aheadRef = useRef(0)
  const timerRef = useRef(null)

  const loadStatus = useCallback(
    async ({ silent = false } = {}) => {
      if (running.current) return
      running.current = true
      if (!silent) {
        setIsLoading(true)
      }

      try {
        let responseDate
        const data = await getTokenStatus(slug, tokenId, (date) => {
          responseDate = date
        })

        if (!mountedRef.current) {
          return
        }

        const previous =
          data?.token?.status !== 'done' && earlierVisit(data?.token?.created_at, responseDate)
        statusRef.current = previous ? 'previous' : data?.token?.status || null
        aheadRef.current = data?.patients_ahead ?? 0
        setStatus(data && { ...data, previous })
        setLoadError('')
      } catch (error) {
        if (mountedRef.current) {
          setLoadError(error.status || 'offline')
        }
      } finally {
        running.current = false
        if (mountedRef.current && !silent) {
          setIsLoading(false)
        }
      }
    },
    [slug, tokenId],
  )

  useEffect(() => {
    mountedRef.current = true

    // Self-scheduling rather than a fixed interval: the gap to the next poll is
    // decided by the answer the last one gave.
    const run = async (isFirst) => {
      // A backgrounded tab does not need live updates - it refreshes on return,
      // so a poll spent here is one nobody is looking at.
      if (isFirst || document.visibilityState === 'visible') {
        await loadStatus({ silent: !isFirst })
      }

      if (!mountedRef.current || TERMINAL_STATUSES.has(statusRef.current)) {
        return
      }

      timerRef.current = window.setTimeout(
        () => run(false),
        getPollIntervalMs(statusRef.current, aheadRef.current),
      )
    }

    // Deferred by a tick so the first render is not a cascading one.
    timerRef.current = window.setTimeout(() => run(true), 0)

    const onVisible = () => {
      if (
        !running.current &&
        document.visibilityState === 'visible' &&
        !TERMINAL_STATUSES.has(statusRef.current)
      ) {
        window.clearTimeout(timerRef.current)
        run(false)
      }
    }

    document.addEventListener('visibilitychange', onVisible)

    return () => {
      mountedRef.current = false
      window.clearTimeout(timerRef.current)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [loadStatus, revision])

  function recheck() {
    if (!running.current) setRevision((value) => value + 1)
  }

  const t = messages[language]
  const other = language === 'en' ? 'hi' : 'en'
  const { clinic, token } = status || {}
  const previous = status?.previous
  const waiting = !previous && token?.status === 'waiting'
  const active = !previous && (waiting || token?.status === 'in_progress')
  const person = token?.patient_name?.trim().split(/\s+/)[0]
  const view = previous
    ? { title: t.previous, note: t.previousNote }
    : token && patientView(status, language, formatClock(status.estimated_ready_at))
  const stale = Boolean(loadError || (token && retrying))
  return (
    <main className="patient-page" lang={language}>
      <header>
        {clinic ? (
          <Identity name={clinic.name || t.clinic} doctor={clinic.doctor_name} />
        ) : (
          <Brand />
        )}
        <button className="language" lang={other} onClick={() => setLanguage(other)}>
          <Languages />
          {t.language}
        </button>
      </header>
      {isLoading && !token && <Loading hint={t.wait}>{t.loading}</Loading>}
      {(stale || (!isLoading && !token)) && (
        <Notice label={t.retry} retry={retrying || isLoading ? null : recheck}>
          {token ? t.stale : loadError === 404 || !loadError ? t.missing : t.offline}
        </Notice>
      )}
      {token && (
        <div className="ticket panel" aria-live="polite">
          <section className="my-token">
            <div>
              <p>{t.token}</p>
              <strong>#{token.token_number}</strong>
            </div>
            {!stale && !previous && (
              <span className={`status-pill status-pill-${token.status}`}>
                {t[token.status]}
              </span>
            )}
          </section>
          {!stale && (
            <>
              <section className="advice">
                {person && <p>{t.hello(person)}</p>}
                <h2>{view.title}</h2>
                <p>{view.note}</p>
                {!previous && token.status === 'no_show' && (
                  <button className="recheck" onClick={recheck} disabled={isLoading}>
                    <RefreshCw />
                    {isLoading ? t.loading : t.recheck}
                  </button>
                )}
              </section>
              {waiting && (
                <dl className="facts">
                  <div>
                    <dt>{t.now}</dt>
                    <dd>
                      {status.current_token_number ? `#${status.current_token_number}` : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>{t.estimate}</dt>
                    <dd>{view.time}</dd>
                  </div>
                </dl>
              )}
            </>
          )}
        </div>
      )}
      {active && !stale && (
        <p className="automatic">
          <RefreshCw size={15} />
          {t.auto}
        </p>
      )}
      <Contact clinic={clinic} call={t.call} directions={t.directions} />
    </main>
  )
}
export default PatientPage
