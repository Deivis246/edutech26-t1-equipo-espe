import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { keys, useApi, useAssessments, useCourses, useSave, useStudents, useSubmissions } from '../api'
import { Badge, ButtonLink, ConfirmDialog, Empty, ErrorBox, Field, Icon, Loading, Notice, PageTitle, SectionTitle, dateLabel, examPath, studentName } from '../components'
import { StudentForm } from '../student-form'
import { StudentActivityGrades } from '../student-activity-grades'
import type { Assessment, Course, Diagnosis, Student } from '../types'

function CourseSelect({ courses, value, onChange, all = false }: {
  courses: Course[]; value: string; onChange: (value: string) => void; all?: boolean
}) {
  return <select aria-label="Curso" value={value} onChange={event => onChange(event.target.value)}>
    {all && <option value="">Todos los cursos</option>}
    {!all && !courses.length && <option value="">Sin cursos disponibles</option>}
    {courses.map(course => <option key={course.id} value={course.id}>{course.name}</option>)}
  </select>
}

function AssessmentRows({ items, courses, onDelete }: { items: Assessment[]; courses: Course[]; onDelete?: (exam: Assessment) => void }) {
  if (!items.length) return <Empty icon="clipboard-text" title="Aún no hay evaluaciones"
    detail="Crea una evaluación para configurar las preguntas y su rúbrica." />
  return <div className="table-scroll viewport-table-scroll"><table>
    <thead><tr><th>Evaluación</th><th>Curso</th><th>Fecha</th><th>Estado</th><th><span className="sr-only">Acciones</span></th></tr></thead>
    <tbody>{items.map(exam => <tr key={exam.id}>
      <td><Link to={examPath(exam.id)} className="table-name">
        <span className="table-icon"><Icon name={exam.baseline_assessment_id ? 'chart-line-up' : 'clipboard-text'} /></span>
        <span><strong>{exam.title}</strong><small>{exam.baseline_assessment_id ? 'Reevaluación' : exam.topic}</small></span>
      </Link></td>
      <td>{courses.find(course => course.id === exam.class_id)?.name ?? exam.class_id}</td>
      <td>{dateLabel(exam.created_at)}</td><td><Badge status={exam.status} /></td>
      <td><div className="actions actions-nowrap">
        {onDelete && <button type="button" className="button button-danger delete-submission" title={`Eliminar ${exam.title}`}
          aria-label={`Eliminar ${exam.title}`} onClick={() => onDelete(exam)}>
          <Icon name="trash" />
        </button>}
        <Link to={examPath(exam.id)} className="icon-button" aria-label={`Abrir ${exam.title}`}><Icon name="caret-right" /></Link>
      </div></td>
    </tr>)}</tbody>
  </table></div>
}

