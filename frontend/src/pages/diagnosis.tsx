import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { keys, useApi, useHealth, useSave, useStudents } from '../api'
import { useCurrentExam } from '../App'
import { Badge, ButtonLink, Empty, ErrorBox, Field, Icon, Loading, Notice, SectionTitle, dateLabel, examPath, number, studentName } from '../components'
import type { Approval, Diagnosis, EvidenceStatus, Finding, Group, Intervention, Recommendation, Student } from '../types'

function useDiagnosis(id: string) {
  return useApi<Diagnosis>(keys.diagnosis(id), `/assessments/${id}/diagnosis`)
}

function EvidenceCard({ finding, students, examId }: { finding: Finding; students: Student[]; examId: string }) {
  const [note, setNote] = useState(finding.teacher_note ?? '')
  const [editing, setEditing] = useState(false)
  const save = useSave([keys.diagnosis(examId), keys.recommendations(examId), keys.comparison])
  const extra = finding.finding_type === 'additional_prerequisite_gap'
  function decide(status: Exclude<EvidenceStatus, 'proposed'>) {
    save.mutate({ path: `/findings/${finding.id}/decision`, method: 'PATCH', data: { status, note: note.trim() || null } },
      { onSuccess: () => setEditing(false) })
  }
  return <article className={`surface padded stack evidence-card ${extra ? 'evidence-additional' : ''}`}>
    <div className="row-between"><div><small className="muted">{studentName(students, finding.student_id)}</small><h3>{finding.label}</h3></div><Badge status={finding.status} /></div>
    <p>{finding.evidence.observed_issue}</p>
    <blockquote className="evidence-text">{finding.evidence.step}</blockquote>
    {extra && <dl className="detail-grid">
      <div><dt>Actividad de verificación</dt><dd>{finding.verification_activity}</dd></div>
      {finding.confidence !== null && <div><dt>Señal heurística de confianza</dt><dd>{number.format(finding.confidence * 100)} %</dd></div>}
    </dl>}
    {editing ? <div className="stack">
      <Field label="Nota docente" hint={extra ? 'Para aceptar la hipótesis, explica cómo la verificaste.' : undefined}>
        <textarea rows={2} maxLength={2000} value={note} onChange={event => setNote(event.target.value)} />
      </Field>
      <div className="actions">
        <button className="button button-primary" type="button" disabled={save.isPending || (extra && !note.trim())}
          onClick={() => decide('accepted')}><Icon name="check" />Aceptar hallazgo</button>
        <button className="button button-secondary" type="button" disabled={save.isPending}
          onClick={() => decide('needs_more_evidence')}>Solicitar evidencia</button>
        <button className="button button-danger" type="button" disabled={save.isPending}
          onClick={() => decide('rejected')}>Descartar hallazgo</button>
        <button className="button button-plain" type="button" onClick={() => setEditing(false)}>Cancelar</button>
      </div>
    </div> : <>
      {finding.teacher_note && <p className="muted">Nota docente · {finding.teacher_note}</p>}
      <div className="actions"><button type="button" className="button button-secondary"
        onClick={() => { setNote(finding.teacher_note ?? ''); setEditing(true) }}>
        <Icon name="pencil-simple" />{finding.status === 'pending_review' || finding.status === 'proposed' ? 'Validar hallazgo' : 'Cambiar decisión'}
      </button></div>
    </>}
    <ErrorBox error={save.error} />
  </article>
}

function GroupCard({ group, students, supported, id }: { group: Group; students: Student[]; supported: string[]; id: string }) {
  const [chosen, setChosen] = useState(group.student_ids)
  const save = useSave([keys.diagnosis(id), keys.recommendations(id), keys.comparison])
  function decide(status: Approval) {
    save.mutate({ path: `/groups/${group.id}/decision`, method: 'PATCH',
      data: { status, student_ids: status === 'approved' ? chosen : null } })
  }
  return <article className="surface padded stack">
    <div className="row-between"><div><h3>{group.label}</h3><p className="muted">{group.evidence_count} evidencias detectadas para {group.student_ids.length} estudiantes</p></div><Badge status={group.status} /></div>
    <fieldset className="member-list"><legend>Estudiantes con evidencia de esta dificultad</legend>
      {supported.map(student => <label className="check" key={student}><input type="checkbox" checked={chosen.includes(student)}
        onChange={event => setChosen(previous => event.target.checked ? [...previous, student] : previous.filter(value => value !== student))} />
        {studentName(students, student)}</label>)}
    </fieldset>
    <ErrorBox error={save.error} />
    <div className="actions">
      <button className="button button-primary" disabled={save.isPending || !chosen.length} onClick={() => decide('approved')}>
        <Icon name="check-circle" />{group.status === 'approved' ? 'Guardar miembros' : 'Aprobar grupo'}</button>
      {group.status !== 'rejected' && <button className="button button-danger" disabled={save.isPending} onClick={() => decide('rejected')}>Descartar grupo</button>}
    </div>
  </article>
}

