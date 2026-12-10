import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { keys, originalFile, processing, useApi, useConnection, useSave, useStudents, useSubmissions } from '../api'
import { useCurrentExam } from '../App'
import { Badge, ButtonLink, ConfirmDialog, Empty, ErrorBox, Field, Icon, Loading, Notice, SectionTitle, dateLabel, examPath, number, studentName } from '../components'
import type { Analysis, Exam, Question, QuestionAnalysis, Student, Submission } from '../types'

type BulkEntry = { key: string; file: File; studentId?: string }
type BulkMatch = BulkEntry & { student?: Student; issue?: string; uploaded?: boolean }

function normalizedName(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

function matchBulkFile(entry: BulkEntry, students: Student[]): BulkMatch {
  const { file } = entry
  const extension = file.name.lastIndexOf('.')
  if (!['png', 'jpg', 'jpeg'].includes(file.name.slice(extension + 1).toLowerCase())) {
    return { ...entry, issue: 'La carga colectiva solo acepta fotos PNG o JPG.' }
  }
  if (entry.studentId) {
    const student = students.find(item => item.id === entry.studentId)
    if (student) return { ...entry, student }
  }
  const stem = extension > 0 ? file.name.slice(0, extension) : file.name
  const parts = stem.split('_')
  if (extension < 0 || parts.length !== 2 || parts.some(part => !/^[\p{L}\p{M}\d-]+$/u.test(part))) {
    return { ...entry, issue: 'Formato de nombre inválido. Usa apellido_nombre.png o apellido_nombre.jpg.' }
  }
  const [surname, givenName] = parts.map(normalizedName)
  const matches = students.filter(student => {
    const surnames = [student.apellido1, student.apellido2].map(normalizedName)
    const givenNames = [student.nombre1, student.nombre2].map(normalizedName)
    return surnames.includes(surname) && givenNames.includes(givenName) && surname !== givenName
  })
  if (!matches.length) return { ...entry, issue: 'Este archivo no se pudo enlazar con ningún estudiante.' }
  if (matches.length > 1) return { ...entry, issue: 'El nombre coincide con varios estudiantes. Enlázalo manualmente.' }
  return { ...entry, student: matches[0] }
}

function ImagePreviewDialog({ file, close }: { file: File; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [url, setUrl] = useState('')
  const [zoom, setZoom] = useState(100)
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file)
    setUrl(objectUrl)
    if (dialog.current && !dialog.current.open) dialog.current.showModal()
    return () => URL.revokeObjectURL(objectUrl)
  }, [file])
  return <dialog ref={dialog} className="access-dialog bulk-preview-dialog" aria-labelledby="bulk-preview-title" onCancel={close}>
    <div className="stack">
      <header className="section-title"><div><h2 id="bulk-preview-title">Vista previa</h2><p>{file.name}</p></div>
        <button type="button" className="icon-button" onClick={close} aria-label="Cerrar"><Icon name="x" /></button>
      </header>
      <div className="actions preview-controls">
        <button type="button" className="button button-secondary" disabled={zoom <= 50} onClick={() => setZoom(value => Math.max(50, value - 25))}>
          <Icon name="magnifying-glass-minus" />Alejar</button>
        <span>{zoom}%</span>
        <button type="button" className="button button-secondary" disabled={zoom >= 300} onClick={() => setZoom(value => Math.min(300, value + 25))}>
          <Icon name="magnifying-glass-plus" />Acercar</button>
        <button type="button" className="button button-plain" onClick={() => setZoom(100)}>Restablecer</button>
        <a className="button button-plain" href={url} download={file.name}><Icon name="download-simple" />Descargar</a>
      </div>
      <div className="bulk-preview-scroll"><img src={url} alt={`Vista previa de ${file.name}`} style={{ width: `${zoom}%` }} /></div>
    </div>
  </dialog>
}

function FileWarningDialog({ files, close }: { files: string[]; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [])
  return <dialog ref={dialog} className="access-dialog" aria-labelledby="bulk-warning-title" onCancel={close}>
    <div className="stack">
      <header className="section-title"><h2 id="bulk-warning-title">Archivos sin enlace</h2>
        <button type="button" className="icon-button" onClick={close} aria-label="Cerrar"><Icon name="x" /></button>
      </header>
      <p>Estos archivos no se asociarán a ningún estudiante. Corrige el nombre o súbelos uno por uno:</p>
      <ul className="compact-list">{files.map(file => <li key={file}><strong>{file}</strong></li>)}</ul>
      <button type="button" className="button button-primary" onClick={close}>Entendido</button>
    </div>
  </dialog>
}

