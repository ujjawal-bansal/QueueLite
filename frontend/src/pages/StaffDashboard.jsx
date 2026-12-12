import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  addPatient,
  callNext,
  completeToken,
  getQueueToday,
  addFollowUp,
  markNoShow,
  onRetry,
  pushBackToken,
  restoreToken,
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
import { formatClock } from '../lib/datetime'
import StaffShell from '../components/StaffShell'
import { Identity, Dialog, Notice, Loading } from '../components/UI'
import Registration from '../components/Registration'
import Consultation from '../components/Consultation'
import PatientList from '../components/PatientList'
import '../styles/desk.css'
import FollowUpPrompt from '../components/FollowUpPrompt'
import { addTokenToQueue, setTokenStatus, updateToken, waitingInOrder } from '../lib/queueState'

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
    window.location.reload()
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
  const lastMutationAtRef = useRef(0)
  // A poll that lands while a write is still in flight cannot be trusted: it
  // may already contain the row the write is about to report, or may predate
  // it. Either way the optimistic update is about to apply on top.
  const mutationsInFlightRef = useRef(0)

  const loadQueue = useCallback(
    async ({ silent = false } = {}) => {
      if (polling.current) return
      polling.current = true
      if (!silent) {
        setIsLoading(true)
      }

      const startedAt = Date.now()

      try {
        const data = await getQueueToday(slug)

        if (!mountedRef.current) {
          return
        }

        // A poll begun before the last action carries pre-action data.
        if (startedAt < lastMutationAtRef.current) {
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

        setLoadError(error.message)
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

    const intervalId = window.setInterval(() => {
      loadQueue({ silent: true })
    }, POLL_INTERVAL_MS)

    return () => {
      mountedRef.current = false
      window.clearTimeout(initialLoadId)
      window.clearInterval(intervalId)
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

  function updateFormField(field, value) {
    setForm((currentForm) => ({ ...currentForm, [field]: value }))
    setFormErrors((currentErrors) => ({ ...currentErrors, [field]: '' }))
  }

  async function handleAddPatient(event) {
    event.preventDefault()

    if (isAdding || pendingTokenId) return
    const errors = validateForm(form)
    setFormErrors(errors)

    if (Object.keys(errors).length > 0) {
      event.currentTarget
        .querySelector(errors.patientName ? 'input[type=text]' : 'input[type=tel]')
        ?.focus()
      return
    }

    setIsAdding(true)
    setActionError('')
    setSuccessMessage('')
    mutationsInFlightRef.current += 1

    try {
      const token = await addPatient(slug, form.patientName.trim(), form.patientPhone.trim())

      if (!mountedRef.current) {
        return
      }

      lastMutationAtRef.current = Date.now()

      setQueue((currentQueue) => addTokenToQueue(currentQueue, token))

      setForm({ patientName: '', patientPhone: '' })
      setFormErrors({})
      setIssuedToken(token)
      nameInputRef.current?.focus()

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
        setFormErrors({ form: error.message })
      }
    } finally {
      mutationsInFlightRef.current -= 1

      if (mountedRef.current) {
        setIsAdding(false)
      }
    }
  }

  async function handleTokenAction(token, action) {
    // A second tap while the first is still in flight would fire the action
    // twice; on Call In that means closing out the wrong patient.
    if (isAdding || pendingTokenId) {
      return
    }

    const previousQueue = queue
    const optimisticStatusByAction = {
      done: 'done',
      'no-show': 'no_show',
      restore: 'waiting',
    }
    const requestByAction = {
      done: completeToken,
      'no-show': markNoShow,
      restore: restoreToken,
    }
    const optimisticStatus = optimisticStatusByAction[action]
    const request = requestByAction[action]

    setActionError('')
    setPendingTokenId(token.id)
    mutationsInFlightRef.current += 1
    setQueue((currentQueue) => setTokenStatus(currentQueue, token.id, optimisticStatus))

    try {
      const updatedToken = await request(slug, token.id)

      lastMutationAtRef.current = Date.now()

      if (mountedRef.current) {
        setQueue((currentQueue) => updateToken(currentQueue, updatedToken))

        if (action === 'done') {
          setFollowUpFor(updatedToken)
        }

        if (action === 'no-show' || action === 'done') {
          setUndoOffer({ token: updatedToken, action })
          window.clearTimeout(undoTimerRef.current)
          undoTimerRef.current = window.setTimeout(() => {
            if (mountedRef.current) {
              setUndoOffer(null)
            }
          }, 8000)
        } else {
          setUndoOffer(null)
        }
      }
    } catch (error) {
      if (mountedRef.current) {
        setQueue(previousQueue)

        if (!handleAuthLoss(error)) {
          setActionError(error.message)
        }
      }
    } finally {
      mutationsInFlightRef.current -= 1

      if (mountedRef.current) {
        setPendingTokenId(null)
      }
    }
  }

  /**
   * Calls in whoever the server says is at the front.
   *
   * Deliberately not "call in waitingTokens[0]": with the desk open on a phone
   * and a tablet at once, this screen's idea of the front can be nine seconds
   * stale, and calling in an already-seen patient skips a real one.
   */
  async function handleCallNext() {
    if (isAdding || pendingTokenId || !nextToken) {
      return
    }

    const previousQueue = queue

    setActionError('')
    setPendingTokenId(nextToken.id)
    mutationsInFlightRef.current += 1
    setQueue((currentQueue) => setTokenStatus(currentQueue, nextToken.id, 'in_progress'))

    try {
      const updatedToken = await callNext(slug)

      lastMutationAtRef.current = Date.now()

      if (mountedRef.current) {
        // Reconcile from before the guess: if the server called in someone
        // else, applying its answer on top of the optimistic change would
        // leave two patients marked as being seen.
        setQueue(updateToken(previousQueue, updatedToken))
        setUndoOffer(null)
      }
    } catch (error) {
      if (mountedRef.current) {
        setQueue(previousQueue)

        if (!handleAuthLoss(error)) {
          setActionError(error.message)
        }
      }
    } finally {
      mutationsInFlightRef.current -= 1

      if (mountedRef.current) {
        setPendingTokenId(null)
      }
    }
  }

  /**
   * Puts a patient who missed their turn back into the queue, a few places down.
   *
   * The case this exists for: called, did not appear, marked a no-show, and
   * then walks in twenty minutes later. Restoring them plainly would land them
   * at the *front*, because their token number is the lowest one still waiting,
   * ahead of everybody who has been sitting there the whole time.
   */
  async function handlePushBack(token, places) {
    if (isAdding || pendingTokenId) {
      return
    }

    const previousQueue = queue

    setActionError('')
    setPendingTokenId(token.id)
    mutationsInFlightRef.current += 1

    try {
      const updatedToken = await pushBackToken(slug, token.id, places)

      lastMutationAtRef.current = Date.now()

      if (mountedRef.current) {
        // Reconcile from before the action: a push-back reorders the queue, and
        // only the server knows where the patient landed.
        setQueue(updateToken(previousQueue, updatedToken))
        setUndoOffer(null)
        setSuccessMessage(
          `#${updatedToken.token_number} moved back ${places} ${
            places === 1 ? 'patient' : 'patients'
          }`,
        )
        window.clearTimeout(successTimerRef.current)
        successTimerRef.current = window.setTimeout(() => {
          if (mountedRef.current) {
            setSuccessMessage('')
          }
        }, 3000)
      }
    } catch (error) {
      if (mountedRef.current) {
        setQueue(previousQueue)

        if (!handleAuthLoss(error)) {
          setActionError(error.message)
        }
      }
    } finally {
      mutationsInFlightRef.current -= 1

      if (mountedRef.current) {
        setPendingTokenId(null)
      }
    }
  }

  async function handleSaveFollowUp(token, days, note) {
    setIsSavingFollowUp(true)
    setFollowUpError('')

    try {
      await addFollowUp(slug, token.id, days, note)

      if (mountedRef.current) {
        setUndoOffer(null)
        setFollowUpFor(null)
        setFollowUpError('')
        setSuccessMessage(
          `#${token.token_number} to return in ${days} ${days === 1 ? 'day' : 'days'}`,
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
    await handleTokenAction(token, 'restore')
  }

  const busy = Boolean(pendingTokenId) || isAdding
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
      <button className="link-button" disabled={busy || isSavingFollowUp} onClick={handleUndo}>
        <Undo2 />
        Undo
      </button>
    </div>
  )
  return (
    <StaffShell
      title={<Identity name={clinic.name} doctor={clinic.doctor} />}
      status={
        <span className={loadError || retryState.retrying ? 'badge warning' : 'badge'}>
          {loadError || retryState.retrying
            ? 'Reconnecting'
            : queue
              ? 'Live queue'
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
        <Notice retry={() => loadQueue({ silent: !!queue })}>
          {queue ? 'Updates interrupted. Showing the last known queue. ' : ''}
          {loadError}
        </Notice>
      )}
      {actionError && <Notice>{actionError}</Notice>}
      {isLoading && !queue && <Loading>Loading today’s queue…</Loading>}
      {queue && (
        <div className="desk-grid">
          <div className="desk-top">
            <Consultation
              active={servingToken}
              next={nextToken}
              onAction={handleTokenAction}
              onCall={handleCallNext}
              busy={busy}
            />
            {!followUpFor && undo}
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
              busy={busy}
              adding={isAdding}
              update={updateFormField}
              onSubmit={handleAddPatient}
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
            onReturn={handlePushBack}
            busy={busy}
          />
        </div>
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
