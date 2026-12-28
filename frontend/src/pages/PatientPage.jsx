import { useCallback, useState } from 'react'
import { ArrivalPlan, Mute } from '../components/ArrivalPlan'
import { windowLabel } from '../lib/arrival'
import { useLocation, useParams } from 'react-router-dom'
import usePublicQueue from '../hooks/usePublicQueue'
import { validTicket } from '../lib/publicQueue'
import { getTokenStatus } from '../api/queue'
import { Languages, RefreshCw } from 'lucide-react'
import { Brand, Contact, Identity, Loading, Notice } from '../components/UI'
import { earlierVisit, messages, patientView } from '../lib/patient'
import '../styles/patient.css'
import { formatClock } from '../lib/datetime'

function isPrevious(data, updated) {
  return data?.token?.status !== 'done' && earlierVisit(data?.token?.created_at, updated)
}

// A missed visit may be restored by staff. Stop polling it until the
// patient explicitly checks again. Distant visits keep their slower cadence.
function nextDelay(data, updated) {
  const status = data.token.status
  if (
    status === 'done' ||
    status === 'cancelled' ||
    status === 'no_show' ||
    isPrevious(data, updated)
  )
    return 0
  const patientsAhead = data.patients_ahead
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
  const location = useLocation()
  const [language, setLanguage] = useState(location.state?.lang === 'hi' ? 'hi' : 'en')
  const read = useCallback(
    async (options) => {
      const data = await getTokenStatus(slug, tokenId, options)
      if (!validTicket(data, tokenId, slug)) throw new Error('Invalid ticket')
      return data
    },
    [slug, tokenId],
  )
  const {
    data: status,
    updated,
    error: loadError,
    loading: isLoading,
    retrying,
    retry: recheck,
  } = usePublicQueue(read, nextDelay)

  const t = messages[language]
  const other = language === 'en' ? 'hi' : 'en'
  const { clinic, token } = status || {}
  const previous = isPrevious(status, updated)
  const waiting = !previous && ['reserved', 'waiting'].includes(token?.status)
  const active = !previous && (waiting || token?.status === 'in_progress')
  const person = token?.patient_name?.trim().split(/\s+/)[0]
  const view = previous
    ? { title: t.previous, note: t.previousNote }
    : waiting && status.paused_until
      ? { title: t.pause(formatClock(status.paused_until)), note: t.pauseNote, time: t.ask }
      : token &&
        patientView(
          status,
          language,
          windowLabel(status) || formatClock(status.estimated_ready_at),
        )
  const stale = Boolean(loadError || status?.queue_read_only || (token && retrying))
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
        <Notice
          label={t.retry}
          retry={retrying || isLoading || loadError === 'offline' ? null : recheck}
        >
          {token
            ? status.queue_read_only
              ? t.stale
              : `${t.stale} ${t.updated(formatClock(updated))}`
            : loadError === 404
              ? t.missing
              : t.offline}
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
                    <dd className="estimate-time">{view.time}</dd>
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
          <span>
            {t.auto} · {t.updated(formatClock(updated))}
          </span>
        </p>
      )}
      {!previous && token?.status === 'reserved' && (
        <ArrivalPlan
          status={status}
          lang={language}
          stale={stale}
          initialTravel={location.state?.travel}
        />
      )}
      {active && !stale && token?.notify_allowed && (
        <Mute slug={slug} id={tokenId} lang={language} onChange={recheck} />
      )}
      <Contact clinic={clinic} call={t.call} directions={t.directions} />
    </main>
  )
}
export default PatientPage
