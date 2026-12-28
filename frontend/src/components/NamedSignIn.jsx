import { useState } from 'react'
import { namedLogin } from '../api/queue'
import { Brand, Identity } from './UI'

export default function NamedSignIn({ slug, onLogin }) {
  const [setup, setSetup] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const passphrase = fields.get('passphrase')
    const code = setup ? fields.get('code').trim() : undefined
    if (setup && passphrase === code) {
      setError('Choose your own passphrase. The setup code can only be used once.')
      return
    }
    if (setup && passphrase !== fields.get('confirm')) {
      setError('The two passphrases must match.')
      return
    }
    setPending(true)
    setError('')
    try {
      const data = await namedLogin(fields.get('username').trim(), passphrase, code)
      if (data?.via !== 'named') throw new Error('Reload the page to check the sign-in method.')
      onLogin(data)
    } catch (reason) {
      setError(reason.message)
    } finally {
      setPending(false)
    }
  }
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
        <h2>{setup ? 'Set up staff access' : 'Sign in to the front desk'}</h2>
        <p>
          {setup
            ? 'Use the private code from your clinic manager. Choose a passphrase of 12–128 characters.'
            : 'Use your own staff ID. The desk locks after 15 minutes of inactivity.'}
        </p>
        <form onSubmit={submit} key={String(setup)}>
          <label>
            <span>Staff ID</span>
            <input
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={32}
              required
            />
          </label>
          {setup && (
            <label>
              <span>Setup code</span>
              <input name="code" type="password" autoComplete="one-time-code" required />
            </label>
          )}
          <label>
            <span>{setup ? 'New passphrase' : 'Passphrase'}</span>
            <input
              name="passphrase"
              type="password"
              minLength={12}
              maxLength={128}
              autoComplete={setup ? 'new-password' : 'current-password'}
              required
            />
          </label>
          {setup && (
            <label>
              <span>Confirm passphrase</span>
              <input name="confirm" type="password" autoComplete="new-password" required />
            </label>
          )}
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <button type="submit" className="primary-button" disabled={pending}>
            {pending ? 'Checking…' : setup ? 'Activate and sign in' : 'Sign in'}
          </button>
        </form>
        <button
          className="link-button"
          disabled={pending}
          onClick={() => {
            setSetup(!setup)
            setError('')
          }}
        >
          {setup ? 'Back to sign in' : 'Use a setup or reset code'}
        </button>
      </div>
    </main>
  )
}
