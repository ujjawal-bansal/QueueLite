import { TicketPlus, Plus } from 'lucide-react'

export default function Registration({
  form,
  errors,
  inputRef,
  busy,
  adding,
  update,
  onSubmit,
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
              onChange={(e) =>
                update('patientPhone', e.target.value.replace(/\D/g, '').slice(0, 10))
              }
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
        {errors.form && (
          <p className="form-error" role="alert">
            {errors.form}
          </p>
        )}
        <button type="submit" className="primary-button" disabled={busy}>
          <Plus />
          {adding ? 'Adding…' : 'Add to queue'}
        </button>
      </form>
    </section>
  )
}
