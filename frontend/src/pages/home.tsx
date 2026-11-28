import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { keys, useApi, useAssessments, useCourses, useSave, useStudents, useSubmissions } from '../api'
import { Badge, ButtonLink, Empty, ErrorBox, Field, Icon, Loading, PageTitle, SectionTitle, dateLabel, examPath, studentName } from '../components'
import type { Assessment, Course, Diagnosis } from '../types'

function CourseSelect({ courses, value, onChange, all = false }: {
  courses: Course[]; value: string; onChange: (value: string) => void; all?: boolean
}) {
  return <select aria-label="Curso" value={value} onChange={event => onChange(event.target.value)}>
    {all && <option value="">Todos los cursos</option>}
    {!all && !courses.length && <option value="">Sin cursos disponibles</option>}
    {courses.map(course => <option key={course.id} value={course.id}>{course.name}</option>)}
  </select>
}

function AssessmentRows({ items, courses }: { items: Assessment[]; courses: Course[] }) {
  if (!items.length) return <Empty icon="clipboard-text" title="Aún no hay evaluaciones"
    detail="Crea una evaluación para configurar las preguntas y su rúbrica." />
  return <div className="table-scroll viewport-table-scroll"><table>
    <thead><tr><th>Evaluación</th><th>Curso</th><th>Fecha</th><th>Estado</th><th><span className="sr-only">Abrir</span></th></tr></thead>
    <tbody>{items.map(exam => <tr key={exam.id}>
      <td><Link to={examPath(exam.id)} className="table-name">
        <span className="table-icon"><Icon name={exam.baseline_assessment_id ? 'chart-line-up' : 'clipboard-text'} /></span>
        <span><strong>{exam.title}</strong><small>{exam.baseline_assessment_id ? 'Reevaluación' : exam.topic}</small></span>
      </Link></td>
      <td>{courses.find(course => course.id === exam.class_id)?.name ?? exam.class_id}</td>
      <td>{dateLabel(exam.created_at)}</td><td><Badge status={exam.status} /></td>
      <td><Link to={examPath(exam.id)} className="icon-button" aria-label={`Abrir ${exam.title}`}><Icon name="caret-right" /></Link></td>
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
  const classId = params.get('curso') ?? ''
  const visible = (query.data ?? []).filter(exam =>
    (!classId || exam.class_id === classId) &&
    (statusTab === 'all' || exam.status === statusTab) &&
    [exam.title, exam.topic].join(' ').toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase())
  )
  return <div className="stack page-stack">
    <PageTitle title="Evaluaciones" detail="Configura evaluaciones iniciales y sus reevaluaciones."
      action={<ButtonLink to={classId ? `/evaluaciones/nueva?curso=${encodeURIComponent(classId)}` : '/evaluaciones/nueva'} icon="plus">Nueva evaluación</ButtonLink>} />
    <ErrorBox error={query.error ?? courses.error} />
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
        <AssessmentRows items={visible} courses={courses.data ?? []} />}
    </section>
  </div>
}

function CourseDetailPanel({ course, assessments }: { course: Course; assessments: Assessment[] }) {
  const students = useStudents(course.id)
  const [tab, setTab] = useState<'students' | 'exams'>('students')
  const [addingStudent, setAddingStudent] = useState(false)
  const save = useSave([keys.students(course.id)])
  const courseExams = assessments.filter(exam => exam.class_id === course.id)

  function addStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const data = Object.fromEntries(['nombre1', 'nombre2', 'apellido1', 'apellido2']
      .map(name => [name, String(fields.get(name) ?? '').trim()]))
    save.mutate({ path: `/classes/${course.id}/students`, data }, {
      onSuccess: () => { form.reset(); setAddingStudent(false) },
    })
  }

  return <section className="surface">
    <SectionTitle title={course.name} detail={course.subject}
      action={<div className="actions">
        <ButtonLink to={`/evaluaciones/nueva?curso=${encodeURIComponent(course.id)}`} icon="plus" variant="primary">Nueva evaluación</ButtonLink>
        {tab === 'students' && !addingStudent && (
          <button type="button" className="button button-secondary" onClick={() => setAddingStudent(true)}>
            <Icon name="user-plus" />Añadir estudiante
          </button>
        )}
      </div>} />
    <div className="compact-toolbar">
      <div className="segmented" role="tablist" aria-label="Contenido del curso">
        <button type="button" role="tab" aria-selected={tab === 'students'} aria-pressed={tab === 'students'} onClick={() => setTab('students')}>
          <Icon name="user-circle" />Estudiantes ({students.data?.length ?? 0})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'exams'} aria-pressed={tab === 'exams'} onClick={() => setTab('exams')}>
          <Icon name="clipboard-text" />Evaluaciones ({courseExams.length})
        </button>
      </div>
      <ButtonLink to={`/evaluaciones?curso=${encodeURIComponent(course.id)}`} variant="plain">Abrir en evaluaciones</ButtonLink>
    </div>
    <ErrorBox error={students.error ?? save.error} />
    {tab === 'students' ? <>
      {addingStudent && <form className="form-grid card-footer" onSubmit={addStudent}>
        <Field label="Primer nombre"><input name="nombre1" required maxLength={60} autoFocus /></Field>
        <Field label="Segundo nombre (opcional)"><input name="nombre2" maxLength={60} /></Field>
        <Field label="Primer apellido"><input name="apellido1" required maxLength={60} /></Field>
        <Field label="Segundo apellido (opcional)"><input name="apellido2" maxLength={60} /></Field>
        <div className="actions">
          <button className="button button-primary" disabled={save.isPending}><Icon name="plus" />Agregar</button>
          <button type="button" className="button button-plain" onClick={() => { setAddingStudent(false); save.reset() }}>Cancelar</button>
        </div>
      </form>}
      {students.isPending ? <Loading /> : students.data?.length
        ? <ul className="compact-list viewport-panel-scroll">{students.data.map(student => <li key={student.id}>
          <span><Icon name="user-circle" /> {student.display_name}</span>
          {student.active === false && <Badge status="inactive" />}
        </li>)}</ul>
        : <Empty title="Sin estudiantes" />}
    </> : (
      courseExams.length
        ? <ul className="compact-list viewport-panel-scroll">{courseExams.map(exam => <li key={exam.id}>
          <Link to={examPath(exam.id)}>
            <span><strong>{exam.title}</strong><small>{exam.topic} · {dateLabel(exam.created_at)}</small></span>
            <Badge status={exam.status} />
          </Link>
        </li>)}</ul>
        : <Empty icon="clipboard-text" title="Sin evaluaciones en este curso" />
    )}
  </section>
}