export function Dashboard() {
  const courses = useCourses()
  const assessments = useAssessments()
  const [classId, setClassId] = useState('')
  const [tab, setTab] = useState<'recent' | 'reviews'>('recent')
  const courseList = courses.data ?? []
  const matchedIndex = courseList.findIndex(course => course.id === classId)
  const selectedIndex = matchedIndex >= 0 ? matchedIndex : 0
  const selected = courseList[selectedIndex]
  const canCycle = courseList.length > 1
  function stepCourse(delta: number) {
    if (!courseList.length) return
    const next = (selectedIndex + delta + courseList.length) % courseList.length
    setClassId(courseList[next].id)
  }
  const courseTheme = `course-theme-${selectedIndex % 5}`
  const scoped = (assessments.data ?? []).filter(exam => exam.class_id === selected?.id)
  const active = scoped.find(exam => exam.status === 'published' && !exam.baseline_assessment_id) ?? scoped[0]
  const activeId = active?.id ?? ''
  const students = useStudents(selected?.id ?? '')
  const submissions = useSubmissions(activeId)
  const diagnosis = useApi<Diagnosis>(keys.diagnosis(activeId), `/assessments/${activeId}/diagnosis`, { enabled: Boolean(activeId) })
  const reviews = submissions.data?.filter(item => item.processing_status === 'needs_review') ?? []
  const diagnosisCounts = diagnosis.data ? Object.values(diagnosis.data.skills).reduce((sum, item) => sum + item.pending, 0) : null
  const metrics = [
    { name: 'Estudiantes', amount: students.data?.length, detail: 'En el curso actual', icon: 'users-three', color: 'green' },
    { name: 'Evaluaciones', amount: assessments.data ? scoped.length : null, detail: 'En el curso actual', icon: 'clipboard-text', color: 'blue' },
    { name: 'Entregas por revisar', amount: submissions.data ? reviews.length : active ? null : undefined, detail: 'En la evaluación activa', icon: 'scan', color: 'amber' },
    { name: 'Hallazgos por validar', amount: diagnosisCounts, detail: 'En la evaluación activa', icon: 'magnifying-glass', color: 'purple' },
  ]
  return <div className="stack page-stack dashboard-page">
    <PageTitle title="Resumen del aula"
      action={<ButtonLink to="/evaluaciones/nueva" icon="plus">Nueva evaluación</ButtonLink>} />
    <ErrorBox error={courses.error ?? assessments.error ?? submissions.error ?? diagnosis.error} />
    <section className={`dashboard-hero ${courseTheme}`} aria-label="Curso seleccionado">
      <div className="hero-pattern" aria-hidden="true"><span /><span /><span /><span /></div>
      <button type="button" className="hero-nav-btn" aria-label="Curso anterior" disabled={!canCycle} onClick={() => stepCourse(-1)}>
        <Icon name="caret-left" />
      </button>
      <div className="hero-main">
        <div className="hero-copy">
          <span className="hero-label"><Icon name="users-three" /> {courseList.length ? `Curso ${selectedIndex + 1} de ${courseList.length}` : 'Cursos del aula'}</span>
          <h2>{selected?.name ?? 'Organiza tu primer curso'}</h2>
          <p>{selected ? [selected.subject, active ? `Evaluación activa: ${active.title}` : 'Sin evaluaciones aún'].filter(Boolean).join(' · ') : 'Crea un curso para empezar a registrar estudiantes y evaluaciones.'}</p>
        </div>
        <div className="hero-right">
          {selected ? <ButtonLink to={`/evaluaciones?curso=${encodeURIComponent(selected.id)}`}
            variant="light" icon="clipboard-text">Ver evaluaciones</ButtonLink> :
            <ButtonLink to="/cursos" variant="light" icon="plus">Crear curso</ButtonLink>}
        </div>
      </div>
      <button type="button" className="hero-nav-btn" aria-label="Siguiente curso" disabled={!canCycle} onClick={() => stepCourse(1)}>
        <Icon name="caret-right" />
      </button>
    </section>
    <div className="metrics-grid">
      {metrics.map(metric => <section className={`surface metric metric-${metric.color}`} key={metric.name}>
        <div className="metric-top">
          <span className={`metric-icon tone-${metric.color}`}><Icon name={metric.icon} /></span>
          <div className="metric-meta">
            <div className="metric-name">{metric.name}</div>
            <div className="metric-amount">{metric.amount ?? '—'}</div>
          </div>
        </div>
        <div className="metric-footer">
          <Icon name="clock-countdown" />
          <small>{metric.detail}</small>
        </div>
      </section>)}
    </div>
    <section className="surface dashboard-activity">
      <div className="compact-toolbar">
        <div className="segmented" role="tablist" aria-label="Actividad del curso">
          <button type="button" role="tab" aria-selected={tab === 'recent'} aria-pressed={tab === 'recent'} onClick={() => setTab('recent')}>
            <Icon name="clipboard-text" />Evaluaciones recientes ({scoped.length})
          </button>
          <button type="button" role="tab" aria-selected={tab === 'reviews'} aria-pressed={tab === 'reviews'} onClick={() => setTab('reviews')}>
            <Icon name="scan" />Cola de revisión ({reviews.length})
          </button>
        </div>
        <div className="actions">
          {tab === 'recent' ? <ButtonLink to="/evaluaciones" variant="plain">Ver todas</ButtonLink>
            : active ? <ButtonLink to={examPath(activeId, 'hallazgos')} icon="magnifying-glass" variant="secondary">Revisar hallazgos</ButtonLink> : null}
        </div>
      </div>
      {tab === 'recent'
        ? (assessments.isPending ? <Loading /> : <AssessmentRows items={scoped.slice(0, 5)} courses={courseList} />)
        : (!reviews.length
          ? <Empty icon="check-circle" title={submissions.isPending && active ? 'Consultando entregas' : 'Sin entregas por revisar'} />
          : <ul className="compact-list viewport-panel-scroll">{reviews.map(item => <li key={item.id}>
            <Link to={examPath(activeId, `entregas/${item.id}`)}><span>{studentName(students.data ?? [], item.student_id)}</span><Badge status="needs_review" /></Link>
          </li>)}</ul>)}
    </section>
  </div>
}

