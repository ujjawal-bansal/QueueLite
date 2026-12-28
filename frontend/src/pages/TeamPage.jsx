import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Clock3, RefreshCw, UserPlus, Users } from 'lucide-react'
import { getTeam, manageStaff } from '../api/queue'
import { formatClock } from '../lib/datetime'
import { Confirm, Dialog, Loading, Notice } from '../components/UI'
import StaffShell from '../components/StaffShell'
import '../styles/team.css'

const actions = {
  sign_in: 'Signed in',
  sign_out: 'Signed out',
  activated: 'Activated access and signed in',
  account_create: 'Created account',
  account_reset: 'Reset access',
  account_disable: 'Disabled account',
  register: 'Issued token',
  invite: 'Created a private invitation',
  'check-in': 'Checked in patient',
  'push-back': 'Moved back in line',
  call_next: 'Called next patient',
  call_explicit: 'Called a specific token',
  done: 'Completed visit',
  waiting: 'Restored to queue',
  no_show: 'Marked no-show',
  cancelled: 'Cancelled reservation',
  follow_up: 'Scheduled follow-up',
  follow_up_completed: 'Completed follow-up',
  follow_up_cancelled: 'Cancelled follow-up',
  follow_ups_view: 'Opened follow-ups',
  report_view: 'Opened daily report',
  report_export: 'Requested CSV export',
  close: 'Closed registration',
  open: 'Reopened registration',
  pause: 'Paused calls',
  resume: 'Resumed calls',
}
const states = {
  active: 'Active',
  pending: 'Awaiting setup',
  expired: 'Code expired',
  disabled: 'Disabled',
}
const eventDate = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

function SetupCode({ setup, close }) {
  const [copied, setCopied] = useState('')
  useEffect(() => {
    const timer = setTimeout(close, 120000)
    return () => clearTimeout(timer)
  }, [close])
  async function copy() {
    try {
      await navigator.clipboard.writeText(setup.code)
      setCopied('Copied. Clear the clipboard after sharing.')
    } catch {
      setCopied('Select and copy the code above.')
    }
  }
  return (
    <Dialog title="One-time setup code" onClose={close}>
      <p>
        Give this privately to <strong>{setup.username}</strong>. It expires at{' '}
        {formatClock(setup.expires_at)} IST.
      </p>
      <code className="setup-code">{setup.code}</code>
      <p>
        On the staff sign-in page, choose “Use a setup or reset code”. This code is shown once
        and hides in two minutes.
      </p>
      <p role="status">{copied}</p>
      <div className="actions">
        <button onClick={copy}>Copy code</button>
        <button className="primary-button" onClick={close}>
          Done
        </button>
      </div>
    </Dialog>
  )
}

function Activity({ events }) {
  return (
    <section className="panel team-panel" aria-labelledby="history-title">
      <h2 id="history-title">
        <Clock3 /> Recent activity
      </h2>
      <p>Latest 100 actions · India time</p>
      {!events.length && <p>No activity yet.</p>}
      <ol className="activity-log">
        {events.map((item, index) => (
          <li key={index}>
            <div>
              <strong>{item.actor}</strong>
              <span>
                {actions[item.action] || item.action}
                {item.colleague && <b> · {item.colleague}</b>}
                {item.token_number && (
                  <b>
                    {' '}
                    · #{item.token_number} ({item.token_day})
                  </b>
                )}
              </span>
            </div>
            <time dateTime={item.happened_at}>
              {formatClock(item.happened_at)}
              <br />
              {eventDate.format(new Date(item.happened_at))}
            </time>
          </li>
        ))}
      </ol>
    </section>
  )
}

