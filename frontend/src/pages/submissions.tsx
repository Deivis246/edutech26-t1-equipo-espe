import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router'
import demo from '../../../data/demo_answers.json'
import { keys, originalFile, processing, useApi, useConnection, useHealth, useSave, useStudents, useSubmissions } from '../api'
import { useCurrentExam } from '../App'
import { Badge, ButtonLink, Empty, ErrorBox, Field, Icon, Loading, Notice, SectionTitle, dateLabel, examPath, number, studentName } from '../components'
import type { Analysis, Exam, Question, QuestionAnalysis, Student, Submission } from '../types'

const demoExpected = {
  baseline: ['x = 3', '5/6', '3x + 6', '2x + 3 = 11'],
  followup: ['x = 5', '7/12', '4x + 12', '3x - 2 = 10'],
}

function SubmissionForm({ exam, students, existing }: { exam: Exam; students: Student[]; existing: Submission[] }) {
  const health = useHealth()
  const navigate = useNavigate()
  const save = useSave<Submission>([keys.submissions(exam.id), keys.diagnosis(exam.id), keys.comparison])
  const [mode, setMode] = useState<'typed' | 'file'>('typed')
  const [student, setStudent] = useState('')
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const available = students.filter(item => !existing.some(submission => submission.student_id === item.id))
  const selected = available.find(item => item.id === student)?.id ?? available[0]?.id ?? ''
  const scenario = exam.baseline_assessment_id ? 'followup' : 'baseline'
  const fixture = health.data?.ai_mode === 'demo'
    && exam.class_id === 'mat-sec-demo'
    && exam.questions.length === demoExpected[scenario].length
    && exam.questions.every((question, index) => question.expected_answer === demoExpected[scenario][index])
    ? demo.students.find(item => item.student_id === selected)?.[scenario] : undefined

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const body = mode === 'file' ? new FormData() : null
    if (body) {
      const file = form.get('file')
      if (!(file instanceof File) || !file.size) return
      body.set('file', file)
      body.set('assessment_id', exam.id)
      body.set('student_id', selected)
    }
    const data = body ?? { assessment_id: exam.id, student_id: selected,
      answers: exam.questions.map(question => ({ question_id: question.id, text: answers[question.id] ?? '' })) }
    save.mutate({ path: '/submissions', data }, { onSuccess: item => navigate(examPath(exam.id, `entregas/${item.id}`)) })
  }

  if (!available.length) return <Empty title="El curso está al día" detail="Cada estudiante tiene una entrega para esta evaluación." icon="check-circle" />
  return <form className="stack" onSubmit={submit}>
    <Field label="Estudiante"><select required value={selected} onChange={event => { setStudent(event.target.value); setAnswers({}) }}>
      {available.map(item => <option key={item.id} value={item.id}>{item.display_name}</option>)}
    </select></Field>
    <div className="segmented" aria-label="Formato de entrega">
      <button type="button" aria-pressed={mode === 'typed'} onClick={() => setMode('typed')}><Icon name="keyboard" /> Texto digitado</button>
      <button type="button" aria-pressed={mode === 'file'} onClick={() => setMode('file')}><Icon name="upload-simple" /> Archivo</button>
    </div>
    {mode === 'file' ? <>
      <Field label="Archivo de la evaluación" hint="PNG, JPG o PDF."><input type="file" name="file" accept="image/png,image/jpeg,application/pdf" required /></Field>
      {health.data?.ai_mode === 'demo' && <Notice>En modo demo, el archivo pasa a revisión docente para transcribir las respuestas.</Notice>}
    </> : <>
      {fixture && <div className="actions"><button type="button" className="button button-secondary" onClick={() =>
        setAnswers(Object.fromEntries(exam.questions.map((question, index) => [question.id, fixture[index]])))}>
        <Icon name="clipboard-text" /> Usar respuestas de ejemplo
      </button></div>}
      <p className="muted">Escribe un paso por línea. Deja el campo vacío solo si el estudiante no respondió.</p>
      {exam.questions.map(question => <Field key={question.id} label={`${question.position}. ${question.statement}`}>
        <textarea rows={2} maxLength={2000} value={answers[question.id] ?? ''}
          onChange={event => setAnswers(previous => ({ ...previous, [question.id]: event.target.value }))} />
      </Field>)}
    </>}
    <ErrorBox error={save.error} />
    <div className="actions"><button className="button button-primary" disabled={save.isPending || !selected}>
      <Icon name="upload-simple" />{save.isPending ? 'Registrando…' : 'Registrar entrega'}
    </button></div>
  </form>
}

