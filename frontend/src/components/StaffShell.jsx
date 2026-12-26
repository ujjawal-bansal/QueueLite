import { useState } from 'react'
import { Link, NavLink, useParams } from 'react-router-dom'
import {
  CalendarClock,
  ChartColumn,
  ListOrdered,
  LogOut,
  Monitor,
  ArrowUpRight,
  CalendarDays,
} from 'lucide-react'
import { logout } from '../api/queue'
import { formatToday } from '../lib/datetime'
import { Brand, Confirm } from './UI'
import '@fontsource-variable/dm-sans/wght.css'
import '../styles/staff.css'

export default function StaffShell({ children, title, subtitle, status }) {
  const { slug } = useParams()
  const desk = `/staff/${slug}`
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState(false)
  async function signOut() {
    try {
      await logout()
      window.location.reload()
    } catch {
      setError(true)
    }
  }
  return (
    <>
      <a className="skip" href="#content">
        Skip to content
      </a>
      <header className="topbar">
        <div className="wrap">
          <Brand />
          <nav aria-label="Staff">
            <NavLink end to={desk}>
              <ListOrdered />
              Queue
            </NavLink>
            <NavLink to={desk + '/follow-ups'}>
              <CalendarClock />
              Follow-ups
            </NavLink>
            <NavLink to={desk + '/today'}>
              <ChartColumn />
              Report
            </NavLink>
          </nav>
          <div className="utilities">
            <Link
              to={`/board/${slug}`}
              target="_blank"
              rel="noreferrer"
              aria-label="Open board in new tab"
              title="Open waiting-room board"
            >
              <Monitor />
              <span>Board</span>
              <ArrowUpRight size={14} />
            </Link>
            <button onClick={() => setConfirm(true)} title="Sign out" aria-label="Sign out">
              <LogOut />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </header>
      <main className="wrap workspace" id="content">
        <div className="page-title">
          {typeof title === 'string' ? (
            <div>
              <h1>{title}</h1>
              {subtitle && <p>{subtitle}</p>}
            </div>
          ) : (
            title
          )}
          <div className="page-meta">
            {status}
            <span className="date">
              <CalendarDays />
              {formatToday()}
            </span>
          </div>
        </div>
        {children}
      </main>
      {confirm && (
        <Confirm
          title="Sign out of the clinic?"
          action="Sign out"
          onConfirm={signOut}
          onCancel={() => setConfirm(false)}
        >
          {error
            ? 'Sign-out failed. Check your connection and try again.'
            : 'You’ll need the clinic passcode to return to the desk.'}
        </Confirm>
      )}
    </>
  )
}
