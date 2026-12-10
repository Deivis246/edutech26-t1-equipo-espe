import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { keys, originalFile, useAssessments, useConnection, useCourses, useSave, writeJson } from '../api'
import { useCurrentExam, useExamHeaderSlot } from '../App'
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

function QuestionEditor({ exam, question, close, onSaved }: {
  exam: Exam; question?: Question; close: () => void; onSaved?: (questionId?: string) => void
}) {
  const queryClient = useQueryClient()
  const { token } = useConnection()
  const save = useSave<Question | Question[]>([keys.exam(exam.id)])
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
  async function attachReferencePhoto(saved: Question | Question[]) {
    if (!photoFile) return
    const targets = Array.isArray(saved) ? saved : [saved]
    await Promise.all(targets.map(item => {
      const form = new FormData()
      form.append('file', photoFile)
      return writeJson<Question>(`/questions/${item.id}/reference-photo`, token, 'POST', form)
    }))
    await queryClient.invalidateQueries({ queryKey: keys.exam(exam.id) })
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
      save.mutate({ path: `/assessments/${exam.id}/questions/batch`, data }, {
        onSuccess: async saved => {
          await attachReferencePhoto(saved)
          onSaved?.(Array.isArray(saved) ? saved[0]?.id : undefined)
          close()
        },
      })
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
      method: question ? 'PUT' : 'POST', data: payload }, {
      onSuccess: async saved => {
        await attachReferencePhoto(saved)
        onSaved?.(Array.isArray(saved) ? saved[0]?.id : saved.id)
        close()
      },
    })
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