function SubmissionForm({ exam, students, existing, onUploaded }: {
  exam: Exam; students: Student[]; existing: Submission[]; onUploaded: () => void
}) {
  const cameraRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const uploadForm = useRef<HTMLFormElement>(null)
  const save = useSave<Submission>([keys.submissions(exam.id), keys.diagnosis(exam.id), keys.comparison])
  const [student, setStudent] = useState('')
  const [chosenFile, setChosenFile] = useState<File | null>(null)
  const activeStudents = students.filter(item => item.active !== false)
  const available = activeStudents.filter(item => !existing.some(submission => submission.student_id === item.id))
  const selected = available.find(item => item.id === student)?.id ?? available[0]?.id ?? ''

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!chosenFile || !chosenFile.size || !selected) return
    const formData = new FormData()
    formData.set('file', chosenFile)
    formData.set('assessment_id', exam.id)
    formData.set('student_id', selected)
    save.mutate({ path: '/submissions', data: formData }, { onSuccess: () => {
      uploadForm.current?.reset()
      setChosenFile(null)
      onUploaded()
    } })
  }

  if (!available.length) return <Empty title="El curso está al día" detail="Cada estudiante activo tiene una entrega para esta evaluación." icon="check-circle" />
  return <form ref={uploadForm} className="stack" onSubmit={submit}>
    <Field label="Estudiante"><select required value={selected} onChange={event => setStudent(event.target.value)}>
      {available.map(item => <option key={item.id} value={item.id}>{item.display_name}</option>)}
    </select></Field>
    <Field label="Archivo de la evaluación" hint={exam.questions.length > 1 && exam.questions.some(question => question.question_type === 'theoretical')
      ? 'Sube una foto clara (PNG o JPG) o un PDF. Si hay varias preguntas, numera las respuestas en la hoja. Por ejemplo: 1), 2), 3).'
      : 'Sube una foto clara (PNG o JPG) o un PDF con las respuestas del estudiante. En celular puedes usar directamente la cámara.'}>
      <input ref={fileRef} type="file" name="file" accept="image/png,image/jpeg,application/pdf"
        onChange={event => setChosenFile(event.target.files?.[0] ?? null)} />
    </Field>
    <div className="actions">
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="sr-only"
        onChange={event => {
          const file = event.target.files?.[0] ?? null
          if (file) setChosenFile(file)
        }} />
      <button type="button" className="button button-secondary" onClick={() => cameraRef.current?.click()}>
        <Icon name="camera" />Tomar foto con cámara
      </button>
      {chosenFile && <span className="muted"><small>Archivo listo: {chosenFile.name}</small></span>}
    </div>
    <Notice>El archivo se guarda para la calificación automática desde Entregas.</Notice>
    <ErrorBox error={save.error} />
    <div className="actions"><button className="button button-primary" disabled={save.isPending || !selected || !chosenFile}>
      <Icon name="upload-simple" />{save.isPending ? 'Subiendo archivo…' : 'Guardar archivo'}
    </button></div>
  </form>
}