export function Findings() {
  const exam = useCurrentExam()
  const diagnosis = useDiagnosis(exam.id)
  const students = useStudents(exam.class_id)
  const health = useHealth()
  const [filter, setFilter] = useState('all')
  const all = diagnosis.data?.findings ?? []
  const visible = all.filter(item => filter === 'all' || item.student_id === filter)
  const expected = visible.filter(item => item.finding_type === 'expected_skill_gap')
  const additional = visible.filter(item => item.finding_type === 'additional_prerequisite_gap')
  return <div className="stack">
    <section className="surface padded stack">
      <SectionTitle title="Hallazgos de aprendizaje" detail={health.data?.ai_mode === 'provider'
        ? 'Gemini analiza los errores y propone temas para reforzar con base en la evidencia disponible. Si no puede identificar la causa exacta, se muestra una recomendación contextual.'
        : 'Modo demo: se muestran hallazgos heurísticos. Activa un proveedor de IA para obtener explicaciones específicas de cada error.'}
        action={<button className="button button-secondary" onClick={() => void diagnosis.refetch()} disabled={diagnosis.isFetching}>
          <Icon name="arrow-clockwise" />Actualizar</button>} />
      {all.length > 0 && <Field label="Filtrar por estudiante"><select value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="all">Todos los estudiantes</option>
        {(students.data ?? []).map(student => <option key={student.id} value={student.id}>{student.display_name}</option>)}
      </select></Field>}
    </section>
    <ErrorBox error={diagnosis.error ?? students.error} />
    {diagnosis.isPending && <Loading />}
    {diagnosis.isSuccess && !visible.length && <section className="surface">
      <Empty icon="magnifying-glass" title="Sin hallazgos para mostrar" detail="Los hallazgos aparecen cuando FastAPI analiza las respuestas."
        action={<ButtonLink to={examPath(exam.id, 'entregas')} variant="secondary">Ver entregas</ButtonLink>} />
    </section>}
    {expected.length > 0 && <section className="stack"><SectionTitle title="Errores en habilidades evaluadas" />
      <div className="cards-grid">{expected.map(finding => <EvidenceCard key={finding.id} finding={finding} students={students.data ?? []} examId={exam.id} />)}</div>
    </section>}
    {additional.length > 0 && <section className="stack"><SectionTitle title="Hipótesis sobre prerrequisitos" />
      <div className="cards-grid">{additional.map(finding => <EvidenceCard key={finding.id} finding={finding} students={students.data ?? []} examId={exam.id} />)}</div>
    </section>}
    <section className="stack">
      <SectionTitle title="Grupos de refuerzo" detail="Se agrupan automáticamente estudiantes con evidencia de la misma falencia. Ajusta los integrantes y aprueba cada grupo."
        action={<ButtonLink to={examPath(exam.id, 'refuerzo')} icon="lightbulb" variant="secondary">Ver refuerzo</ButtonLink>} />
      {diagnosis.data?.groups.length ? <div className="cards-grid">
        {diagnosis.data.groups.map(group => {
          const supported = [...new Set(all.filter(item => item.concept_id === group.skill_id && item.status !== 'rejected'
            && (item.status === 'accepted' || (item.confidence ?? 0) >= 0.75)).map(item => item.student_id))]
          return <GroupCard key={group.id + ':' + group.student_ids.join(',')} group={group} supported={supported} students={students.data ?? []} id={exam.id} />
        })}
      </div> : <section className="surface"><Empty icon="users-three" title="Aún no hay grupos de refuerzo" /></section>}
    </section>
  </div>
}

