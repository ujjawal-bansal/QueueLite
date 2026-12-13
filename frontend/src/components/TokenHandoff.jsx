import { useEffect, useState } from 'react'
import { Dialog } from './UI'
import { formatClock } from '../lib/datetime'
import { Copy, MessageCircle, MessageSquare } from 'lucide-react'
import { buildHandoffMessage, smsHref, trackingUrlFor, whatsappHref } from '../lib/handoff'

/**
 * How a patient actually gets their tracking link.
 *
 * Three routes, because no single one reaches everybody: the QR for whoever is
 * standing at the counter, WhatsApp or SMS from the desk's own phone for the
 * patients who booked by call and are not here to scan anything.
 */
function TokenHandoff({
  token,
  clinicName,
  doctorName,
  address,
  phone,
  mapsUrl,
  slug,
  onDismiss,
}) {
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [failed, setFailed] = useState(false)
  const [copied, setCopied] = useState(false)

  // A token opened from the waiting list has no tracking_url on it - only the
  // create response carries one - so fall back to building it.
  const trackingUrl = token?.tracking_url || (token ? trackingUrlFor(slug, token.id) : '')

  useEffect(() => {
    let cancelled = false

    if (!trackingUrl) {
      return undefined
    }

    import('qrcode/lib/browser')
      .then(({ default: QRCode }) => QRCode.toDataURL(trackingUrl, { width: 320, margin: 4 }))
      .then((url) => {
        if (!cancelled) {
          setQrDataUrl(url)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrDataUrl(null)
        }
      })

    return () => {
      cancelled = true
    }
  }, [trackingUrl])

  if (!token) {
    return null
  }

  const message = buildHandoffMessage({
    clinicName,
    doctorName,
    tokenNumber: token.token_number,
    trackingUrl,
    address,
    phone,
    mapsUrl,
  })

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(trackingUrl)
      setFailed(false)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setFailed(true)
    }
  }

  const time = formatClock(token.estimated_ready_at)
  return (
    <Dialog title={`Token #${token.token_number}`} onClose={onDismiss}>
      <div className="token-handoff">
        <strong>{token.patient_name}</strong>
        {token.patients_ahead != null && (
          <p>
            {token.patients_ahead === 0 ? 'Next in line' : `${token.patients_ahead} ahead`}
            {token.estimate_after_closing
              ? ' · May be after closing'
              : time && token.patients_ahead > 0
                ? ` · Around ${time}`
                : ''}
          </p>
        )}
        {qrDataUrl === null ? (
          <p role="alert">QR unavailable. Share the link below.</p>
        ) : qrDataUrl ? (
          <img src={qrDataUrl} width="200" height="200" alt="Scan to track your token" />
        ) : (
          <div className="qr-space" role="status">
            Preparing QR…
          </div>
        )}
        <p>
          {token.notified
            ? 'Sent automatically on WhatsApp.'
            : 'Scan the QR code or share the tracking link.'}
        </p>
        <div className="contact-links">
          <a
            className="send-whatsapp"
            href={whatsappHref(token.patient_phone, message)}
            target="_blank"
            rel="noreferrer"
          >
            <MessageCircle />
            WhatsApp
          </a>
          <a className="send-sms" href={smsHref(token.patient_phone, message)}>
            <MessageSquare />
            SMS
          </a>
        </div>
        <button className="link-button print-token" onClick={() => window.print()}>
          Print token
        </button>
        <button className="link-button" onClick={handleCopy} aria-live="polite">
          <Copy />
          {copied ? 'Link copied' : 'Copy tracking link'}
        </button>
        {failed && (
          <label>
            Copy this link manually
            <input readOnly value={trackingUrl} onFocus={(e) => e.target.select()} />
          </label>
        )}
        <button className="primary-button" onClick={onDismiss}>
          Done
        </button>
      </div>
    </Dialog>
  )
}
export default TokenHandoff
