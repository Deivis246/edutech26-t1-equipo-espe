import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { keys, useApi, useSave, useStudents } from '../api'
import { useCurrentExam } from '../App'
import { Badge, ButtonLink, Empty, ErrorBox, Field, Icon, Loading, Notice, SectionTitle, dateLabel, examPath, number, studentName } from '../components'
import type { Approval, Diagnosis, EvidenceStatus, Finding, Group, Intervention, Recommendation, Student, StudyResource } from '../types'

function useDiagnosis(id: string) {
  return useApi<Diagnosis>(keys.diagnosis(id), `/assessments/${id}/diagnosis`)
}

const resourceTypes = {
  video: { label: 'Video', icon: 'play-circle' },
  lesson: { label: 'Lección', icon: 'book-open' },
  course: { label: 'Curso', icon: 'graduation-cap' },
}

function StudyResources({ resources }: { resources: StudyResource[] }) {
  if (!resources.length) return null
  return <div className="stack study-resource-section">
    <h4>Recursos recomendados</h4>
    <ul className="study-resource-list">
      {resources.map(resource => <li key={resource.url}>
        <a className="study-resource-link" href={resource.url} target="_blank" rel="noreferrer">
          <span className="study-resource-icon"><Icon name={resourceTypes[resource.kind].icon} /></span>
          <span><small>{resourceTypes[resource.kind].label} · {resource.publisher}</small>
            <strong>{resource.title}</strong><span>{resource.focus}</span></span>
          <Icon name="arrow-up-right" />
        </a>
      </li>)}
    </ul>
  </div>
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
    <div><h4>Qué se observó</h4><p>{finding.evidence.observed_issue}</p></div>
    <blockquote className="evidence-text">{finding.evidence.step}</blockquote>
    <StudyResources resources={finding.resources} />
    <dl className="detail-grid">
      <div><dt>Actividad de verificación</dt><dd>{finding.verification_activity}</dd></div>
      {extra && finding.confidence !== null && <div><dt>Señal heurística de confianza</dt><dd>{number.format(finding.confidence * 100)} %</dd></div>}
    </dl>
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

function GroupCard({ group, students, supported, id, recommendation, interventions }: {
  group: Group; students: Student[]; supported: string[]; id: string
  recommendation?: Recommendation; interventions: Intervention[]
}) {
  const [chosen, setChosen] = useState(group.student_ids)
  const save = useSave([keys.diagnosis(id), keys.recommendations(id), keys.comparison])
  function decide(status: Approval) {
    save.mutate({ path: `/groups/${group.id}/decision`, method: 'PATCH',
      data: { status, student_ids: status === 'approved' ? chosen : null } })
  }
  return <section className="surface padded stack">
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
    {group.status === 'approved' && recommendation && <ActivityCard item={recommendation} id={id} group={group} students={students}
      interventions={interventions.filter(item => item.recommendation_id === recommendation.id)} />}
    {group.status === 'approved' && !recommendation && <Notice>Aprueba y genera el plan para mostrar aquí la recomendación personalizada de este grupo.</Notice>}
  </section>
}

export function Findings() {
  const exam = useCurrentExam()
  const diagnosis = useDiagnosis(exam.id)
  const students = useStudents(exam.class_id)
  const [started, setStarted] = useState(false)
  const recommendations = useApi<Recommendation[]>(keys.recommendations(exam.id), `/assessments/${exam.id}/recommendations`, {
    poll: () => started ? 1500 : false,
  })
  const interventions = useApi<Intervention[]>(keys.interventions(exam.id), `/assessments/${exam.id}/interventions`)
  const request = useSave([keys.recommendations(exam.id), keys.interventions(exam.id)])
  const refresh = useSave([keys.diagnosis(exam.id), keys.recommendations(exam.id),
    keys.courseGroups(exam.class_id), ['student-overview'], keys.comparison])
  useEffect(() => {
    if (!started) return
    const timer = window.setTimeout(() => setStarted(false), 90000)
    return () => window.clearTimeout(timer)
  }, [started])
  const [filter, setFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'accepted'>('all')
  const [section, setSection] = useState<'findings' | 'groups'>('findings')
  const all = diagnosis.data?.findings ?? []
  const visible = all.filter(item => {
    if (filter !== 'all' && item.student_id !== filter) return false
    if (statusFilter === 'pending') return item.status === 'pending_review' || item.status === 'proposed' || item.status === 'needs_more_evidence'
    if (statusFilter === 'accepted') return item.status === 'accepted'
    return true
  })
  const expected = visible.filter(item => item.finding_type === 'expected_skill_gap')
  const additional = visible.filter(item => item.finding_type === 'additional_prerequisite_gap')
  const groups = diagnosis.data?.groups ?? []
  const items = recommendations.data ?? []
  const missing = groups.some(group => group.status === 'approved' && !items.some(item => item.group_id === group.id))
  const canRegenerate = items.some(item => item.can_regenerate && groups.some(group => group.id === item.group_id && group.status === 'approved'))
  const generating = started && (missing || canRegenerate)
  const pendingCount = all.filter(item => item.status === 'pending_review' || item.status === 'proposed').length

  return <div className="stack exam-tab-viewport">
    <section className="surface exam-tab-card">
      <SectionTitle
        title="Auditoría de aprendizajes"
        detail={`${all.length} hallazgos (${pendingCount} por validar) · ${groups.length} grupos por dificultad`}
        action={<div className="actions actions-nowrap">
          {section === 'groups' && (
            <button type="button" className="button button-primary button-xs" disabled={(!missing && !canRegenerate) || request.isPending || generating}
              onClick={() => {
                setStarted(true)
                request.mutate({ path: `/assessments/${exam.id}/recommendations/generate` }, { onError: () => setStarted(false) })
              }}><Icon name="lightbulb" />Generar recomendaciones</button>
          )}
          <button type="button" className="button button-secondary button-xs"
            disabled={refresh.isPending || diagnosis.isFetching || recommendations.isFetching || interventions.isFetching}
            onClick={() => {
              refresh.mutate({ path: `/assessments/${exam.id}/diagnosis/refresh` })
              void recommendations.refetch()
              void interventions.refetch()
            }}>
            <Icon name="arrow-clockwise" />{refresh.isPending ? 'Actualizando…' : 'Actualizar'}
          </button>
        </div>}
      />
      <div className="compact-toolbar">
        <div className="subtabs" role="tablist" aria-label="Secciones de auditoría">
          <button type="button" role="tab" aria-selected={section === 'findings'}
            className={`subtab${section === 'findings' ? ' active' : ''}`}
            onClick={() => setSection('findings')}>
            <Icon name="magnifying-glass" />Hallazgos ({all.length})
          </button>
          <button type="button" role="tab" aria-selected={section === 'groups'}
            className={`subtab${section === 'groups' ? ' active' : ''}`}
            onClick={() => setSection('groups')}>
            <Icon name="users-three" />Grupos y refuerzo ({groups.length})
          </button>
        </div>
        {section === 'findings' && all.length > 0 && (
          <div className="comparison-controls">
            <select aria-label="Filtrar por estudiante" value={filter} onChange={event => setFilter(event.target.value)}>
              <option value="all">Todos los estudiantes</option>
              {(students.data ?? []).map(student => <option key={student.id} value={student.id}>{student.display_name}</option>)}
            </select>
            <select aria-label="Filtrar por estado" value={statusFilter} onChange={event => setStatusFilter(event.target.value as 'all' | 'pending' | 'accepted')}>
              <option value="all">Todos los estados</option>
              <option value="pending">Por validar</option>
              <option value="accepted">Aceptados</option>
            </select>
          </div>
        )}
      </div>
      {(refresh.error || diagnosis.error || students.error || request.error || recommendations.error || interventions.error || generating) && (
        <div className="exam-tab-notices">
          {generating && <Notice>Preparando una recomendación específica para cada grupo…</Notice>}
          <ErrorBox error={refresh.error ?? diagnosis.error ?? students.error ?? request.error ?? recommendations.error ?? interventions.error} />
        </div>
      )}
      <div className="exam-tab-scroll exam-tab-body">
        {section === 'findings' ? (
          <>
            {diagnosis.isPending && <Loading />}
            {diagnosis.isSuccess && !visible.length && (
              <Empty icon="magnifying-glass" title="Sin hallazgos para mostrar"
                detail={all.length ? 'No hay hallazgos que coincidan con el filtro seleccionado.'
                  : 'Aquí aparecen los resultados incorrectos y los pasos sin comprobar de las entregas calificadas.'}
                action={<ButtonLink to={examPath(exam.id, 'entregas')} variant="secondary">Ver entregas</ButtonLink>} />
            )}
            {expected.length > 0 && <section className="stack">
              <SectionTitle title="Resultados y procedimiento" detail={`${expected.length} hallazgo(s)`} />
              <div className="cards-grid">{expected.map(finding => <EvidenceCard key={finding.id} finding={finding} students={students.data ?? []} examId={exam.id} />)}</div>
            </section>}
            {additional.length > 0 && <section className="stack">
              <SectionTitle title="Hipótesis sobre prerrequisitos" detail={`${additional.length} hipótesis`} />
              <div className="cards-grid">{additional.map(finding => <EvidenceCard key={finding.id} finding={finding} students={students.data ?? []} examId={exam.id} />)}</div>
            </section>}
          </>
        ) : (
          groups.length ? (
            <div className="reinforcement-grid">
              {groups.map(group => {
                const supported = [...new Set(all.filter(item => item.concept_id === group.skill_id && item.status !== 'rejected'
                  && (item.status === 'accepted' || (item.confidence ?? 0) >= 0.75)).map(item => item.student_id))]
                return <GroupCard key={group.id + ':' + group.student_ids.join(',')} group={group} supported={supported} students={students.data ?? []} id={exam.id}
                  recommendation={items.find(item => item.group_id === group.id)} interventions={interventions.data ?? []} />
              })}
            </div>
          ) : (
            <Empty icon="users-three" title="Aún no hay grupos para mostrar"
              detail="Acepta o revisa hallazgos para agrupar automáticamente a los estudiantes con dificultades en común." />
          )
        )}
      </div>
    </section>
  </div>
}

function ActivityCard({ item, id, group, students, interventions = [] }: {
  item: Recommendation; id: string; group?: Group; students: Student[]; interventions?: Intervention[]
}) {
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
  const providerLabels: Record<Recommendation['source'], string> = {
    gemini: 'Gemini', xai: 'xAI', groq: 'Groq', openrouter: 'OpenRouter', openai: 'OpenAI',
    local: 'guía local', teacher: 'docente', legacy: 'versión anterior',
  }
  return <article className="surface padded stack">
    <div className="row-between">
      <div><small className="muted">Reforzar este tema</small><h3>{item.topic}</h3>
        <small className="muted">Recomendación de {providerLabels[item.source]}</small>
      </div>
      <Badge status={item.status} />
    </div>
    <div className="stack">
      <div><h4>Por qué reforzarlo</h4><p>{item.rationale}</p></div>
      {item.evidence.map(evidence => <div key={evidence.question_id + evidence.step + evidence.observed_issue}>
        {evidence.observed_issue !== item.rationale && <p className="reinforcement-observation">{evidence.observed_issue}</p>}
        <blockquote className="evidence-text">{evidence.step}</blockquote>
      </div>)}
    </div>
    <StudyResources resources={item.resources} />
    <dl className="detail-grid reinforcement-plan">
      <div><dt>Qué hacer</dt><dd>{item.activity}</dd></div>
      <div><dt>Qué debes aprender</dt><dd>{item.objective}</dd></div>
    </dl>
    {interventions.length > 0 && <div className="stack">
      <h4>Seguimiento de este grupo</h4>
      <ul className="compact-list in-card">{interventions.map(intervention => <li key={intervention.id}>
        <span><strong>{dateLabel(intervention.date_applied)}</strong><small>{intervention.notes} · {intervention.participant_ids.map(student => studentName(students, student)).join(', ')}</small></span>
      </li>)}</ul>
    </div>}
    {!editing && !logging && <div className="actions">
      {item.status === 'proposed' && <button className="button button-primary" disabled={save.isPending || group?.status !== 'approved'}
        onClick={() => save.mutate({ path: `/recommendations/${item.id}/approve` })}><Icon name="check" />Aprobar recomendación</button>}
      {group?.status === 'approved' && <button className="button button-secondary" onClick={() => setEditing(true)}>
        <Icon name="pencil-simple" />Editar plan</button>}
      {item.status === 'approved' && group?.status === 'approved' && <button className="button button-primary" onClick={() => {
        setParticipants(group.student_ids); setLogging(true)
      }}><Icon name="calendar-plus" />Registrar intervención</button>}
      {item.status !== 'rejected' && <button className="button button-danger" disabled={save.isPending}
        onClick={() => save.mutate({ path: `/recommendations/${item.id}/reject` })}>Descartar recomendación</button>}
    </div>}
    {editing && <form className="question-editor stack" onSubmit={edit}>
      <Field label="Tema a reforzar"><input name="title" defaultValue={item.title} required maxLength={160} /></Field>
      <Field label="Objetivo"><textarea name="objective" rows={2} defaultValue={item.objective} required maxLength={2000} /></Field>
      <Field label="Actividad"><textarea name="activity" rows={3} defaultValue={item.activity} required maxLength={2000} /></Field>
      <Field label="Justificación"><textarea name="rationale" rows={2} defaultValue={item.rationale} required maxLength={2000} /></Field>
      <div className="actions"><button className="button button-primary" disabled={save.isPending}>Guardar plan</button>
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
