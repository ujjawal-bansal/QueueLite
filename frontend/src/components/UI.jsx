import { useLayoutEffect, useId, useRef } from 'react'
import { Link } from 'react-router-dom'
import { Clock3, MapPin, Navigation, Phone, X, TriangleAlert } from 'lucide-react'
import ClinicMark, { ClinicWordmark } from './ClinicMark'
import Skeleton from './Skeleton'

export function Brand() {
  return (
    <Link className="brand" to="/" aria-label="QueueLite home">
      <svg viewBox="0 0 36 36" width="34" height="34" fill="none" aria-hidden="true">
        <path
          d="M31 18a13 13 0 1 0-13 13"
          stroke="currentColor"
          strokeWidth="6.5"
          strokeLinecap="round"
        />
        <path d="M18 18 31 31" stroke="currentColor" strokeWidth="6.5" strokeLinecap="round" />
      </svg>
      <span>
        Queue<b>Lite</b>
      </span>
    </Link>
  )
}

export function Identity({ name, doctor }) {
  return (
    <div className="identity">
      <ClinicMark size={38} />
      <div>
        <h1>
          <ClinicWordmark name={name} />
        </h1>
        {doctor && <p>{doctor}</p>}
      </div>
    </div>
  )
}

export function Contact({ clinic, hours, call = 'Call clinic', directions = 'Directions' }) {
  if (!clinic || !(clinic.address || hours || clinic.phone || clinic.maps_url)) return null
  return (
    <div className="contact">
      {clinic.address && (
        <p>
          <MapPin />
          {clinic.address}
        </p>
      )}
      {hours && (
        <p>
          <Clock3 />
          {hours}
        </p>
      )}
      {(clinic.phone || clinic.maps_url) && (
        <div className="contact-links">
          {clinic.phone && (
            <a className="button" href={`tel:${clinic.phone}`}>
              <Phone />
              {call}
            </a>
          )}
          {clinic.maps_url && (
            <a className="button" target="_blank" rel="noreferrer" href={clinic.maps_url}>
              <Navigation />
              {directions}
            </a>
          )}
        </div>
      )}
    </div>
  )
}

export function Loading({
  children = 'Loading…',
  hint = 'Starting the clinic server can take up to a minute.',
}) {
  return (
    <div className="loading panel" role="status">
      <strong>{children}</strong>
      <p>{hint}</p>
      <Skeleton rows={3} />
    </div>
  )
}

export function Notice({ children, retry, label = 'Try again' }) {
  return (
    <div className="notice" role="alert">
      <TriangleAlert />
      <span>{children}</span>
      {retry && (
        <button className="link-button" onClick={retry}>
          {label}
        </button>
      )}
    </div>
  )
}

export function Dialog({ title, onClose, children, busy = false }) {
  const ref = useRef(null)
  const id = useId()
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  function cycleFocus(event) {
    if (event.key !== 'Tab') return
    const controls = event.currentTarget.querySelectorAll(
      'button:enabled, a[href], input:enabled',
    )
    const first = controls[0]
    const last = controls[controls.length - 1]
    if (event.shiftKey && event.target === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && event.target === last) {
      event.preventDefault()
      first.focus()
    }
  }
  return (
    <dialog
      ref={ref}
      onKeyDown={cycleFocus}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onClose()
      }}
    >
      <div className="dialog-title">
        <h2 id={id}>{title}</h2>
        <button
          type="button"
          disabled={busy}
          className="icon-button"
          onClick={onClose}
          aria-label="Close"
        >
          <X />
        </button>
      </div>
      {children}
    </dialog>
  )
}

export function Confirm({ title, children, action, onCancel, onConfirm, danger = false }) {
  return (
    <Dialog title={title} onClose={onCancel}>
      <p>{children}</p>
      <div className="actions">
        <button onClick={onCancel}>Go back</button>
        <button className={danger ? 'danger' : 'primary-button'} onClick={onConfirm}>
          {action}
        </button>
      </div>
    </Dialog>
  )
}
