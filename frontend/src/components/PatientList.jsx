import { useState, useMemo } from 'react'
import { Search, QrCode, ChevronDown, ChevronUp, ChevronRight } from 'lucide-react'
import { formatClock } from '../lib/datetime'
import PushBackPicker from './PushBackPicker'
import { matchesSearch } from '../lib/search'

const LIMIT = 25
export default function PatientList({ waiting, missed, onShare, onReturn, busy }) {
  const [search, setSearch] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [noShows, setNoShows] = useState(false)
  const [picker, setPicker] = useState(null)
  const rows = noShows ? missed : waiting
  // Preserve true queue positions when looking for a single token.
  const matches = useMemo(
    () =>
      rows
        .map((token, index) => ({ token, index }))
        .filter(({ token }) => matchesSearch(token, search)),
    [rows, search],
  )
  const querying = !!search.trim()
  const expandable = !noShows && !querying && rows.length > LIMIT
  const visible = expandable && !showAll ? matches.slice(0, LIMIT) : matches
  function selectGroup(value) {
    setNoShows(value)
    setPicker(null)
    setSearch('')
  }
  return (
    <section id="patients" tabIndex={-1} className="panel roster" aria-label="Patient queue">
      <div className="list-tools">
        <div className="tabs" role="group" aria-label="Patient status">
          <button aria-pressed={!noShows} onClick={() => selectGroup(false)}>
            Waiting <span>{waiting.length}</span>
          </button>
          <button aria-pressed={noShows} onClick={() => selectGroup(true)}>
            No shows <span>{missed.length}</span>
          </button>
        </div>
        <label className="search">
          <Search />
          <input
            type="search"
            aria-label="Search by name, token or phone"
            placeholder="Name, token or phone"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>
      <span className="sr-only" role="status">
        {matches.length} results
      </span>
      {!matches.length ? (
        <div className="empty-state">
          {querying ? (
            <>
              <p>No matching patients</p>
              <button className="link-button" onClick={() => setSearch('')}>
                Clear search
              </button>
            </>
          ) : noShows ? (
            'No missed visits today'
          ) : (
            'No patients waiting'
          )}
        </div>
      ) : (
        <>
          {!noShows && (
            <div className="queue-columns" aria-hidden="true">
              <span>Token</span>
              <span>Patient</span>
              <span>Issued</span>
              <span>Position</span>
              <span>Share</span>
            </div>
          )}
          <ul>
            {visible.map(({ token, index }) => (
              <li key={token.id}>
                {noShows ? (
                  <div className="missed-row">
                    <div>
                      <strong>#{token.token_number}</strong> {token.patient_name}
                    </div>
                    {picker === token.id ? (
                      <PushBackPicker
                        token={token}
                        disabled={busy}
                        onChoose={(t, n) => {
                          setPicker(null)
                          onReturn(t, n)
                        }}
                        onCancel={() => setPicker(null)}
                      />
                    ) : (
                      <button disabled={busy} onClick={() => setPicker(token.id)}>
                        Back to queue
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    className="queue-columns queue-row"
                    title="Share tracking link"
                    onClick={() => onShare(token)}
                  >
                    <strong>#{token.token_number}</strong>
                    <span className="row-name">
                      {token.patient_name}
                      {token.queue_position != null && <small>Moved back</small>}
                    </span>
                    <span className="row-time">
                      <span className="sr-only">Issued </span>
                      {formatClock(token.created_at) || '—'}
                    </span>
                    {index === 0 ? (
                      <span className="badge">Next</span>
                    ) : (
                      <span className="position">{index} ahead</span>
                    )}
                    <span className="row-icon">
                      <QrCode />
                      <ChevronRight size={15} />
                      <span className="sr-only">Share tracking link</span>
                    </span>
                  </button>
                )}
              </li>
            ))}
          </ul>
          {expandable && (
            <button className="link-button more" onClick={() => setShowAll(!showAll)}>
              {showAll ? (
                <>
                  <ChevronUp />
                  Show fewer
                </>
              ) : (
                <>
                  <ChevronDown />
                  Show all {rows.length} waiting
                </>
              )}
            </button>
          )}
        </>
      )}
    </section>
  )
}