function BulkSubmissionForm({ exam, students, existing, onUploaded }: {
  exam: Exam; students: Student[]; existing: Submission[]; onUploaded: (count: number) => void
}) {
  const save = useSave<Submission>([keys.submissions(exam.id), keys.diagnosis(exam.id), keys.comparison])
  const [entries, setEntries] = useState<BulkEntry[]>([])
  const [uploadedKeys, setUploadedKeys] = useState<Set<string>>(new Set())
  const [uploading, setUploading] = useState(false)
  const [result, setResult] = useState('')
  const [warningOpen, setWarningOpen] = useState(false)
  const [linkingKey, setLinkingKey] = useState('')
  const [previewFile, setPreviewFile] = useState<File | null>(null)
  const existingIds = new Set(existing.filter(item => item.source === 'file').map(item => item.student_id))
  const activeStudents = students.filter(item => item.active !== false)
  const preview = entries.map(entry => matchBulkFile(entry, activeStudents))
  const fileCounts = new Map<string, number>()
  for (const row of preview) if (row.student) fileCounts.set(row.student.id, (fileCounts.get(row.student.id) ?? 0) + 1)
  const checked = preview.map(row => {
    if (uploadedKeys.has(row.key)) return { ...row, uploaded: true }
    if (!row.student) return row
    if (existingIds.has(row.student.id)) return { ...row, issue: 'Este estudiante ya tiene un archivo en esta evaluación.' }
    if ((fileCounts.get(row.student.id) ?? 0) > 1) return { ...row, issue: 'Hay varios archivos para este estudiante. Deja solo uno.' }
    return row
  })
  const ready = checked.filter((row): row is BulkMatch & { student: Student } => Boolean(row.student && !row.issue && !row.uploaded))
  const unmatched = checked.filter(row => row.issue)

  function selectFiles(event: ChangeEvent<HTMLInputElement>) {
    const next = Array.from(event.target.files ?? []).map((file, index) => ({
      key: `${file.name}-${file.size}-${file.lastModified}-${index}`, file,
    }))
    setEntries(next)
    setUploadedKeys(new Set())
    setResult('')
    setWarningOpen(false)
    if (next.some(entry => matchBulkFile(entry, students).issue)) setWarningOpen(true)
  }

  function linkFile(key: string, studentId: string) {
    setEntries(previous => previous.map(entry => entry.key === key ? { ...entry, studentId: studentId || undefined } : entry))
    setLinkingKey('')
  }

  async function uploadRecognized() {
    setUploading(true)
    let uploaded = 0
    const failures: string[] = []
    for (const row of ready) {
      const data = new FormData()
      data.set('file', row.file)
      data.set('assessment_id', exam.id)
      data.set('student_id', row.student!.id)
      try {
        await save.mutateAsync({ path: '/submissions', data })
        uploaded += 1
        setUploadedKeys(previous => new Set(previous).add(row.key))
      } catch (error) {
        failures.push(`${row.file.name}: ${error instanceof Error ? error.message : 'No se pudo subir.'}`)
      }
    }
    setUploading(false)
    if (!failures.length && uploaded > 0 && !unmatched.length) {
      onUploaded(uploaded)
      return
    }
    setResult(failures.length
      ? `Se subieron ${uploaded} archivo(s). Revisa estos errores: ${failures.join(' · ')}`
      : `Se enlazaron y subieron ${uploaded} archivo(s) correctamente.`)
  }

  return <div className="stack">
    <Field label="Fotos de las entregas" hint="Selecciona varias fotos PNG o JPG. Cada archivo puede llamarse apellido_nombre.png o apellido_nombre.jpg; también puedes enlazarlo manualmente.">
      <input type="file" accept="image/png,image/jpeg" multiple onChange={selectFiles} />
    </Field>
    {exam.questions.length > 1 && exam.questions.some(question => question.question_type === 'theoretical') &&
      <p className="muted">Numera las respuestas en cada hoja para poder asignarlas a su pregunta.</p>}
    <Notice>El programa compara apellido y nombre del archivo con la lista del curso. Los enlaces ambiguos o no reconocidos se excluyen.</Notice>
    {checked.length > 0 && <div className="table-scroll"><table><thead><tr><th>Archivo</th><th>Estudiante enlazado</th><th>Resultado</th></tr></thead>
      <tbody>{checked.map(row => <tr key={row.key}>
        <td><button type="button" className="file-preview-link" onClick={() => setPreviewFile(row.file)}>{row.file.name}</button></td>
        <td>{row.student?.display_name ?? '—'}</td>
        <td><div className="bulk-result-cell"><span>{row.uploaded ? 'Archivo subido · pendiente de calificación' : row.issue ?? 'Listo para subir'}</span><div className="actions">
          {row.issue && !row.uploaded && <button type="button" className="icon-button danger-button" aria-label={`Eliminar ${row.file.name}`}
            title="Eliminar archivo" onClick={() => setEntries(previous => previous.filter(entry => entry.key !== row.key))}>
            <Icon name="trash" /></button>}
          {!row.uploaded && row.issue && !row.issue.includes('ya tiene un archivo') && <button type="button" className="button button-plain"
            onClick={() => setLinkingKey(linkingKey === row.key ? '' : row.key)}>
            <Icon name="link-simple" />{linkingKey === row.key ? 'Cancelar' : 'Enlazar'}</button>}
        </div>
        {linkingKey === row.key && <select aria-label={`Seleccionar estudiante para ${row.file.name}`} value={row.student?.id ?? ''}
          onChange={event => linkFile(row.key, event.target.value)}>
          <option value="">Selecciona un estudiante</option>
          {students.filter(student => student.active !== false).map(student => <option key={student.id} value={student.id} disabled={existingIds.has(student.id)}>
            {student.display_name}{existingIds.has(student.id) ? ' · ya tiene entrega' : ''}
          </option>)}
        </select>}
        </div></td>
      </tr>)}</tbody></table></div>}
    {unmatched.length > 0 && <Notice tone="warning">{unmatched.length} archivo(s) no se enlazarán. Corrige sus nombres o súbelos individualmente.</Notice>}
    {result && <Notice tone={result.startsWith('Se subieron') && result.includes('errores') ? 'warning' : 'success'}>{result}</Notice>}
    <ErrorBox error={save.error} />
    <div className="actions"><button type="button" className="button button-primary" disabled={!ready.length || uploading}
      onClick={() => void uploadRecognized()}><Icon name="upload-simple" />
      {uploading ? 'Subiendo archivos…' : `Subir ${ready.length} archivo(s) reconocidos`}</button></div>
    {warningOpen && unmatched.length > 0 && <FileWarningDialog files={unmatched.map(row => row.file.name)} close={() => setWarningOpen(false)} />}
    {previewFile && <ImagePreviewDialog file={previewFile} close={() => setPreviewFile(null)} />}
  </div>
}

