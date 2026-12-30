import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getClinic } from '../api/queue'
import { publicClinic } from '../lib/publicClinic'
import { LockKeyhole, ArrowUpRight, ArrowRight, Ticket, MessageCircle } from 'lucide-react'
import { Brand, Identity, Contact, Loading, Notice } from '../components/UI'
import '../styles/entry.css'

function formatHours(opensAt, closesAt) {
  if (!opensAt || !closesAt) {
    return ''
  }

  // Postgres hands back "10:00:00"; a patient wants "10:00 am".
  const toLabel = (value) => {
    const [hour, minute] = value.split(':').map(Number)
    const suffix = hour >= 12 ? 'pm' : 'am'
    const displayHour = hour % 12 === 0 ? 12 : hour % 12

    return `${displayHour}:${String(minute).padStart(2, '0')} ${suffix}`
  }

  return `${toLabel(opensAt)} - ${toLabel(closesAt)}`
}

function HomePage() {
  const [clinic, setClinic] = useState(() =>
    publicClinic(window.location.origin, import.meta.env.VITE_API_BASE_URL),
  )
  const [attempt, setAttempt] = useState(0)
  const [slow, setSlow] = useState(false)
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    const delay = setTimeout(() => setSlow(true), 2500)
    // Allow the normal cold-start retries, but bound a stalled connection.
    const deadline = setTimeout(() => controller.abort(), 75000)

    getClinic(controller.signal)
      .then((data) => {
        if (!data?.slug || !data?.name) throw new Error('Invalid clinic listing')
        if (active) setClinic(data)
      })
      .catch((error) => {
        if (!active) return
        if (error.status === 404 || error.status === 410) setClinic(null)
        setLoadError(
          error.status === 0 && !controller.signal.aborted
            ? 'Couldn’t reach the clinic. Check your connection and try again.'
            : 'Clinic information is temporarily unavailable. Please try again shortly.',
        )
      })
      .finally(() => {
        clearTimeout(delay)
        clearTimeout(deadline)
        if (active) setSlow(false)
      })

    return () => {
      active = false
      clearTimeout(delay)
      clearTimeout(deadline)
      controller.abort()
    }
  }, [attempt])

  function retry() {
    setLoadError('')
    setAttempt((value) => value + 1)
  }

  const hours = formatHours(clinic?.opens_at, clinic?.closes_at)

  return (
    <div className="home-page">
      <header className="home-header">
        <Brand />
        {clinic && (
          <Link className="staff-entry" to={`/staff/${clinic.slug}`}>
            <LockKeyhole size={16} />
            Staff sign in
            <ArrowUpRight size={16} />
          </Link>
        )}
      </header>
      <main>
        {!clinic && !loadError && <Loading>Opening the clinic…</Loading>}
        {clinic && (
          <div className="home-ticket panel">
            <section className="practice">
              <Identity name={clinic.name} doctor={clinic.doctor_name} />
              <Contact clinic={clinic} hours={hours} />
            </section>
            <section className="welcome">
              <p className="eyebrow">
                <Ticket />
                Walk-in queue
              </p>
              <h2>Track your turn</h2>
              <p>
                Get a token at the front desk. Check the number being called and see how many
                people are ahead of you.
              </p>
              <Link className="primary-button" to={`/board/${clinic.slug}`}>
                Open queue board <ArrowRight />
              </Link>
              <p className="tip">
                <MessageCircle />
                Already have a WhatsApp link? Open it to see your estimated turn.
              </p>
            </section>
          </div>
        )}
        {clinic && slow && (
          <p className="home-status" role="status">
            Showing saved details. Live queue updates may take a minute to start.
          </p>
        )}
        {loadError && (
          <Notice retry={retry}>
            {clinic
              ? 'Couldn’t refresh clinic details. Saved hours and contact information may be out of date.'
              : loadError}
          </Notice>
        )}
      </main>
    </div>
  )
}
export default HomePage
