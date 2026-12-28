import { useLayoutEffect } from 'react'
import { StaffContext } from '../lib/staff'
import { bindStaff, getSession, markActive } from '../api/queue'

// Polling queue data never counts as activity. Even a disconnected, idle desk must hide records.
export default function NamedSession({ session, onLock, children }) {
  useLayoutEffect(() => {
    bindStaff(session.username)
    let timeout
    let deadline
    let disposed = false
    let lastActivity = 0
    function setDeadline(seconds, start) {
      if (disposed) return
      deadline = start + seconds * 1000
      clearTimeout(timeout)
      timeout = setTimeout(onLock, Math.max(0, deadline - Date.now()))
    }
    setDeadline(session.idle_seconds, Date.now())
    function interact(event) {
      if (!event.isTrusted || document.hidden) return
      const now = Date.now()
      if (now >= deadline) return onLock()
      if (now - lastActivity < 30000) return
      lastActivity = now
      markActive()
        .then((seconds) => setDeadline(seconds, now))
        .catch(() => {
          // Keep the previous deadline when offline. A rejected session locks immediately.
        })
    }
    async function verify() {
      if (document.hidden) return
      const now = Date.now()
      if (now >= deadline) return onLock()
      try {
        const current = await getSession({ allowRetry: false })
        if (disposed) return
        if (current.username !== session.username || current.role !== session.role) onLock()
        else setDeadline(current.idle_seconds, now)
      } catch {
        if (!disposed) onLock()
      }
    }
    const events = ['pointerdown', 'keydown', 'wheel']
    events.forEach((name) => window.addEventListener(name, interact, { passive: true }))
    window.addEventListener('desk-locked', onLock)
    window.addEventListener('pageshow', verify)
    document.addEventListener('visibilitychange', verify)
    const timer = setInterval(verify, 60000)
    return () => {
      disposed = true
      bindStaff('')
      clearInterval(timer)
      clearTimeout(timeout)
      events.forEach((name) => window.removeEventListener(name, interact))
      window.removeEventListener('desk-locked', onLock)
      window.removeEventListener('pageshow', verify)
      document.removeEventListener('visibilitychange', verify)
    }
  }, [session, onLock])
  return <StaffContext.Provider value={session}>{children}</StaffContext.Provider>
}