function ReferenceImageThumb({ url, alt }: { url: string; alt: string }) {
  const { token } = useConnection()
  const file = useQuery({ queryKey: ['ref-img', url], queryFn: ({ signal }) => originalFile(url, token, signal), gcTime: 0 })
  const [objectUrl, setObjectUrl] = useState('')
  useEffect(() => {
    if (!file.data) return
    const link = URL.createObjectURL(file.data)
    setObjectUrl(link)
    return () => URL.revokeObjectURL(link)
  }, [file.data])
  if (file.isPending) return <Loading label="Cargando imagen de referencia…" />
  if (file.error) return <ErrorBox error={file.error} />
  if (!objectUrl) return null
  return <img className="original-image" src={objectUrl} alt={alt} />
}

function ReferenceViewerDialog({ open, close, exam, initialQuestionId }: {
  open: boolean; close: () => void; exam: Exam; initialQuestionId?: string
}) {
  const { token } = useConnection()
  const refQuestions = exam.questions.filter(q => Boolean(q.reference_image_url))
  const [tab, setTab] = useState<'pdf' | string>(() => {
    if (initialQuestionId && refQuestions.some(q => q.id === initialQuestionId)) return initialQuestionId
    return refQuestions[0]?.id ?? (exam.source_pdf_url ? 'pdf' : '')
  })

  useEffect(() => {
    if (!open) return
    if (initialQuestionId && refQuestions.some(q => q.id === initialQuestionId)) {
      setTab(initialQuestionId)
    } else if (!tab || (tab !== 'pdf' && !refQuestions.some(q => q.id === tab))) {
      setTab(refQuestions[0]?.id ?? (exam.source_pdf_url ? 'pdf' : ''))
    }
  }, [open, initialQuestionId])

  const pdfQuery = useQuery({
    queryKey: ['ref-pdf', exam.source_pdf_url],
    queryFn: ({ signal }) => originalFile(exam.source_pdf_url!, token, signal),
    enabled: open && tab === 'pdf' && Boolean(exam.source_pdf_url),
    gcTime: 0,
  })
  const [pdfUrl, setPdfUrl] = useState('')
  useEffect(() => {
    if (!pdfQuery.data) { setPdfUrl(''); return }
    const link = URL.createObjectURL(pdfQuery.data)
    setPdfUrl(link)
    return () => URL.revokeObjectURL(link)
  }, [pdfQuery.data])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, close])

  if (!open) return null
  const activeQuestion = refQuestions.find(q => q.id === tab)

  return <div className="modal-backdrop" role="presentation" onClick={close}>
    <section className="surface modal-card stack" role="dialog" aria-modal="true" aria-labelledby="submissions-ref-title"
      onClick={event => event.stopPropagation()}>
      <header className="section-title">
        <div>
          <h2 id="submissions-ref-title">Referencia de la evaluación · {exam.title}</h2>
          <p>Consulta la rúbrica, respuesta esperada y recorte original del docente</p>
        </div>
        <button type="button" className="icon-button" onClick={close} aria-label="Cerrar"><Icon name="x" /></button>
      </header>

      {(refQuestions.length > 0 || exam.source_pdf_url) ? (
        <>
          <div className="actions">
            {refQuestions.map(q => (
              <button key={q.id} type="button"
                className={`button button-xs ${tab === q.id ? 'button-primary' : 'button-secondary'}`}
                onClick={() => setTab(q.id)}>
                Pregunta {q.position}
              </button>
            ))}
            {exam.source_pdf_url && (
              <button type="button"
                className={`button button-xs ${tab === 'pdf' ? 'button-primary' : 'button-secondary'}`}
                onClick={() => setTab('pdf')}>
                <Icon name="file-pdf" />PDF completo
              </button>
            )}
          </div>

          {tab === 'pdf' && exam.source_pdf_url ? (
            <>
              {pdfQuery.isPending && <Loading label="Cargando archivo completo…" />}
              <ErrorBox error={pdfQuery.error} />
              {pdfUrl && <iframe title="PDF completo de referencia" src={pdfUrl} style={{ width: '100%', height: '68dvh', border: '1px solid var(--border)', borderRadius: 6 }} />}
            </>
          ) : activeQuestion?.reference_image_url ? (
            <div className="stack">
              <div className="surface padded stack">
                <strong>Pregunta {activeQuestion.position}: {activeQuestion.statement}</strong>
                <small className="muted">Respuesta esperada: {activeQuestion.expected_answer}</small>
              </div>
              <div className="ref-photo-dialog-body">
                <ReferenceImageThumb url={activeQuestion.reference_image_url} alt={`Referencia pregunta ${activeQuestion.position}`} />
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <Notice>Esta evaluación aún no tiene imágenes o archivo de referencia cargado en Configuración.</Notice>
      )}
    </section>
  </div>
}

export function Submissions() {
  const exam = useCurrentExam()
  const students = useStudents(exam.class_id)
  const submissions = useSubmissions(exam.id)
  const items = submissions.data ?? []
  const [uploadMode, setUploadMode] = useState<'list' | 'single' | 'bulk'>('list')
  const [uploadSuccess, setUploadSuccess] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null)
  const [gradeSent, setGradeSent] = useState(false)
  const [refOpen, setRefOpen] = useState(false)
  const gradeBatch = useSave<{ queued: number }>([keys.submissions(exam.id), keys.diagnosis(exam.id), keys.comparison])
  const deleteDelivery = useSave([keys.submissions(exam.id), keys.diagnosis(exam.id), keys.comparison])
  const studentCount = students.data?.length ?? 0
  const uploadedCount = items.filter(item => item.source === 'file').length
  const hasUngradedFiles = items.some(item => item.source === 'file' && (item.processing_status === 'pending'
    || (item.processing_status === 'failed' && !item.needs_regrade)))
  const hasStaleGrades = items.some(item => item.needs_regrade)
  function sendToGrade() {
    gradeBatch.mutate({ path: `/assessments/${exam.id}/grade` }, { onSuccess: () => setGradeSent(true) })
  }
  function sendToRegrade() {
    gradeBatch.mutate({ path: `/assessments/${exam.id}/regrade` }, { onSuccess: () => setGradeSent(true) })
  }
  function exportExcel() {
    const courseStudents = [...(students.data ?? [])].sort((a, b) => a.display_name.localeCompare(b.display_name, 'es'))
    const byStudent = new Map(items.map(item => [item.student_id, item]))
    const maxScale = exam.grade_scale ?? exam.questions.reduce((sum, q) => sum + q.max_score, 0)
    const esc = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const stateLabel: Record<string, string> = {
      completed: 'Calificada', needs_review: 'Por revisar', processing: 'Procesando', pending: 'En espera', failed: 'Error',
    }
    const rowsHtml = courseStudents.map(student => {
      const sub = byStudent.get(student.id)
      const score = sub?.total_score != null ? number.format(sub.total_score) : '—'
      const status = sub ? (stateLabel[sub.processing_status] ?? sub.processing_status) : 'Sin entrega'
      return `<tr><td>${esc(student.display_name)}</td><td>${esc(status)}</td><td>${esc(score)}</td><td>${esc(number.format(sub?.max_score ?? maxScale))}</td></tr>`
    }).join('')
    const html = `<html><head><meta charset="UTF-8" /></head><body><table border="1"><thead><tr><th>Estudiante</th><th>Estado</th><th>Nota</th><th>Sobre</th></tr></thead><tbody>${rowsHtml}</tbody></table></body></html>`
    const blob = new Blob(['\uFEFF', html], { type: 'application/vnd.ms-excel;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    const slug = exam.title.toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'evaluacion'
    link.href = url
    link.download = `notas_${slug}.xls`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }
  if (uploadMode !== 'list' && students.data && submissions.data) return <div className="stack exam-tab-viewport">
    <button type="button" className="back-link button-plain" onClick={() => setUploadMode('list')}>
      <Icon name="caret-left" /> Volver a entregas
    </button>
    <section className="surface padded stack exam-tab-card exam-tab-scroll">
      <SectionTitle title={uploadMode === 'single' ? 'Subir una entrega' : 'Subir entregas del curso'}
        detail={uploadMode === 'single' ? 'Selecciona al estudiante y su archivo.' : 'Selecciona fotos con nombre apellido_nombre para enlazarlas automáticamente.'} />
      {uploadMode === 'single'
        ? <SubmissionForm exam={exam} students={students.data} existing={items} onUploaded={() => {
          setUploadMode('list')
          setUploadSuccess('Archivo subido y asociado al estudiante. Ya aparece en la lista de entregas.')
        }} />
        : <BulkSubmissionForm exam={exam} students={students.data} existing={items} onUploaded={count => {
          setUploadMode('list')
          setUploadSuccess(`Se subieron ${count} archivo(s) y ya aparecen en la lista de entregas.`)
        }} />}
    </section>
  </div>
  const hasAlerts = Boolean(submissions.error || students.error || uploadSuccess || gradeBatch.error || deleteDelivery.error
    || hasStaleGrades || gradeSent || exam.status === 'draft')
  return <div className="stack exam-tab-viewport">
    <section className="surface exam-tab-card">
      <SectionTitle title="Entregas de estudiantes"
        detail={students.data
          ? `Archivos recibidos: ${uploadedCount} de ${studentCount} estudiantes · Quienes no tengan archivo quedan pendientes.`
          : 'Sube los archivos disponibles y manda a calificar cuando quieras.'}
        action={<div className="actions actions-nowrap">
          <button type="button" className="button button-secondary" disabled={!students.data?.length} onClick={exportExcel}>
            <Icon name="file-xls" />Exportar Excel
          </button>
          <button type="button" className="button button-secondary" onClick={() => setRefOpen(true)}>
            <Icon name="image" />Ver referencia
          </button>
          {exam.status === 'published' && <>
            {hasStaleGrades && <button type="button" className="button button-secondary" disabled={gradeBatch.isPending}
              onClick={sendToRegrade}><Icon name="arrow-clockwise" />
              {gradeBatch.isPending ? 'Enviando…' : 'Recalificar pruebas'}</button>}
            {hasUngradedFiles && <button type="button" className="button button-primary" disabled={gradeBatch.isPending}
              onClick={sendToGrade}><Icon name="check-circle" />
              {gradeBatch.isPending ? 'Enviando…' : 'Mandar a calificar'}</button>}
            <button type="button" className="button button-secondary" onClick={() => { setUploadSuccess(''); setUploadMode('single') }}>
              <Icon name="user-plus" />Subir uno por uno</button>
            <button type="button" className="button button-secondary" onClick={() => { setUploadSuccess(''); setUploadMode('bulk') }}>
              <Icon name="upload-simple" />Subir todos los archivos</button>
          </>}
        </div>} />
      {hasAlerts && <div className="exam-tab-notices">
        <ErrorBox error={submissions.error ?? students.error ?? gradeBatch.error ?? deleteDelivery.error} />
        {uploadSuccess && <Notice tone="success"><Icon name="check-circle" />{uploadSuccess}</Notice>}
        {hasStaleGrades && <Notice tone="warning">Hay entregas calificadas con una configuración o versión anterior. Puedes actualizarlas en «Recalificar pruebas».</Notice>}
        {gradeSent && <Notice tone="success">Entregas enviadas a calificar. El estado y las notas se actualizarán aquí.</Notice>}
        {exam.status === 'draft' && <Notice>Publica la evaluación para habilitar las entregas.</Notice>}
      </div>}
      {submissions.isPending ? <Loading /> : !items.length ? <Empty icon="tray" title="Aún no hay entregas registradas" />
        : <div className="table-scroll exam-tab-scroll"><table><thead><tr><th>Estudiante</th><th>Fecha</th><th>Nota</th><th>Estado</th><th>Acciones</th></tr></thead>
          <tbody>{items.map(item => <tr key={item.id}>
            <td><Link className="table-name" to={examPath(exam.id, `entregas/${item.id}`)}>
              <span className="table-icon"><Icon name="user-circle" /></span><strong>{studentName(students.data ?? [], item.student_id)}</strong>
            </Link></td><td>{dateLabel(item.submitted_at)}</td>
            <td>{item.needs_regrade ? 'Pendiente de recalificación' : item.processing_status === 'completed' && item.total_score !== null
              ? `${number.format(item.total_score)} / ${number.format(item.max_score ?? exam.grade_scale ?? 0)}`
              : item.processing_status === 'processing' ? 'Calificando…'
                : item.processing_status === 'needs_review' ? 'Revisión docente pendiente'
                  : item.processing_status === 'failed' ? 'Error al calificar' : 'Sin calificar todavía'}</td>
            <td><Badge status={item.needs_regrade ? 'needs_regrade' : item.processing_status} /></td>
            <td><div className="actions actions-nowrap"><ButtonLink to={examPath(exam.id, `entregas/${item.id}`)} variant="plain">Ver entrega</ButtonLink>
              <button type="button" className="button button-danger delete-submission" title="Eliminar entrega"
                aria-label={`Eliminar entrega de ${studentName(students.data ?? [], item.student_id)}`}
                disabled={deleteDelivery.isPending || item.processing_status === 'processing'}
                onClick={() => setDeleteTarget({ id: item.id, name: studentName(students.data ?? [], item.student_id) })}>
                <Icon name="trash" /></button>
            </div></td>
          </tr>)}</tbody></table></div>}
    </section>
      {deleteTarget && <ConfirmDialog open title="Eliminar entrega"
        message={`Se eliminarán el archivo y los resultados de ${deleteTarget.name}. Esta acción no se puede deshacer.`}
        confirmLabel="Eliminar entrega" danger close={() => setDeleteTarget(null)} confirm={() => {
          const id = deleteTarget.id
          setDeleteTarget(null)
          deleteDelivery.mutate({ path: `/submissions/${id}`, method: 'DELETE' })
        }} />}
    <ReferenceViewerDialog open={refOpen} close={() => setRefOpen(false)} exam={exam} />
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

function ProcedureResults({ result, question }: { result: QuestionAnalysis; question?: Question }) {
  if (!result.criteria_results.length) return null
  const rubric = question?.rubric_version === result.rubric_version ? question.rubric : undefined

  return <ol className="step-comparison-list stack">{result.criteria_results.map((criterion, index) => {
    const reference = rubric?.answer_points != null ? rubric.steps[index] : rubric?.criteria[index]?.expected_step
    const verified = criterion.status === 'verified'
    const covered = criterion.status === 'covered_by_final_answer'
    const tone = verified ? 'answer-correct' : result.review_required || covered ? '' : 'answer-incorrect'
    const studentStep = verified ? criterion.evidence : null
    return <li className="criterion stack" key={index}>
      <div className="row-between">
        <h4>{criterion.label}</h4>
        <small>{criterionStates[criterion.status] ?? criterion.status}
          {criterion.points !== null && ` · ${number.format(criterion.points)} pts`}</small>
      </div>
      <div className="form-grid">
        <div><small className="step-comparison-label">Paso del estudiante</small>
          <pre className={`evidence-text ${tone}`}>{studentStep || (covered
            ? 'Cubierto por la respuesta final' : 'No se encontró un paso que coincida')}</pre>
        </div>
        <div><small className="step-comparison-label">Paso esperado</small>
          <pre className={`evidence-text ${reference ? 'answer-correct' : ''}`}>{reference || 'Referencia del paso no disponible'}</pre>
        </div>
      </div>
    </li>
  })}</ol>
}

function ReviewAnswer({ result, question, submissionId, examId, onViewReference }: {
  result: QuestionAnalysis; question?: Question; submissionId: string; examId: string; onViewReference?: (questionId: string) => void
}) {
  const save = useSave([keys.analysis(submissionId), keys.submissions(examId), keys.diagnosis(examId), keys.comparison])
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState(false)
  const theoretical = question?.question_type === 'theoretical'
  const correct = result.error_category === 'procedimiento_incompleto'
    || (result.error_category === null && result.score !== null && result.score >= result.max_score - 1e-6)
  const studentTone = result.review_required || result.score === null ? ''
    : correct ? 'answer-correct' : 'answer-incorrect'
  const studentAnswer = result.corrected_text ?? result.recognized_text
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
      <div className="actions">
        {question?.reference_image_url && onViewReference && (
          <button type="button" className="button button-secondary button-xs" onClick={() => onViewReference(question.id)}>
            <Icon name="image" />Ver referencia
          </button>
        )}
        {result.review_required ? <Badge status="needs_review" /> : <span className="points">{number.format(result.score ?? 0)} / {number.format(result.max_score)} pts</span>}
      </div>
    </div>
    <div className="form-grid">
      <div>
        <h4>Respuesta del estudiante</h4>
        {studentTone && <span className="sr-only">{correct ? 'Correcta' : 'Incorrecta'}</span>}
        <pre className={`evidence-text ${studentTone}`}>{studentAnswer || (result.corrected_text !== null ? 'Respuesta en blanco' : 'Sin texto reconocido')}</pre>
      </div>
      <div><h4>Respuesta esperada</h4><pre className="evidence-text answer-correct">{question?.expected_answer || 'Sin respuesta esperada registrada'}</pre></div>
      {result.corrected_text !== null && result.corrected_text !== result.recognized_text && <div>
        <h4>Lectura original del archivo</h4><pre className="evidence-text">{result.recognized_text || 'Sin texto reconocido'}</pre>
      </div>}
    </div>
    {result.review_required && result.evidence && <div>
      <h4>Motivo de revisión</h4><pre className="evidence-text">{result.evidence}</pre>
    </div>}
    <ProcedureResults result={result} question={question} />
    {!editing && <div className="actions"><button className="button button-secondary" type="button" onClick={() => { setEditing(true); setSaved(false) }}>
      <Icon name="pencil-simple" />{result.review_required ? 'Revisar respuesta' : 'Ajustar calificación'}
    </button></div>}
    {saved && <Notice tone="success">Se guardó la revisión docente.</Notice>}
    {editing && <form className="question-editor stack" onSubmit={submit}>
      <Field label="Transcripción revisada" hint={theoretical
        ? 'Confirma o corrige lo escrito en el archivo para recalcular el puntaje. Si la respuesta estaba en blanco, deja el campo vacío.'
        : 'Confirma el texto reconocido o corrígelo. Si la respuesta estaba en blanco, deja el campo vacío.'}>
        <textarea name="text" defaultValue={result.corrected_text ?? result.recognized_text} rows={3} maxLength={2000} />
      </Field>
      <Field label="Puntaje manual (opcional)" hint="Si ajustas el puntaje, explica el motivo.">
        <input name="score" type="number" min={0} max={result.max_score} step="any" />
      </Field>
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
  const retry = useSave([keys.analysis(submissionId), keys.submissions(exam.id), keys.diagnosis(exam.id), keys.comparison])
  const [refQuestionId, setRefQuestionId] = useState<string | undefined>(undefined)
  const [refOpen, setRefOpen] = useState(false)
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
        action={<div className="actions" style={{ alignItems: 'center' }}>
          <span className="points">
            {data.total_score === null ? `Pendiente / ${number.format(data.max_score)} pts` : `${number.format(data.total_score)} / ${number.format(data.max_score)} pts`}
          </span>
          <Badge status={state} />
        </div>} />
      <ErrorBox error={query.error ?? retry.error ?? list.error} />
      {waiting && <Loading label="Procesando la entrega…" />}
      {state === 'pending' && <Notice>Archivo recibido. La calificación comenzará cuando el profesor pulse «Mandar a calificar».</Notice>}
      {state === 'needs_review' && <Notice tone="warning">Las respuestas que se pudieron leer e interpretar ya tienen nota. El total se calculará al resolver las respuestas marcadas.</Notice>}
      {state === 'failed' && <Notice tone="warning">{data.submission.failure ?? 'No se pudo procesar esta entrega.'}</Notice>}
      {!waiting && state !== 'failed' && <div className="actions">
        <span className="points">Puntaje total · {data.total_score === null ? 'Pendiente' : `${number.format(data.total_score)} / ${number.format(data.max_score)}`}</span>
        <button type="button" className="button button-secondary" onClick={() => { setRefQuestionId(undefined); setRefOpen(true) }}>
          <Icon name="image" />Ver referencia
        </button>
        <ButtonLink to={examPath(exam.id, 'hallazgos')} variant="secondary" icon="magnifying-glass">Ver hallazgos</ButtonLink>
      </div>}
      {state === 'needs_review' && data.submission.file_url && data.results.some(r => r.review_required && !r.recognized_text && r.corrected_text === null) &&
        <button className="button button-secondary" disabled={retry.isPending}
          onClick={() => retry.mutate({ path: `/submissions/${submissionId}/transcribe` })}>
          {retry.isPending ? 'Leyendo archivo…' : 'Leer respuestas sin transcripción'}</button>}
      {canRetry && <div className="actions"><button className="button button-secondary" disabled={retry.isPending}
        onClick={() => retry.mutate({ path: `/submissions/${submissionId}/retry` })}><Icon name="arrow-clockwise" />Reintentar entrega</button></div>}
    </section>
    {data.submission.file_url && <Original url={data.submission.file_url} />}
    {data.results.map(result => <ReviewAnswer key={result.id} result={result}
      question={exam.questions.find(question => question.id === result.question_id)} submissionId={submissionId} examId={exam.id}
      onViewReference={qId => { setRefQuestionId(qId); setRefOpen(true) }} />)}
    <ReferenceViewerDialog open={refOpen} close={() => setRefOpen(false)} exam={exam} initialQuestionId={refQuestionId} />
  </div>
}
