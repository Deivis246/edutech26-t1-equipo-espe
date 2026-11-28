import { useState } from 'react'
import type { FormEvent } from 'react'
import { keys, useActivityGrades, useSave } from './api'
import { Empty, ErrorBox, Field, Icon, Loading, Notice, SectionTitle, dateLabel, number } from './components'
import { activityKindLabels } from './types'
import type { Student, StudentActivityGrade, StudentActivityGradeInput } from './types'

function ActivityGradeForm({ grade, pending, onSubmit, onCancel }: {
  grade?: StudentActivityGrade
  pending: boolean
  onSubmit: (data: StudentActivityGradeInput) => void
  onCancel: () => void
}) {
  const today = new Date()
  const localDate = new Date(today.getTime() - today.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
  const [validation, setValidation] = useState('')
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const score = Number(fields.get('score'))
    const maxScore = Number(fields.get('max_score'))
    if (maxScore <= 0 || score > maxScore) {
      setValidation('El puntaje máximo debe ser mayor que cero y la nota no puede superarlo.')
      return
    }
    setValidation('')
    onSubmit({
      title: String(fields.get('title') ?? '').trim(),
      kind: fields.get('kind') as StudentActivityGradeInput['kind'],
      activity_date: String(fields.get('activity_date') ?? ''),
      score,
      max_score: maxScore,
    })
  }

  return <form className="question-editor stack" onSubmit={submit}>
    <h3>{grade ? 'Editar nota' : 'Registrar nota'}</h3>
    <div className="form-grid">
      <Field label="Actividad"><input name="title" defaultValue={grade?.title} placeholder="Ej. Taller de fracciones" required maxLength={160} autoFocus /></Field>
      <Field label="Tipo"><select name="kind" defaultValue={grade?.kind ?? 'homework'}>
        {Object.entries(activityKindLabels).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
      </select></Field>
      <Field label="Fecha"><input type="date" name="activity_date" defaultValue={grade?.activity_date ?? localDate} required /></Field>
      <Field label="Puntaje máximo"><input type="number" name="max_score" defaultValue={grade?.max_score} min="0" max="1000" step="any" required /></Field>
      <Field label="Nota obtenida"><input type="number" name="score" defaultValue={grade?.score} min="0" max="1000" step="any" required /></Field>
    </div>
    <ErrorBox error={validation} />
    <div className="actions">
      <button className="button button-primary" disabled={pending}><Icon name="check" />{pending ? 'Guardando…' : 'Guardar nota'}</button>
      <button className="button button-plain" type="button" onClick={onCancel} disabled={pending}>Cancelar</button>
    </div>
  </form>
}

export function StudentActivityGrades({ student, onBack }: { student: Student; onBack: () => void }) {
  const grades = useActivityGrades(student.id)
  const save = useSave([keys.activityGrades(student.id)])
  const [editor, setEditor] = useState<'create' | StudentActivityGrade | null>(null)
  const [feedback, setFeedback] = useState('')
  const editing = editor && editor !== 'create' ? editor : undefined
  const path = `/students/${student.id}/activity-grades`

  function openEditor(next: typeof editor) {
    save.reset()
    setEditor(next)
    setFeedback('')
  }

  return <section className="surface padded stack">
    <button className="back-link button-plain" type="button" onClick={onBack} disabled={save.isPending}>
      <Icon name="caret-left" />Volver a estudiantes del curso
    </button>
    <SectionTitle title="Notas de actividades" detail={student.display_name}
      action={!editor && <button className="button button-primary" type="button" onClick={() => openEditor('create')}>
        <Icon name="plus" />Registrar nota
      </button>} />
    {feedback && <Notice tone="success">{feedback}</Notice>}
    {editor && <ActivityGradeForm key={editing?.id ?? 'create'} grade={editing} pending={save.isPending}
      onCancel={() => openEditor(null)} onSubmit={data => {
        save.mutate({ path: editing ? `${path}/${editing.id}` : path, method: editing ? 'PUT' : 'POST', data }, {
          onSuccess: () => {
            setEditor(null)
            setFeedback('Se guardó la nota en el historial académico.')
          },
        })
      }} />}
    <ErrorBox error={save.error ?? grades.error} />
    {grades.isPending ? <Loading label="Cargando notas…" /> : grades.data && (
      grades.data.length ? <ul className="compact-list in-card viewport-panel-scroll">
        {grades.data.map(grade => <li key={grade.id}>
          <span><strong>{grade.title}</strong><small>{activityKindLabels[grade.kind]} · {dateLabel(grade.activity_date)}{grade.is_demo && ' · Ejemplo'}</small></span>
          <div className="actions">
            <span className="points">{number.format(grade.score)} / {number.format(grade.max_score)}</span>
            <button className="button button-secondary" type="button" disabled={!!editor}
              aria-label={`Editar nota de ${grade.title}`} onClick={() => openEditor(grade)}><Icon name="pencil-simple" />Editar</button>
          </div>
        </li>)}
      </ul> : <Empty icon="notebook" title="Aún no hay notas de actividades" />
    )}
  </section>
}
