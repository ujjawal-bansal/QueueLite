import { useState } from 'react'
import { Link, NavLink, useParams } from 'react-router-dom'
import {
  Users,
  CalendarClock,
  ChartColumn,
  ListOrdered,
  LogOut,
  Monitor,
  ArrowUpRight,
  CalendarDays,
} from 'lucide-react'
import { useStaff } from '../lib/staff'
import { logout } from '../api/queue'
import { formatToday } from '../lib/datetime'
import { Brand, Confirm } from './UI'
import '@fontsource-variable/dm-sans/wght.css'
import '../styles/staff.css'

export default function StaffShell({ children, title, subtitle, status }) {
  const staff = useStaff()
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
          <nav
            aria-label="Staff"
            className={staff?.role === 'manager' ? 'manager-nav' : undefined}
          >
            <NavLink end to={desk}>
              <ListOrdered />
              Queue
            </NavLink>
            <NavLink to={desk + '/follow-ups'}>
              <CalendarClock />
              Follow-ups
            </NavLink>
            {staff?.role !== 'reception' && (
              <NavLink to={desk + '/today'}>
                <ChartColumn />
                Report
              </NavLink>
            )}
            {staff?.role === 'manager' && (
              <NavLink to={desk + '/team'}>
                <Users /> Team
              </NavLink>
            )}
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
        {staff && (
          <p className="staff-identity">
            Signed in as <strong>{staff.username}</strong> ·{' '}
            {staff.role === 'manager' ? 'Manager' : 'Reception'}
          </p>
        )}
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
            : staff
              ? 'You’ll need your staff ID and passphrase to return.'
              : 'You’ll need the clinic passcode to return to the desk.'}
        </Confirm>
      )}
    </>
  )
}