function ActivityCard({ item, id, group, students }: { item: Recommendation; id: string; group?: Group; students: Student[] }) {
  const [editing, setEditing] = useState(false)
  const [logging, setLogging] = useState(false)
  const save = useSave([keys.recommendations(id), keys.interventions(id)])
  const [activeParticipants, setParticipants] = useState(group?.student_ids ?? [])
  function edit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    save.mutate({ path: `/recommendations/${item.id}`, method: 'PUT', data: Object.fromEntries(fields) },
      { onSuccess: () => setEditing(false) })
  }
  function log(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    save.mutate({ path: '/interventions', data: {
      recommendation_id: item.id, date_applied: fields.get('date'), notes: fields.get('notes'), participant_ids: activeParticipants,
    } }, { onSuccess: () => setLogging(false) })
  }
  return <article className="surface padded stack">
    <div className="row-between"><div><small className="muted">{group?.label}</small><h3>{item.title}</h3></div><Badge status={item.status} /></div>
    <dl className="detail-grid">
      <div><dt>Objetivo</dt><dd>{item.objective}</dd></div>
      <div><dt>Actividad</dt><dd>{item.activity}</dd></div>
      <div><dt>Justificación</dt><dd>{item.rationale}</dd></div>
    </dl>
    {!editing && !logging && <div className="actions">
      {item.status === 'proposed' && <button className="button button-primary" disabled={save.isPending || group?.status !== 'approved'}
        onClick={() => save.mutate({ path: `/recommendations/${item.id}/approve` })}><Icon name="check" />Aprobar actividad</button>}
      {group?.status === 'approved' && <button className="button button-secondary" onClick={() => setEditing(true)}>
        <Icon name="pencil-simple" />Editar actividad</button>}
      {item.status === 'approved' && group?.status === 'approved' && <button className="button button-primary" onClick={() => {
        setParticipants(group.student_ids); setLogging(true)
      }}><Icon name="calendar-plus" />Registrar intervención</button>}
      {item.status !== 'rejected' && <button className="button button-danger" disabled={save.isPending}
        onClick={() => save.mutate({ path: `/recommendations/${item.id}/reject` })}>Descartar actividad</button>}
    </div>}
    {editing && <form className="question-editor stack" onSubmit={edit}>
      <Field label="Título"><input name="title" defaultValue={item.title} required maxLength={160} /></Field>
      <Field label="Objetivo"><textarea name="objective" rows={2} defaultValue={item.objective} required maxLength={2000} /></Field>
      <Field label="Actividad"><textarea name="activity" rows={3} defaultValue={item.activity} required maxLength={2000} /></Field>
      <Field label="Justificación"><textarea name="rationale" rows={2} defaultValue={item.rationale} required maxLength={2000} /></Field>
      <div className="actions"><button className="button button-primary" disabled={save.isPending}>Guardar actividad</button>
        <button type="button" className="button button-plain" onClick={() => setEditing(false)}>Cancelar</button></div>
    </form>}
    {logging && <form className="question-editor stack" onSubmit={log}>
      <Field label="Fecha de aplicación"><input type="date" name="date" required defaultValue={new Intl.DateTimeFormat('en-CA').format(new Date())} /></Field>
      <Field label="Notas de la intervención"><textarea name="notes" rows={3} required maxLength={2000} /></Field>
      <fieldset className="member-list"><legend>Participantes</legend>{group?.student_ids.map(student =>
        <label className="check" key={student}><input type="checkbox" checked={activeParticipants.includes(student)}
          onChange={event => setParticipants(previous => event.target.checked ? [...previous, student] : previous.filter(value => value !== student))} />
          {studentName(students, student)}</label>)}</fieldset>
      <div className="actions"><button className="button button-primary" disabled={save.isPending || !activeParticipants.length}>Guardar intervención</button>
        <button type="button" className="button button-plain" onClick={() => setLogging(false)}>Cancelar</button></div>
    </form>}
    <ErrorBox error={save.error} />
  </article>
}