function ReferencePhotoCorner({ examId, question, sourcePdfUrl, onOpenPdf }: {
  examId: string; question?: Question; sourcePdfUrl?: string | null; onOpenPdf: () => void
}) {
  const { token } = useConnection()
  const upload = useSave<Question>([keys.exam(examId)])
  const analyze = useSave<Question>([keys.exam(examId)])
  const remove = useSave<Question>([keys.exam(examId)])
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [loadingImage, setLoadingImage] = useState(false)
  const [viewerOpen, setViewerOpen] = useState(false)
  const [revision, setRevision] = useState(0)
  const [analyzedNotice, setAnalyzedNotice] = useState('')
  const busy = upload.isPending || analyze.isPending || remove.isPending

  useEffect(() => {
    setAnalyzedNotice('')
    if (!question?.reference_image_url) {
      setImageUrl(null)
      return
    }
    const controller = new AbortController()
    let objectUrl = ''
    setLoadingImage(true)
    originalFile(`${question.reference_image_url}?v=${revision}`, token, controller.signal)
      .then(blob => {
        objectUrl = URL.createObjectURL(blob)
        setImageUrl(objectUrl)
      })
      .catch(() => {
        if (!controller.signal.aborted) setImageUrl(null)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingImage(false)
      })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [question?.id, question?.reference_image_url, token, revision])

  function handleFileChange(file?: File) {
    if (!file || !question) return
    setAnalyzedNotice('')
    const data = new FormData()
    data.append('file', file)
    upload.mutate({ path: `/questions/${question.id}/reference-photo`, data }, {
      onSuccess: () => setRevision(v => v + 1),
    })
  }

  function handleAnalyze() {
    if (!question) return
    setAnalyzedNotice('')
    analyze.mutate({ path: `/questions/${question.id}/analyze-reference` }, {
      onSuccess: () => setAnalyzedNotice('Pregunta actualizada desde la imagen de referencia.'),
    })
  }

  function handleRemovePhoto() {
    if (!question) return
    setAnalyzedNotice('')
    remove.mutate({ path: `/questions/${question.id}/reference-photo`, method: 'DELETE' }, {
      onSuccess: () => {
        setViewerOpen(false)
        setImageUrl(null)
      },
    })
  }

  return <section className="surface padded stack moodle-side-card">
    <div className="row-between">
      <h3 className="moodle-side-title"><Icon name="image" /> Foto de referencia</h3>
      {question && <div className="actions">
        {imageUrl && <button type="button" className="button button-secondary button-xs" onClick={() => setViewerOpen(true)}>
          <Icon name="eye" />Ver
        </button>}
        <button type="button" className="button button-secondary button-xs" disabled={busy}
          onClick={() => fileInputRef.current?.click()}>
          <Icon name="arrows-clockwise" />{imageUrl ? 'Cambiar' : 'Subir'}
        </button>
        {imageUrl && <button type="button" className="button button-danger button-xs" disabled={busy}
          onClick={handleRemovePhoto} title="Quitar foto de referencia">
          <Icon name="trash" />Quitar
        </button>}
      </div>}
    </div>
    <input ref={fileInputRef} type="file" accept=".jpg,.jpeg,.png" hidden
      onChange={event => { handleFileChange(event.target.files?.[0]); event.target.value = '' }} />
    {!question ? (
      <p className="muted">Selecciona o crea una pregunta para ver su recorte de referencia.</p>
    ) : upload.isPending || loadingImage || remove.isPending ? (
      <Loading label={remove.isPending ? 'Quitando foto…' : 'Cargando foto…'} />
    ) : analyze.isPending ? (
      <Loading label="Analizando foto de referencia…" />
    ) : imageUrl ? (
      <>
        <button type="button" className="ref-photo-thumb-btn" onClick={() => setViewerOpen(true)} title="Ampliar foto de referencia">
          <img className="ref-photo-thumb" src={imageUrl} alt={`Foto de referencia de la pregunta ${question.position}`} />
        </button>
        <div className="actions">
          <button type="button" className="button button-secondary button-xs" disabled={busy}
            onClick={handleAnalyze}>
            <Icon name="sparkle" />Analizar de nuevo
          </button>
          {sourcePdfUrl && <button type="button" className="button button-plain button-xs" onClick={onOpenPdf}>
            <Icon name="file-pdf" />PDF completo
          </button>}
        </div>
      </>
    ) : (
      <div className="ref-photo-empty">
        <Icon name="image-square" />
        <small>Sin foto de referencia para esta pregunta.</small>
      </div>
    )}
    {analyzedNotice && <Notice tone="success">{analyzedNotice}</Notice>}
    <ErrorBox error={upload.error ?? analyze.error ?? remove.error} />
    {viewerOpen && imageUrl && question && (
      <div className="modal-backdrop" role="presentation" onClick={() => setViewerOpen(false)}>
        <section className="surface modal-card stack" role="dialog" aria-modal="true" aria-labelledby="ref-photo-dialog-title"
          onClick={event => event.stopPropagation()}>
          <header className="section-title">
            <div>
              <h2 id="ref-photo-dialog-title">Foto de referencia · Pregunta {question.position}</h2>
              <p>Recorte analizado para rúbrica y respuesta esperada</p>
            </div>
            <div className="actions">
              <button type="button" className="button button-secondary" disabled={busy}
                onClick={handleAnalyze}>
                <Icon name="sparkle" />{analyze.isPending ? 'Analizando…' : 'Analizar de nuevo'}
              </button>
              <button type="button" className="button button-secondary" disabled={busy}
                onClick={() => fileInputRef.current?.click()}>
                <Icon name="arrows-clockwise" />Cambiar foto
              </button>
              <button type="button" className="button button-danger" disabled={busy}
                onClick={handleRemovePhoto}>
                <Icon name="trash" />Quitar foto
              </button>
              {sourcePdfUrl && <button type="button" className="button button-plain" onClick={onOpenPdf}>
                <Icon name="file-pdf" />PDF completo
              </button>}
              <button type="button" className="icon-button" onClick={() => setViewerOpen(false)} aria-label="Cerrar">
                <Icon name="x" />
              </button>
            </div>
          </header>
          <div className="ref-photo-dialog-body">
            <img src={imageUrl} alt={`Foto de referencia ampliada de la pregunta ${question.position}`} />
          </div>
        </section>
      </div>
    )}
  </section>
}

function ReferenceArchiveDialog({ open, close, exam, onImported }: {
  open: boolean; close: () => void; exam: Exam; onImported: (updated: Exam) => void
}) {
  const { token } = useConnection()
  const upload = useSave<Exam>([keys.assessments, keys.exam(exam.id)])
  const remove = useSave<Exam>([keys.assessments, keys.exam(exam.id)])
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [expectedCount, setExpectedCount] = useState('')
  const [replaceExisting, setReplaceExisting] = useState(false)
  const [pdfUrl, setPdfUrl] = useState<string | null>(null)
  const [previewError, setPreviewError] = useState<unknown>(null)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    if (!open || !exam.source_pdf_url) {
      setPdfUrl(null)
      return
    }
    const controller = new AbortController()
    let objectUrl = ''
    setPreviewError(null)
    originalFile(`${exam.source_pdf_url}?v=${revision}`, token, controller.signal)
      .then(blob => {
        objectUrl = URL.createObjectURL(blob)
        setPdfUrl(objectUrl)
      })
      .catch(err => {
        if (!controller.signal.aborted) setPreviewError(err)
      })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [open, exam.source_pdf_url, token, revision])

  function handleUpload(file?: File) {
    if (!file) return
    const data = new FormData()
    data.append('file', file)
    const count = Number(expectedCount)
    if (expectedCount.trim() && Number.isInteger(count) && count >= 1 && count <= 30) {
      data.append('expected_count', String(count))
    }
    data.append('replace_existing', replaceExisting ? 'true' : 'false')
    upload.mutate({ path: `/assessments/${exam.id}/reference-pdf`, data }, {
      onSuccess: updated => {
        setRevision(v => v + 1)
        onImported(updated)
        close()
      },
    })
  }

  function handleDeleteArchive() {
    remove.mutate({ path: `/assessments/${exam.id}/reference-pdf`, method: 'DELETE' }, {
      onSuccess: () => setPdfUrl(null),
    })
  }

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, close])

  if (!open) return null
  const busy = upload.isPending || remove.isPending
  return <div className="modal-backdrop" role="presentation" onClick={close}>
    <section className="surface modal-card stack" role="dialog" aria-modal="true" aria-labelledby="pdf-preview-title"
      onClick={event => event.stopPropagation()}>
      <header className="section-title">
        <div>
          <h2 id="pdf-preview-title">Archivo de referencia · {exam.title}</h2>
          <p>Sube o actualiza un PDF, imagen o ZIP con las preguntas y rúbricas de referencia.</p>
        </div>
        <button type="button" className="icon-button" onClick={close} aria-label="Cerrar"><Icon name="x" /></button>
      </header>

      <div className="surface padded stack">
        <div className="form-grid">
          <Field label="Cantidad de preguntas en el archivo" hint="Opcional. Úsalo si el archivo no tiene numeración clara para separarlo en ese número de preguntas.">
            <input type="number" min="1" max="30" step="1" placeholder="Auto (o ej. 4)" value={expectedCount}
              onChange={event => setExpectedCount(event.target.value)} disabled={busy} />
          </Field>
          {exam.questions.length > 0 && (
            <label className="check" style={{ alignSelf: 'end', paddingBottom: '.45rem' }}>
              <input type="checkbox" checked={replaceExisting} onChange={event => setReplaceExisting(event.target.checked)} disabled={busy} />
              <span>Reemplazar las {exam.questions.length} preguntas actuales</span>
            </label>
          )}
        </div>
        <input ref={fileInputRef} type="file" accept=".pdf,.jpg,.jpeg,.png,.zip" hidden
          onChange={event => { handleUpload(event.target.files?.[0]); event.target.value = '' }} />
        <div className="actions">
          <button type="button" className="button button-primary" disabled={busy} onClick={() => fileInputRef.current?.click()}>
            <Icon name="file-arrow-up" />{upload.isPending ? 'Analizando y recortando…' : exam.source_pdf_url ? 'Cambiar / actualizar archivo' : 'Subir archivo (PDF, imagen o ZIP)'}
          </button>
          {exam.source_pdf_url && (
            <button type="button" className="button button-danger" disabled={busy} onClick={handleDeleteArchive}>
              <Icon name="trash" />{remove.isPending ? 'Eliminando…' : 'Eliminar archivo'}
            </button>
          )}
        </div>
        {upload.isPending && <Loading label="Separando preguntas y generando recortes…" />}
        <ErrorBox error={upload.error ?? remove.error ?? previewError} />
      </div>

      {exam.source_pdf_url ? (
        pdfUrl ? (
          <iframe title="Vista general del archivo de referencia" src={pdfUrl} style={{ width: '100%', height: '60dvh', border: '1px solid var(--border)', borderRadius: 6 }} />
        ) : !previewError ? <Loading label="Cargando vista general…" /> : null
      ) : (
        <div className="ref-photo-empty">
          <Icon name="file-pdf" />
          <small>Todavía no hay un archivo general guardado en esta evaluación.</small>
        </div>
      )}
    </section>
  </div>
}