export function Assessments() {
  const query = useAssessments()
  const courses = useCourses()
  const [params, setParams] = useSearchParams()
  const [filter, setFilter] = useState('')
  const [statusTab, setStatusTab] = useState<'all' | 'published' | 'draft'>('all')
  const [deleteTarget, setDeleteTarget] = useState<Assessment | null>(null)
  const remove = useSave([keys.assessments, keys.comparison])
  const classId = params.get('curso') ?? ''
  const visible = (query.data ?? []).filter(exam =>
    (!classId || exam.class_id === classId) &&
    (statusTab === 'all' || exam.status === statusTab) &&
    [exam.title, exam.topic].join(' ').toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase())
  )
  return <div className="stack page-stack">
    <PageTitle title="Evaluaciones" detail="Configura evaluaciones iniciales y sus reevaluaciones."
      action={<ButtonLink to={classId ? `/evaluaciones/nueva?curso=${encodeURIComponent(classId)}` : '/evaluaciones/nueva'} icon="plus">Nueva evaluación</ButtonLink>} />
    <ErrorBox error={query.error ?? courses.error ?? remove.error} />
    <section className="surface">
      <div className="compact-toolbar">
        <div className="compact-toolbar-inputs">
          <input type="search" aria-label="Buscar evaluación" value={filter} placeholder="Buscar por título o tema…" onChange={event => setFilter(event.target.value)} />
          <CourseSelect courses={courses.data ?? []} value={classId} all onChange={value => setParams(value ? { curso: value } : {})} />
        </div>
        <div className="segmented" role="tablist" aria-label="Estado de evaluaciones">
          <button type="button" role="tab" aria-selected={statusTab === 'all'} aria-pressed={statusTab === 'all'} onClick={() => setStatusTab('all')}>Todas</button>
          <button type="button" role="tab" aria-selected={statusTab === 'published'} aria-pressed={statusTab === 'published'} onClick={() => setStatusTab('published')}>Publicadas</button>
          <button type="button" role="tab" aria-selected={statusTab === 'draft'} aria-pressed={statusTab === 'draft'} onClick={() => setStatusTab('draft')}>Borradores</button>
        </div>
      </div>
      {query.isPending ? <Loading /> : visible.length === 0 && query.data?.length ?
        <Empty icon="magnifying-glass" title="Sin coincidencias" detail="Cambia el filtro o el término de búsqueda." /> :
        <AssessmentRows items={visible} courses={courses.data ?? []} onDelete={setDeleteTarget} />}
    </section>
    {deleteTarget && <ConfirmDialog open danger title="Eliminar evaluación"
      message={`Se eliminarán «${deleteTarget.title}», sus preguntas, entregas y resultados. Esta acción no se puede deshacer.`}
      confirmLabel="Eliminar evaluación" close={() => setDeleteTarget(null)} confirm={() => {
        const id = deleteTarget.id
        setDeleteTarget(null)
        remove.mutate({ path: `/assessments/${id}`, method: 'DELETE' })
      }} />}
  </div>
}

function maskStudentName(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map(part => (part.length <= 2 ? `${part[0]}*` : `${part[0]}${'*'.repeat(Math.min(part.length - 1, 5))}`))
    .join(' ')
}