export function Reinforcement() {
  const exam = useCurrentExam()
  const diagnosis = useDiagnosis(exam.id)
  const students = useStudents(exam.class_id)
  const [started, setStarted] = useState(false)
  const [tab, setTab] = useState<'recommendations' | 'interventions'>('recommendations')
  useEffect(() => {
    if (!started) return
    const timer = window.setTimeout(() => setStarted(false), 12000)
    return () => window.clearTimeout(timer)
  }, [started])
  const recommendations = useApi<Recommendation[]>(keys.recommendations(exam.id), `/assessments/${exam.id}/recommendations`, {
    poll: () => started ? 1500 : false,
  })
  const interventions = useApi<Intervention[]>(keys.interventions(exam.id), `/assessments/${exam.id}/interventions`)
  const request = useSave([keys.recommendations(exam.id)])
  const groups = diagnosis.data?.groups ?? []
  const items = recommendations.data ?? []
  const interventionItems = interventions.data ?? []
  const missing = groups.some(group => group.status === 'approved' && !items.some(item => item.group_id === group.id))
  const hasNotices = Boolean(request.error || recommendations.error || diagnosis.error || (started && missing))

  return <div className="stack exam-tab-viewport">
    <section className="surface exam-tab-card">
      <div className="compact-toolbar">
        <div className="segmented" role="tablist" aria-label="Vistas de refuerzo">
          <button type="button" role="tab" aria-selected={tab === 'recommendations'} aria-pressed={tab === 'recommendations'}
            onClick={() => setTab('recommendations')}>
            <Icon name="lightbulb" />Recomendaciones ({items.length})
          </button>
          <button type="button" role="tab" aria-selected={tab === 'interventions'} aria-pressed={tab === 'interventions'}
            onClick={() => setTab('interventions')}>
            <Icon name="calendar-blank" />Intervenciones ({interventionItems.length})
          </button>
        </div>
        <div className="actions actions-nowrap">
          <button type="button" className="icon-button" aria-label="Actualizar recomendaciones"
            disabled={recommendations.isFetching || interventions.isFetching}
            onClick={() => { void recommendations.refetch(); void interventions.refetch() }}>
            <Icon name="arrow-clockwise" />
          </button>
          <button type="button" className="button button-primary" disabled={!missing || request.isPending || started}
            onClick={() => request.mutate({ path: `/assessments/${exam.id}/recommendations/generate` }, { onSuccess: () => setStarted(true) })}>
            <Icon name="lightbulb" />Generar recomendaciones
          </button>
        </div>
      </div>
      {hasNotices && <div className="exam-tab-notices">
        <ErrorBox error={request.error ?? recommendations.error ?? diagnosis.error} />
        {started && missing && <Notice>Solicitud enviada. Las recomendaciones aparecerán cuando se complete el procesamiento.</Notice>}
      </div>}
      <div className="exam-tab-scroll exam-tab-body">
        {tab === 'recommendations' ? (
          recommendations.isPending ? <Loading /> : items.length ? (
            <div className="reinforcement-grid">
              {items.map(item => <ActivityCard key={item.id} item={item} id={exam.id} students={students.data ?? []}
                group={groups.find(group => group.id === item.group_id)} />)}
            </div>
          ) : (
            <Empty icon="lightbulb" title="Aún no hay recomendaciones"
              detail={missing ? 'Ya hay grupos aprobados. Puedes generar actividades para ellos.' : 'Aprueba un grupo en Hallazgos para generar actividades.'}
              action={!missing && <ButtonLink to={examPath(exam.id, 'hallazgos')} variant="secondary">Ir a hallazgos</ButtonLink>} />
          )
        ) : (
          <>
            <ErrorBox error={interventions.error} />
            {interventions.isPending ? <Loading /> : interventionItems.length ? (
              <ul className="compact-list">
                {interventionItems.map(item => <li key={item.id}>
                  <div><strong>{items.find(activity => activity.id === item.recommendation_id)?.title ?? 'Intervención'}</strong>
                    <small>{item.notes} · {item.participant_ids.map(student => studentName(students.data ?? [], student)).join(', ')}</small></div>
                  <time dateTime={item.date_applied}>{dateLabel(item.date_applied)}</time>
                </li>)}
              </ul>
            ) : <Empty icon="calendar-blank" title="Aún no se registran intervenciones" />}
          </>
        )}
      </div>
    </section>
  </div>
}
