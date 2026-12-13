import { useEffect, useRef, useState } from 'react'

const initial = { data: null, updated: null, loading: true, error: null, retrying: false }

// The board and the private ticket share connection behaviour but choose
// their own intervals. Returning zero from nextDelay ends automatic reads.
export default function usePublicQueue(read, nextDelay, { keepSchedule = false } = {}) {
  const [state, setState] = useState(initial)
  const refresh = useRef(null)
  const dueAt = useRef(0)

  useEffect(() => {
    let pending
    let timer
    let offline = !navigator.onLine
    let stopped = false
    let delay = 10000

    function pause(reason) {
      clearTimeout(timer)
      pending?.abort()
      pending = null
      dueAt.current = 0
      // A manual check after a missed visit or 404 may be interrupted too.
      // Keep the retry available without restarting automatic reads.
      setState((old) => ({
        ...old,
        loading: false,
        retrying: false,
        error: stopped ? 'unavailable' : reason,
      }))
    }

    async function tick() {
      clearTimeout(timer)
      if (pending || document.visibilityState === 'hidden') return
      if (offline) {
        pause('offline')
        return
      }
      const task = new AbortController()
      pending = task
      let deadline
      let responseDate
      setState((old) => ({ ...old, loading: true }))
      try {
        const data = await read({
          signal: task.signal,
          onDate: (value) => {
            responseDate = Date.parse(value)
          },
          // Bound each fetch, including its response body. Time spent waiting
          // for the server to wake is handled separately by the API client.
          onAttempt: () => {
            deadline = setTimeout(() => task.abort(), 15000)
          },
          notifyRetry: ({ retrying }) => {
            if (!retrying || pending !== task) return
            clearTimeout(deadline)
            setState((old) => ({ ...old, retrying: true }))
          },
        })
        if (pending !== task) return
        const observed = Date.parse(data.as_of)
        const updated = Number.isFinite(observed)
          ? observed
          : Number.isFinite(responseDate)
            ? responseDate
            : Date.now()
        delay = nextDelay(data, updated)
        stopped = !delay
        dueAt.current = Date.now() + delay
        setState({ ...initial, data, updated, source: read, loading: false })
      } catch (error) {
        if (pending !== task) return
        dueAt.current = 0
        if (error.status === 404) {
          stopped = true
          setState({ ...initial, error: 404, loading: false })
        } else {
          setState((old) => ({ ...old, error: 'unavailable', retrying: false, loading: false }))
        }
      } finally {
        clearTimeout(deadline)
        if (pending === task) {
          pending = null
          if (!stopped) timer = setTimeout(tick, delay)
        }
      }
    }

    function visibility() {
      if (stopped && !pending) return
      if (document.visibilityState === 'hidden') pause('hidden')
      else tick()
    }
    function disconnect() {
      offline = true
      if (!stopped || pending) pause('offline')
    }
    function reconnect() {
      if (!offline) return
      offline = false
      if (!stopped) tick()
    }
    refresh.current = tick
    // Clearing a lookup removes the result at once. The anonymous board
    // can wait for its next scheduled read instead of fetching on each edit.
    const remaining = keepSchedule && !offline ? Math.max(0, dueAt.current - Date.now()) : 0
    timer = setTimeout(tick, remaining)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('offline', disconnect)
    window.addEventListener('online', reconnect)
    return () => {
      clearTimeout(timer)
      pending?.abort()
      pending = null
      refresh.current = null
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('offline', disconnect)
      window.removeEventListener('online', reconnect)
    }
  }, [read, nextDelay, keepSchedule])

  return { ...state, current: state.source === read, retry: () => refresh.current?.() }
}
