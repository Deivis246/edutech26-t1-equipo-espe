import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { keys, useApi, useAssessments, useCourses, useSave, useStudents, useSubmissions } from '../api'
import { Badge, ButtonLink, Empty, ErrorBox, Field, Icon, Loading, PageTitle, SectionTitle, dateLabel, examPath, studentName } from '../components'
import type { Assessment, Course, Diagnosis } from '../types'

function CourseSelect({ courses, value, onChange, all = false }: {
  courses: Course[]; value: string; onChange: (value: string) => void; all?: boolean
}) {
  return <Field label="Curso"><select value={value} onChange={event => onChange(event.target.value)}>
    {all && <option value="">Todos los cursos</option>}
    {!all && !courses.length && <option value="">Sin cursos disponibles</option>}
    {courses.map(course => <option key={course.id} value={course.id}>{course.name}</option>)}
  </select></Field>
}

function AssessmentRows({ items, courses }: { items: Assessment[]; courses: Course[] }) {
  if (!items.length) return <Empty icon="clipboard-text" title="Aún no hay evaluaciones"
    detail="Crea una evaluación para configurar las preguntas y su rúbrica." />
  return <div className="table-scroll"><table>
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
  const courseList = courses.data ?? []
  const selected = courseList.find(course => course.id === classId) ?? courseList[0]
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
  return <div className="stack page-stack">
    <PageTitle title="Resumen del aula" detail="Evaluaciones, evidencias y seguimiento del aprendizaje."
      action={<ButtonLink to="/cursos" icon="plus">Nueva evaluación</ButtonLink>} />
    <ErrorBox error={courses.error ?? assessments.error ?? submissions.error ?? diagnosis.error} />
    <section className="dashboard-hero" aria-label="Evaluación activa">
      <div className="hero-pattern" aria-hidden="true"><span /><span /><span /><span /></div>
      <div className="hero-copy">
        <span className="hero-label"><Icon name="target" /> Evaluación activa</span>
        <h2>{active?.title ?? 'Organiza tu próxima evaluación'}</h2>
        <p>{active ? [active.topic, active.level].join(' · ') : 'Configura preguntas y rúbricas para empezar a recoger evidencias.'}</p>
        {active ? <ButtonLink to={examPath(active.id, active.status === 'published' ? 'entregas' : 'configuracion')}
          variant="light" icon="clipboard-text">Abrir evaluación</ButtonLink> :
          <ButtonLink to="/evaluaciones" variant="light" icon="clipboard-text">Ver evaluaciones</ButtonLink>}
      </div>
      <div className="hero-course">
        <CourseSelect courses={courseList} value={selected?.id ?? ''} onChange={setClassId} />
      </div>
    </section>
    <div className="metrics-grid">
      {metrics.map(metric => <section className="surface metric" key={metric.name}>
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
    <div className="dashboard-columns">
      <section className="surface">
        <SectionTitle title="Evaluaciones recientes" action={<ButtonLink to="/evaluaciones" variant="plain">Ver todas</ButtonLink>} />
        {assessments.isPending ? <Loading /> : <AssessmentRows items={scoped.slice(0, 5)} courses={courseList} />}
      </section>
      <section className="surface">
        <SectionTitle title="Cola de revisión" detail="Entregas que requieren una lectura docente." />
        {!reviews.length ? <Empty icon="check-circle" title={submissions.isPending && active ? 'Consultando entregas' : 'Sin entregas por revisar'} />
          : <ul className="compact-list">{reviews.map(item => <li key={item.id}>
            <Link to={examPath(activeId, `entregas/${item.id}`)}><span>{studentName(students.data ?? [], item.student_id)}</span><Badge status="needs_review" /></Link>
          </li>)}</ul>}
        {active && <div className="card-footer"><ButtonLink to={examPath(activeId, 'hallazgos')} icon="magnifying-glass" variant="secondary">
          Revisar hallazgos
        </ButtonLink></div>}
      </section>
    </div>
  </div>
}

export function Assessments() {
  const query = useAssessments()
  const courses = useCourses()
  const [params, setParams] = useSearchParams()
  const [filter, setFilter] = useState('')
  const classId = params.get('curso') ?? ''
  const visible = (query.data ?? []).filter(exam => (!classId || exam.class_id === classId) &&
    [exam.title, exam.topic].join(' ').toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()))
  return <div className="stack page-stack">
    <PageTitle title="Evaluaciones" detail="Configura evaluaciones iniciales y sus reevaluaciones."
      action={<ButtonLink to={classId ? `/evaluaciones/nueva?curso=${encodeURIComponent(classId)}` : '/evaluaciones/nueva'} icon="plus">Nueva evaluación</ButtonLink>} />
    <ErrorBox error={query.error ?? courses.error} />
    <section className="surface">
      <div className="filter-bar">
        <Field label="Buscar"><input type="search" value={filter} placeholder="Título o tema" onChange={event => setFilter(event.target.value)} /></Field>
        <CourseSelect courses={courses.data ?? []} value={classId} all onChange={value => setParams(value ? { curso: value } : {})} />
      </div>
      {query.isPending ? <Loading /> : visible.length === 0 && query.data?.length ?
        <Empty icon="magnifying-glass" title="Sin coincidencias" detail="Cambia el filtro o el término de búsqueda." /> :
        <AssessmentRows items={visible} courses={courses.data ?? []} />}
    </section>
  </div>
}

function CourseCard({ course }: { course: Course }) {
  const students = useStudents(course.id)
  const [addingStudent, setAddingStudent] = useState(false)
  const save = useSave([keys.students(course.id)])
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
      action={<div className="actions"><ButtonLink to={`/evaluaciones/nueva?curso=${encodeURIComponent(course.id)}`} icon="plus" variant="primary">Nueva evaluación</ButtonLink>
        <ButtonLink to={`/evaluaciones?curso=${encodeURIComponent(course.id)}`} variant="secondary">Ver evaluaciones</ButtonLink></div>} />
    {students.isPending && <Loading />}
    <ErrorBox error={students.error ?? save.error} />
    {students.data?.length ? <ul className="compact-list">{students.data.map(student => <li key={student.id}>
      <span><Icon name="user-circle" /> {student.display_name}</span>
      {student.active === false && <Badge status="inactive" />}
    </li>)}</ul> : students.isSuccess && <Empty title="Sin estudiantes" />}
    <div className="card-footer stack">
      {addingStudent && <form className="form-grid" onSubmit={addStudent}>
        <Field label="Primer nombre"><input name="nombre1" required maxLength={60} autoFocus /></Field>
        <Field label="Segundo nombre (opcional)"><input name="nombre2" maxLength={60} /></Field>
        <Field label="Primer apellido"><input name="apellido1" required maxLength={60} /></Field>
        <Field label="Segundo apellido (opcional)"><input name="apellido2" maxLength={60} /></Field>
        <button className="button button-primary" disabled={save.isPending}><Icon name="plus" />Agregar</button>
        <button type="button" className="button button-plain" onClick={() => { setAddingStudent(false); save.reset() }}>Cancelar</button>
      </form>}
      {!addingStudent && <button className="button button-secondary" onClick={() => setAddingStudent(true)}><Icon name="user-plus" />Añadir estudiante</button>}
    </div>
  </section>
}

function NewCourse() {
  const save = useSave([keys.courses])
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    save.mutate({ path: '/classes', data: {
      name: String(fields.get('name') ?? '').trim(), subject: String(fields.get('subject') ?? '').trim(),
    } }, { onSuccess: () => form.reset() })
  }
  return <section className="surface padded stack">
    <SectionTitle title="Crear curso" detail="Cada curso mantiene su propia lista de estudiantes y evaluaciones." />
    <form className="form-grid" onSubmit={submit}>
      <Field label="Nombre del curso"><input name="name" placeholder="Matemáticas · 10.º A" required maxLength={160} /></Field>
      <Field label="Asignatura"><input name="subject" placeholder="Matemáticas" required maxLength={80} /></Field>
      <ErrorBox error={save.error} />
      <button className="button button-primary" disabled={save.isPending}><Icon name="plus" />{save.isPending ? 'Guardando…' : 'Crear curso'}</button>
    </form>
  </section>
}

export function Courses() {
  const courses = useCourses()
  return <div className="stack page-stack">
    <PageTitle title="Cursos" detail="Organiza tus cursos, sus estudiantes y sus evaluaciones." />
    {courses.isPending && <Loading />}
    <ErrorBox error={courses.error} />
    <NewCourse />
    {courses.data?.map(course => <CourseCard key={course.id} course={course} />)}
    {courses.isSuccess && !courses.data.length && <section className="surface"><Empty title="Sin cursos disponibles" icon="users-three" /></section>}
  </div>
}