function AssessmentDataDrawer({ open, close, exam, courses, courseName, baseline, maxScore }: {
  open: boolean; close: () => void; exam: Exam; courses: Course[]; courseName?: string; baseline?: { id: string; title: string }; maxScore: number
}) {
  const save = useSave([keys.assessments, keys.exam(exam.id)])
  const [editExam, setEditExam] = useState(false)

  useEffect(() => {
    if (!open) setEditExam(false)
  }, [open])

  if (!open) return null
  return <div className="drawer-backdrop" onClick={close}>
    <aside className="drawer-panel surface stack" role="dialog" aria-modal="true" aria-labelledby="exam-data-drawer-title"
      onClick={event => event.stopPropagation()}>
      <header className="drawer-header">
        <div>
          <h2 id="exam-data-drawer-title">Datos de la evaluación</h2>
          <p className="muted">Información general y escala de calificación</p>
        </div>
        <button type="button" className="icon-button" onClick={close} aria-label="Cerrar panel"><Icon name="x" /></button>
      </header>
      <div className="drawer-body stack">
        <div className="actions">
          <button type="button" className="button button-secondary"
            onClick={() => { setEditExam(!editExam); save.reset() }}>
            <Icon name="pencil-simple" />{editExam ? 'Ver resumen' : 'Editar datos'}
          </button>
        </div>
        {editExam ? (
          <AssessmentForm initial={exam} courses={courses} disabledCourse busy={save.isPending}
            error={save.error} onSubmit={data => save.mutate({ path: `/assessments/${exam.id}`, method: 'PUT', data }, { onSuccess: () => setEditExam(false) })} />
        ) : (
          <dl className="config-meta-drawer">
            <div><dt>Título</dt><dd>{exam.title}</dd></div>
            <div><dt>Curso</dt><dd>{courseName ?? exam.class_id}</dd></div>
            <div><dt>Asignatura</dt><dd>{exam.subject}</dd></div>
            <div><dt>Nivel</dt><dd>{exam.level}</dd></div>
            <div><dt>Tema</dt><dd>{exam.topic}</dd></div>
            <div><dt>Subtema</dt><dd>{exam.subtopic || '—'}</dd></div>
            <div><dt>Nota máxima</dt><dd>{number.format(exam.grade_scale ?? maxScore)} pts</dd></div>
            {exam.grade_scale != null && <div><dt>Por asignar</dt><dd>{number.format(exam.grade_scale - maxScore)} pts</dd></div>}
            {baseline && <div><dt>Evaluación inicial</dt><dd><Link to={examPath(baseline.id)} onClick={close}>{baseline.title}</Link></dd></div>}
          </dl>
        )}
      </div>
    </aside>
  </div>
}

