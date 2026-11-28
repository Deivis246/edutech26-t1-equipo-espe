import { useState } from 'react'
import { Link } from 'react-router'
import { keys, useApi, useAssessments, useSave, useSkills, useStudents } from '../api'
import { useCurrentExam } from '../App'
import { Badge, ButtonLink, Empty, ErrorBox, Field, Icon, Loading, Notice, SectionTitle, examPath, number, skillName, studentName } from '../components'
import type { Comparison, Concept, Diagnosis, SkillProgress } from '../types'

function ProgressRows({ items, concepts }: { items: SkillProgress[]; concepts: Concept[] }) {
  if (!items.length) return <Empty icon="chart-line-up" title="Sin resultados comparables"
    detail="Necesitas resultados completos de los mismos estudiantes en ambas evaluaciones." />
  return <div className="progress-rows">{items.map(item => <article className="progress-row" key={item.skill}>
    <div className="row-between"><div><h3>{skillName(concepts, item.skill)}</h3>
      <p className="muted">{item.matched_students} {item.matched_students === 1 ? 'estudiante comparado' : 'estudiantes comparados'}</p></div>
      <span className={`delta ${item.delta_pp >= 0 ? 'positive' : 'negative'}`}>{item.delta_pp > 0 ? '+' : ''}{number.format(item.delta_pp)} pp</span></div>
    <div className="bar-line"><span>Inicial</span><div className="bar-track" aria-hidden="true"><span style={{ width: `${item.baseline_pct}%` }} /></div>
      <strong>{number.format(item.baseline_pct)} %</strong></div>
    <div className="bar-line followup"><span>Posterior</span><div className="bar-track" aria-hidden="true"><span style={{ width: `${item.followup_pct}%` }} /></div>
      <strong>{number.format(item.followup_pct)} %</strong></div>
  </article>)}</div>
}

export function Progress() {
  const exam = useCurrentExam()
  const assessments = useAssessments()
  const concepts = useSkills()
  const students = useStudents(exam.class_id)
  const save = useSave([keys.assessments, keys.exam(exam.id), keys.comparison])
  const [followupSelection, selectFollowup] = useState('')
  const [baselineSelection, selectBaseline] = useState('')
  const [view, setView] = useState('course')
  const [target, setTarget] = useState('')
  const siblings = (assessments.data ?? []).filter(item => item.class_id === exam.class_id && item.id !== exam.id)
  const followups = siblings.filter(item => item.baseline_assessment_id === exam.id)
  const candidates = siblings.filter(item => item.status === 'published' && !item.baseline_assessment_id &&
    item.subject.toLocaleLowerCase() === exam.subject.toLocaleLowerCase())
  const baseline = exam.baseline_assessment_id ?? (followups.length ? exam.id : '')
  const followup = exam.baseline_assessment_id ? exam.id : followups.find(item => item.id === followupSelection)?.id ?? followups[0]?.id ?? ''
  const result = useApi<Comparison>([...keys.comparison, baseline, followup], `/assessments/${baseline}/comparison?followup=${followup}`, {
    enabled: Boolean(baseline && followup),
  })
  const baseDiagnosis = useApi<Diagnosis>(keys.diagnosis(baseline), `/assessments/${baseline}/diagnosis`, { enabled: Boolean(baseline) })
  const data = result.data
  const options = view === 'student' ? data?.students.map(student => ({
    id: student.student_id, label: studentName(students.data ?? [], student.student_id), rows: student.skills,
  })) ?? [] : view === 'group' ? data?.groups.map(group => ({
    id: group.group_id, label: baseDiagnosis.data?.groups.find(item => item.id === group.group_id)?.label ?? skillName(concepts.data ?? [], group.skill), rows: group.skills,
  })) ?? [] : []
  const selected = options.find(item => item.id === target) ?? options[0]
  const labels = (ids: string[]) => ids.map(id => skillName(concepts.data ?? [], id)).join(', ')
  const baselineTitle = assessments.data?.find(item => item.id === baseline)?.title
  const followupTitle = assessments.data?.find(item => item.id === followup)?.title

  return <div className="stack">
    <section className="surface padded stack">
      <SectionTitle title="Comparativa de aprendizaje" detail="Consulta el cambio en habilidades con resultados completos y comparables." />
      <ErrorBox error={assessments.error ?? save.error} />
      {exam.baseline_assessment_id && baselineTitle && <p>Evaluación inicial · <Link to={examPath(baseline, 'comparativa')}>{baselineTitle}</Link></p>}
      {followups.length > 0 && <Field label="Reevaluación"><select value={followup} onChange={event => selectFollowup(event.target.value)}>
        {followups.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select></Field>}
      {!baseline && <>
        <Notice>Vincula esta evaluación a una evaluación inicial para medir el progreso.</Notice>
        {candidates.length ? <div className="form-inline">
          <Field label="Evaluación inicial"><select value={baselineSelection} onChange={event => selectBaseline(event.target.value)}>
            <option value="">Selecciona la evaluación inicial</option>
            {candidates.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select></Field>
          <button className="button button-primary" disabled={!baselineSelection || save.isPending}
            onClick={() => save.mutate({ path: `/assessments/${exam.id}/reassessment-link`, data: { baseline_assessment_id: baselineSelection } })}>
            <Icon name="link-simple" />Vincular evaluación</button>
        </div> : <ButtonLink to={`/evaluaciones/nueva?curso=${encodeURIComponent(exam.class_id)}`} icon="plus" variant="secondary">Crear evaluación</ButtonLink>}
      </>}
    </section>
    <ErrorBox error={result.error ?? concepts.error ?? students.error ?? baseDiagnosis.error} />
    {baseline && followup && result.isPending && <Loading />}
    {data && <section className="surface padded stack">
      <SectionTitle title="Resultados de la comparación" detail={baselineTitle && followupTitle ? `${baselineTitle} · ${followupTitle}` : undefined}
        action={<Badge status={data.comparability} />} />
      {data.baseline_only_skills.length > 0 && <Notice tone="warning">Habilidades presentes solo en la inicial · {labels(data.baseline_only_skills)}</Notice>}
      {data.followup_only_skills.length > 0 && <Notice tone="warning">Habilidades presentes solo en la reevaluación · {labels(data.followup_only_skills)}</Notice>}
      {data.skills_without_paired_results.length > 0 && <Notice>Sin resultados pareados · {labels(data.skills_without_paired_results)}</Notice>}
      <div className="filter-bar in-card">
        <Field label="Ver resultados por"><select value={view} onChange={event => { setView(event.target.value); setTarget('') }}>
          <option value="course">Curso</option><option value="student">Estudiante</option><option value="group">Grupo</option>
        </select></Field>
        {options.length > 0 && <Field label={view === 'student' ? 'Estudiante' : 'Grupo'}>
          <select value={selected?.id} onChange={event => setTarget(event.target.value)}>
            {options.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </Field>}
      </div>
      <ProgressRows items={view === 'course' ? data.skills : selected?.rows ?? []} concepts={concepts.data ?? []} />
      <p className="muted">{data.note} Los cambios se expresan en puntos porcentuales.</p>
    </section>}
  </div>
}
