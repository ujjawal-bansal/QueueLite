import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { cancelFollowUp, completeFollowUp, getClinic, getFollowUps } from '../api/queue'
import { buildFollowUpMessage, smsHref, whatsappHref } from '../lib/handoff'
import StaffShell from '../components/StaffShell'
import { Loading, Notice, Confirm } from '../components/UI'
import { MessageCircle, MessageSquare, Check, Info } from 'lucide-react'
import '../styles/records.css'
import { formatDayDate } from '../lib/datetime'

function describeDue(daysUntil) {
  if (daysUntil < 0) {
    const overdue = Math.abs(daysUntil)
    return `${overdue} ${overdue === 1 ? 'day' : 'days'} overdue`
  }

  if (daysUntil === 0) {
    return 'Due today'
  }

  if (daysUntil === 1) {
    return 'Due tomorrow'
  }

  return `In ${daysUntil} days`
}

// Overdue first: a patient who did not come back is the one the clinic most
// needs to chase, and burying them below next month's appointments is how they
// get forgotten.
const GROUPS = [
  { key: 'overdue', label: 'Overdue', match: (f) => f.days_until < 0 },
  { key: 'today', label: 'Due today', match: (f) => f.days_until === 0 },
  { key: 'soon', label: 'Next 7 days', match: (f) => f.days_until > 0 && f.days_until <= 7 },
  { key: 'later', label: 'Later', match: (f) => f.days_until > 7 },
]