export function AssessmentConfiguration() {
  const exam = useCurrentExam()
  const headerSlot = useExamHeaderSlot()
  const courses = useCourses()
  const list = useAssessments()
  const navigate = useNavigate()
  const save = useSave([keys.assessments, keys.exam(exam.id)])
  const [editing, setEditing] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [dataOpen, setDataOpen] = useState(false)
  const [pdfOpen, setPdfOpen] = useState(false)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const draft = exam.status === 'draft'
  const courseName = courses.data?.find(course => course.id === exam.class_id)?.name
  const baseline = list.data?.find(item => item.id === exam.baseline_assessment_id)
  const maxScore = exam.questions.reduce((sum, question) => sum + question.max_score, 0)

  const activeIndex = exam.questions.findIndex(q => q.id === selectedId)
  const resolvedIndex = activeIndex >= 0 ? activeIndex : 0
  const activeQuestion = exam.questions[resolvedIndex]

  const headerActions = <>
    <button type="button" className="button button-secondary button-xs" onClick={() => setDataOpen(true)}>
      <Icon name="sliders-horizontal" />Datos
    </button>
    <button type="button" className="button button-secondary button-xs" onClick={() => setPdfOpen(true)}>
      <Icon name="files" />Archivo de referencia
    </button>
    {draft ? (
      <button type="button" className="button button-primary button-xs" disabled={(exam.grade_scale != null && Math.abs(exam.grade_scale - maxScore) > 1e-8) || !exam.questions.length || save.isPending || Boolean(editing)}
        onClick={() => {
          setConfirmation({ title: 'Publicar evaluación',
            message: 'La evaluación quedará disponible para recibir entregas. Podrás editar sus datos y rúbricas después.',
            confirmLabel: 'Publicar', run: () => save.mutate({ path: `/assessments/${exam.id}/publish` }) })
        }}><Icon name="check-circle" />Publicar</button>
    ) : (
      <ButtonLink to={examPath(exam.id, 'entregas')} icon="tray">Entregas</ButtonLink>
    )}
    <button type="button" className="button button-danger button-xs" disabled={save.isPending} onClick={() => {
      setConfirmation({
        title: draft ? 'Eliminar borrador' : 'Eliminar evaluación',
        message: draft
          ? 'Se eliminarán el borrador y todas sus preguntas.'
          : `Se eliminarán «${exam.title}», sus preguntas, entregas y resultados. Esta acción no se puede deshacer.`,
        confirmLabel: draft ? 'Eliminar borrador' : 'Eliminar evaluación',
        run: () => save.mutate({ path: `/assessments/${exam.id}`, method: 'DELETE' }, { onSuccess: () => navigate('/evaluaciones') }),
      })
    }}><Icon name="trash" />{draft ? 'Eliminar borrador' : 'Eliminar'}</button>
  </>

  return <div className="stack exam-tab-viewport">
    {headerSlot && createPortal(headerActions, headerSlot)}
    <div className="config-moodle-grid">
      <section className="surface exam-tab-card">
        <SectionTitle
          title={editing === 'new' ? 'Nueva pregunta' : activeQuestion ? `Pregunta ${activeQuestion.position} de ${exam.questions.length}` : 'Preguntas y rúbricas'}
          detail={`${exam.questions.length} preguntas · ${number.format(maxScore)}${exam.grade_scale != null ? ` / ${number.format(exam.grade_scale)}` : ''} pts`}
          action={!headerSlot ? <div className="actions">{headerActions}</div> : undefined}
        />
        {(!draft || save.error) && <div className="exam-tab-notices">
          {!draft && <Notice>Evaluación publicada. Si modificas preguntas o rúbricas, usa «Recalificar pruebas» en Entregas.</Notice>}
          <ErrorBox error={save.error} />
        </div>}
        <div className="exam-tab-scroll exam-tab-body">
          {editing === 'new' ? (
            <QuestionEditor key="new" exam={exam} close={() => setEditing(null)} onSaved={id => { if (id) setSelectedId(id) }} />
          ) : !activeQuestion ? (
            <Empty icon="files" title="Abre Archivo de referencia o añade la primera pregunta"
              detail="Sube un PDF completo, una imagen o un ZIP con las preguntas (puedes indicar cuántas preguntas tiene) o créalas manualmente."
              action={<div className="actions">
                <button type="button" className="button button-primary" onClick={() => setPdfOpen(true)}>
                  <Icon name="files" />Archivo de referencia
                </button>
                <button type="button" className="button button-secondary" onClick={() => setEditing('new')}>
                  <Icon name="plus" />Añadir manualmente
                </button>
              </div>} />
          ) : editing === activeQuestion.id ? (
            <QuestionEditor key={activeQuestion.id} exam={exam} question={activeQuestion} close={() => setEditing(null)} />
          ) : (
            <article className="question-card question-focus-card stack">
              <div className="row-between question-focus-top">
                <div className="title-with-icon">
                  <span className="question-position">{activeQuestion.position}</span>
                  <div>
                    <h3>{activeQuestion.statement}</h3>
                    <p>{activeQuestion.question_type === 'theoretical' ? 'Teórica (escritura)' : 'Matemática'}</p>
                  </div>
                </div>
                <div className="actions question-focus-actions">
                  <span className="points">{number.format(activeQuestion.max_score)} pts</span>
                  <button type="button" className="button button-secondary button-xs" onClick={() => setEditing(activeQuestion.id)}>
                    <Icon name="pencil-simple" />Editar
                  </button>
                  <button type="button" className="button button-danger button-xs" disabled={save.isPending} onClick={() => {
                    setConfirmation({
                      title: 'Eliminar pregunta',
                      message: 'Las entregas ya calificadas quedarán pendientes de recalificación.',
                      confirmLabel: 'Eliminar pregunta',
                      run: () => save.mutate({ path: `/questions/${activeQuestion.id}`, method: 'DELETE' }),
                    })
                  }}><Icon name="trash" />Eliminar</button>
                </div>
              </div>
              <dl className="detail-grid">
                <div>
                  <dt>{activeQuestion.question_type === 'theoretical' ? 'Respuesta esperada' : 'Respuesta final esperada'}</dt>
                  <dd className="evidence-text">{activeQuestion.expected_answer}</dd>
                </div>
                {activeQuestion.question_type !== 'theoretical' && <>
                  {activeQuestion.rubric.problem && <div><dt>Problema o expresión</dt><dd className="evidence-text">{activeQuestion.rubric.problem}</dd></div>}
                  {activeQuestion.rubric.answer_points != null && (
                    <div><dt>Ponderación</dt><dd>Respuesta {number.format(activeQuestion.rubric.answer_points)} pts · Procedimiento {number.format(activeQuestion.max_score - activeQuestion.rubric.answer_points)} pts</dd></div>
                  )}
                  {activeQuestion.rubric.steps.length > 0 && (
                    <div><dt>Procedimiento de referencia</dt><dd className="evidence-text">{activeQuestion.rubric.steps.join('\n')}</dd></div>
                  )}
                </>}
              </dl>
              {exam.questions.length > 1 && <div className="row-between question-focus-footer">
                <span className="muted">Navegar entre preguntas</span>
                <div className="actions">
                  <button type="button" className="button button-plain button-xs" disabled={resolvedIndex === 0}
                    onClick={() => setSelectedId(exam.questions[resolvedIndex - 1].id)}>
                    <Icon name="caret-left" />Anterior
                  </button>
                  <button type="button" className="button button-plain button-xs" disabled={resolvedIndex >= exam.questions.length - 1}
                    onClick={() => setSelectedId(exam.questions[resolvedIndex + 1].id)}>
                    Siguiente<Icon name="caret-right" />
                  </button>
                </div>
              </div>}
            </article>
          )}
        </div>
      </section>

      <aside className="config-moodle-aside stack">
        <ReferencePhotoCorner examId={exam.id} question={editing === 'new' ? undefined : activeQuestion}
          sourcePdfUrl={exam.source_pdf_url} onOpenPdf={() => setPdfOpen(true)} />
        <section className="surface padded stack moodle-side-card">
          <h3 className="moodle-side-title"><Icon name="squares-four" /> Navegación por preguntas</h3>
          {exam.questions.length ? (
            <div className="moodle-nav-grid" role="navigation" aria-label="Navegación por preguntas">
              {exam.questions.map(question => {
                const isActive = editing !== 'new' && activeQuestion?.id === question.id
                return <button key={question.id} type="button"
                  className={`moodle-nav-item${isActive ? ' active' : ''}${question.reference_image_url ? ' has-photo' : ''}`}
                  title={`Pregunta ${question.position} · ${number.format(question.max_score)} pts`}
                  onClick={() => { setSelectedId(question.id); setEditing(null) }}>
                  <span className="moodle-nav-num">{question.position}</span>
                  <span className="moodle-nav-bar" />
                </button>
              })}
            </div>
          ) : (
            <p className="muted">Todavía no hay preguntas agregadas.</p>
          )}
          <div className="moodle-nav-summary">
            <small>{exam.grade_scale != null ? `Asignado: ${number.format(maxScore)} / ${number.format(exam.grade_scale)} pts` : `Total: ${number.format(maxScore)} pts`}</small>
            <button type="button" className="button button-secondary button-xs" onClick={() => setEditing('new')}>
              <Icon name="plus" />Nueva pregunta
            </button>
          </div>
        </section>
      </aside>
    </div>

    <AssessmentDataDrawer open={dataOpen} close={() => setDataOpen(false)} exam={exam} courses={courses.data ?? []}
      courseName={courseName} baseline={baseline} maxScore={maxScore} />
    <ReferenceArchiveDialog open={pdfOpen} close={() => setPdfOpen(false)} exam={exam} onImported={updated => {
      setEditing(null)
      if (updated.questions.length) setSelectedId(updated.questions[0].id)
    }} />
    {confirmation && <ConfirmDialog open title={confirmation.title} message={confirmation.message}
      confirmLabel={confirmation.confirmLabel} danger={confirmation.confirmLabel.startsWith('Eliminar')}
      close={() => setConfirmation(null)} confirm={() => { const run = confirmation.run; setConfirmation(null); run() }} />}
  </div>
}
