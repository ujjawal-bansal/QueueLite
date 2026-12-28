import ClinicControls from '../components/ClinicControls'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  addPatient,
  callNext,
  changeToken,
  updatePolicy,
  getQueueToday,
  addFollowUp,
  onRetry,
} from '../api/queue'
import TokenHandoff from '../components/TokenHandoff'
import {
  CalendarCheck,
  CheckCheck,
  Clock3,
  Users,
  Ticket,
  UserRoundX,
  Undo2,
} from 'lucide-react'
import { activeMatches, nameKey, newMatches, registrationId } from '../lib/registration'
import { formatClock, formatDayDate } from '../lib/datetime'
import StaffShell from '../components/StaffShell'
import { Identity, Dialog, Notice, Loading } from '../components/UI'
import Registration from '../components/Registration'
import Consultation from '../components/Consultation'
import PatientList from '../components/PatientList'
import '../styles/desk.css'
import FollowUpPrompt from '../components/FollowUpPrompt'
import {
  addTokenToQueue,
  sameCall,
  setTokenStatus,
  updateToken,
  visitUnchanged,
  waitingInOrder,
} from '../lib/queueState'

const POLL_INTERVAL_MS = 9000

function formatSlug(slug) {
  return slug
    .split('-')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

function getClinicDetails(queue, slug) {
  const clinic = queue?.clinic || {}

  return {
    // The slug is the last resort, for the moment before the first load lands
    // or if it fails: "Dev Eye Care" reads better than an empty header.
    name: clinic.name || formatSlug(slug),
    // Filler text like "Doctor details unavailable" is noise on a screen the
    // front desk stares at all day; show nothing when there is nothing to say.
    doctor: clinic.doctor_name || '',
    // Not shown on the dashboard - these go into the message the desk sends a
    // patient who is not standing at the counter.
    address: clinic.address || '',
    phone: clinic.phone || '',
    mapsUrl: clinic.maps_url || '',
  }
}

// Network loss, a gateway failure or an unreadable success response
// can follow a write which the server has already committed.
function mayHaveSucceeded(error) {
  return error.status < 300 || error.status >= 500 || error.status === 408
}

function validateForm(form) {
  const errors = {}
  const patientName = form.patientName.trim()
  const patientPhone = form.patientPhone.trim()

  if (patientName.length < 2) {
    errors.patientName = 'Enter at least 2 characters'
  }

  if (!/^\d{10}$/.test(patientPhone)) {
    errors.patientPhone = 'Enter exactly 10 digits'
  }

  return errors
}

// The session cookie can expire mid-shift; reloading re-runs the auth gate.
function handleAuthLoss(error) {
  if (error.status === 401) {
    if (!error.namedAccess) window.location.reload()
    return true
  }

  return false
}

function StaffDashboard() {
  const { slug } = useParams()
  const polling = useRef(false)
  const mountedRef = useRef(false)
  const successTimerRef = useRef(null)
  const undoTimerRef = useRef(null)
  const [queue, setQueue] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [form, setForm] = useState({ patientName: '', patientPhone: '' })
  const [formErrors, setFormErrors] = useState({})
  const [unconfirmed, setUnconfirmed] = useState(null)
  const [confirmRetry, setConfirmRetry] = useState(null)
  const [isAdding, setIsAdding] = useState(false)
  const [successMessage, setSuccessMessage] = useState('')
  const [actionError, setActionError] = useState('')
  const [issuedToken, setIssuedToken] = useState(null)
  const [pendingTokenId, setPendingTokenId] = useState(null)
  const [undoOffer, setUndoOffer] = useState(null)
  const [retryState, setRetryState] = useState({ retrying: false, attempt: 0, total: 0 })
  // The visit just marked done, while the doctor's instruction is still fresh.
  const [followUpFor, setFollowUpFor] = useState(null)
  const [isSavingFollowUp, setIsSavingFollowUp] = useState(false)
  const [followUpError, setFollowUpError] = useState('')
  const nameInputRef = useRef(null)
  const queueRevision = useRef(0)
  // A poll that lands while a write is still in flight cannot be trusted: it
  // may already contain the row the write is about to report, or may predate
  // it. Either way the optimistic update is about to apply on top.
  const mutationsInFlightRef = useRef(0)

  // Ignore overlapping polls even after a lost reply. A fresh read must
  // confirm the outcome before another patient is called or moved.
  function finishMutation() {
    queueRevision.current += 1
    mutationsInFlightRef.current -= 1
  }

  const loadQueue = useCallback(
    async ({ silent = false } = {}) => {
      if (polling.current || mutationsInFlightRef.current) return
      polling.current = true
      if (!silent) {
        setIsLoading(true)
      }

      const revision = queueRevision.current

      try {
        const data = await getQueueToday(slug)

        if (!mountedRef.current) {
          return
        }

        // A poll begun before the last action carries pre-action data.
        if (revision !== queueRevision.current) {
          return
        }

        // A write is still running. Its response is the authority on what
        // changed, and applying this in the meantime double-counts the row the
        // write is about to add.
        if (mutationsInFlightRef.current > 0) {
          return
        }

        setQueue(data)
        setLoadError('')
      } catch (error) {
        if (!mountedRef.current || handleAuthLoss(error)) {
          return
        }

        if (revision === queueRevision.current && !mutationsInFlightRef.current) {
          setLoadError(error.message)
        }
      } finally {
        polling.current = false
        if (mountedRef.current && !silent) {
          setIsLoading(false)
        }
      }
    },
    [slug],
  )

  useEffect(() => {
    mountedRef.current = true
    const initialLoadId = window.setTimeout(() => {
      loadQueue()
    }, 0)

    const refreshVisibleDesk = () => {
      if (document.visibilityState === 'visible') loadQueue({ silent: true })
    }
    const intervalId = window.setInterval(refreshVisibleDesk, POLL_INTERVAL_MS)
    document.addEventListener('visibilitychange', refreshVisibleDesk)

    return () => {
      mountedRef.current = false
      window.clearTimeout(initialLoadId)
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', refreshVisibleDesk)
      window.clearTimeout(successTimerRef.current)
      window.clearTimeout(undoTimerRef.current)
    }
  }, [loadQueue])

  useEffect(() => onRetry(setRetryState), [])

  const clinic = useMemo(() => getClinicDetails(queue, slug), [queue, slug])
  const servingToken = useMemo(
    () => (queue?.tokens || []).find((token) => token.status === 'in_progress'),
    [queue],
  )
  const todayTotals = useMemo(() => {
    const tokens = queue?.tokens || []

    return {
      seen: tokens.filter((token) => token.status === 'done').length,
      noShow: tokens.filter((token) => token.status === 'no_show').length,
      total: tokens.length,
    }
  }, [queue])
  const waitingTokens = useMemo(() => waitingInOrder(queue?.tokens || []), [queue])
  const noShowTokens = useMemo(
    () =>
      (queue?.tokens || [])
        .filter((token) => token.status === 'no_show')
        .sort((a, b) => a.token_number - b.token_number),
    [queue],
  )
  // How long the last stretch of patients actually took, so the desk can tell a
  // patient when to come back rather than guessing.
  const pace = queue?.minutes_per_patient
  // Worth saying out loud: an estimate carried over from last week is a
  // different thing from one measured this morning, and the desk is the one
  // repeating it to patients.
  const paceNote =
    {
      clinic: 'Based on the clinic average.',
      today: 'Based on today’s call times.',
      history: 'Based on recent days.',
      default: 'Based on the clinic average.',
    }[queue?.pace_source] || ''
  const reminderLead = queue?.reminder_lead_patients ?? 0
  // Only worth mentioning if a message can actually be delivered.
  const autoReminders = Boolean(queue?.auto_reminders)
  const nextToken = waitingTokens[0]

  // For a lost reply, show only newly issued matches. Otherwise flag
  // matching active visits, including those created on another desk.
  const retryingRegistration =
    unconfirmed &&
    unconfirmed.form.patientPhone === form.patientPhone &&
    nameKey(unconfirmed.form.patientName) === nameKey(form.patientName)
  const candidates = retryingRegistration
    ? newMatches(queue?.tokens || [], unconfirmed)
    : activeMatches(queue?.tokens || [], form)
  const recovered = candidates.length === 1 ? candidates[0] : null

  async function verifyQueue(reportFailure = setLoadError) {
    try {
      const latest = await getQueueToday(slug, { verify: true })
      if (!mountedRef.current) return null
      setQueue(latest)
      setLoadError('')
      if (latest.queue_read_only) return null
      if (document.visibilityState === 'hidden') {
        reportFailure(
          'The desk was hidden. No change was sent. Review the queue and try again.',
        )
        return null
      }
      return latest
    } catch (error) {
      if (mountedRef.current && !handleAuthLoss(error)) {
        reportFailure('Could not verify the queue. No change was sent. Please try again.')
      }
      return null
    }
  }

  function clearRegistration() {
    setUnconfirmed(null)
    setForm({ patientName: '', patientPhone: '' })
    setFormErrors({})
    nameInputRef.current?.focus()
  }

  function updateFormField(field, value) {
    setForm((currentForm) => ({ ...currentForm, [field]: value }))
    setFormErrors((currentErrors) => ({ ...currentErrors, [field]: '', form: '' }))
  }

  function handleAddPatient(event) {
    event.preventDefault()

    if (isAdding || pendingTokenId || mutationsInFlightRef.current) return
    const errors = validateForm(form)
    setFormErrors(errors)

    if (Object.keys(errors).length > 0) {
      event.currentTarget
        .querySelector(errors.patientName ? 'input[type=text]' : 'input[type=tel]')
        ?.focus()
      return
    }

    if (retryingRegistration || candidates.length) {
      setConfirmRetry(candidates)
      return
    }
    submitRegistration()
  }

  async function submitRegistration(approved = null) {
    setConfirmRetry(null)
    if (isAdding || pendingTokenId || mutationsInFlightRef.current) return
    setIsAdding(true)
    setActionError('')
    setSuccessMessage('')
    mutationsInFlightRef.current += 1

    // Preserve a key across an uncertain response. A separate, reviewed visit
    // gets a fresh key only after staff saw the matching registration.
    const requestId =
      retryingRegistration && !approved?.length ? unconfirmed.requestId : registrationId()
    let latest
    try {
      latest = await verifyQueue((message) => setFormErrors({ form: message }))
      if (!latest) return
      const matches = retryingRegistration
        ? newMatches(latest.tokens, unconfirmed)
        : activeMatches(latest.tokens, form)
      // Confirmation applies only to the matches actually shown to staff.
      if (matches.some((item) => !approved?.some((previous) => previous.id === item.id))) {
        setConfirmRetry(matches)
        return
      }
      const token = await addPatient(slug, form.patientName.trim(), form.patientPhone.trim(), {
        request_id: requestId,
        separate: !!approved?.length,
        notify_allowed: Boolean(form.notify),
      })

      if (!mountedRef.current) {
        return
      }

      setQueue((currentQueue) => addTokenToQueue(currentQueue, token))

      clearRegistration()
      setIssuedToken(token)

      // The number alone is not what the patient asks at the desk - they ask
      // how long, and by #80 that answer is the whole point of the queue.
      const readyAt = formatClock(token.estimated_ready_at)

      if (token.estimate_after_closing) {
        // Said while the patient is still at the counter, which is the only
        // moment the desk can offer them tomorrow morning instead.
        setSuccessMessage(
          `Token #${token.token_number} - ${token.patients_ahead} ahead, likely past closing`,
        )
      } else {
        setSuccessMessage(
          readyAt && token.patients_ahead > 0
            ? `Token #${token.token_number} - around ${readyAt}, ${token.patients_ahead} ahead`
            : `Token #${token.token_number} assigned`,
        )
      }
      window.clearTimeout(successTimerRef.current)
      successTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) {
          setSuccessMessage('')
        }
      }, 4000)
    } catch (error) {
      if (mountedRef.current && !handleAuthLoss(error)) {
        if (mayHaveSucceeded(error)) {
          setUnconfirmed({
            form,
            requestId,
            knownIds: new Set(latest.tokens.map((token) => token.id)),
            error: error.message,
          })
        } else {
          setFormErrors({ form: error.message })
        }
      }
    } finally {
      finishMutation()

      if (mountedRef.current) {
        setIsAdding(false)
      }
    }
  }

  async function setPolicy(action, version) {
    if (mutationsInFlightRef.current) return
    mutationsInFlightRef.current++
    setPendingTokenId('policy')
    setActionError('')
    try {
      await updatePolicy(slug, action, version)
      await verifyQueue()
    } catch (error) {
      if (mountedRef.current && !handleAuthLoss(error))
        setLoadError('Check clinic availability before continuing.')
    } finally {
      finishMutation()
      if (mountedRef.current) setPendingTokenId(null)
    }
  }

  // Validate the visible selection, then send identities and revisions for
  // the database to check again while holding the clinic write lock.
  async function changeVisit(token, action, places) {
    if (!token || loadError || isAdding || pendingTokenId || mutationsInFlightRef.current)
      return
    const optimistic = { done: 'done', 'no-show': 'no_show', restore: 'waiting' }[action]

    setActionError('')
    setSuccessMessage('')
    setPendingTokenId(token.id)
    mutationsInFlightRef.current += 1
    let latest
    try {
      latest = await verifyQueue()
      if (!latest) return
      const valid =
        action === 'call'
          ? sameCall(latest.tokens, servingToken, token)
          : visitUnchanged(latest.tokens, token)
      if (!valid) {
        setUndoOffer(null)
        setActionError('Queue changed. Review the updated list. No change was sent.')
        return
      }

      // Wait for confirmation of a call so the desk never announces a guess.
      if (optimistic) setQueue(setTokenStatus(latest, token.id, optimistic))
      const updated = await (action === 'call'
        ? callNext(slug, token, servingToken)
        : changeToken(slug, token, action === 'return' ? 'push-back' : action, places))
      if (!mountedRef.current) return

      setUndoOffer(null)
      if (updated.id !== token.id) {
        // Another desk may still act between our read and the server's
        // decision. Identify the actual call and require a new snapshot.
        if (action === 'call' && updated.status === 'in_progress') {
          setQueue(updateToken(latest, updated))
          setLoadError(
            `The clinic called #${updated.token_number} instead of #${token.token_number}. Refresh to check the order.`,
          )
        } else {
          setQueue(latest)
          setLoadError('The clinic returned a different token. Refresh before continuing.')
        }
        return
      }
      const confirmed = updateToken(latest, updated)
      setQueue(confirmed)
      if (action === 'done') setFollowUpFor(updated)
      if (action === 'no-show' || action === 'done') {
        setUndoOffer({ token: updated, action })
        window.clearTimeout(undoTimerRef.current)
        undoTimerRef.current = window.setTimeout(() => {
          if (mountedRef.current) setUndoOffer(null)
        }, 8000)
      }
      if (action === 'check-in' || action === 'cancel') {
        setSuccessMessage(
          '#' +
            token.token_number +
            (action === 'check-in' ? ' checked in' : ' reservation cancelled'),
        )
      }
      if (action === 'return') {
        // A short queue can have fewer patients than the chosen delay.
        const ahead = waitingInOrder(confirmed.tokens).findIndex(
          (item) => item.id === updated.id,
        )
        const position =
          ahead > 0 ? `${ahead} ${ahead === 1 ? 'patient' : 'patients'} ahead` : 'Next in line'
        setSuccessMessage(`#${updated.token_number} back in queue · ${position}`)
        window.clearTimeout(successTimerRef.current)
        successTimerRef.current = window.setTimeout(() => {
          if (mountedRef.current) setSuccessMessage('')
        }, 3000)
      }
    } catch (error) {
      if (!mountedRef.current || handleAuthLoss(error)) return
      if (latest) setQueue(latest)
      if (mayHaveSucceeded(error)) {
        setLoadError(
          'The last action may have succeeded. Refresh the queue before acting again.',
        )
      } else if (error.status === 409 || error.status === 404) {
        setLoadError('The queue changed during this action. Refresh before continuing.')
      } else {
        setActionError(error.message)
      }
    } finally {
      finishMutation()
      if (mountedRef.current) setPendingTokenId(null)
    }
  }

  async function handleSaveFollowUp(token, days, note) {
    if (isSavingFollowUp || mutationsInFlightRef.current) return
    mutationsInFlightRef.current += 1
    setIsSavingFollowUp(true)
    setFollowUpError('')

    try {
      const latest = await verifyQueue(setFollowUpError)
      if (!latest) return
      if (!visitUnchanged(latest.tokens, token)) {
        setFollowUpError('This visit or follow-up changed. Check the record before scheduling.')
        setUndoOffer(null)
        return
      }
      const result = await addFollowUp(slug, token.id, days, note)
      const due = formatDayDate(result?.due_on, { year: 'numeric' })

      if (mountedRef.current) {
        setUndoOffer(null)
        setFollowUpFor(null)
        setFollowUpError('')
        setSuccessMessage(
          due
            ? `#${token.token_number} follow-up scheduled for ${due}`
            : `#${token.token_number} to return in ${days} ${days === 1 ? 'day' : 'days'}`,
        )
        window.clearTimeout(successTimerRef.current)
        successTimerRef.current = window.setTimeout(() => {
          if (mountedRef.current) {
            setSuccessMessage('')
          }
        }, 4000)
      }
    } catch (error) {
      // Reported inside the follow-up panel, beside the thing that failed, and
      // the panel stays open so the note and interval are not lost to a retry.
      if (mountedRef.current && !handleAuthLoss(error)) {
        setFollowUpError(error.message)
      }
    } finally {
      finishMutation()
      if (mountedRef.current) {
        setIsSavingFollowUp(false)
      }
    }
  }

  async function handleUndo() {
    // The action that produced this offer has already finished, so a lingering
    // pending flag must not swallow the undo.
    if (!undoOffer || pendingTokenId || isAdding) {
      return
    }

    const { token } = undoOffer
    setFollowUpFor(null)
    setFollowUpError('')
    setUndoOffer(null)
    await changeVisit(token, 'restore')
  }

  const busy = Boolean(pendingTokenId || queue?.queue_read_only) || isAdding
  function skipFollowUp() {
    setFollowUpFor(null)
    setFollowUpError('')
  }
  const undo = undoOffer && (
    <div className="undo" role="status">
      <span>
        #{undoOffer.token.token_number} marked{' '}
        {undoOffer.action === 'done' ? 'done' : 'as no show'}
      </span>
      <button
        className="link-button"
        disabled={busy || !!loadError || isSavingFollowUp}
        onClick={handleUndo}
      >
        <Undo2 />
        Undo
      </button>
    </div>
  )
  return (
    <StaffShell
      title={<Identity name={clinic.name} doctor={clinic.doctor} />}
      status={
        <span className={loadError || retryState.retrying || queue?.queue_read_only ? 'badge warning' : 'badge'}>
          {loadError || retryState.retrying
            ? 'Reconnecting'
            : queue
              ? queue.queue_read_only ? 'Read only' : 'Live queue'
              : 'Connecting'}
        </span>
      }
    >
      {retryState.retrying && (
        <p className="notice" role="status">
          Reconnecting to the clinic. Attempt {retryState.attempt} of {retryState.total}. Please
          wait before trying again.
        </p>
      )}
      {loadError && (
        <Notice
          label={queue ? 'Refresh queue' : 'Try again'}
          retry={() => loadQueue({ silent: !!queue })}
        >
          {queue ? 'Updates interrupted. Showing the last known queue. ' : ''}
          {loadError}
        </Notice>
      )}
      {queue?.queue_read_only && (
        <Notice>Queue updates are paused. Ask the administrator to complete database migration 007.</Notice>
      )}
      {actionError && <Notice>{actionError}</Notice>}
      {isLoading && !queue && <Loading>Loading today’s queue…</Loading>}
      {queue && (
        <div className="desk-grid">
          <div className="desk-top">
            <Consultation
              paused={queue.queue_read_only || !!queue.paused_until}
              active={servingToken}
              next={nextToken}
              onAction={changeVisit}
              onCall={() => changeVisit(nextToken, 'call')}
              busy={busy || !!loadError}
            />
            {!followUpFor && undo}
            <ClinicControls
              queue={queue}
              slug={slug}
              busy={busy || !!loadError}
              onAction={changeVisit}
              onError={setActionError}
              onPolicy={setPolicy}
            />
            <a className="jump-to-list" href="#patients">
              View waiting list ({waitingTokens.length}) ↓
            </a>
            {successMessage && !issuedToken && (
              <p className="success" role="status">
                {successMessage}
              </p>
            )}
          </div>
          <aside className="desk-side" aria-label="Registration and daily totals">
            <Registration
              form={form}
              errors={formErrors}
              inputRef={nameInputRef}
              busy={busy || !!queue.registration_closed}
              messaging={queue.messaging_enabled}
              adding={isAdding}
              readOnly={queue.queue_read_only}
              update={updateFormField}
              onSubmit={handleAddPatient}
              recovery={
                retryingRegistration || candidates.length
                  ? { error: unconfirmed?.error, recovered, multiple: candidates.length > 1 }
                  : null
              }
              onReview={setIssuedToken}
              onClear={clearRegistration}
            />
            <section className="panel totals">
              <h2>Today’s overview</h2>
              <dl>
                <div>
                  <dt>
                    <Ticket />
                    Tokens issued
                  </dt>
                  <dd>{todayTotals.total}</dd>
                </div>
                <div>
                  <dt>
                    <Users />
                    Waiting
                  </dt>
                  <dd>{waitingTokens.length}</dd>
                </div>
                <div>
                  <dt>
                    <CheckCheck />
                    Completed
                  </dt>
                  <dd>{todayTotals.seen}</dd>
                </div>
                <div>
                  <dt>
                    <UserRoundX />
                    No shows
                  </dt>
                  <dd>{todayTotals.noShow}</dd>
                </div>
                <div>
                  <dt>
                    <Clock3 />
                    Per patient
                  </dt>
                  <dd>{pace ? `${pace} min` : '—'}</dd>
                </div>
              </dl>
              {paceNote && <p>{paceNote}</p>}
              {autoReminders && reminderLead > 0 && (
                <p>
                  <CalendarCheck />
                  Reminders at {reminderLead} ahead
                </p>
              )}
            </section>
          </aside>
          <PatientList
            waiting={waitingTokens}
            missed={noShowTokens}
            onShare={setIssuedToken}
            onReturn={(token, places) => changeVisit(token, 'return', places)}
            busy={busy || !!loadError}
          />
        </div>
      )}
      {confirmRetry && (
        <Dialog title="Issue another token?" onClose={() => setConfirmRetry(null)}>
          <p>
            {confirmRetry.length === 1
              ? 'Token #' +
                confirmRetry[0].token_number +
                ' has the same name and mobile number. '
              : confirmRetry.length > 1
                ? 'Several tokens match this name and mobile number. '
                : 'The last request may have succeeded. '}
            Issue another token only for a separate visit.
          </p>
          <div className="duplicate-options">
            {confirmRetry.length === 1 &&
            recovered?.id === confirmRetry[0].id &&
            recovered.status === 'waiting' ? (
              <button
                className="primary-button"
                onClick={() => {
                  setConfirmRetry(null)
                  setIssuedToken(recovered)
                }}
              >
                Review token #{recovered.token_number}
              </button>
            ) : (
              <button className="primary-button" onClick={() => setConfirmRetry(null)}>
                Go back
              </button>
            )}
            <button onClick={() => submitRegistration(confirmRetry)}>
              Issue another token
            </button>
          </div>
        </Dialog>
      )}
      {issuedToken && (
        <TokenHandoff
          key={issuedToken.id}
          token={issuedToken}
          clinicName={clinic.name}
          doctorName={clinic.doctor}
          address={clinic.address}
          phone={clinic.phone}
          mapsUrl={clinic.mapsUrl}
          slug={slug}
          onDismiss={() => setIssuedToken(null)}
        />
      )}
      {followUpFor && (
        <Dialog title="Schedule a follow-up?" onClose={skipFollowUp} busy={isSavingFollowUp}>
          {undo}
          <FollowUpPrompt
            token={followUpFor}
            isSaving={isSavingFollowUp}
            error={followUpError}
            onSave={handleSaveFollowUp}
            onSkip={skipFollowUp}
          />
        </Dialog>
      )}
    </StaffShell>
  )
}
export default StaffDashboard
