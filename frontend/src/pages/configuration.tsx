import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { keys, useAssessments, useCourses, useSave } from '../api'
import { useCurrentExam } from '../App'
import { ButtonLink, ConfirmDialog, Empty, ErrorBox, Field, Icon, Loading, Notice, PageTitle, SectionTitle, examPath, number } from '../components'
import type { AssessmentInput, Course, Exam, MathQuestionType, Question, QuestionInput, QuestionPhotoDraft, TheoreticalPhotoDraft } from '../types'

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

type WritingFields = { statement: string; expected_answer: string; points: string }

function WritingQuestionFields({ fields, update }: { fields: WritingFields; update: (fields: WritingFields) => void }) {
  return <>
    <Field label="Pregunta"><textarea rows={3} maxLength={2000} required value={fields.statement}
      onChange={event => update({ ...fields, statement: event.target.value })} /></Field>
    <Field label="Respuesta"><textarea rows={4} maxLength={2000} required value={fields.expected_answer}
      onChange={event => update({ ...fields, expected_answer: event.target.value })} /></Field>
    <Field label="Puntaje"><input type="number" min="0.01" max="1000" step="any" required value={fields.points}
      onChange={event => update({ ...fields, points: event.target.value })} /></Field>
  </>
}

function QuestionEditor({ exam, question, close }: { exam: Exam; question?: Question; close: () => void }) {
  const save = useSave([keys.exam(exam.id)])
  const [statement, setStatement] = useState(question?.statement ?? '')
  const [problem, setProblem] = useState(question?.rubric.problem ?? '')
  const [theoretical, setTheoretical] = useState(question?.question_type === 'theoretical')
  const [mathType, setMathType] = useState<MathQuestionType>(
    question && question.question_type !== 'theoretical' ? question.question_type : 'open_response',
  )
  const [expected, setExpected] = useState(question?.expected_answer ?? '')
  const legacyProcess = question?.rubric.criteria.reduce((total, item) => total + item.points, 0) ?? 0
  const initialAnswer = question?.rubric.answer_points ?? ((question?.max_score ?? 1) - legacyProcess)
  const [answer, setAnswer] = useState(String(initialAnswer))
  const [process, setProcess] = useState(String((question?.max_score ?? 1) - initialAnswer))
  const [writingPoints, setWritingPoints] = useState(String(question?.max_score ?? 1))
  const [photoQuestions, setPhotoQuestions] = useState<WritingFields[]>([])
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [photoPreview, setPhotoPreview] = useState<string | null>(null)
  useEffect(() => {
    if (!photoFile) { setPhotoPreview(null); return }
    const url = URL.createObjectURL(photoFile)
    setPhotoPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [photoFile])
  const photo = useSave<QuestionPhotoDraft>()
  const writingPhoto = useSave<TheoreticalPhotoDraft[]>()
  const reading = photo.isPending || writingPhoto.isPending
  const savedRubricLines = (question?.rubric.criteria.length ? question.rubric.criteria.map(item => item.expected_step) : question?.rubric.steps)?.join('\n') ?? ''
  const [steps, setSteps] = useState(theoretical ? '' : savedRubricLines)
  const [feedback, setFeedback] = useState('')
  const [photoWarning, setPhotoWarning] = useState('')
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
    setPhotoWarning('')
    setPhotoFile(file)
    const data = new FormData()
    data.append('file', file)
    if (theoretical) {
      writingPhoto.mutate({ path: `/assessments/${exam.id}/theoretical-photo`, data }, {
        onSuccess: drafts => {
          if (drafts.length > 1 && question) {
            setPhotoWarning('Esta foto contiene varias preguntas. Para cargarlas juntas, abre «Añadir pregunta».')
            return
          }
          const fields = drafts.map(draft => ({ statement: draft.statement, expected_answer: draft.expected_answer,
            points: draft.max_score == null ? '' : String(draft.max_score) }))
          if (fields.length > 1) setPhotoQuestions(fields)
          else if (fields.length === 1) {
            setPhotoQuestions([])
            updateWritingFields(fields[0])
          }
          setFeedback(fields.length > 1
            ? `Se leyeron ${fields.length} preguntas. Puedes editar todas antes de guardar.`
            : 'Revisa los campos leídos antes de guardar.')
          if (fields.some(item => !item.statement || !item.expected_answer || !item.points)) {
            setPhotoWarning('Completa los campos que no se pudieron leer.')
          }
        },
      })
      return
    }
    photo.mutate({ path: `/assessments/${exam.id}/procedure-photo`, data }, {
      onSuccess: draft => {
        if (draft.statement.trim()) setStatement(draft.statement)
        if (draft.problem.trim()) setProblem(draft.problem)
        if (draft.question_type && draft.question_type !== 'theoretical') setMathType(draft.question_type)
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
  function updateWritingFields(fields: WritingFields) {
    setStatement(fields.statement)
    setExpected(fields.expected_answer)
    setWritingPoints(fields.points)
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const writingRubric = question?.question_type === 'theoretical'
      ? question.rubric
      : { steps: [], partial_credit: false, criteria: [] }
    if (batch) {
      const data: QuestionInput[] = photoQuestions.map(fields => ({
        statement: fields.statement.trim(), expected_answer: fields.expected_answer.trim(), max_score: Number(fields.points),
        question_type: 'theoretical', skill: 'general', rubric: writingRubric,
      }))
      save.mutate({ path: `/assessments/${exam.id}/questions/batch`, data }, { onSuccess: close })
      return
    }
    const payload: QuestionInput = {
      statement: statement.trim(), skill: question?.skill ?? 'general', expected_answer: expected.trim(),
      max_score: totalWeight, question_type: theoretical ? 'theoretical' : mathType,
      rubric: theoretical ? writingRubric : {
        problem: problem.trim(), answer_points: Number(answer),
        partial_credit: Number(process) > 0, steps: referenceSteps, criteria: [],
      },
    }
    save.mutate({ path: question ? `/questions/${question.id}` : `/assessments/${exam.id}/questions`,
      method: question ? 'PUT' : 'POST', data: payload }, { onSuccess: close })
  }
  const referenceSteps = steps.split('\n').map(step => step.trim()).filter(Boolean)
  const lineCount = referenceSteps.length
  const batch = theoretical && photoQuestions.length > 1
  const writingFields = { statement, expected_answer: expected, points: writingPoints }
  const totalWeight = batch ? photoQuestions.reduce((sum, fields) => sum + Number(fields.points), 0)
    : theoretical ? Number(writingPoints) : Number(answer) + Number(process)
  const invalidPoints = batch ? photoQuestions.some(fields => !(Number(fields.points) > 0 && Number(fields.points) <= 1000))
    : !(totalWeight > 0 && totalWeight <= 1000)
  const tooManyQuestions = batch && exam.questions.length + photoQuestions.length > 30
  return <form className="question-editor stack" onSubmit={submit}>
    <Field label="Tipo de pregunta"><select name="type" value={theoretical ? 'theoretical' : 'math'} disabled={reading || save.isPending}
      onChange={event => {
        setTheoretical(event.target.value === 'theoretical')
        setPhotoFile(null)
        setPhotoQuestions([])
        setFeedback('')
        setPhotoWarning('')
        photo.reset()
        writingPhoto.reset()
      }}>
      <option value="math">Matemática</option>
      <option value="theoretical">Teórica (escritura)</option>
    </select></Field>
    <div className="question-photo-import">
      <Field label={theoretical ? 'Foto de las preguntas teóricas' : 'Foto del ejercicio resuelto'} hint={theoretical
        ? 'Sube un JPG o PNG. Escribe Pregunta, Respuesta y Puntaje de arriba abajo en cada bloque.'
        : 'Carga primero la foto. La información detectada se colocará en los campos correspondientes para que puedas revisarla y editarla.'}>
        <input type="file" accept="image/jpeg,image/png" disabled={reading || save.isPending}
          onChange={event => { transcribe(event.target.files?.[0]); event.target.value = '' }} />
      </Field>
      {photoPreview && <img className="question-photo-preview" src={photoPreview} alt="Vista previa de la foto" />}
    </div>
    {reading && <Loading label="Leyendo la imagen y separando sus campos…" />}
    <ErrorBox error={theoretical ? writingPhoto.error : photo.error} />
    {feedback && <Notice tone="success">{feedback}</Notice>}
    {photoWarning && <Notice tone="warning">{photoWarning}</Notice>}
    {batch ? <div className="stack">{photoQuestions.map((fields, index) => <fieldset className="question-card stack" key={index}>
      <legend>Pregunta {index + 1}</legend>
      <WritingQuestionFields fields={fields} update={updated => {
        setPhotoQuestions(current => current.map((item, position) => position === index ? updated : item))
      }} />
    </fieldset>)}</div> : theoretical ? <WritingQuestionFields fields={writingFields} update={updateWritingFields} /> : <>
      <Field label="Enunciado"><textarea rows={3} value={statement} onChange={event => setStatement(event.target.value)}
        required maxLength={2000} /></Field>
      <Field label="Problema o expresión"><textarea rows={2} name="problem" value={problem} onChange={event => setProblem(event.target.value)} maxLength={2000} /></Field>
      <Field label="Respuesta esperada"><input name="expected" maxLength={2000} required value={expected} onChange={event => setExpected(event.target.value)} /></Field>
      <hr />
      <Field label="Procedimiento de referencia" hint="Cada línea con texto cuenta como un paso. Escribe la respuesta final en su campo.">
        <textarea rows={7} value={steps} required={Number(process) > 0} onChange={event => setSteps(event.target.value)} /></Field>
      <div className="form-grid">
        <Field label="Peso de la respuesta final"><input type="number" min="0" max="1000" step="any" required value={answer} onChange={e => setAnswer(e.target.value)} /></Field>
        <Field label="Peso del procedimiento"><input type="number" min="0" max="1000" step="any" required value={process} onChange={e => setProcess(e.target.value)} /></Field>
      </div>
    </>}
    {available !== null && (!theoretical || totalWeight > available + 1e-8) && <Notice tone={totalWeight > available + 1e-8 ? 'warning' : 'info'}>
      {totalWeight > available + 1e-8 ? `Excedes la nota máxima por ${number.format(totalWeight - available)} puntos.`
        : `Quedan ${number.format(available - totalWeight)} puntos por asignar al guardar.`}
    </Notice>}
    {tooManyQuestions && <Notice tone="warning">La evaluación admite hasta 30 preguntas en total.</Notice>}
    {batch && <p className="muted">Puntaje total de las preguntas · {number.format(totalWeight)}</p>}
    {!theoretical && <p className="muted">{number.format(totalWeight)} puntos en el ejercicio · {lineCount} pasos · {number.format(lineCount ? Number(process) / lineCount : 0)} puntos por paso</p>}
    <ErrorBox error={save.error} />
    <div className="actions">
      <button className="button button-primary" type="submit" disabled={save.isPending || reading || invalidPoints || tooManyQuestions || (available !== null && totalWeight > available + 1e-8) || (!theoretical && Number(process) > 0 && !lineCount)}>
        <Icon name="floppy-disk" />{save.isPending ? 'Guardando…' : batch ? `Guardar ${photoQuestions.length} preguntas` : 'Guardar pregunta'}</button>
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
            <div><h3>{question.statement}</h3><p>{question.question_type === 'theoretical' ? 'Teórica (escritura)' : 'Matemática'}</p></div>
          </div>
          <span className="points">{number.format(question.max_score)} pts</span>
        </div>
        {editing === question.id ?
          <QuestionEditor key={question.id} exam={exam} question={question} close={() => setEditing(null)} /> :
          <><dl className="detail-grid">
            <div><dt>{question.question_type === 'theoretical' ? 'Respuesta' : 'Respuesta esperada'}</dt>
              <dd className="evidence-text">{question.expected_answer}</dd></div>
            {question.question_type !== 'theoretical' && <>
              {question.rubric.problem && <div><dt>Problema</dt><dd className="evidence-text">{question.rubric.problem}</dd></div>}
              {question.rubric.answer_points != null && <div><dt>Ponderación</dt><dd>Respuesta {number.format(question.rubric.answer_points)} · Procedimiento {number.format(question.max_score - question.rubric.answer_points)}</dd></div>}
              {question.rubric.steps.length > 0 && <div><dt>Procedimiento</dt><dd className="evidence-text">{question.rubric.steps.join('\n')}</dd></div>}
            </>}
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
