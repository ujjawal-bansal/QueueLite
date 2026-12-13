import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Languages } from 'lucide-react'
import { previewRegistration, registerRemotely } from '../api/queue'
import { Brand, Contact, Identity, Notice } from '../components/UI'
import { journeyCheck, windowLabel } from '../lib/arrival'
import { formatClock } from '../lib/datetime'
import { localPhone, registrationId } from '../lib/registration'
import '../styles/patient.css'

const copy = {
  en: {
    title: 'Register from home',
    switch: 'हिन्दी',
    eta: 'Estimated call time if you join now',
    trip: 'Travel minutes (optional)',
    privacyTrip: 'Your trip stays on this device. The time check includes a 10-minute buffer.',
    fits: 'The trip looks feasible. Check the live estimate again after registering.',
    here: 'Already at the clinic? Show your token at reception after registering.',
    tight: 'There may be little time to spare. Check your token before leaving.',
    risk: 'Your turn may pass while you travel. You can still register. Call the clinic if you need help.',
    invalidTrip: 'Enter 0–240 whole minutes or leave this blank.',
    paused: 'Calls are paused. Check again before travelling.',
    closing: 'You may not be seen before closing. Please call reception before travelling.',
    expires: 'Use link by',
    check: 'Check current timing',
    stale: 'Check the time again to refresh this estimate. Your details are still here.',
    changed: 'Timing changed. Review the new advice before continuing. No token was issued.',
    again: 'Recover my token',
    call: 'Call clinic',
    directions: 'Directions',
    anyway: 'Register anyway',
    checking: 'Checking your invitation…',
    name: 'Patient name',
    mobile: 'Mobile number',
    send: 'Get my token',
    busy: 'Registering…',
    intro:
      'Use this private link once. Show your number at reception when you arrive. If a later number has already gone in, you join the back of the line.',
    consent:
      'I agree to share my name and mobile number with this clinic to coordinate my visit. I can also register at reception.',
    privacy:
      'For adults registering themselves. For a child, help or a privacy request, please contact reception. No automatic messages will be sent.',
    invalid: 'Enter your name and a ten-digit Indian mobile number and confirm your choice.',
    expired: 'This registration is unavailable. Ask reception for help or a new invitation.',
    offline:
      'Registration unconfirmed. Check your connection and retry here with the same details.',
  },
  hi: {
    title: 'घर से पंजीकरण करें',
    switch: 'English',
    eta: 'अभी पंजीकरण करने पर अनुमानित समय',
    trip: 'यात्रा समय, मिनट में (वैकल्पिक)',
    privacyTrip: 'यात्रा समय इसी डिवाइस पर रहेगा। अनुमान में 10 मिनट अतिरिक्त जोड़े जाते हैं।',
    fits: 'समय पर पहुँचना संभव लग रहा है। पंजीकरण के बाद समय फिर जाँचें।',
    here: 'क्लिनिक पहुँच गए हैं? पंजीकरण के बाद काउंटर पर टोकन दिखाएँ।',
    tight: 'समय कम पड़ सकता है। निकलने से पहले टोकन पर समय फिर जाँचें।',
    risk: 'रास्ते में आपका नंबर निकल सकता है। आप फिर भी पंजीकरण कर सकते हैं। मदद के लिए फ़ोन करें।',
    invalidTrip: '0 से 240 तक पूरे मिनट लिखें या खाली छोड़ें।',
    paused: 'अभी मरीज़ों को बुलाना रुका है। निकलने से पहले फिर जाँचें।',
    closing: 'क्लिनिक बंद होने से पहले बारी शायद न आए। निकलने से पहले फ़ोन करें।',
    expires: 'लिंक की समय सीमा',
    check: 'समय फिर जाँचें',
    stale: 'नया समय जाँचें। आपकी जानकारी इस फ़ॉर्म में है।',
    changed: 'समय बदल गया है। आगे बढ़ने से पहले नई जानकारी पढ़ें। टोकन अभी जारी नहीं हुआ है।',
    again: 'मेरा टोकन फिर से देखें',
    call: 'फ़ोन करें',
    directions: 'रास्ता देखें',
    anyway: 'फिर भी पंजीकरण करें',
    checking: 'लिंक जाँचा जा रहा है…',
    name: 'मरीज़ का नाम',
    mobile: 'मोबाइल नंबर',
    send: 'मेरा टोकन लें',
    busy: 'पंजीकरण हो रहा है…',
    intro:
      'इस निजी लिंक का इस्तेमाल एक बार करें। पहुँचने पर काउंटर पर अपना नंबर दिखाएँ। अगर आपके बाद का नंबर अंदर जा चुका है तो आप कतार के अंत में जुड़ेंगे।',
    consent:
      'मैं अपनी बारी के लिए इस क्लिनिक को अपना नाम और मोबाइल नंबर देने के लिए सहमत हूँ। मैं काउंटर पर भी पंजीकरण करवा सकता हूँ।',
    privacy:
      'वयस्क अपने लिए पंजीकरण करें। बच्चों, सहायता या गोपनीयता से जुड़े सवालों के लिए काउंटर पर बात करें। कोई संदेश अपने आप नहीं भेजा जाएगा।',
    invalid: 'अपना नाम और दस अंकों का मोबाइल नंबर डालें और सहमति दें।',
    expired: 'पंजीकरण उपलब्ध नहीं है। मदद या नए लिंक के लिए काउंटर पर बात करें।',
    offline: 'पंजीकरण की पुष्टि नहीं हुई। इंटरनेट जाँचें और इसी पेज पर वही जानकारी दोबारा भेजें।',
  },
}
function unavailable(error) {
  return [400, 404, 409].includes(error.status)
}