export function Submissions() {
  const exam = useCurrentExam()
  const students = useStudents(exam.class_id)
  const submissions = useSubmissions(exam.id)
  const items = submissions.data ?? []
  const [expanded, setExpanded] = useState(false)
  return <div className="stack">
    <section className="surface">
      <SectionTitle title="Entregas de estudiantes" detail="Consulta el procesamiento y abre una entrega para revisar sus respuestas."
        action={exam.status === 'published' && <button type="button" className="button button-primary"
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}><Icon name={expanded ? 'x' : 'plus'} />
          {expanded ? 'Cerrar registro' : 'Nueva entrega'}</button>} />
      <ErrorBox error={submissions.error ?? students.error} />
      {exam.status === 'draft' && <div className="card-footer"><Notice>Publica la evaluación para habilitar las entregas.</Notice></div>}
      {submissions.isPending ? <Loading /> : !items.length ? <Empty icon="tray" title="Aún no hay entregas registradas" />
        : <div className="table-scroll"><table><thead><tr><th>Estudiante</th><th>Origen</th><th>Fecha</th><th>Estado</th><th><span className="sr-only">Abrir</span></th></tr></thead>
          <tbody>{items.map(item => <tr key={item.id}>
            <td><Link className="table-name" to={examPath(exam.id, `entregas/${item.id}`)}>
              <span className="table-icon"><Icon name="user-circle" /></span><strong>{studentName(students.data ?? [], item.student_id)}</strong>
            </Link></td><td>{item.source === 'typed' ? 'Texto digitado' : 'Archivo'}</td><td>{dateLabel(item.submitted_at)}</td>
            <td><Badge status={item.processing_status} /></td><td><ButtonLink to={examPath(exam.id, `entregas/${item.id}`)} variant="plain">Ver entrega</ButtonLink></td>
          </tr>)}</tbody></table></div>}
    </section>
    {expanded && students.data && submissions.data && <section className="surface padded stack">
      <SectionTitle title="Registrar entrega" /><SubmissionForm exam={exam} students={students.data} existing={items} />
    </section>}
  </div>
}

function Original({ url }: { url: string }) {
  const { token } = useConnection()
  const file = useQuery({ queryKey: ['original', url], queryFn: ({ signal }) => originalFile(url, token, signal), gcTime: 0 })
  const [objectUrl, setObjectUrl] = useState('')
  useEffect(() => {
    if (!file.data) return
    const link = URL.createObjectURL(file.data)
    setObjectUrl(link)
    return () => URL.revokeObjectURL(link)
  }, [file.data])
  return <section className="surface padded stack">
    <SectionTitle title="Archivo original" action={objectUrl && <a className="button button-secondary" href={objectUrl}
      download={file.data?.type === 'application/pdf' ? 'entrega.pdf' : file.data?.type === 'image/png' ? 'entrega.png' : 'entrega.jpg'}>
      <Icon name="download-simple" /> Descargar original</a>} />
    {file.isPending && <Loading />}
    <ErrorBox error={file.error} />
    {objectUrl && (file.data?.type.startsWith('image/') ? <img className="original-image" src={objectUrl} alt="Evaluación enviada por el estudiante" />
      : <iframe className="original-pdf" title="Vista del PDF original" src={objectUrl} sandbox="" />)}
  </section>
}

const criterionStates: Record<string, string> = {
  verified: 'Comprobado', not_verified: 'Sin comprobar', covered_by_final_answer: 'Cubierto por la respuesta final',
}

