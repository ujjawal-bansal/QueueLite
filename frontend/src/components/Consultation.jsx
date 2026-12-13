import { useState } from 'react'
import { Check, UserRoundX, ArrowRight, Stethoscope, MoveRight } from 'lucide-react'
import { Confirm } from './UI'
import { visitUnchanged } from '../lib/queueState'

export default function Consultation({ active, next, busy, paused, onAction, onCall }) {
  const [confirm, setConfirm] = useState(null)
  // A poll can replace either patient while the confirmation is open.
  const changed =
    confirm &&
    (!active ||
      !visitUnchanged([active], confirm.active) ||
      confirm.next !== next?.id ||
      busy ||
      paused)
  function call() {
    if (active) setConfirm({ active, next: next.id })
    else onCall()
  }
  return (
    <section className="serving-panel" aria-label="Consultation">
      <div className="current">
        <p className="eyebrow">
          <Stethoscope />
          Now serving
        </p>
        <div className="who" aria-live="polite">
          {active ? (
            <>
              <strong>#{active.token_number}</strong>
              <span>{active.patient_name}</span>
            </>
          ) : (
            <span>Between visits</span>
          )}
        </div>
        <div className="visit-actions">
          <button disabled={busy || !active} onClick={() => onAction(active, 'done')}>
            <Check />
            Done
          </button>
          <button disabled={busy || !active} onClick={() => onAction(active, 'no-show')}>
            <UserRoundX />
            No show
          </button>
        </div>
      </div>
      <div className="next">
        <p className="eyebrow">
          <MoveRight />
          Up next
        </p>
        <div className="who" aria-live="polite">
          {next ? (
            <>
              <strong>#{next.token_number}</strong>
              <span>{next.patient_name}</span>
            </>
          ) : (
            <span>Nobody waiting</span>
          )}
        </div>
        <button className="call" disabled={busy || !next || paused} onClick={call}>
          {paused
            ? 'Calls paused'
            : busy
              ? 'Updating…'
              : active
                ? 'Finish & call next'
                : 'Call next'}
          <ArrowRight />
        </button>
      </div>
      {confirm && (
        <Confirm
          title={changed ? 'Queue changed' : 'Finish this visit and call next?'}
          action={changed ? 'Review queue' : 'Finish & call next'}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null)
            if (!changed) onCall()
          }}
        >
          {changed
            ? 'Review the latest queue before calling anyone.'
            : `This closes #${active.token_number} and calls the first waiting patient. To schedule a follow-up, go back and choose Done.`}
        </Confirm>
      )}
    </section>
  )
}