function FollowUpsPage() {
  const { slug } = useParams()
  const mountedRef = useRef(false)
  const [followUps, setFollowUps] = useState([])
  const [readOnly, setReadOnly] = useState(false)
  const [clinic, setClinic] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [choice, setChoice] = useState(null)
  const [conflict, setConflict] = useState('')
  const [feedback, setFeedback] = useState('')
  const [pendingId, setPendingId] = useState(null)

  const load = useCallback(async () => {
    setIsLoading(true)
    setLoadError('')
    try {
      const [data, clinicData] = await Promise.all([
        getFollowUps(slug),
        getClinic().catch(() => null),
      ])

      if (mountedRef.current) {
        setReadOnly(!!data.queue_read_only)
        setFollowUps(data.follow_ups)
        setClinic(clinicData)
        setLoadError('')
      }
    } catch (error) {
      if (mountedRef.current) {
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
  }, [slug])

  useEffect(() => {
    mountedRef.current = true
    const id = window.setTimeout(load, 0)

    return () => {
      mountedRef.current = false
      window.clearTimeout(id)
    }
  }, [load])

  const grouped = useMemo(
    () =>
      GROUPS.map((group) => ({
        ...group,
        items: followUps.filter(group.match),
      })).filter((group) => group.items.length > 0),
    [followUps],
  )

  async function handleUpdate(followUp, action) {
    if (pendingId || isLoading || loadError) {
      return
    }

    setChoice(null)
    setConflict('')
    setFeedback('')
    setLoadError('')
    setPendingId(followUp.id)

    const request = action === 'done' ? completeFollowUp : cancelFollowUp
    let sending = false
    try {
      const { follow_ups: latest } = await getFollowUps(slug, { verify: true })
      if (!mountedRef.current) return
      setFollowUps(latest)
      const current = latest.find((item) => item.id === followUp.id)
      if (!current || current.due_on !== followUp.due_on || current.note !== followUp.note) {
        setConflict('This follow-up changed or was already closed. Review the updated list.')
        return
      }
      if (document.visibilityState === 'hidden') {
        setConflict('The list was hidden. No change was sent. Please review the visit.')
        return
      }
      sending = true
      await request(slug, followUp.id)
      if (mountedRef.current) {
        setFollowUps(latest.filter((item) => item.id !== followUp.id))
        setFeedback(action === 'done' ? 'Return visit recorded.' : 'Follow-up cancelled.')
      }
    } catch (error) {
      if (mountedRef.current) {
        if (error.status === 401) {
          if (!error.namedAccess) window.location.reload()
          return
        }
        setLoadError(
          sending
            ? 'Could not confirm this change. Refresh the list to check the visit.'
            : 'Could not verify the follow-up. No change was sent.',
        )
      }
    } finally {
      if (mountedRef.current) {
        setPendingId(null)
      }
    }
  }

  const messageFor = (followUp) =>
    buildFollowUpMessage({
      clinicName: clinic?.name || 'the clinic',
      doctorName: clinic?.doctor_name,
      patientName: followUp.patient_name,
      dueOn: followUp.due_on,
      note: followUp.note,
      address: clinic?.address,
      phone: clinic?.phone,
    })

  return (
    <StaffShell
      title="Follow-ups"
      subtitle={
        isLoading || loadError
          ? ''
          : followUps.length + ' open · Overdue and due in the next 30 days'
      }
    >
      {loadError && (
        <Notice retry={load} label="Refresh list">
          {loadError}
        </Notice>
      )}
      {readOnly && <Notice>Follow-ups are read only while queue updates are paused.</Notice>}
      {conflict && <Notice>{conflict}</Notice>}
      {pendingId && (
        <p className="feedback" role="status">
          Checking follow-up…
        </p>
      )}
      {isLoading && <Loading>Loading follow-ups…</Loading>}
      {feedback && (
        <p className="feedback" role="status">
          {feedback}
        </p>
      )}
      {choice && (
        <Confirm
          title={choice.action === 'done' ? 'Record a return visit?' : 'Cancel this follow-up?'}
          action={choice.action === 'done' ? 'Record return' : 'Cancel follow-up'}
          danger={choice.action === 'cancel'}
          onConfirm={() => handleUpdate(choice.item, choice.action)}
          onCancel={() => setChoice(null)}
        >
          {choice.item.patient_name} will leave the open list. No message will be sent.
        </Confirm>
      )}
      {/* Nothing is sent automatically. This is the clinic's own list to work
          through, and the buttons on each patient open the desk's WhatsApp or
          SMS with the message ready to send. */}
      {!isLoading && followUps.length > 0 ? (
        <p className="reminder-note">
          <Info /> WhatsApp and SMS open a draft with the visit note. Review it before sending.
        </p>
      ) : null}

      {!isLoading && !loadError && !pendingId && followUps.length === 0 ? (
        <p className="empty-state">No overdue visits or follow-ups due in the next 30 days</p>
      ) : null}

      {grouped.map((group) => (
        <section key={group.key} className="follow-up-group">
          <h2>
            {group.label} <span>{group.items.length}</span>
          </h2>

          <ul className="report-list">
            {group.items.map((followUp) => (
              <li
                key={followUp.id}
                className={`report-row follow-up-row follow-up-${group.key}`}
              >
                <div className="report-row-main">
                  <div className="report-row-who">
                    <span className="report-name">{followUp.patient_name}</span>
                    <a className="report-phone" href={`tel:+91${followUp.patient_phone}`}>
                      {followUp.patient_phone}
                    </a>
                  </div>
                  <span className="follow-up-due">
                    {formatDayDate(followUp.due_on)}
                    <small>{describeDue(followUp.days_until)}</small>
                  </span>
                </div>

                <div className="note-cell">
                  {followUp.note ? <p className="follow-up-note">{followUp.note}</p> : null}
                </div>

                <div className="follow-up-actions">
                  <a
                    className="send-whatsapp"
                    href={whatsappHref(followUp.patient_phone, messageFor(followUp))}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <MessageCircle />
                    WhatsApp
                  </a>
                  <a
                    className="send-sms"
                    href={smsHref(followUp.patient_phone, messageFor(followUp))}
                  >
                    <MessageSquare />
                    SMS
                  </a>
                </div>

                <div className="follow-up-actions">
                  <button
                    type="button"
                    className="restore-button"
                    disabled={Boolean(readOnly || pendingId || loadError || isLoading)}
                    onClick={() => setChoice({ item: followUp, action: 'done' })}
                  >
                    <Check />
                    Came back
                  </button>
                  <button
                    type="button"
                    className="no-show-button"
                    disabled={Boolean(readOnly || pendingId || loadError || isLoading)}
                    onClick={() => setChoice({ item: followUp, action: 'cancel' })}
                  >
                    Cancel
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </StaffShell>
  )
}

export default FollowUpsPage
