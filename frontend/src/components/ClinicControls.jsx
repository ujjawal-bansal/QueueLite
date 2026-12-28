import { useEffect, useState } from 'react'
import { Clock3, Copy, QrCode, UserCheck } from 'lucide-react'
import { Confirm, Dialog } from './UI'
import { formatClock } from '../lib/datetime'
import { useStaff } from '../lib/staff'
import { invitePatient } from '../api/queue'

function Invitation({ invite, slug, dismiss }) {
  const [qr, setQr] = useState('')
  const [copied, setCopied] = useState(false)
  const link = window.location.origin + '/join/' + encodeURIComponent(slug) + '#' + invite.code
  useEffect(() => {
    let live = true
    import('qrcode/lib/browser')
      .then(({ default: generator }) => generator.toDataURL(link, { width: 320, margin: 4 }))
      .then((value) => {
        if (live) setQr(value)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [link])
  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
    } catch {
      document.getElementById('invitation-url')?.select()
    }
  }
  return (
    <Dialog title="One patient invitation" onClose={dismiss}>
      <div className="invite-content">
        <p>
          Share privately with one patient. Expires at {formatClock(invite.expires_at)} IST.
          Check them in when they arrive.
        </p>
        {qr && <img src={qr} alt="Scan to register once" width="192" height="192" />}
        <label>
          Private registration link
          <input id="invitation-url" readOnly value={link} onFocus={(e) => e.target.select()} />
        </label>
        <button className="primary-button" onClick={copy}>
          <Copy />
          {copied ? 'Link copied' : 'Copy invitation'}
        </button>
      </div>
    </Dialog>
  )
}

export default function ClinicControls({ queue, slug, busy, onPolicy, onAction, onError }) {
  const reception = useStaff()?.role === 'reception'
  const [invite, setInvite] = useState(null)
  const [creating, setCreating] = useState(false)
  const [decision, setDecision] = useState(null)
  if (!Number.isInteger(queue.policy_version)) return null
  const arrivals = queue.tokens.filter((item) => item.status === 'reserved')
  const paused = !!queue.paused_until
  const closed = queue.registration_closed
  async function create() {
    setCreating(true)
    try {
      const invitation = await invitePatient(slug)
      if (!invitation?.code || !formatClock(invitation.expires_at))
        throw new Error('No invitation received. Please try again.')
      setInvite(invitation)
    } catch (error) {
      onError(error.message)
    } finally {
      setCreating(false)
    }
  }
  function confirm() {
    setDecision(null)
    if (decision.visit) onAction(decision.visit, 'cancel')
    else onPolicy(decision.action, decision.version)
  }
  const options = {
    pause: [
      'Pause for 15 min',
      'Calls will stop for 15 minutes. The current visit stays open.',
    ],
    resume: ['Resume calls', 'Staff can call the next patient again.'],
    close: [
      'Close registration',
      'Stop new registrations for today. Keep serving patients already registered.',
    ],
    open: [
      'Open registration',
      'Accept new registrations for today. Remote invitations still follow clinic hours and limits.',
    ],
    cancel: [
      'Cancel reservation',
      'This cannot be undone. The patient will see the cancellation on their ticket.',
    ],
  }
  return (
    <section className="panel clinic-controls" aria-label="Clinic controls">
      <div className="control-buttons">
        <button disabled={busy || creating || closed} onClick={create}>
          <QrCode />
          {creating ? 'Creating…' : 'Invite patient'}
        </button>
        {[paused ? 'resume' : 'pause', ...(reception ? [] : [closed ? 'open' : 'close'])].map(
          (action) => (
            <button
              key={action}
              disabled={busy || (action === 'open' && queue.at_capacity)}
              onClick={() => setDecision({ action, version: queue.policy_version })}
            >
              {options[action][0]}
            </button>
          ),
        )}
      </div>
      {paused && (
        <p role="status">
          <Clock3 /> Calls paused until {formatClock(queue.paused_until)}
        </p>
      )}
      {closed && (
        <p role="status">
          {queue.at_capacity ? 'Daily capacity reached' : 'Registration closed for today'}
        </p>
      )}
      {!closed && queue.daily_limit > 0 && (
        <p>
          {queue.tokens.length} of {queue.daily_limit} daily tokens issued
        </p>
      )}
      {!!arrivals.length && (
        <div className="arrival-list">
          <h2>Expected arrivals ({arrivals.length})</h2>
          <p>Check the name and number at reception. Only checked-in patients can be called.</p>
          {arrivals.map((visit) => (
            <div key={visit.id}>
              <strong>
                #{visit.token_number} · {visit.patient_name}
              </strong>
              <span>Mobile ending {visit.patient_phone.slice(-4)}</span>
              <div className="control-buttons">
                <button
                  className="primary-button"
                  disabled={busy}
                  onClick={() => onAction(visit, 'check-in')}
                >
                  <UserCheck />
                  Check in
                </button>
                <button
                  disabled={busy}
                  onClick={() => setDecision({ action: 'cancel', visit })}
                >
                  Cancel
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {decision && (
        <Confirm
          title={
            options[decision.action][0] +
            (decision.visit ? ' #' + decision.visit.token_number : '') +
            '?'
          }
          action={options[decision.action][0]}
          onCancel={() => setDecision(null)}
          onConfirm={confirm}
        >
          {options[decision.action][1]}
        </Confirm>
      )}
      {invite && <Invitation invite={invite} slug={slug} dismiss={() => setInvite(null)} />}
    </section>
  )
}