function ReviewAnswer({ result, question, submissionId, examId }: { result: QuestionAnalysis; question?: Question; submissionId: string; examId: string }) {
  const save = useSave([keys.analysis(submissionId), keys.submissions(examId), keys.diagnosis(examId), keys.comparison])
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState(false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const raw = String(fields.get('score') ?? '')
    const score = raw ? Number(raw) : null
    const note = String(fields.get('note') ?? '').trim()
    save.mutate({ path: `/analysis/${result.id}/review`, data: {
      corrected_text: String(fields.get('text') ?? ''), score, note: note || null,
    } }, { onSuccess: () => { setEditing(false); setSaved(true) } })
  }
  return <article className="surface padded stack">
    <div className="row-between">
      <div className="title-with-icon"><span className="question-position">{question?.position ?? '–'}</span>
        <div><h3>{question?.statement ?? 'Respuesta'}</h3>
          <p>{result.confidence !== null ? `Legibilidad estimada · ${number.format(result.confidence * 100)} % · Señal heurística` : 'Sin señal de OCR'}</p></div>
      </div>
      {result.review_required ? <Badge status="needs_review" /> : <span className="points">{number.format(result.score ?? 0)} / {number.format(result.max_score)} pts</span>}
    </div>
    <div className="form-grid">
      <div><h4>Transcripción original</h4><pre className="evidence-text">{result.recognized_text || 'Sin texto reconocido'}</pre></div>
      <div><h4>Evidencia de calificación</h4><pre className="evidence-text">{result.evidence || 'Sin evidencia registrada'}</pre></div>
      {result.corrected_text !== null && <div><h4>Transcripción docente</h4><pre className="evidence-text">{result.corrected_text || 'Respuesta en blanco'}</pre></div>}
    </div>
    {result.criteria_results.length > 0 && <ul className="compact-list in-card">{result.criteria_results.map((criterion, index) =>
      <li key={index}><span><strong>{criterion.label}</strong>{criterion.evidence && <small>{criterion.evidence}</small>}</span>
        <span>{criterionStates[criterion.status] ?? criterion.status}{criterion.points !== null ? ` · ${number.format(criterion.points)} pts` : ''}</span>
      </li>)}</ul>}
    {!editing && <div className="actions"><button className="button button-secondary" type="button" onClick={() => { setEditing(true); setSaved(false) }}>
      <Icon name="pencil-simple" />{result.review_required ? 'Revisar respuesta' : 'Editar revisión'}
    </button></div>}
    {saved && <Notice tone="success">Se guardó la revisión docente.</Notice>}
    {editing && <form className="question-editor stack" onSubmit={submit}>
      <Field label="Transcripción revisada" hint="Confirma el texto reconocido o corrige los símbolos. Si la respuesta estaba en blanco, deja el campo vacío.">
        <textarea name="text" defaultValue={result.corrected_text ?? result.recognized_text} rows={3} maxLength={2000} />
      </Field>
      <Field label="Puntaje manual (opcional)" hint="Si ajustas el puntaje, explica el motivo."><input name="score" type="number" min={0} max={result.max_score} step="any" /></Field>
      <Field label="Justificación"><textarea name="note" rows={2} maxLength={2000} defaultValue={result.teacher_note ?? ''} /></Field>
      <ErrorBox error={save.error} />
      <div className="actions"><button className="button button-primary" disabled={save.isPending}>Guardar revisión</button>
        <button type="button" className="button button-plain" onClick={() => setEditing(false)}>Cancelar</button></div>
    </form>}
  </article>
}

export function SubmissionReview() {
  const exam = useCurrentExam()
  const { submissionId = '' } = useParams()
  const students = useStudents(exam.class_id)
  const list = useSubmissions(exam.id)
  const query = useApi<Analysis>(keys.analysis(submissionId), `/submissions/${submissionId}/analysis`, {
    enabled: Boolean(submissionId), poll: data => data && processing(data.submission.processing_status) ? 1500 : false,
  })
  const retry = useSave([keys.analysis(submissionId), keys.submissions(exam.id)])
  if (query.isPending) return <Loading label="Cargando entrega…" />
  if (!query.data) return <ErrorBox error={query.error} />
  const data = query.data
  if (data.submission.assessment_id !== exam.id) return <Empty title="Esta entrega pertenece a otra evaluación" />
  const state = data.submission.processing_status
  const waiting = processing(state)
  const submitted = new Date(data.submission.submitted_at).getTime()
  const canRetry = state === 'failed' || (waiting && Date.now() - submitted > 300_000)
  return <div className="stack">
    <Link className="back-link" to={examPath(exam.id, 'entregas')}><Icon name="caret-left" />Todas las entregas</Link>
    <section className="surface padded stack">
      <SectionTitle title={studentName(students.data ?? [], data.submission.student_id)} detail={dateLabel(data.submission.submitted_at)}
        action={<Badge status={state} />} />
      <ErrorBox error={query.error ?? retry.error ?? list.error} />
      {waiting && <Loading label="Procesando la entrega…" />}
      {state === 'needs_review' && <Notice tone="warning">El puntaje total está pendiente hasta que revises las respuestas marcadas.</Notice>}
      {state === 'failed' && <Notice tone="warning">{data.submission.failure ?? 'No se pudo procesar esta entrega.'}</Notice>}
      {!waiting && state !== 'failed' && <div className="actions">
        <span className="points">Puntaje total · {data.total_score === null ? 'Pendiente' : `${number.format(data.total_score)} / ${number.format(data.max_score)}`}</span>
        <ButtonLink to={examPath(exam.id, 'hallazgos')} variant="secondary" icon="magnifying-glass">Ver hallazgos</ButtonLink>
      </div>}
      {canRetry && <div className="actions"><button className="button button-secondary" disabled={retry.isPending}
        onClick={() => retry.mutate({ path: `/submissions/${submissionId}/retry` })}><Icon name="arrow-clockwise" />Reintentar entrega</button></div>}
    </section>
    {data.submission.file_url && <Original url={data.submission.file_url} />}
    {data.results.map(result => <ReviewAnswer key={result.id} result={result}
      question={exam.questions.find(question => question.id === result.question_id)} submissionId={submissionId} examId={exam.id} />)}
  </div>
}
