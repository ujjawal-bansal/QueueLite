import { useState, useEffect } from 'react'
import { departure, journeyCheck } from '../lib/arrival'
import { muteMessages } from '../api/queue'

export function ArrivalPlan({ status, lang, stale, initialTravel = '' }) {
  const hi = lang === 'hi'
  const [travel, setTravel] = useState(initialTravel)
  const [buffer, setBuffer] = useState('10')
  const [enabled, setEnabled] = useState(false)
  const [failed, setFailed] = useState(false)
  const [sent, setSent] = useState(false)
  const plan = stale ? null : departure(status, travel, buffer)
  const risk = journeyCheck(status, travel) === 'risk'
  const leave = hi ? 'अब क्लिनिक के लिए निकलें।' : 'Leave for the clinic now.'
  useEffect(() => {
    if (!enabled || !plan?.due || risk || sent || document.visibilityState !== 'visible') return
    const timer = setTimeout(() => {
      try {
        new Notification('QueueLite', {
          body: hi ? 'अपना यात्रा समय जाँचें।' : 'Check your departure time.',
          tag: 'queuelite-arrival',
        })
        setSent(true)
      } catch {
        setFailed(true)
      }
    }, 0)
    return () => clearTimeout(timer)
  }, [enabled, plan?.due, risk, hi, sent])
  async function alert() {
    if (enabled) {
      setEnabled(false)
      return
    }
    try {
      if ((await Notification.requestPermission()) === 'granted') setEnabled(true)
      else setFailed(true)
    } catch {
      setFailed(true)
    }
  }
  return (
    <section
      className="panel arrival-plan"
      hidden={
        stale || status.missed_window || !!status.paused_until || status.estimate_after_closing
      }
    >
      <h2>{hi ? 'कब निकलें?' : 'When should I leave?'}</h2>
      <p>
        {hi
          ? 'समय मिनटों में डालें। आपकी लोकेशन नहीं ली जाती।'
          : 'Enter minutes. Your location stays private.'}
      </p>
      <div>
        <label>
          {hi ? 'यात्रा समय' : 'Travel time'}
          <input
            inputMode="numeric"
            placeholder="20"
            value={travel}
            onChange={(e) => setTravel(e.target.value)}
          />
        </label>
        <label>
          {hi ? 'अतिरिक्त समय' : 'Extra time'}
          <input
            inputMode="numeric"
            value={buffer}
            onChange={(e) => setBuffer(e.target.value)}
          />
        </label>
      </div>
      {travel && (
        <strong role="status">
          {plan
            ? plan.due
              ? risk
                ? hi
                  ? 'रास्ते में आपका नंबर निकल सकता है। निकलने से पहले क्लिनिक से बात करें।'
                  : 'Your turn may pass before you arrive. Call reception before travelling.'
                : Number(travel) === 0
                  ? hi
                    ? 'काउंटर पर टोकन दिखाएँ।'
                    : 'Check in at reception.'
                  : leave
              : hi
                ? `${plan.time} तक निकलें।`
                : `Leave by ${plan.time}`
            : hi
              ? 'यात्रा 0–240 और अतिरिक्त समय 0–60 मिनट रखें।'
              : 'Use 0–240 travel minutes and 0–60 extra minutes.'}
        </strong>
      )}
      {plan && (
        <p>
          {hi
            ? 'यह अनुमान बदल सकता है। पहुँचने पर काउंटर पर टोकन दिखाएँ।'
            : 'This estimate can change. Check in at reception on arrival.'}
        </p>
      )}
      {plan && !plan.due && 'Notification' in window && !failed && !sent && (
        <button onClick={alert}>
          {enabled
            ? hi
              ? 'अलर्ट बंद करें'
              : 'Turn off alert'
            : hi
              ? 'पेज खुला हो तो अलर्ट दें'
              : 'Alert me while this page is visible'}
        </button>
      )}
      {failed && (
        <p role="status">
          {hi
            ? 'अलर्ट उपलब्ध नहीं है। समय यहाँ देखते रहें।'
            : 'Alert unavailable. Keep checking this screen.'}
        </p>
      )}
    </section>
  )
}

export function Mute({ slug, id, lang, onChange }) {
  const [result, setResult] = useState('')
  const hi = lang === 'hi'
  async function stop() {
    setResult('pending')
    try {
      if ((await muteMessages(slug, id)) !== true) throw new Error()
      setResult('done')
      onChange()
    } catch {
      setResult('failed')
    }
  }
  if (result === 'done')
    return <p role="status">{hi ? 'संदेश बंद हैं।' : 'Automatic messages turned off.'}</p>
  return (
    <div className="mute">
      <button disabled={result === 'pending'} onClick={stop}>
        {hi ? 'व्हाट्सऐप संदेश बंद करें' : 'Stop WhatsApp updates'}
      </button>
      {result === 'failed' && (
        <p role="alert">{hi ? 'फिर कोशिश करें।' : 'Could not confirm. Try again.'}</p>
      )}
    </div>
  )
}