function CourseDetailPanel({ course, pending, onEdit, onDelete }: {
  course: Course; pending: boolean; onEdit: () => void; onDelete: () => void
}) {
  const students = useStudents(course.id)
  const [editor, setEditor] = useState<'create' | Student | null>(null)
  const [gradeStudent, setGradeStudent] = useState<Student | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null)
  const [feedback, setFeedback] = useState('')
  const [showNames, setShowNames] = useState(false)
  const save = useSave([keys.students(course.id), keys.courseGroups(course.id), ['student-overview']])
  const editing = editor && editor !== 'create' ? editor : undefined
  const busy = pending || save.isPending

  function openEditor(next: typeof editor) {
    save.reset()
    setFeedback('')
    setEditor(next)
  }

  function confirmDelete() {
    if (!deleteTarget) return
    const student = deleteTarget
    setDeleteTarget(null)
    setFeedback('')
    save.mutate({ path: `/students/${student.id}`, method: 'DELETE' }, {
      onSuccess: () => setFeedback(`Se eliminó a ${student.display_name} del curso.`),
    })
  }

  function toggleStatus(student: Student) {
    setFeedback('')
    save.mutate({
      path: `/students/${student.id}/status`, method: 'PATCH', data: { active: !student.active },
    }, {
      onSuccess: () => setFeedback(`${student.display_name} quedó ${student.active ? 'inactivo' : 'activo'} en el curso.`),
    })
  }

  if (gradeStudent) return <StudentActivityGrades student={gradeStudent} onBack={() => setGradeStudent(null)} />

  return <section className="surface">
    <SectionTitle title={course.name} detail={course.subject}
      action={<div className="actions">
        <button type="button" className="button button-secondary" disabled={busy || !!editor} onClick={onEdit}>
          <Icon name="pencil-simple" />Editar curso
        </button>
        <button type="button" className="button button-danger" disabled={busy || !!editor} onClick={onDelete}>
          <Icon name="trash" />Eliminar curso
        </button>
      </div>} />
    <div className="compact-toolbar">
      <h3>Estudiantes{students.data ? ` (${students.data.length})` : ''}</h3>
      <div className="actions">
        <button type="button" className="button button-secondary" onClick={() => setShowNames(prev => !prev)}>
          <Icon name={showNames ? 'eye-slash' : 'eye'} />{showNames ? 'Censurar nombres' : 'Mostrar nombres'}
        </button>
        {!editor && <button type="button" className="button button-secondary" disabled={busy} onClick={() => openEditor('create')}>
          <Icon name="user-plus" />Añadir estudiante
        </button>}
      </div>
    </div>
    <ErrorBox error={students.error ?? (editor ? null : save.error)} />
    {feedback && <Notice tone="success">{feedback}</Notice>}
    {editor && <div className="card-footer">
      <StudentForm key={editing?.id ?? 'create'} initial={editing}
        title={editing ? `Editar datos de ${editing.display_name}` : 'Añadir estudiante'}
        submitLabel={editing ? 'Guardar cambios' : 'Añadir estudiante'}
        pending={save.isPending} error={save.error} onCancel={() => openEditor(null)}
        onSubmit={data => {
          save.mutate({
            path: editing ? `/students/${editing.id}` : `/classes/${course.id}/students`,
            method: editing ? 'PUT' : 'POST',
            data,
          }, {
            onSuccess: () => {
              setEditor(null)
              setFeedback(editing ? 'Se actualizaron los datos del estudiante.' : 'Se añadió el estudiante al curso.')
            },
          })
        }} />
    </div>}
    {students.isPending ? <Loading /> : students.data?.length
      ? <ul className="compact-list course-student-list viewport-panel-scroll">{students.data.map(student => {
        const statusAction = student.active ? 'Desactivar' : 'Reactivar'
        const visibleName = showNames ? student.display_name : maskStudentName(student.display_name)
        return <li key={student.id}>
          <span className="course-student-name">
            <Icon name="user-circle" />{visibleName}
            <Badge status={student.active ? 'active' : 'inactive'} />
          </span>
          <div className="actions">
            <button type="button" className="button button-secondary" disabled={busy || !!editor}
              aria-label={`Notas de ${student.display_name}`} onClick={() => setGradeStudent(student)}>
              <Icon name="notebook" />Notas
            </button>
            <button type="button" className="button button-secondary" disabled={busy || !!editor}
              aria-label={`Editar a ${student.display_name}`} onClick={() => openEditor(student)}>
              <Icon name="pencil-simple" />Editar
            </button>
            <button type="button" className="button button-secondary" disabled={busy || !!editor}
              aria-label={`${statusAction} a ${student.display_name}`} onClick={() => toggleStatus(student)}>
              <Icon name={student.active ? 'prohibit' : 'check-circle'} />{statusAction}
            </button>
            <button type="button" className="button button-danger" disabled={busy || !!editor}
              aria-label={`Eliminar a ${student.display_name}`} onClick={() => setDeleteTarget(student)}>
              <Icon name="trash" />Eliminar
            </button>
          </div>
        </li>
      })}</ul>
      : <Empty title="Sin estudiantes" />}
    {deleteTarget && <ConfirmDialog open danger title="Eliminar estudiante"
      message={`¿Quieres eliminar a ${deleteTarget.display_name}? Si tiene historial, puedes desactivarlo para conservar sus entregas y calificaciones.`}
      confirmLabel="Eliminar estudiante" close={() => setDeleteTarget(null)} confirm={confirmDelete} />}
  </section>
}

type CourseFields = Pick<Course, 'name' | 'subject'>

function CourseForm({ course, pending, error, onSave, onCancel }: {
  course?: Course; pending: boolean; error: unknown; onSave: (data: CourseFields) => void; onCancel: () => void
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    onSave({
      name: String(fields.get('name') ?? '').trim(),
      subject: String(fields.get('subject') ?? '').trim(),
    })
  }
  return <section className="surface padded stack">
    <SectionTitle title={course ? 'Editar curso' : 'Crear curso'} />
    <form className="form-grid" onSubmit={submit}>
      <Field label="Nombre del curso">
        <input name="name" defaultValue={course?.name} placeholder="Matemáticas · 10.º A" required maxLength={160} autoFocus />
      </Field>
      <Field label="Asignatura">
        <input name="subject" defaultValue={course?.subject} placeholder="Matemáticas" required maxLength={80} />
      </Field>
      <div className="actions">
        <button className="button button-primary" disabled={pending}>
          <Icon name={course ? 'check' : 'plus'} />{pending ? 'Guardando…' : course ? 'Guardar cambios' : 'Crear curso'}
        </button>
        <button type="button" className="button button-plain" disabled={pending} onClick={onCancel}>Cancelar</button>
      </div>
    </form>
    <ErrorBox error={error} />
  </section>
}

