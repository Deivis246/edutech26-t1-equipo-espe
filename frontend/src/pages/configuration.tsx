import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { keys, useAssessments, useCourses, useSave } from '../api'
import { useCurrentExam } from '../App'
import { ButtonLink, ConfirmDialog, Empty, ErrorBox, Field, Icon, Loading, Notice, PageTitle, SectionTitle, examPath, number } from '../components'
import type { AssessmentInput, Course, Exam, Question, QuestionInput, QuestionPhotoDraft, QuestionType } from '../types'

const questionTypes: Record<QuestionType, string> = {
  open_response: 'Respuesta abierta', numeric: 'Numérica', expression: 'Expresión algebraica',
  equation: 'Resolución de ecuación', modeling: 'Modelado de ecuación',
}

type Confirmation = { title: string; message: string; confirmLabel: string; run: () => void }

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
      grade_scale: Number(value('scale')), subject: value('subject'), topic: value('topic'), subtopic: value('subtopic') || null, level: value('level'),
    })
  }
  return <form className="stack" onSubmit={submit}>
    <div className="form-grid">
      <Field label="Título de la evaluación"><input name="title" defaultValue={initial.title} required maxLength={160} /></Field>
      <Field label="Curso"><select name="course" defaultValue={initial.class_id} disabled={disabledCourse} required>
        <option value="" disabled>Selecciona un curso</option>
        {courses.map(course => <option key={course.id} value={course.id}>{course.name}</option>)}
      </select></Field>
      <Field label="Calificar sobre"><input name="scale" type="number" step="any" min="0.01" max="1000" required placeholder="Ej. 10, 20 o 100" defaultValue={initial.grade_scale ?? ''} /></Field>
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
  const selectedCourse = courses.data?.find(course => course.id === params.get('curso'))
  return <div className="stack page-stack">
    <Link className="back-link" to="/evaluaciones"><Icon name="caret-left" /> Evaluaciones</Link>
    <PageTitle title={selectedCourse ? `Nueva evaluación · ${selectedCourse.name}` : 'Primero, selecciona un curso'}
      detail={selectedCourse ? 'La evaluación quedará vinculada a este curso y a sus estudiantes.' : 'Cada evaluación pertenece a un solo curso.'} />
    <ErrorBox error={courses.error} />
    {selectedCourse ? <section className="surface padded stack">
      <SectionTitle title="Datos generales" detail={`Curso seleccionado · ${selectedCourse.name}`} />
      <AssessmentForm key={selectedCourse.id} initial={{ class_id: selectedCourse.id, title: '', subject: selectedCourse.subject,
        topic: '', subtopic: null, level: 'Secundaria' }} courses={courses.data ?? []} disabledCourse
        busy={save.isPending} error={save.error}
        onSubmit={data => save.mutate({ path: '/assessments', data }, { onSuccess: exam => navigate(examPath(exam.id)) })} />
    </section> : <section className="surface">
      {courses.isPending ? <Loading /> : courses.data?.length ? <ul className="compact-list">
        {courses.data.map(course => <li key={course.id}>
          <Link to={`/evaluaciones/nueva?curso=${encodeURIComponent(course.id)}`}><span>{course.name}<small>{course.subject}</small></span>
            <span className="button button-secondary">Elegir curso <Icon name="caret-right" /></span></Link>
        </li>)}
      </ul> : <Empty icon="users-three" title="Primero crea un curso" detail="Agrega el curso y sus estudiantes antes de configurar una evaluación."
        action={<ButtonLink to="/cursos" icon="plus">Ir a cursos</ButtonLink>} />}
    </section>}
  </div>
}

