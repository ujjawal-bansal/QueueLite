import { formatToday } from './datetime.js'

// Only a previous clinic day is stale. An invalid timestamp isn't proof
// that a visit has expired. The server's Date header may be absent on CORS.
export function earlierVisit(issued, responseDate, fallback = Date.now()) {
  if (!issued) return false
  const created = new Date(issued)
  const timestamp = typeof responseDate === 'number' ? responseDate : Date.parse(responseDate)
  const now = new Date(Number.isFinite(timestamp) ? timestamp : fallback)
  return created < now && formatToday(created) !== formatToday(now)
}

export const messages = {
  en: {
    language: 'हिन्दी',
    loading: 'Finding your token…',
    wait: 'The first update can take a minute.',
    missing: 'Token not found. Check the link with the front desk.',
    offline: 'Unable to update your token. Check your connection.',
    stale: 'Last known token. Check with the clinic before travelling.',
    retry: 'Try again',
    token: 'Your token',
    now: 'Now serving',
    estimate: 'Estimated turn',
    ask: 'Ask the desk',
    soon: 'Next',
    previous: 'Previous visit',
    previousNote:
      'This token was issued on an earlier day. Check with the clinic for today’s queue.',
    recheck: 'Check my status',
    call: 'Call clinic',
    directions: 'Directions',
    auto: 'Updates automatically',
    updated: (time) => `Updated at ${time}`,
    clinic: 'Clinic',
    waiting: 'Waiting',
    reserved: 'Check in at reception',
    passed: 'Your number has passed',
    passedNote:
      'Check in at reception to join the back of the queue. The wait shown starts if you arrive now.',
    cancelled: 'Cancelled',
    cancelNote: 'Please speak to reception if you still need a visit.',
    checkIn:
      'Show your token at reception on arrival. If a later number has already been called, you will join the back of the queue.',
    arrived: 'You are checked in. Stay close enough to hear your number.',
    pause: (time) => 'Calls paused until ' + time,
    pauseNote: 'Please check again before travelling. Your token stays valid.',
    in_progress: 'Your turn',
    no_show: 'Missed turn',
    done: 'Completed',
    doneNote: 'Thank you for visiting. You can close this page.',
    noShowNote: 'Speak to the front desk to rejoin the queue.',
    calledNote: 'Please go in now. The doctor is ready to see you.',
    next: 'You’re next',
    nextNote: 'Stay near the consultation room and wait for your number.',
    ahead: (n) => `${n} ${n === 1 ? 'patient' : 'patients'} ahead of you`,
    near: 'If you’re away, please head to the clinic now. Your turn may change.',
    far: 'Allow time to reach the clinic. Your estimated turn can change as the queue moves.',
    noTime: 'Your turn time is not available yet. Please check again before you leave.',
    late: 'Your turn may fall after closing. Please call the clinic before you travel.',
    hello: (name) => `Hello, ${name}`,
  },
  hi: {
    language: 'English',
    loading: 'आपका टोकन खोज रहे हैं…',
    wait: 'पहली बार जानकारी आने में एक मिनट लग सकता है।',
    missing: 'टोकन नहीं मिला। कृपया काउंटर पर लिंक की जाँच करवाएँ।',
    offline: 'टोकन की जानकारी नहीं मिल रही है। अपना इंटरनेट कनेक्शन जाँचें।',
    stale: 'यह पिछली जानकारी है। निकलने से पहले क्लिनिक से पूछ लें।',
    retry: 'फिर कोशिश करें',
    token: 'आपका टोकन',
    now: 'अभी अंदर',
    estimate: 'अनुमानित समय',
    ask: 'काउंटर पर पूछें',
    soon: 'अगला नंबर',
    previous: 'पुराना टोकन',
    previousNote: 'यह टोकन आज का नहीं है। आज की कतार के लिए क्लिनिक से बात करें।',
    recheck: 'मेरी स्थिति देखें',
    call: 'फ़ोन करें',
    directions: 'रास्ता देखें',
    auto: 'जानकारी अपने आप बदलती है',
    updated: (time) => `पिछला अपडेट ${time} पर मिला।`,
    clinic: 'क्लिनिक',
    waiting: 'प्रतीक्षा में',
    reserved: 'काउंटर पर टोकन दिखाएँ',
    passed: 'आपका नंबर निकल चुका है',
    passedNote: 'काउंटर पर टोकन दिखाकर कतार के अंत में जुड़ें। यह समय अभी पहुँचने का अनुमान है।',
    cancelled: 'रद्द',
    cancelNote: 'अगर अभी भी डॉक्टर से मिलना है तो काउंटर पर बात करें।',
    checkIn:
      'पहुँचने पर काउंटर पर अपना टोकन दिखाएँ। अगर आपके बाद का नंबर बुलाया जा चुका है तो आप कतार के अंत में जुड़ेंगे।',
    arrived: 'आपकी उपस्थिति दर्ज है। पास ही रहें और अपना नंबर सुनें।',
    pause: (time) => time + ' तक विराम है',
    pauseNote: 'निकलने से पहले फिर जाँचें। आपका टोकन मान्य है।',
    in_progress: 'आपकी बारी है',
    no_show: 'बारी छूट गई',
    done: 'जाँच पूरी हुई',
    doneNote: 'आने के लिए धन्यवाद। अब आप यह पेज बंद कर सकते हैं।',
    noShowNote: 'फिर से कतार में जुड़ने के लिए काउंटर पर बात करें।',
    calledNote: 'डॉक्टर आपको बुला रहे हैं। कृपया अब अंदर जाएँ।',
    next: 'अगला नंबर आपका है',
    nextNote: 'कृपया डॉक्टर के कमरे के पास रहें और अपना नंबर बुलाए जाने का इंतज़ार करें।',
    ahead: (n) => `आपसे पहले ${n} मरीज़ ${n === 1 ? 'है' : 'हैं'}`,
    near: 'अगर आप बाहर हैं तो अब क्लिनिक के लिए निकलें। समय बदल सकता है।',
    far: 'क्लिनिक पहुँचने के लिए समय रखें। कतार आगे बढ़ने पर अनुमानित समय बदल सकता है।',
    noTime: 'अभी समय का अनुमान उपलब्ध नहीं है। निकलने से पहले दोबारा जाँचें।',
    late: 'क्लिनिक बंद होने से पहले आपकी बारी शायद न आए। निकलने से पहले फ़ोन करें।',
    hello: (name) => `नमस्ते, ${name}`,
  },
}

// Three people is a cue to leave, never a travel-time prediction.
export function patientView(data, language, clock) {
  const t = messages[language]
  const status = data.token.status
  if (status === 'cancelled') return { title: t.cancelled, note: t.cancelNote }
  if (status === 'done') return { title: t.done, note: t.doneNote }
  if (status === 'no_show') return { title: t.no_show, note: t.noShowNote }
  if (status === 'in_progress') return { title: t.in_progress, note: t.calledNote }
  const n = data.patients_ahead
  const title = n === 0 ? t.next : Number.isInteger(n) ? t.ahead(n) : t.waiting
  if (data.estimate_after_closing) return { title, note: t.late, time: t.ask }
  if (status === 'reserved' && data.missed_window)
    return { title: t.passed, note: t.passedNote, time: clock || t.ask }
  if (status === 'reserved')
    return { title: n === 0 ? t.reserved : title, note: t.checkIn, time: clock || t.ask }
  if (data.token.checked_in_at) return { title, note: t.arrived, time: clock || t.soon }
  if (n === 0) return { title, note: t.nextNote, time: t.soon }
  if (!clock) return { title, note: t.noTime, time: '—' }
  return { title, note: n != null && n <= 3 ? t.near : t.far, time: clock }
}
