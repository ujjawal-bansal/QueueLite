import { useCallback, useEffect, useRef, useState } from 'react'
import { getAuthMethods, readInitialSession, login, recoverAccess, signInWithGoogle } from '../api/queue'
import GoogleSignInButton from './GoogleSignInButton'
import { Navigate, useParams } from 'react-router-dom'
import NamedSignIn from './NamedSignIn'
import NamedSession from './NamedSession'
import { Brand, Identity, Notice } from './UI'

/**
 * Gates the staff dashboard. The session itself lives in an httpOnly cookie the
 * page cannot read, so the only way to know whether we are signed in is to ask.
 */
function RequireStaff({ children, managerOnly = false, namedOnly = false }) {
  const [named, setNamed] = useState(false)
  const { slug } = useParams()
  const mountedRef = useRef(false)
  const [state, setState] = useState('checking')
  const [attempt, setAttempt] = useState(0)
  const [slow, setSlow] = useState(false)
  const initialCheck = useRef(null)
  const queuedSignIn = useRef(null)
  const [session, setSession] = useState(null)
  const [passcode, setPasscode] = useState('')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [showRecovery, setShowRecovery] = useState(false)
  const [recoveryCode, setRecoveryCode] = useState('')
  const [recoveryError, setRecoveryError] = useState('')
  const [recoveryUnavailable, setRecoveryUnavailable] = useState(false)
  const [isRecovering, setIsRecovering] = useState(false)

  const [googleClientId, setGoogleClientId] = useState(null)
  const [googleError, setGoogleError] = useState('')
  const [isGoogleSigningIn, setIsGoogleSigningIn] = useState(false)

  const lock = useCallback(() => {
    setSession(null)
    setNamed(true)
    setState('signed-out')
  }, [])

  const cancelSignIn = useCallback(() => {
    if (!queuedSignIn.current) return
    queuedSignIn.current = null
    setPasscode('')
    setIsSubmitting(false)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    const controller = new AbortController()
    const { signal } = controller
    const slowTimer = setTimeout(() => setSlow(true), 2000)

    async function check() {
      try {
        const data = await readInitialSession(signal)
        if (signal.aborted) return
        setPasscode('')
        setSession(data)
        setState('signed-in')
      } catch (reason) {
        if (signal.aborted) return
        const signedOut = reason.signedOut === true
        const shared = signedOut && !reason.namedAccess
        if (!shared) setPasscode('')
        setNamed(signedOut && reason.namedAccess === true)
        setState(signedOut ? 'signed-out' : 'offline')
        return shared
      } finally {
        clearTimeout(slowTimer)
        if (!signal.aborted) setSlow(false)
      }
    }

    initialCheck.current = check()
    function hide() {
      if (document.hidden) cancelSignIn()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      mountedRef.current = false
      controller.abort()
      clearTimeout(slowTimer)
      queuedSignIn.current = null
      document.removeEventListener('visibilitychange', hide)
    }
  }, [attempt, cancelSignIn])

  function retry() {
    setState('checking')
    setAttempt((value) => value + 1)
  }

  // Only asked once there is a login screen to draw. If it fails the button
  // simply does not appear; the passcode is still there.
  useEffect(() => {
    if (named || state !== 'signed-out' || googleClientId) {
      return
    }

    getAuthMethods()
      .then((methods) => {
        if (mountedRef.current && methods?.google_client_id) {
          setGoogleClientId(methods.google_client_id)
        }
      })
      .catch(() => {})
  }, [named, state, googleClientId])

  const handleGoogleCredential = useCallback(async (credential) => {
    setIsGoogleSigningIn(true)
    setGoogleError('')

    try {
      const data = await signInWithGoogle(credential)

      if (mountedRef.current) {
        setSession(data)
        setState('signed-in')
      }
    } catch (googleSignInError) {
      if (mountedRef.current) {
        setGoogleError(googleSignInError.message)
      }
    } finally {
      if (mountedRef.current) {
        setIsGoogleSigningIn(false)
      }
    }
  }, [])

  async function handleSubmit(event) {
    event.preventDefault()

    if (isSubmitting || isGoogleSigningIn || state === 'offline') return
    if (!passcode.trim()) {
      setError('Enter the clinic passcode')
      return
    }

    setIsSubmitting(true)
    setError('')

    // A click while connecting belongs to this check only. Never send a
    // shared passcode over an existing session or to a named-account desk.
    if (state === 'checking') {
      const intent = {}
      queuedSignIn.current = intent
      const shared = await initialCheck.current
      if (queuedSignIn.current !== intent) return
      queuedSignIn.current = null
      if (!shared || document.hidden) {
        setIsSubmitting(false)
        setPasscode('')
        return
      }
    }

    try {
      const data = await login(passcode)

      if (mountedRef.current) {
        setSession(data)
        setPasscode('')
        setState('signed-in')
      }
    } catch (loginError) {
      if (mountedRef.current) {
        setError(loginError.message)
      }
    } finally {
      if (mountedRef.current) {
        setIsSubmitting(false)
      }
    }
  }

  async function handleRecover(event) {
    event.preventDefault()

    if (!recoveryCode.trim()) {
      setRecoveryError('Enter the recovery code')
      return
    }

    setIsRecovering(true)
    setRecoveryError('')

    try {
      const data = await recoverAccess(recoveryCode.trim())

      if (mountedRef.current) {
        setRecoveryCode('')
        setSession(data)
        setState('signed-in')
      }
    } catch (recoverError) {
      if (mountedRef.current) {
        // The route is absent, not forbidden, when no code is configured - so
        // show the manual reset steps rather than a form that cannot work.
        if (recoverError.status === 404) {
          setRecoveryUnavailable(true)
        } else {
          setRecoveryError(recoverError.message)
        }
      }
    } finally {
      if (mountedRef.current) {
        setIsRecovering(false)
      }
    }
  }

  if (state === 'signed-in') {
    if (
      (namedOnly && session?.via !== 'named') ||
      (managerOnly && session?.via === 'named' && session.role !== 'manager')
    ) {
      return <Navigate replace to={'/staff/' + slug} />
    }
    if (session?.via === 'named') {
      return (
        <NamedSession session={session} onLock={lock}>
          {children}
        </NamedSession>
      )
    }
    // Signed in on the break-glass code. Said on every page, every time, until
    // the passcode is actually reset - otherwise a clinic quietly runs on the
    // recovery code for months and nobody remembers it was temporary.
    if (session?.via === 'recovery') {
      return (
        <>
          <p className="recovery-banner" role="status">
            Signed in with the recovery code. Reset the staff passcode when the clinic quietens
            down.
          </p>
          {children}
        </>
      )
    }

    return children
  }

  if (named)
    return (
      <NamedSignIn
        slug={slug}
        onLogin={(data) => {
          setSession(data)
          setState('signed-in')
        }}
      />
    )

  return (
    <main className="login-page">
      <Brand />
      <div className="login-card">
        <Identity
          name={slug
            .split('-')
            .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
            .join(' ')}
          doctor="Staff access"
        />
        {!showRecovery && (
          <>
            <h2>Sign in to the front desk</h2>
            {state === 'checking' && (
              <p className="session-progress" role="status">
                {isSubmitting
                  ? 'Waiting for the clinic server. Keep this tab open to sign in.'
                  : slow
                    ? 'Connecting to the clinic. You can enter your passcode while the server starts.'
                    : 'Checking your session…'}
              </p>
            )}
            {state === 'offline' && (
              <Notice retry={retry}>Couldn’t check your session. Your passcode was not sent.</Notice>
            )}
            <form onSubmit={handleSubmit} noValidate>
              <label>
                <span>Passcode</span>
                <input
                  type="password"
                  value={passcode}
                  disabled={isSubmitting || isGoogleSigningIn || state === 'offline'}
                  onChange={(event) => {
                    setPasscode(event.target.value)
                    setError('')
                  }}
                  autoComplete="current-password"
                  autoFocus
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? 'access-error' : undefined}
                />
              </label>

              {error ? (
                <p role="alert" id="access-error" className="form-error">
                  {error}
                </p>
              ) : null}

              {state === 'checking' && isSubmitting ? (
                <button type="button" className="secondary-button" onClick={cancelSignIn}>
                  Cancel sign-in
                </button>
              ) : (
                <button
                  type="submit"
                  className="primary-button"
                  disabled={isSubmitting || isGoogleSigningIn || state === 'offline'}
                >
                  {isSubmitting ? 'Signing in...' : 'Sign In'}
                </button>
              )}
            </form>
            {googleClientId && (
              <>
                <div className="login-divider">or</div>
                <GoogleSignInButton
                  clientId={googleClientId}
                  onCredential={handleGoogleCredential}
                  disabled={isGoogleSigningIn || isSubmitting}
                />
                {googleError && <p className="form-error" role="alert">{googleError}</p>}
              </>
            )}
          </>
        )}
        {/* Forgetting the passcode used to be a dead end mid-clinic. */}
        {state === 'signed-out' && !showRecovery && (
          <button
            type="button"
            className="link-button"
            disabled={isSubmitting || isGoogleSigningIn}
            onClick={() => {
              setPasscode('')
              setShowRecovery(true)
            }}
          >
            Forgot the passcode?
          </button>
        )}
        {showRecovery && (
          <div className="recovery-panel">
            {recoveryUnavailable ? (
              <>
                <h2>No recovery code is set up</h2>
                <p>
                  Contact the clinic administrator to reset the staff passcode and set up a
                  recovery code.
                </p>
              </>
            ) : (
              <>
                <h2>Use the recovery code</h2>
                <p>
                  The printed code kept at the desk. It signs you in once so the clinic can keep
                  running, but the passcode still needs resetting afterwards.
                </p>

                <form onSubmit={handleRecover} noValidate>
                  <label>
                    <span>Recovery code</span>
                    <input
                      type="password"
                      value={recoveryCode}
                      onChange={(event) => {
                        setRecoveryCode(event.target.value)
                        setRecoveryError('')
                      }}
                      autoFocus
                      autoComplete="one-time-code"
                      aria-invalid={Boolean(recoveryError)}
                    />
                  </label>

                  {recoveryError ? (
                    <p role="alert" className="form-error">
                      {recoveryError}
                    </p>
                  ) : null}

                  <button type="submit" className="secondary-button" disabled={isRecovering}>
                    {isRecovering ? 'Checking...' : 'Sign In With Recovery Code'}
                  </button>
                </form>
              </>
            )}

            <button
              type="button"
              className="link-button"
              disabled={isRecovering}
              onClick={() => {
                setRecoveryCode('')
                setShowRecovery(false)
              }}
            >
              Back to passcode
            </button>
          </div>
        )}
      </div>
    </main>
  )
}

export default RequireStaff