function QuestionEditor({ exam, question, close }: { exam: Exam; question?: Question; close: () => void }) {
  const save = useSave([keys.exam(exam.id)])
  const [statement, setStatement] = useState(question?.statement ?? '')
  const [problem, setProblem] = useState(question?.rubric.problem ?? '')
  const [questionType, setQuestionType] = useState<QuestionType>(question?.question_type ?? 'open_response')
  const [expected, setExpected] = useState(question?.expected_answer ?? '')
  const legacyProcess = question?.rubric.criteria.reduce((total, item) => total + item.points, 0) ?? 0
  const initialAnswer = question?.rubric.answer_points ?? ((question?.max_score ?? 1) - legacyProcess)
  const [answer, setAnswer] = useState(String(initialAnswer))
  const [process, setProcess] = useState(String((question?.max_score ?? 1) - initialAnswer))
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [photoPreview, setPhotoPreview] = useState<string | null>(null)
  useEffect(() => {
    if (!photoFile) { setPhotoPreview(null); return }
    const url = URL.createObjectURL(photoFile)
    setPhotoPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [photoFile])
  const photo = useSave<QuestionPhotoDraft>()
  const reading = photo.isPending
  const [steps, setSteps] = useState((question?.rubric.criteria.length ? question.rubric.criteria.map(item => item.expected_step) : question?.rubric.steps)?.join('\n') ?? '')
  const [feedback, setFeedback] = useState('')
  const otherPoints = exam.questions.reduce((sum, q) => sum + (q.id === question?.id ? 0 : q.max_score), 0)
  const available = exam.grade_scale == null ? null : exam.grade_scale - otherPoints
  const weightBase = question?.max_score ?? available
  function parseWeight(value: string, base: number | null) {
    const match = value.match(/\d+(?:[.,]\d+)?/)
    if (!match) return null
    const amount = Number(match[0].replace(',', '.'))
    return value.includes('%') ? (base === null ? null : amount * base / 100) : amount
  }
  function transcribe(file?: File) {
    if (!file) return
    setFeedback('')
    setPhotoFile(file)
    const data = new FormData()
    data.append('file', file)
    photo.mutate({ path: `/assessments/${exam.id}/procedure-photo`, data }, {
      onSuccess: draft => {
        if (draft.statement.trim()) setStatement(draft.statement)
        if (draft.problem.trim()) setProblem(draft.problem)
        if (draft.question_type) setQuestionType(draft.question_type)
        if (draft.expected_answer.trim()) setExpected(draft.expected_answer)
        const answerPoints = parseWeight(draft.answer_points, weightBase)
        const procedurePoints = parseWeight(draft.procedure_points, weightBase)
        if (answerPoints !== null) setAnswer(String(answerPoints))
        if (procedurePoints !== null) setProcess(String(procedurePoints))
        if (draft.procedure.trim()) setSteps(draft.procedure)
        const hasPercent = draft.answer_points.includes('%') || draft.procedure_points.includes('%')
        setFeedback(hasPercent && weightBase !== null
          ? `Se completaron los campos y los porcentajes se convirtieron a puntos sobre ${number.format(weightBase)} puntos. Revísalos antes de guardar.`
          : 'Se completaron los campos que se pudieron leer. Revísalos y edita lo que haga falta antes de guardar.')
      },
    })
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const payload: QuestionInput = {
      statement: statement.trim(), skill: question?.skill ?? 'general', expected_answer: expected.trim(),
      max_score: Number(answer) + Number(process), question_type: questionType,
      rubric: { problem: problem.trim(), answer_points: Number(answer), partial_credit: Number(process) > 0, steps: steps.split('\n').map(step => step.trim()).filter(Boolean), criteria: [] },
    }
    save.mutate({ path: question ? `/questions/${question.id}` : `/assessments/${exam.id}/questions`,
      method: question ? 'PUT' : 'POST', data: payload }, { onSuccess: close })
  }
  const lineCount = steps.split('\n').filter(line => line.trim()).length
  const totalWeight = Number(answer) + Number(process)
  return <form className="question-editor stack" onSubmit={submit}>
    <div className="question-photo-import">
      <Field label="Foto del ejercicio resuelto" hint="Carga primero la foto. La información detectada se colocará en los campos correspondientes para que puedas revisarla y editarla.">
        <input type="file" accept="image/jpeg,image/png" disabled={reading}
          onChange={event => { transcribe(event.target.files?.[0]); event.target.value = '' }} />
      </Field>
      {photoPreview && <img className="question-photo-preview" src={photoPreview} alt="Vista previa del ejercicio" />}
    </div>
    {reading && <Loading label="Leyendo la imagen y separando sus campos…" />}
    <ErrorBox error={photo.error} />
    {feedback && <Notice tone="success">{feedback}</Notice>}
    <Field label="Enunciado"><textarea rows={3} value={statement} onChange={event => { setStatement(event.target.value) }}
      required maxLength={2000} /></Field>
    <Field label="Problema o expresión"><textarea rows={2} name="problem" value={problem} onChange={event => setProblem(event.target.value)} maxLength={2000} /></Field>
    <div className="form-grid">
      <Field label="Tipo de pregunta"><select name="type" value={questionType} onChange={event => setQuestionType(event.target.value as QuestionType)}>
        {Object.entries(questionTypes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></Field>
      <Field label="Respuesta esperada"><input name="expected" maxLength={2000} required value={expected} onChange={event => setExpected(event.target.value)} /></Field>
    </div>
    <hr />
    <Field label="Procedimiento de referencia" hint="Cada línea con texto cuenta como un paso. Escribe la respuesta final en su campo.">
      <textarea rows={7} value={steps} required={Number(process) > 0} onChange={event => setSteps(event.target.value)} /></Field>
    <div className="form-grid">
      <Field label="Peso de la respuesta final"><input type="number" min="0" max="1000" step="any" required value={answer} onChange={e => setAnswer(e.target.value)} /></Field>
      <Field label="Peso del procedimiento"><input type="number" min="0" max="1000" step="any" required value={process} onChange={e => setProcess(e.target.value)} /></Field>
    </div>
    {available !== null && <Notice tone={totalWeight > available + 1e-8 ? 'warning' : 'info'}>
      {totalWeight > available + 1e-8 ? `Excedes la nota máxima por ${number.format(totalWeight - available)} puntos.`
        : `Quedan ${number.format(available - totalWeight)} puntos por asignar al guardar.`}
    </Notice>}
    <p className="muted">{number.format(totalWeight)} puntos en el ejercicio · {lineCount} pasos · {number.format(lineCount ? Number(process) / lineCount : 0)} puntos por paso</p>
    <ErrorBox error={save.error} />
    <div className="actions">
      <button className="button button-primary" type="submit" disabled={save.isPending || reading || totalWeight <= 0 || totalWeight > 1000 || (available !== null && totalWeight > available + 1e-8) || (Number(process) > 0 && !lineCount)}>
        <Icon name="floppy-disk" />{save.isPending ? 'Guardando…' : 'Guardar pregunta'}</button>
      <button className="button button-plain" type="button" onClick={close}>Cancelar</button>
    </div>
  </form>
}

export function AssessmentConfiguration() {
  const exam = useCurrentExam()
  const courses = useCourses()
  const list = useAssessments()
  const navigate = useNavigate()
  const save = useSave([keys.assessments, keys.exam(exam.id)])
  const [editing, setEditing] = useState<string | null>(null)
  const [editExam, setEditExam] = useState(false)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const draft = exam.status === 'draft'
  const courseName = courses.data?.find(course => course.id === exam.class_id)?.name
  const baseline = list.data?.find(item => item.id === exam.baseline_assessment_id)
  const maxScore = exam.questions.reduce((sum, question) => sum + question.max_score, 0)

  return <div className="stack">
    <section className="surface padded stack">
      <SectionTitle title="Datos de la evaluación" action={<button type="button" className="button button-secondary"
        onClick={() => { setEditExam(!editExam); save.reset() }}><Icon name="pencil-simple" />{editExam ? 'Cerrar edición' : 'Editar datos'}</button>} />
      {editExam ? <AssessmentForm initial={exam} courses={courses.data ?? []} disabledCourse busy={save.isPending}
        error={save.error} onSubmit={data => save.mutate({ path: `/assessments/${exam.id}`, method: 'PUT', data }, { onSuccess: () => setEditExam(false) })} /> :
        <dl className="detail-grid">
          <div><dt>Curso</dt><dd>{courseName ?? exam.class_id}</dd></div>
          <div><dt>Tema</dt><dd>{exam.topic}</dd></div>
          <div><dt>Subtema</dt><dd>{exam.subtopic || '—'}</dd></div>
          <div><dt>Nota máxima</dt><dd>{number.format(exam.grade_scale ?? maxScore)} puntos</dd></div>
          {exam.grade_scale != null && <div><dt>Por asignar</dt><dd>{number.format(exam.grade_scale - maxScore)} puntos</dd></div>}
          {baseline && <div><dt>Evaluación inicial</dt><dd><Link to={examPath(baseline.id)}>{baseline.title}</Link></dd></div>}
        </dl>}
    </section>
    <section className="surface padded stack">
      <SectionTitle title="Preguntas y rúbricas" detail={`${exam.questions.length} preguntas · ${number.format(maxScore)} puntos`}
        action={<button className="button button-primary" onClick={() => setEditing('new')}>
          <Icon name="plus" />Añadir pregunta</button>} />
      {!draft && <Notice>La evaluación está publicada. Puedes editar esta configuración; después, usa «Recalificar pruebas» en Entregas para aplicar los cambios a los archivos ya calificados.</Notice>}
      {editing === 'new' && <QuestionEditor key="new" exam={exam} close={() => setEditing(null)} />}
      {!exam.questions.length && editing !== 'new' && <Empty icon="list-numbers" title="Añade la primera pregunta" detail="Configura la respuesta esperada, la habilidad y el puntaje." />}
      {exam.questions.map(question => <article key={question.id} className="question-card stack">
        <div className="row-between">
          <div className="title-with-icon"><span className="question-position">{question.position}</span>
            <div><h3>{question.statement}</h3><p>{questionTypes[question.question_type]}</p></div>
          </div>
          <span className="points">{number.format(question.max_score)} pts</span>
        </div>
        {editing === question.id ?
          <QuestionEditor key={question.id} exam={exam} question={question} close={() => setEditing(null)} /> :
          <><dl className="detail-grid">
            <div><dt>Respuesta esperada</dt><dd><code>{question.expected_answer}</code></dd></div>
            {question.rubric.problem && <div><dt>Problema</dt><dd className="evidence-text">{question.rubric.problem}</dd></div>}
            {question.rubric.answer_points != null && <div><dt>Ponderación</dt><dd>Respuesta {number.format(question.rubric.answer_points)} · Procedimiento {number.format(question.max_score - question.rubric.answer_points)}</dd></div>}
            {question.rubric.steps.length > 0 && <div><dt>Procedimiento</dt><dd className="evidence-text">{question.rubric.steps.join('\n')}</dd></div>}
          </dl>
          <div className="actions">
            <button className="button button-secondary" onClick={() => setEditing(question.id)}><Icon name="pencil-simple" />Editar pregunta</button>
            <button className="button button-danger" disabled={save.isPending} onClick={() => {
              setConfirmation({ title: 'Eliminar pregunta',
                message: 'Las entregas ya calificadas quedarán pendientes de recalificación.', confirmLabel: 'Eliminar pregunta',
                run: () => save.mutate({ path: `/questions/${question.id}`, method: 'DELETE' }) })
            }}>Eliminar pregunta</button>
          </div></>}
      </article>)}
      {!editExam && <ErrorBox error={save.error} />}
      <div className="actions">
        {draft ? <>
          <button className="button button-primary" disabled={(exam.grade_scale != null && Math.abs(exam.grade_scale - maxScore) > 1e-8) || !exam.questions.length || save.isPending || Boolean(editing) || editExam}
            onClick={() => {
              setConfirmation({ title: 'Publicar evaluación',
                message: 'La evaluación quedará disponible para recibir entregas. Podrás editar sus datos y rúbricas después.',
                confirmLabel: 'Publicar', run: () => save.mutate({ path: `/assessments/${exam.id}/publish` }) })
            }}><Icon name="check-circle" />Publicar evaluación</button>
          <button className="button button-danger" disabled={save.isPending} onClick={() => {
            setConfirmation({ title: 'Eliminar borrador', message: 'Se eliminarán el borrador y todas sus preguntas.',
              confirmLabel: 'Eliminar borrador', run: () => save.mutate({
                path: `/assessments/${exam.id}`, method: 'DELETE',
              }, { onSuccess: () => navigate('/evaluaciones') }) })
          }}>Eliminar borrador</button>
        </> : <ButtonLink to={examPath(exam.id, 'entregas')} icon="tray">Registrar entregas</ButtonLink>}
      </div>
    </section>
    {confirmation && <ConfirmDialog open title={confirmation.title} message={confirmation.message}
      confirmLabel={confirmation.confirmLabel} danger={confirmation.confirmLabel.startsWith('Eliminar')}
      close={() => setConfirmation(null)} confirm={() => { const run = confirmation.run; setConfirmation(null); run() }} />}
  </div>
}
