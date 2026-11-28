import { useState } from 'react'
import { Link } from 'react-router'
import { keys, useApi, useCourseGroups, useCourses, useStudentOverview, useStudents } from '../api'
import { Badge, ButtonLink, Empty, ErrorBox, Icon, Loading, Notice, PageTitle, SectionTitle, dateLabel, examPath, number } from '../components'
import type { Assessment, Course, Student } from '../types'
import { StudentAcademicHistory } from './student-academic-history'

type StudentsTab = 'roster' | 'groups'
type DetailTab = 'history' | 'skills' | 'submissions' | 'findings' | 'groups'

function StudentDetailPanel({ student, onBack }: { student: Student; onBack: () => void }) {
  const overview = useStudentOverview(student.id)
  const [detailTab, setDetailTab] = useState<DetailTab>('history')

  return (
    <section className="surface padded stack student-detail-card">
      <div className="row-between">
        <div className="actions">
          <h2>{student.display_name}</h2>
          <Badge status={student.active ? 'active' : 'inactive'} />
        </div>
        <button type="button" className="button button-plain" onClick={onBack}>
          <Icon name="caret-left" />Vista del curso
        </button>
      </div>

      {!student.active && (
        <Notice tone="warning">
          Estudiante inactivo: se conserva todo su historial académico, pero no aparecerá en nuevas entregas.
        </Notice>
      )}

      {overview.isPending && <Loading label="Cargando progreso del estudiante…" />}
      <ErrorBox error={overview.error} />

      {overview.data && (
        <div className="stack student-detail-body">
          <div className="segmented student-detail-tabs" role="tablist" aria-label="Detalle del estudiante">
            <button type="button" role="tab" aria-selected={detailTab === 'history'} aria-pressed={detailTab === 'history'}
              onClick={() => setDetailTab('history')}>
              Historial académico
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={detailTab === 'skills'}
              aria-pressed={detailTab === 'skills'}
              onClick={() => setDetailTab('skills')}
            >
              Habilidades ({overview.data.skills.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={detailTab === 'submissions'}
              aria-pressed={detailTab === 'submissions'}
              onClick={() => setDetailTab('submissions')}
            >
              Entregas ({overview.data.submissions.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={detailTab === 'findings'}
              aria-pressed={detailTab === 'findings'}
              onClick={() => setDetailTab('findings')}
            >
              Hallazgos ({overview.data.findings.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={detailTab === 'groups'}
              aria-pressed={detailTab === 'groups'}
              onClick={() => setDetailTab('groups')}
            >
              Grupos y refuerzos ({overview.data.groups.length + overview.data.interventions.length})
            </button>
          </div>

          <div className="student-detail-scroll stack">
            {detailTab === 'history' && <StudentAcademicHistory studentId={student.id} submissions={overview.data.submissions} />}
            {detailTab === 'skills' && (
              !overview.data.skills.length ? (
                <p className="muted">Aún no hay respuestas calificadas para calcular dominio por habilidad.</p>
              ) : (
                <div className="progress-rows">
                  {overview.data.skills.map(skill => (
                    <div className="progress-row" key={skill.skill_id}>
                      <div className="row-between">
                        <strong>{skill.skill_name}</strong>
                        <div className="actions">
                          <span className="points">{number.format(skill.average_pct)} %</span>
                          {skill.delta_pp !== null && (
                            <span className={`delta ${skill.delta_pp < 0 ? 'negative' : ''}`}>
                              {skill.delta_pp >= 0 ? `+${number.format(skill.delta_pp)}` : number.format(skill.delta_pp)} pp
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="bar-line">
                        <span>{skill.attempts} resp.</span>
                        <div className="bar-track">
                          <span style={{ width: `${Math.max(0, Math.min(100, skill.average_pct))}%` }} />
                        </div>
                        <strong>{number.format(skill.average_pct)} %</strong>
                      </div>
                      {skill.baseline_pct !== null && skill.followup_pct !== null && (
                        <small className="muted">
                          Inicial: {number.format(skill.baseline_pct)} % → Reevaluación: {number.format(skill.followup_pct)} %
                        </small>
                      )}
                    </div>
                  ))}
                </div>
              )
            )}

            {detailTab === 'submissions' && (
              !overview.data.submissions.length ? (
                <p className="muted">Sin entregas registradas hasta ahora.</p>
              ) : (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Evaluación</th>
                        <th>Fecha</th>
                        <th>Puntaje</th>
                        <th>Estado</th>
                        <th><span className="sr-only">Abrir</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.data.submissions.map(sub => (
                        <tr key={sub.submission_id}>
                          <td>
                            <Link className="table-name" to={examPath(sub.assessment_id, `entregas/${sub.submission_id}`)}>
                              <strong>{sub.assessment_title}</strong>
                            </Link>
                          </td>
                          <td>{dateLabel(sub.submitted_at)}</td>
                          <td>
                            {sub.total_score !== null
                              ? `${number.format(sub.total_score)} / ${number.format(sub.max_score)} (${number.format(sub.pct ?? 0)} %)`
                              : 'Pendiente'}
                          </td>
                          <td><Badge status={sub.processing_status} /></td>
                          <td>
                            <ButtonLink to={examPath(sub.assessment_id, `entregas/${sub.submission_id}`)} variant="plain">
                              Revisar
                            </ButtonLink>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            )}

            {detailTab === 'findings' && (
              !overview.data.findings.length ? (
                <p className="muted">Sin hallazgos registrados para este estudiante.</p>
              ) : (
                <div className="findings-grid">
                  {overview.data.findings.map(finding => (
                    <article className="question-card stack" key={finding.id}>
                      <div className="row-between">
                        <div>
                          <small className="muted">{finding.assessment_title}</small>
                          <h4>{finding.concept_name}</h4>
                        </div>
                        <Badge status={finding.status} />
                      </div>
                      <div className="finding-body">
                        <p>{finding.observed_issue}</p>
                        <blockquote className="evidence-text">{finding.step}</blockquote>
                      </div>
                    </article>
                  ))}
                </div>
              )
            )}

            {detailTab === 'groups' && (
              (!overview.data.groups.length && !overview.data.interventions.length) ? (
                <p className="muted">Todavía no pertenece a grupos por deficiencia ni tiene refuerzos aplicados.</p>
              ) : (
                <div className="stack">
                  {overview.data.groups.length > 0 && (
                    <ul className="compact-list in-card">
                      {overview.data.groups.map(group => (
                        <li key={group.group_id}>
                          <span>
                            <strong>{group.label}</strong>
                            <small>{group.assessment_title}</small>
                          </span>
                          <div className="actions">
                            <Badge status={group.status} />
                            <ButtonLink to={examPath(group.assessment_id, 'hallazgos')} variant="plain">
                              Ver recomendación del grupo
                            </ButtonLink>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {overview.data.interventions.length > 0 && (
                    <ul className="compact-list in-card">
                      {overview.data.interventions.map(item => (
                        <li key={item.id}>
                          <span>
                            <strong>{item.title}</strong>
                            <small>{dateLabel(item.date_applied)} · {item.notes}</small>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )
            )}
          </div>
        </div>
      )}
    </section>
  )
}

function CourseStudents({ course }: { course: Course }) {
  const [tab, setTab] = useState<StudentsTab>('roster')
  const [search, setSearch] = useState('')
  const [showInactive, setShowInactive] = useState(true)
  const [selectedId, setSelectedId] = useState('')
  const students = useStudents(course.id)
  const groups = useCourseGroups(course.id)
  const assessments = useApi<Assessment[]>([...keys.assessments, course.id], `/assessments?class_id=${encodeURIComponent(course.id)}`)

  const needle = search.trim().toLocaleLowerCase()
  const filteredStudents = (students.data ?? []).filter(student =>
    (showInactive || student.active) &&
    (student.display_name.toLocaleLowerCase().includes(needle) || student.id.toLocaleLowerCase().includes(needle)),
  )
  const selectedStudent = filteredStudents.find(student => student.id === selectedId)
  const summary = [
    { label: 'Estudiantes activos', value: students.data?.filter(student => student.active).length },
    { label: 'Estudiantes inactivos', value: students.data?.filter(student => !student.active).length },
    { label: 'Evaluaciones publicadas', value: assessments.data?.filter(exam => exam.status === 'published').length },
    { label: 'Grupos de refuerzo', value: groups.data?.length },
  ]

  function openGroupMember(studentId: string) {
    setSearch('')
    setShowInactive(true)
    setSelectedId(studentId)
    setTab('roster')
  }

  return <>
    <section className="surface compact-toolbar">
      <div className="segmented" role="tablist" aria-label="Vistas del curso">
        <button type="button" role="tab" aria-selected={tab === 'roster'} aria-pressed={tab === 'roster'} onClick={() => setTab('roster')}>
          <Icon name="user-circle" />Estudiantes y avance
        </button>
        <button type="button" role="tab" aria-selected={tab === 'groups'} aria-pressed={tab === 'groups'} onClick={() => setTab('groups')}>
          <Icon name="users-three" />Grupos{groups.data ? ` (${groups.data.length})` : ''}
        </button>
      </div>
      {tab === 'roster' && !selectedStudent && <div className="compact-toolbar-inputs">
        <input type="search" aria-label="Buscar estudiante" value={search} placeholder="Buscar estudiante…"
          onChange={event => setSearch(event.target.value)} />
        <label className="check">
          <input type="checkbox" checked={showInactive} onChange={event => setShowInactive(event.target.checked)} />
          Mostrar inactivos
        </label>
      </div>}
    </section>
    <ErrorBox error={students.error ?? groups.error ?? assessments.error} />

    {tab === 'roster' ? <div className={`students-layout${selectedStudent ? ' students-layout-detail' : ''}`}>
      {!selectedStudent && <section className="surface students-roster-card">
        <SectionTitle title="Nómina del curso"
          detail={students.data ? `${filteredStudents.length} de ${students.data.length} estudiantes` : undefined} />
        {students.isPending ? <Loading label="Cargando estudiantes…" /> : students.data && (
          filteredStudents.length ? <ul className="student-list">
            {filteredStudents.map(student => <li key={student.id}>
              <button type="button" title={student.display_name} className={`student-item${!student.active ? ' inactive' : ''}`}
                onClick={() => setSelectedId(student.id)}>
                <span className="student-item-main">
                  <span className="table-icon"><Icon name="user-circle" /></span>
                  <span><strong>{student.display_name}</strong></span>
                </span>
                <Badge status={student.active ? 'active' : 'inactive'} />
              </button>
            </li>)}
          </ul> : <Empty icon="user-circle" title={students.data.length ? 'Sin coincidencias' : 'Sin estudiantes en este curso'} />
        )}
      </section>}

      {selectedStudent ? <StudentDetailPanel key={selectedStudent.id} student={selectedStudent} onBack={() => setSelectedId('')} /> :
        <section className="surface padded stack course-overview">
          <SectionTitle title="Vista general del curso" detail={course.name} />
          <dl className="student-kpis">
            {summary.map(({ label, value }) => <div className="question-card" key={label}>
              <dt className="muted">{label}</dt><dd className="metric-amount">{value === undefined ? '—' : number.format(value)}</dd>
            </div>)}
          </dl>
          {filteredStudents.length > 0 && <p className="muted">Selecciona un estudiante de la nómina para consultar su avance.</p>}
        </section>}
    </div> : groups.isPending ? <Loading label="Cargando grupos de refuerzo…" /> : groups.data && (
      groups.data.length ? <div className="cards-grid students-groups-grid">
        {groups.data.map(group => <article className="surface padded stack" key={group.id}>
          <div className="row-between">
            <div>
              <small className="muted">{group.assessment_title}</small>
              <h3>{group.label}</h3>
              <small className="muted">Habilidad: {group.skill_name}</small>
            </div>
            <Badge status={group.status} />
          </div>
          <p className="muted">
            {group.evidence_count} evidencia(s) · {group.members.length} estudiante(s) · {group.interventions_count} intervención(es)
          </p>
          <div className="actions">
            {group.members.map(member => <button key={member.id} type="button" className="student-pill" onClick={() => openGroupMember(member.id)}>
              <Icon name="user-circle" />{member.display_name}{!member.active && ' (inactivo)'}
            </button>)}
          </div>
          <div className="actions">
            <ButtonLink to={examPath(group.assessment_id, 'hallazgos')} variant="secondary" icon="magnifying-glass">
              Ver hallazgos
            </ButtonLink>
            <ButtonLink to={examPath(group.assessment_id, 'hallazgos')} variant="plain" icon="lightbulb">
              Ver recomendación del grupo
            </ButtonLink>
          </div>
        </article>)}
      </div> : <section className="surface">
        <Empty icon="users-three" title="Aún no hay grupos de refuerzo en este curso" />
      </section>
    )}
  </>
}

export function Students() {
  const courses = useCourses()
  const [classId, setClassId] = useState('')
  const selectedCourse = courses.data?.find(course => course.id === classId)
  const placeholder = courses.isPending ? 'Cargando cursos…' : courses.isError ? 'No se pudieron cargar los cursos'
    : courses.data?.length ? 'Selecciona un curso' : 'Sin cursos disponibles'

  return <div className="stack page-stack students-page">
    <PageTitle title="Estudiantes y grupos" />
    <section className="surface compact-toolbar">
      <div className="compact-toolbar-inputs">
        <select aria-label="Curso" value={selectedCourse?.id ?? ''} disabled={!courses.data?.length}
          onChange={event => setClassId(event.target.value)}>
          <option value="">{placeholder}</option>
          {courses.data?.map(course => <option key={course.id} value={course.id}>{course.name}</option>)}
        </select>
      </div>
    </section>
    <ErrorBox error={courses.error} />
    {selectedCourse && <CourseStudents key={selectedCourse.id} course={selectedCourse} />}
  </div>
}