export default function TeamPage() {
  const { slug } = useParams()
  const [team, setTeam] = useState(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [id, setId] = useState('')
  const [decision, setDecision] = useState(null)
  const [setup, setSetup] = useState(null)
  const hide = useCallback(() => setSetup(null), [])
  const refresh = useCallback(async () => {
    setPending(true)
    try {
      const snapshot = await getTeam(slug)
      setTeam(snapshot)
      setError('')
    } catch (reason) {
      setError(reason.message)
    } finally {
      setPending(false)
    }
  }, [slug])
  useEffect(() => {
    const timer = setTimeout(refresh, 0)
    return () => clearTimeout(timer)
  }, [refresh])
  async function change({ username, action, revision }) {
    setDecision(null)
    setPending(true)
    setError('')
    try {
      const result = await manageStaff(slug, username, action, revision)
      if (result.code) setSetup(result)
      if (action === 'create') setId('')
      await refresh()
    } catch (reason) {
      setError(
        reason.status === 0
          ? 'Could not confirm the change. Refresh before retrying. Reset access if a code was lost.'
          : reason.message,
      )
    } finally {
      setPending(false)
    }
  }
  const disabling = decision?.action === 'disable'
  return (
    <StaffShell
      title="Staff access"
      subtitle="Manage reception accounts and review desk activity."
    >
      {error && (
        <Notice retry={pending ? undefined : refresh} label="Refresh">
          {error}
        </Notice>
      )}
      {!team && pending && <Loading>Loading staff access…</Loading>}
      {team && (
        <div className="team-grid">
          <section className="panel team-panel" aria-labelledby="reception-title">
            <div className="team-heading">
              <h2 id="reception-title">
                <Users /> Reception
              </h2>
              <button disabled={pending} onClick={refresh}>
                <RefreshCw /> Refresh
              </button>
            </div>
            <p>
              Reception can run the queue and manage follow-ups. Only the manager can change
              accounts, open or close registration and export reports.
            </p>
            <form
              onSubmit={(event) => {
                event.preventDefault()
                change({ username: id, action: 'create' })
              }}
            >
              <label>
                <span>New staff ID</span>
                <input
                  value={id}
                  placeholder="e.g. desk.asha"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  minLength={3}
                  maxLength={32}
                  pattern="[a-z][a-z0-9._\-]{2,31}"
                  aria-describedby="staff-guidance"
                  onChange={(event) => setId(event.target.value.toLowerCase())}
                />
              </label>
              <button className="primary-button" disabled={pending}>
                <UserPlus /> Add staff
              </button>
              <p id="staff-guidance">
                Start with a letter. Use 3–32 lowercase letters, numbers, dots, hyphens or
                underscores. Give each person a unique ID.
              </p>
            </form>
            {!team.accounts.length && <p>No reception accounts yet.</p>}
            <ul className="team-accounts">
              {team.accounts.map((account) => (
                <li key={account.username}>
                  <div>
                    <strong>{account.username}</strong>
                    <span className={'account-state ' + account.state}>
                      {states[account.state]}
                    </span>
                  </div>
                  <div>
                    <button
                      disabled={pending}
                      onClick={() => setDecision({ ...account, action: 'reset' })}
                    >
                      {account.state === 'disabled' ? 'Enable access' : 'Reset access'}
                    </button>
                    {account.state !== 'disabled' && (
                      <button
                        disabled={pending}
                        onClick={() => setDecision({ ...account, action: 'disable' })}
                      >
                        Disable
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
          <Activity events={team.events} />
        </div>
      )}
      {setup && <SetupCode setup={setup} close={hide} />}
      {decision && (
        <Confirm
          title={(disabling ? 'Disable ' : 'Issue a new code for ') + decision.username + '?'}
          action={disabling ? 'Disable account' : 'Issue new code'}
          danger={disabling}
          onConfirm={() => change(decision)}
          onCancel={() => setDecision(null)}
        >
          {disabling
            ? 'This person will be signed out on every device. Their activity history stays available.'
            : 'This signs the person out everywhere and cancels their old passphrase and setup code. Give the new code only to the same person.'}
        </Confirm>
      )}
    </StaffShell>
  )
}