function NewCourse({ onCreated, onCancel }: { onCreated: (course: Course) => void; onCancel?: () => void }) {
  const save = useSave<Course>([keys.courses])
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    save.mutate({ path: '/classes', data: {
      name: String(fields.get('name') ?? '').trim(), subject: String(fields.get('subject') ?? '').trim(),
    } }, { onSuccess: created => { form.reset(); onCreated(created) } })
  }
  return <section className="surface padded stack">
    <SectionTitle title="Crear curso" detail="Cada curso mantiene su propia lista de estudiantes y evaluaciones." />
    <form className="form-grid" onSubmit={submit}>
      <Field label="Nombre del curso"><input name="name" placeholder="Matemáticas · 10.º A" required maxLength={160} autoFocus /></Field>
      <Field label="Asignatura"><input name="subject" placeholder="Matemáticas" required maxLength={80} /></Field>
      <ErrorBox error={save.error} />
      <div className="actions">
        <button className="button button-primary" disabled={save.isPending}><Icon name="plus" />{save.isPending ? 'Guardando…' : 'Crear curso'}</button>
        {onCancel && <button type="button" className="button button-plain" onClick={onCancel}>Cancelar</button>}
      </div>
    </form>
  </section>
}

export function Courses() {
  const courses = useCourses()
  const assessments = useAssessments()
  const courseList = courses.data ?? []
  const [selectedId, setSelectedId] = useState('')
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    if (!courseList.length) {
      setSelectedId('')
      return
    }
    if (!courseList.some(item => item.id === selectedId)) {
      setSelectedId(courseList[0].id)
    }
  }, [courseList, selectedId])

  const selectedCourse = courseList.find(item => item.id === selectedId) ?? courseList[0] ?? null

  return <div className="stack page-stack">
    <PageTitle title="Cursos" detail="Organiza tus cursos, sus estudiantes y sus evaluaciones."
      action={<button type="button" className="button button-primary" onClick={() => setCreating(prev => !prev)}>
        <Icon name={creating ? 'x' : 'plus'} />{creating ? 'Cerrar formulario' : 'Nuevo curso'}
      </button>} />
    {courses.isPending && <Loading />}
    <ErrorBox error={courses.error ?? assessments.error} />
    {courses.isSuccess && !courseList.length && !creating && (
      <section className="surface">
        <Empty title="Sin cursos disponibles" icon="users-three"
          action={<button type="button" className="button button-primary" onClick={() => setCreating(true)}><Icon name="plus" />Crear primer curso</button>} />
      </section>
    )}
    {(courseList.length > 0 || creating) && (
      <div className="students-layout">
        <section className="surface">
          <SectionTitle title="Lista de cursos" detail={`${courseList.length} curso(s)`} />
          <ul className="student-list viewport-panel-scroll">
            {courseList.map(course => (
              <li key={course.id}>
                <button
                  type="button"
                  title={course.name}
                  className={`student-item ${!creating && selectedCourse?.id === course.id ? 'selected' : ''}`}
                  onClick={() => { setSelectedId(course.id); setCreating(false) }}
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

        {creating || !selectedCourse
          ? <NewCourse onCreated={created => { setSelectedId(created.id); setCreating(false) }} onCancel={courseList.length ? () => setCreating(false) : undefined} />
          : <CourseDetailPanel key={selectedCourse.id} course={selectedCourse} assessments={assessments.data ?? []} />}
      </div>
    )}
  </div>
}