export function Courses() {
  const courses = useCourses()
  const save = useSave<Course | undefined>([keys.courses])
  const courseList = courses.data ?? []
  const [selectedId, setSelectedId] = useState('')
  const [editor, setEditor] = useState<'create' | Course | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Course | null>(null)
  const [feedback, setFeedback] = useState('')
  const selectedCourse = courseList.find(item => item.id === selectedId) ?? courseList[0]
  const editing = editor && editor !== 'create' ? editor : undefined

  function openEditor(next: typeof editor) {
    save.reset()
    setFeedback('')
    setEditor(next)
  }

  function submitCourse(data: CourseFields) {
    save.mutate({
      path: editing ? `/classes/${editing.id}` : '/classes',
      method: editing ? 'PUT' : 'POST',
      data,
    }, {
      onSuccess: course => {
        if (!course) return
        setSelectedId(course.id)
        setEditor(null)
        setFeedback(editing ? 'Se actualizaron los datos del curso.' : 'Se creó el curso.')
      },
    })
  }

  function confirmDelete() {
    if (!deleteTarget) return
    const course = deleteTarget
    setDeleteTarget(null)
    save.mutate({ path: `/classes/${course.id}`, method: 'DELETE' }, {
      onSuccess: () => {
        setSelectedId('')
        setFeedback(`Se eliminó el curso «${course.name}».`)
      },
    })
  }

  return <div className="stack page-stack">
    <PageTitle title="Cursos" detail="Organiza tus cursos, sus estudiantes y sus evaluaciones."
      action={<button type="button" className="button button-primary" disabled={save.isPending}
        onClick={() => openEditor(editor === 'create' ? null : 'create')}>
        <Icon name={editor === 'create' ? 'x' : 'plus'} />{editor === 'create' ? 'Cerrar formulario' : 'Nuevo curso'}
      </button>} />
    {courses.isPending && <Loading />}
    <ErrorBox error={courses.error ?? (editor ? null : save.error)} />
    {feedback && <Notice tone="success">{feedback}</Notice>}
    {courses.isSuccess && !courseList.length && !editor && (
      <section className="surface">
        <Empty title="Sin cursos disponibles" icon="users-three"
          action={<button type="button" className="button button-primary" disabled={save.isPending}
            onClick={() => openEditor('create')}><Icon name="plus" />Crear primer curso</button>} />
      </section>
    )}
    {(courseList.length > 0 || editor) && (
      <div className="students-layout">
        <section className="surface">
          <SectionTitle title="Lista de cursos" detail={`${courseList.length} curso(s)`} />
          <ul className="student-list viewport-panel-scroll">
            {courseList.map(course => (
              <li key={course.id}>
                <button
                  type="button"
                  title={course.name}
                  className={`student-item ${editor !== 'create' && selectedCourse?.id === course.id ? 'selected' : ''}`}
                  disabled={save.isPending}
                  onClick={() => { setSelectedId(course.id); openEditor(null) }}
                >
                  <span className="student-item-main">
                    <span className="table-icon"><Icon name="users-three" /></span>
                    <span>
                      <strong>{course.name}</strong>
                      <small>{course.subject}</small>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        {editor ? <CourseForm key={editing?.id ?? 'create'} course={editing} pending={save.isPending} error={save.error}
          onSave={submitCourse} onCancel={() => openEditor(null)} />
          : selectedCourse && <CourseDetailPanel key={selectedCourse.id} course={selectedCourse} pending={save.isPending}
            onEdit={() => openEditor(selectedCourse)} onDelete={() => {
              save.reset()
              setFeedback('')
              setDeleteTarget(selectedCourse)
            }} />}
      </div>
    )}
    {deleteTarget && <ConfirmDialog open danger title="Eliminar curso"
      message={`Se eliminará el curso «${deleteTarget.name}» de forma permanente. Solo se pueden eliminar cursos sin estudiantes ni evaluaciones.`}
      confirmLabel="Eliminar curso" close={() => setDeleteTarget(null)} confirm={confirmDelete} />}
  </div>
}
