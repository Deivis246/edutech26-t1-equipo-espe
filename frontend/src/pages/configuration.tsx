import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { keys, useAssessments, useCourses, useSave, useSkills } from '../api'
import { useCurrentExam } from '../App'
import { ButtonLink, Empty, ErrorBox, Field, Icon, Notice, PageTitle, SectionTitle, examPath, number, skillName } from '../components'
import type { AssessmentInput, Concept, Course, Criterion, Exam, Question, QuestionInput, QuestionType, SkillSuggestion } from '../types'

const questionTypes: Record<QuestionType, string> = {
  open_response: 'Respuesta abierta', numeric: 'Numérica', expression: 'Expresión algebraica',
  equation: 'Resolución de ecuación', modeling: 'Modelado de ecuación',
}

function AssessmentForm({ initial, courses, disabledCourse = false, busy, error, onSubmit }: {
  initial: AssessmentInput; courses: Course[]; disabledCourse?: boolean; busy: boolean; error: unknown
  onSubmit: (payload: AssessmentInput) => void
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const value = (name: string) => String(fields.get(name) ?? '').trim()
    onSubmit({
      class_id: disabledCourse ? initial.class_id : value('course'), title: value('title'),
      subject: value('subject'), topic: value('topic'), subtopic: value('subtopic') || null, level: value('level'),
    })
  }
  return <form className="stack" onSubmit={submit}>
    <div className="form-grid">
      <Field label="Título de la evaluación"><input name="title" defaultValue={initial.title} required maxLength={160} /></Field>
      <Field label="Curso"><select name="course" defaultValue={initial.class_id} disabled={disabledCourse} required>
        <option value="" disabled>Selecciona un curso</option>
        {courses.map(course => <option key={course.id} value={course.id}>{course.name}</option>)}
      </select></Field>
      <Field label="Asignatura"><input name="subject" defaultValue={initial.subject} required maxLength={80} /></Field>
      <Field label="Nivel"><input name="level" defaultValue={initial.level} placeholder="Secundaria" required maxLength={80} /></Field>
      <Field label="Tema"><input name="topic" defaultValue={initial.topic} required maxLength={120} /></Field>
      <Field label="Subtema (opcional)"><input name="subtopic" defaultValue={initial.subtopic ?? ''} maxLength={120} /></Field>
    </div>
    <ErrorBox error={error} />
    <div className="actions"><button className="button button-primary" disabled={busy || (!disabledCourse && !courses.length)}>
      <Icon name="floppy-disk" />{busy ? 'Guardando…' : 'Guardar evaluación'}
    </button></div>
  </form>
}

export function CreateAssessment() {
  const courses = useCourses()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const save = useSave<Exam>([keys.assessments])
  const classId = courses.data?.find(course => course.id === params.get('curso'))?.id ?? courses.data?.[0]?.id ?? ''
  return <div className="stack page-stack">
    <Link className="back-link" to="/evaluaciones"><Icon name="caret-left" /> Evaluaciones</Link>
    <PageTitle title="Nueva evaluación" detail="Guarda los datos generales y luego añade las preguntas y la rúbrica." />
    <section className="surface padded stack">
      <SectionTitle title="Datos generales" />
      <ErrorBox error={courses.error} />
      <AssessmentForm key={classId} initial={{ class_id: classId, title: '', subject: 'Matemáticas', topic: '', subtopic: null, level: 'Secundaria' }}
        courses={courses.data ?? []} busy={save.isPending} error={save.error}
        onSubmit={data => save.mutate({ path: '/assessments', data }, { onSuccess: exam => navigate(examPath(exam.id)) })} />
    </section>
  </div>
}

const blankCriterion: Criterion = { label: '', expected_step: '', points: 0.5, match_rule: 'step' }

