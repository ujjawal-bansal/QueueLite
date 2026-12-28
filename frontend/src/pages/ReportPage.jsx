import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useStaff } from '../lib/staff'
import { getQueueToday, getStaffReport } from '../api/queue'
import StaffShell from '../components/StaffShell'
import { Loading, Notice } from '../components/UI'
import { Download } from 'lucide-react'
import '../styles/records.css'
import {
  consultMinutes,
  csvFilename,
  formatClock,
  formatMinutes,
  statusLabel,
  summariseDay,
  arrivalMetrics,
  toCsv,
  waitedMinutes,
} from '../lib/report'

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'done', label: 'Seen' },
  { key: 'no_show', label: 'No show' },
  { key: 'open', label: 'Still open' },
]

function matchesFilter(token, filter) {
  if (filter === 'all') {
    return true
  }

  if (filter === 'open') {
    return ['waiting', 'in_progress', 'reserved'].includes(token.status)
  }

  return token.status === filter
}

/**
 * The end-of-day record: every patient issued a token today, what happened to
 * them, and how long they waited.
 *
 * Named mode requests a fresh authorized snapshot for each download.
 */
function ReportPage() {
  const named = useStaff()?.via === 'named'
  const [exporting, setExporting] = useState(false)
  const { slug } = useParams()
  const mountedRef = useRef(false)
  const [queue, setQueue] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [filter, setFilter] = useState('all')

  const load = useCallback(async () => {
    try {
      const data = named ? await getStaffReport(slug) : await getQueueToday(slug)

      if (mountedRef.current) {
        setQueue(data)
        setLoadError('')
      }
    } catch (error) {
      if (mountedRef.current) {
        // The session can lapse mid-shift; reloading re-runs the auth gate.
        if (error.status === 401) {
          if (!error.namedAccess) window.location.reload()
          return
        }

        setLoadError(error.message)
      }
    } finally {
      if (mountedRef.current) {
        setIsLoading(false)
      }
    }
  }, [slug, named])

  useEffect(() => {
    mountedRef.current = true
    const id = window.setTimeout(load, 0)

    return () => {
      mountedRef.current = false
      window.clearTimeout(id)
    }
  }, [load])

  const tokens = useMemo(
    () => [...(queue?.tokens || [])].sort((a, b) => a.token_number - b.token_number),
    [queue],
  )
  const arrivals = useMemo(() => arrivalMetrics(tokens), [tokens])
  const summary = useMemo(() => summariseDay(tokens), [tokens])
  const visible = useMemo(
    () => tokens.filter((token) => matchesFilter(token, filter)),
    [tokens, filter],
  )

  async function handleExport() {
    let rows = tokens
    if (named) {
      setExporting(true)
      try {
        const data = await getStaffReport(slug, true)
        if (!mountedRef.current) return
        setQueue(data)
        setLoadError('')
        rows = [...data.tokens].sort((a, b) => a.token_number - b.token_number)
      } catch (error) {
        setLoadError(error.message)
        return
      } finally {
        setExporting(false)
      }
    }
    const blob = new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')

    link.href = url
    link.download = csvFilename(slug)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)

    // Freeing it immediately can cancel the download in some browsers.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <StaffShell title="Daily report" subtitle="Today’s visits and consultation times">
      {loadError && <Notice retry={load}>{loadError}</Notice>}
      {isLoading && <Loading>Loading today’s report…</Loading>}
      {queue && (
        <>
          <div className="panel report-summary">
            <section className="queue-stats" aria-label="Visit counts">
              <div>
                <p>Tokens</p>
                <strong>{summary.total}</strong>
              </div>
              <div>
                <p>Seen</p>
                <strong>{summary.seen}</strong>
              </div>
              <div>
                <p>No show</p>
                <strong>{summary.noShow}</strong>
              </div>
              <div>
                <p>Still open</p>
                <strong>{summary.open}</strong>
              </div>
            </section>

            <section className="report-meta" aria-label="Visit times">
              <div>
                <p>Typical wait</p>
                <strong>{formatMinutes(summary.medianWait)}</strong>
              </div>
              <div>
                <p>Longest wait</p>
                <strong>{formatMinutes(summary.longestWait)}</strong>
              </div>
              <div>
                <p>Median consult</p>
                <strong>{formatMinutes(summary.medianConsult)}</strong>
              </div>
              <div>
                <p>Median in clinic</p>
                <strong>{formatMinutes(summary.medianTimeInClinic)}</strong>
              </div>
              <div>
                <p>First token</p>
                <strong>{formatClock(summary.firstTokenAt) || '-'}</strong>
              </div>
              <div>
                <p>Last token</p>
                <strong>{formatClock(summary.lastTokenAt) || '-'}</strong>
              </div>
            </section>
          </div>
          {arrivals.remote || arrivals.measured ? (
            <section className="panel arrival-report">
              <h2>Arrival and waiting time</h2>
              <div className="report-meta">
                <div>
                  <p>Remote registrations</p>
                  <strong>
                    {arrivals.remote} of {tokens.length}
                  </strong>
                </div>
                <div>
                  <p>Awaiting arrival</p>
                  <strong>{arrivals.pending}</strong>
                </div>
                <div>
                  <p>Cancelled</p>
                  <strong>{arrivals.cancelled}</strong>
                </div>
                <div>
                  <p>Median before check-in</p>
                  <strong>{formatMinutes(arrivals.virtual)}</strong>
                </div>
                <div>
                  <p>Median on site</p>
                  <strong>{formatMinutes(arrivals.median)}</strong>
                </div>
                <div>
                  <p>90th percentile on site</p>
                  <strong>{formatMinutes(arrivals.p90)}</strong>
                </div>
              </div>
              <p>
                {arrivals.arrived} remote{' '}
                {arrivals.arrived === 1 ? 'patient has' : 'patients have'} checked in. We
                measured on-site waits for {arrivals.measured}{' '}
                {arrivals.measured === 1 ? 'visit' : 'visits'} with both a check-in and a call.
                Desk registration counts as arrival.
              </p>
              {arrivals.observed > 0 && (
                <p className="arrival-outcome">
                  <strong>
                    {arrivals.passed} of {arrivals.observed}
                  </strong>{' '}
                  recorded remote check-ins happened after a later number had been called.
                  {arrivals.passed > 0 && ' Late arrivals joined at the back.'}
                </p>
              )}
            </section>
          ) : null}
          <section className="panel report-register" aria-label="Visit register">
            <div className="report-controls">
              <div className="tabs" role="group" aria-label="Filter patients">
                {FILTERS.map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    className={
                      filter === option.key
                        ? 'report-filter report-filter-active'
                        : 'report-filter'
                    }
                    aria-pressed={filter === option.key}
                    onClick={() => setFilter(option.key)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                className="export-button"
                onClick={handleExport}
                disabled={exporting || tokens.length === 0}
              >
                <Download />
                Export all as CSV
              </button>
            </div>

            {visible.length === 0 ? (
              <p className="empty-state">
                {tokens.length === 0 ? 'No tokens issued today' : 'No patients in this group'}
              </p>
            ) : (
              <ul className="report-list" aria-label="Patients">
                {visible.map((token) => (
                  <li key={token.id} className={`report-row status-${token.status}`}>
                    <div className="report-row-main">
                      <strong>#{token.token_number}</strong>
                      <div className="report-row-who">
                        <span className="report-name">{token.patient_name}</span>
                        {/* Tappable: at end of day this is how staff follow up
                          with someone who did not turn up. */}
                        <a className="report-phone" href={`tel:+91${token.patient_phone}`}>
                          {token.patient_phone}
                        </a>
                      </div>
                      <span className={`status-pill status-pill-${token.status}`}>
                        {statusLabel(token.status)}
                      </span>
                    </div>

                    <dl className="report-row-times">
                      <div>
                        <dt>Issued</dt>
                        <dd>{formatClock(token.created_at) || '-'}</dd>
                      </div>
                      <div>
                        <dt>Called</dt>
                        <dd>{formatClock(token.called_in_at) || '-'}</dd>
                      </div>
                      <div>
                        <dt>Waited</dt>
                        <dd>{formatMinutes(waitedMinutes(token))}</dd>
                      </div>
                      <div>
                        <dt>With doctor</dt>
                        <dd>{formatMinutes(consultMinutes(token))}</dd>
                      </div>
                    </dl>
                  </li>
                ))}
              </ul>
            )}

            <p className="dashboard-footer" role="status">
              Showing {visible.length} of {tokens.length} tokens issued today.
            </p>
          </section>
        </>
      )}
    </StaffShell>
  )
}

export default ReportPage
