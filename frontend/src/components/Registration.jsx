import { localPhone } from '../lib/registration'
import { TicketPlus, Plus } from 'lucide-react'

function ReceiptWarning({ recovery, onReview, onClear }) {
  const { recovered, multiple, error } = recovery
  return (
    <div className="receipt-warning">
      {recovered ? (
        <>
          <p role="status">
            A token matches this name and number. Confirm it with the patient before sharing.
          </p>
          {recovered.status === 'waiting' ? (
            <button
              type="button"
              className="primary-button"
              onClick={() => onReview(recovered)}
            >
              Review token #{recovered.token_number}
            </button>
          ) : (
            <p>Check token #{recovered.token_number} in today’s report.</p>
          )}
        </>
      ) : (
        <p role="alert">
          {multiple
            ? 'Multiple tokens match. Check today’s report.'
            : error + ' A token may already exist. Check the queue before trying again.'}
        </p>
      )}
      <button type="button" className="link-button" onClick={onClear}>
        Clear form
      </button>
    </div>
  )
}

export default function Registration({
  form,
  errors,
  inputRef,
  busy,
  adding,
  readOnly,
  messaging,
  update,
  onSubmit,
  recovery,
  onReview,
  onClear,
}) {
  return (
    <section className="panel registration">
      <h2>
        <TicketPlus />
        New token
      </h2>
      <form onSubmit={onSubmit} noValidate autoComplete="off">
        <label>
          Patient name
          <input
            ref={inputRef}
            type="text"
            value={form.patientName}
            placeholder="Full name"
            onChange={(e) => update('patientName', e.target.value)}
            readOnly={adding || readOnly}
            minLength={2}
            maxLength={80}
            required
            aria-invalid={!!errors.patientName}
            aria-describedby={errors.patientName ? 'name-error' : undefined}
          />
          {errors.patientName && (
            <small role="alert" id="name-error">
              {errors.patientName}
            </small>
          )}
        </label>
        <label>
          Mobile number
          <span className="phone-field">
            <span>+91</span>
            <input
              type="tel"
              value={form.patientPhone}
              placeholder="10-digit number"
              inputMode="numeric"
              readOnly={adding || readOnly}
              onChange={(e) => update('patientPhone', localPhone(e.target.value))}
              required
              aria-invalid={!!errors.patientPhone}
              aria-describedby={errors.patientPhone ? 'phone-error' : undefined}
            />
          </span>
          {errors.patientPhone && (
            <small role="alert" id="phone-error">
              {errors.patientPhone}
            </small>
          )}
        </label>
        {messaging && (
          <label className="message-consent">
            <input
              type="checkbox"
              checked={!!form.notify}
              disabled={adding}
              onChange={(e) => update('notify', e.target.checked)}
            />
            Patient agrees to WhatsApp queue updates
          </label>
        )}
        {errors.form && (
          <p className="form-error" role="alert">
            {errors.form}
          </p>
        )}
        {recovery && !adding && (
          <ReceiptWarning recovery={recovery} onReview={onReview} onClear={onClear} />
        )}
        <button
          type="submit"
          className={recovery ? undefined : 'primary-button'}
          disabled={busy}
        >
          <Plus />
          {adding ? 'Adding…' : 'Add to queue'}
        </button>
      </form>
    </section>
  )
}
