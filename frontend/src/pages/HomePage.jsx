import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { getClinic } from '../api/queue'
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
  const mountedRef = useRef(false)
  const [clinic, setClinic] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    mountedRef.current = true

    getClinic()
      .then((data) => {
        if (mountedRef.current) {
          setClinic(data)
          setLoadError('')
        }
      })
      .catch((error) => {
        if (mountedRef.current) {
          setLoadError(
            error.status === 0
              ? 'Couldn’t reach the clinic. Check your connection and try again.'
              : 'Clinic information is temporarily unavailable. Please try again shortly.',
          )
        }
      })
      .finally(() => {
        if (mountedRef.current) {
          setIsLoading(false)
        }
      })

    return () => {
      mountedRef.current = false
    }
  }, [])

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
        {isLoading && <Loading>Opening the clinic…</Loading>}
        {loadError && (
          <Notice retry={() => window.location.reload()}>{loadError}</Notice>
        )}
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
      </main>
    </div>
  )
}
export default HomePage