function QuestionEditor({ exam, question, skills, close }: { exam: Exam; question?: Question; skills: Concept[]; close: () => void }) {
  const save = useSave([keys.exam(exam.id)])
  const suggest = useSave<SkillSuggestion[]>()
  const [statement, setStatement] = useState(question?.statement ?? '')
  const [skill, setSkill] = useState(question?.skill ?? '')
  const [criteria, setCriteria] = useState(question?.rubric.criteria ?? [])
  const [steps, setSteps] = useState(question?.rubric.steps.join('\n') ?? '')
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const payload: QuestionInput = {
      statement: statement.trim(), skill, expected_answer: String(fields.get('expected')).trim(),
      max_score: Number(fields.get('points')), question_type: fields.get('type') as QuestionType,
      rubric: { partial_credit: fields.get('partial') === 'on', steps: steps.split('\n').map(step => step.trim()).filter(Boolean), criteria },
    }
    save.mutate({ path: question ? `/questions/${question.id}` : `/assessments/${exam.id}/questions`,
      method: question ? 'PUT' : 'POST', data: payload }, { onSuccess: close })
  }
  function changeCriterion(index: number, patch: Partial<Criterion>) {
    setCriteria(previous => previous.map((criterion, position) => position === index ? { ...criterion, ...patch } : criterion))
  }
  return <form className="question-editor stack" onSubmit={submit}>
    <Field label="Enunciado"><textarea rows={3} value={statement} onChange={event => { setStatement(event.target.value); suggest.reset() }}
      required maxLength={2000} /></Field>
    <div className="form-grid">
      <Field label="Tipo de pregunta"><select name="type" defaultValue={question?.question_type ?? 'open_response'}>
        {Object.entries(questionTypes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></Field>
      <Field label="Puntaje máximo"><input name="points" type="number" step="any" min={0.01} max={1000} defaultValue={question?.max_score ?? 2} required /></Field>
      <Field label="Respuesta esperada"><input name="expected" maxLength={2000} required defaultValue={question?.expected_answer} /></Field>
      <Field label="Habilidad"><select required value={skill} onChange={event => setSkill(event.target.value)}>
        <option value="" disabled>Selecciona una habilidad</option>
        {skills.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></Field>
    </div>
    <div className="actions">
      <button className="button button-secondary" type="button" disabled={!statement.trim() || suggest.isPending}
        onClick={() => suggest.mutate({ path: '/skills/suggestions', data: { statement, topic: exam.topic, level: exam.level } })}>
        <Icon name="sparkle" />{suggest.isPending ? 'Consultando…' : 'Sugerir habilidades'}
      </button>
    </div>
    <ErrorBox error={suggest.error} />
    {suggest.data && <div className="suggestions stack">
      {suggest.data.length === 0 && <p>El catálogo no devolvió sugerencias para este enunciado.</p>}
      {suggest.data.map(item => <div className="suggestion" key={item.skill_id}>
        <div><strong>{skillName(skills, item.skill_id)}</strong><p>{item.reason}</p>
          {item.prerequisites.length > 0 && <small>Prerrequisitos · {item.prerequisites.map(prerequisite => prerequisite.name).join(', ')}</small>}
        </div>
        <button className="button button-secondary" type="button" onClick={() => setSkill(item.skill_id)}>Usar habilidad</button>
      </div>)}
    </div>}
    <hr />
    <h3>Rúbrica</h3>
    <Field label="Pasos de referencia" hint="Escribe un paso por línea."><textarea rows={2} value={steps}
      onChange={event => setSteps(event.target.value)} maxLength={1930} /></Field>
    <label className="check"><input type="checkbox" name="partial" defaultChecked={question?.rubric.partial_credit} /> Permitir crédito parcial</label>
    {criteria.map((criterion, index) => <fieldset className="criterion" key={index}>
      <legend>Criterio {index + 1}</legend>
      <div className="form-grid">
        <Field label="Nombre del criterio"><input value={criterion.label} onChange={event => changeCriterion(index, { label: event.target.value })} required maxLength={160} /></Field>
        <Field label="Paso esperado"><input value={criterion.expected_step} onChange={event => changeCriterion(index, { expected_step: event.target.value })} required maxLength={2000} /></Field>
        <Field label="Puntos del criterio"><input type="number" step="any" min={0.01} max={1000} value={criterion.points || ''}
          onChange={event => changeCriterion(index, { points: Number(event.target.value) })} required /></Field>
        <Field label="Regla de comprobación"><select value={criterion.match_rule}
          onChange={event => changeCriterion(index, { match_rule: event.target.value as Criterion['match_rule'] })}>
          <option value="step">Forma del paso</option><option value="equivalent">Equivalencia matemática</option>
        </select></Field>
      </div>
      <button className="button button-plain" type="button" onClick={() => setCriteria(previous => previous.filter((_, item) => item !== index))}>Quitar criterio</button>
    </fieldset>)}
    <div className="actions"><button type="button" className="button button-secondary" disabled={criteria.length >= 12}
      onClick={() => setCriteria(previous => [...previous, { ...blankCriterion }])}><Icon name="plus" />Añadir criterio</button></div>
    <ErrorBox error={save.error} />
    <div className="actions">
      <button className="button button-primary" type="submit" disabled={save.isPending}>
        <Icon name="floppy-disk" />{save.isPending ? 'Guardando…' : 'Guardar pregunta'}</button>
      <button className="button button-plain" type="button" onClick={close}>Cancelar</button>
    </div>
  </form>
}

export function AssessmentConfiguration() {
  const exam = useCurrentExam()
  const skills = useSkills()
  const courses = useCourses()
  const list = useAssessments()
  const navigate = useNavigate()
  const save = useSave([keys.assessments, keys.exam(exam.id)])
  const [editing, setEditing] = useState<string | null>(null)
  const [editExam, setEditExam] = useState(false)
  const draft = exam.status === 'draft'
  const courseName = courses.data?.find(course => course.id === exam.class_id)?.name
  const baseline = list.data?.find(item => item.id === exam.baseline_assessment_id)
  const maxScore = exam.questions.reduce((sum, question) => sum + question.max_score, 0)

  return <div className="stack">
    <section className="surface padded stack">
      <SectionTitle title="Datos de la evaluación" action={draft && <button type="button" className="button button-secondary"
        onClick={() => { setEditExam(!editExam); save.reset() }}><Icon name="pencil-simple" />{editExam ? 'Cerrar edición' : 'Editar datos'}</button>} />
      {editExam && draft ? <AssessmentForm initial={exam} courses={courses.data ?? []} disabledCourse busy={save.isPending}
        error={save.error} onSubmit={data => save.mutate({ path: `/assessments/${exam.id}`, method: 'PUT', data }, { onSuccess: () => setEditExam(false) })} /> :
        <dl className="detail-grid">
          <div><dt>Curso</dt><dd>{courseName ?? exam.class_id}</dd></div>
          <div><dt>Tema</dt><dd>{exam.topic}</dd></div>
          <div><dt>Subtema</dt><dd>{exam.subtopic || '—'}</dd></div>
          <div><dt>Puntaje total</dt><dd>{number.format(maxScore)} puntos</dd></div>
          {baseline && <div><dt>Evaluación inicial</dt><dd><Link to={examPath(baseline.id)}>{baseline.title}</Link></dd></div>}
        </dl>}
    </section>
    <section className="surface padded stack">
      <SectionTitle title="Preguntas y rúbricas" detail={`${exam.questions.length} preguntas · ${number.format(maxScore)} puntos`}
        action={draft && <button className="button button-primary" onClick={() => setEditing('new')}>
          <Icon name="plus" />Añadir pregunta</button>} />
      <ErrorBox error={skills.error} />
      {!draft && <Notice>La evaluación está publicada y su rúbrica queda fija. Ya puedes registrar entregas.</Notice>}
      {editing === 'new' && draft && <QuestionEditor key="new" exam={exam} skills={skills.data ?? []} close={() => setEditing(null)} />}
      {!exam.questions.length && editing !== 'new' && <Empty icon="list-numbers" title="Añade la primera pregunta" detail="Configura la respuesta esperada, la habilidad y el puntaje." />}
      {exam.questions.map(question => <article key={question.id} className="question-card stack">
        <div className="row-between">
          <div className="title-with-icon"><span className="question-position">{question.position}</span>
            <div><h3>{question.statement}</h3><p>{questionTypes[question.question_type]} · {skillName(skills.data ?? [], question.skill)}</p></div>
          </div>
          <span className="points">{number.format(question.max_score)} pts</span>
        </div>
        {editing === question.id && draft ?
          <QuestionEditor key={question.id} exam={exam} question={question} skills={skills.data ?? []} close={() => setEditing(null)} /> :
          <><dl className="detail-grid">
            <div><dt>Respuesta esperada</dt><dd><code>{question.expected_answer}</code></dd></div>
            <div><dt>Crédito parcial</dt><dd>{question.rubric.partial_credit ? 'Habilitado' : 'Deshabilitado'}</dd></div>
            {question.rubric.steps.length > 0 && <div><dt>Pasos de referencia</dt><dd>{question.rubric.steps.join(' · ')}</dd></div>}
            {question.rubric.criteria.length > 0 && <div><dt>Criterios</dt><dd>{question.rubric.criteria.map(criterion => `${criterion.label} (${criterion.points} pts)`).join(' · ')}</dd></div>}
          </dl>
          {draft && <div className="actions">
            <button className="button button-secondary" onClick={() => setEditing(question.id)}><Icon name="pencil-simple" />Editar pregunta</button>
            <button className="button button-danger" disabled={save.isPending} onClick={() => {
              if (window.confirm('¿Eliminar esta pregunta del borrador?')) save.mutate({ path: `/questions/${question.id}`, method: 'DELETE' })
            }}>Eliminar pregunta</button>
          </div>}</>}
      </article>)}
      {!editExam && <ErrorBox error={save.error} />}
      <div className="actions">
        {draft ? <>
          <button className="button button-primary" disabled={!exam.questions.length || save.isPending || Boolean(editing) || editExam}
            onClick={() => {
              if (window.confirm('¿Publicar esta evaluación? Las preguntas y rúbricas quedarán fijas.'))
                save.mutate({ path: `/assessments/${exam.id}/publish` })
            }}><Icon name="check-circle" />Publicar evaluación</button>
          <button className="button button-danger" disabled={save.isPending} onClick={() => {
            if (window.confirm('¿Eliminar este borrador y sus preguntas?')) save.mutate({
              path: `/assessments/${exam.id}`, method: 'DELETE',
            }, { onSuccess: () => navigate('/evaluaciones') })
          }}>Eliminar borrador</button>
        </> : <ButtonLink to={examPath(exam.id, 'entregas')} icon="tray">Registrar entregas</ButtonLink>}
      </div>
    </section>
  </div>
}
