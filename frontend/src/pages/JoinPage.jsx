import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Languages } from 'lucide-react'
import { getClinic, registerRemotely } from '../api/queue'
import { Brand, Identity, Notice } from '../components/UI'
import { localPhone, registrationId } from '../lib/registration'
import '../styles/patient.css'

const copy = {
  en: {
    title: 'Register from home',
    switch: 'हिन्दी',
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
export default function JoinPage() {
  const { slug } = useParams()
  const navigate = useNavigate()
  const [lang, setLang] = useState('en')
  const t = copy[lang]
  const other = lang === 'en' ? 'hi' : 'en'
  const [clinic, setClinic] = useState(null)
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [key] = useState(registrationId)
  const [invite] = useState(() => window.location.hash.slice(1))
  useEffect(() => {
    let active = true
    getClinic()
      .then((value) => {
        if (active && value?.slug === slug && invite) setClinic(value)
        else if (active) setError('expired')
      })
      .catch(() => {
        if (active) setError('offline')
      })
    return () => {
      active = false
    }
  }, [slug, invite])
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    if (!consent || name.trim().length < 2 || !/^\d{10}$/.test(phone)) {
      setError('invalid')
      return
    }
    setBusy(true)
    setError('')
    try {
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
        state: { lang },
      })
    } catch (err) {
      setError([400, 404, 409].includes(err.status) ? 'expired' : 'offline')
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
      {clinic ? (
        <form className="panel remote-form" onSubmit={submit} noValidate autoComplete="off">
          <h2>{t.title}</h2>
          <p>{t.intro}</p>
          <label>
            {t.name}
            <input
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={busy}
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
              disabled={busy}
            />
          </label>
          <label className="consent-row">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              required
              disabled={busy}
            />
            {t.consent}
          </label>
          <p>{t.privacy}</p>
          {error && <Notice>{t[error]}</Notice>}
          <button className="primary-button" disabled={busy}>
            {busy ? t.busy : t.send}
          </button>
        </form>
      ) : error ? (
        <Notice
          retry={error === 'offline' ? () => window.location.reload() : null}
          label={lang === 'hi' ? 'फिर कोशिश करें' : 'Try again'}
        >
          {t[error]}
        </Notice>
      ) : (
        <p role="status">{lang === 'hi' ? 'क्लिनिक से जुड़ रहे हैं…' : 'Connecting to the clinic…'}</p>
      )}
    </main>
  )
}
