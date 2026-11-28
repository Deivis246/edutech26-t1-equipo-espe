import type { FormEvent } from 'react'
import { ErrorBox, Field, Icon, SectionTitle } from './components'
import type { Student } from './types'

export function StudentForm({
  title,
  initial,
  pending,
  error,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  title: string
  initial?: Student | null
  pending: boolean
  error: unknown
  submitLabel: string
  onSubmit: (data: { nombre1: string; nombre2: string; apellido1: string; apellido2: string }) => void
  onCancel: () => void
}) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    onSubmit({
      nombre1: String(fields.get('nombre1') ?? '').trim(),
      nombre2: String(fields.get('nombre2') ?? '').trim(),
      apellido1: String(fields.get('apellido1') ?? '').trim(),
      apellido2: String(fields.get('apellido2') ?? '').trim(),
    })
  }

  return (
    <section className="surface padded stack">
      <SectionTitle title={title} detail="Primer nombre y primer apellido son obligatorios." />
      <form className="form-grid" onSubmit={handleSubmit}>
        <Field label="Primer nombre">
          <input name="nombre1" required maxLength={60} defaultValue={initial?.nombre1 ?? ''} autoFocus />
        </Field>
        <Field label="Segundo nombre (opcional)">
          <input name="nombre2" maxLength={60} defaultValue={initial?.nombre2 ?? ''} />
        </Field>
        <Field label="Primer apellido">
          <input name="apellido1" required maxLength={60} defaultValue={initial?.apellido1 ?? ''} />
        </Field>
        <Field label="Segundo apellido (opcional)">
          <input name="apellido2" maxLength={60} defaultValue={initial?.apellido2 ?? ''} />
        </Field>
        <div className="actions">
          <button className="button button-primary" disabled={pending}>
            <Icon name="check" />{pending ? 'Guardando…' : submitLabel}
          </button>
          <button type="button" className="button button-plain" disabled={pending} onClick={onCancel}>Cancelar</button>
        </div>
      </form>
      <ErrorBox error={error} />
    </section>
  )
}