export default function JoinPage() {
  const { slug } = useParams()
  const navigate = useNavigate()
  const [lang, setLang] = useState('en')
  const t = copy[lang]
  const other = lang === 'en' ? 'hi' : 'en'
  const [preview, setPreview] = useState(null)
  const [travel, setTravel] = useState('')
  const [uncertain, setUncertain] = useState(false)
  const [stale, setStale] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [checking, setChecking] = useState(true)
  const checkRef = useRef(null)
  const clinic = preview?.clinic
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [key] = useState(registrationId)
  const invite = window.location.hash.slice(1)
  const advice = journeyCheck(preview, travel)
  const caution = ['risk', 'paused', 'closing'].includes(advice)
  useEffect(() => {
    const controller = new AbortController()
    previewRegistration(slug, invite, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        setPreview(data)
        setStale(false)
        setError('')
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setError(unavailable(err) ? 'expired' : 'stale')
        setStale(true)
      })
      .finally(() => {
        if (!controller.signal.aborted) setChecking(false)
      })
    return () => controller.abort()
  }, [slug, invite, attempt])
  useEffect(() => {
    if (!preview || uncertain) return
    const invalidate = () => setStale(true)
    const remaining = Date.parse(preview.expires_at) - Date.parse(preview.as_of)
    const timer = setTimeout(invalidate, Math.min(60000, remaining))
    window.addEventListener('offline', invalidate)
    document.addEventListener('visibilitychange', invalidate)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('offline', invalidate)
      document.removeEventListener('visibilitychange', invalidate)
    }
  }, [preview, uncertain])

  function refresh() {
    setChecking(true)
    setAttempt((n) => n + 1)
  }

  async function submit(event) {
    event.preventDefault()
    if (busy || checking || error === 'expired') return
    if (!uncertain && stale) return refresh()
    if (advice === 'invalid') return
    if (!consent || name.trim().length < 2 || !/^\d{10}$/.test(phone)) {
      setError('invalid')
      return
    }
    setBusy(true)
    setError('')
    let submitted = uncertain
    try {
      // A retry after a lost response must reach the idempotent join directly.
      // A used invitation can no longer be previewed.
      if (!uncertain) {
        const current = await previewRegistration(slug, invite)
        setPreview(current)
        setStale(false)
        const next = journeyCheck(current, travel)
        if (
          next !== advice &&
          (['risk', 'paused', 'closing'].includes(next) ||
            (next === 'tight' && advice === 'fits'))
        ) {
          setError('changed')
          checkRef.current?.focus()
          return
        }
      }
      submitted = true
      const ticket = await registerRemotely(slug, {
        patient_name: name.trim(),
        patient_phone: phone,
        request_id: key,
        invite,
        consent,
      })
      if (!ticket?.id || !Number.isInteger(ticket.token_number)) throw new Error()
      navigate('/q/' + encodeURIComponent(slug) + '/' + encodeURIComponent(ticket.id), {
        replace: true,
        state: { lang, travel },
      })
    } catch (err) {
      if (unavailable(err)) setError('expired')
      else if (submitted) {
        setUncertain(true)
        setError('offline')
      } else {
        setStale(true)
        setError('stale')
      }
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="patient-page" lang={lang}>
      <header>
        {clinic ? <Identity name={clinic.name} doctor={clinic.doctor_name} /> : <Brand />}
        <button className="language" lang={other} onClick={() => setLang(other)}>
          <Languages />
          {t.switch}
        </button>
      </header>
      {error === 'expired' ? (
        <Notice>{t.expired}</Notice>
      ) : clinic ? (
        <form className="panel remote-form" onSubmit={submit} noValidate autoComplete="off">
          <h2>{t.title}</h2>
          {!uncertain && (
            <section className="trip-check" tabIndex={-1} ref={checkRef}>
              {stale || checking ? (
                <>
                  <p>{checking ? t.checking : t.stale}</p>
                  <button type="button" disabled={busy || checking} onClick={refresh}>
                    {t.check}
                  </button>
                </>
              ) : (
                <>
                  {advice !== 'paused' && advice !== 'closing' && (
                    <div>
                      <p>{t.eta}</p>
                      <strong>{windowLabel(preview)}</strong>
                      <span>
                        {lang === 'hi' ? 'अपडेट' : 'Updated'} {formatClock(preview.as_of)}
                        {' · '}
                        {t.expires} {formatClock(preview.expires_at)}
                      </span>
                    </div>
                  )}
                  <label>
                    {t.trip}
                    <input
                      inputMode="numeric"
                      value={travel}
                      placeholder="20"
                      onChange={(e) => setTravel(e.target.value)}
                      disabled={busy || uncertain}
                    />
                  </label>
                  <p>{t.privacyTrip}</p>
                  <div aria-live="polite">
                    {error === 'changed' && <p role="alert">{t.changed}</p>}
                    {advice !== 'unknown' && (
                      <p
                        className={
                          caution || advice === 'invalid' || advice === 'tight'
                            ? 'trip-warning'
                            : 'trip-fit'
                        }
                      >
                        {advice === 'invalid' ? t.invalidTrip : t[advice]}
                      </p>
                    )}
                    {caution && clinic.phone && (
                      <a className="button" href={'tel:' + clinic.phone}>
                        {t.call}
                      </a>
                    )}
                  </div>
                </>
              )}
            </section>
          )}
          <p>{t.intro}</p>
          <label>
            {t.name}
            <input
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={busy || uncertain}
            />
          </label>
          <label>
            {t.mobile}
            <input
              required
              type="tel"
              inputMode="numeric"
              value={phone}
              onChange={(e) => setPhone(localPhone(e.target.value))}
              disabled={busy || uncertain}
            />
          </label>
          <label className="consent-row">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              required
              disabled={busy || uncertain}
            />
            {t.consent}
          </label>
          <p>{t.privacy}</p>
          {(error === 'invalid' || error === 'offline') && <Notice>{t[error]}</Notice>}
          <button
            className="primary-button"
            disabled={busy || checking || (!stale && advice === 'invalid')}
          >
            {busy
              ? t.busy
              : uncertain
                ? t.again
                : stale
                  ? t.check
                  : caution
                    ? t.anyway
                    : t.send}
          </button>
        </form>
      ) : error ? (
        <Notice retry={checking ? null : refresh} label={t.check}>
          {lang === 'hi' ? 'क्लिनिक से संपर्क नहीं हो पाया।' : 'Could not reach the clinic.'}
        </Notice>
      ) : (
        <p role="status">{t.checking}</p>
      )}
      {clinic && (stale || error === 'expired' || uncertain) && (
        <Contact clinic={clinic} call={t.call} directions={t.directions} />
      )}
    </main>
  )
}
