import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router'
import { keys, useApi, useCourseGroups, useCourses, useSave, useStudentOverview, useStudents } from '../api'
import { Badge, ButtonLink, ConfirmDialog, Empty, ErrorBox, Field, Icon, Loading, Notice, PageTitle, SectionTitle, dateLabel, examPath, number } from '../components'
import type { Concept, Student } from '../types'

type StudentsTab = 'roster' | 'groups'
type DetailTab = 'skills' | 'submissions' | 'findings' | 'groups'

function StudentForm({
  title,
  initial,
  pending,
  error,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  title: string
  initial?: Student | null
  pending: boolean
  error: unknown
  submitLabel: string
  onSubmit: (data: { nombre1: string; nombre2: string; apellido1: string; apellido2: string }) => void
  onCancel: () => void
}) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    onSubmit({
      nombre1: String(fields.get('nombre1') ?? '').trim(),
      nombre2: String(fields.get('nombre2') ?? '').trim(),
      apellido1: String(fields.get('apellido1') ?? '').trim(),
      apellido2: String(fields.get('apellido2') ?? '').trim(),
    })
  }

  return (
    <section className="surface padded stack">
      <SectionTitle title={title} detail="Primer nombre y primer apellido son obligatorios." />
      <form className="form-grid" onSubmit={handleSubmit}>
        <Field label="Primer nombre">
          <input name="nombre1" required maxLength={60} defaultValue={initial?.nombre1 ?? ''} autoFocus />
        </Field>
        <Field label="Segundo nombre (opcional)">
          <input name="nombre2" maxLength={60} defaultValue={initial?.nombre2 ?? ''} />
        </Field>
        <Field label="Primer apellido">
          <input name="apellido1" required maxLength={60} defaultValue={initial?.apellido1 ?? ''} />
        </Field>
        <Field label="Segundo apellido (opcional)">
          <input name="apellido2" maxLength={60} defaultValue={initial?.apellido2 ?? ''} />
        </Field>
        <div className="actions">
          <button className="button button-primary" disabled={pending}>
            <Icon name="check" />{pending ? 'Guardando…' : submitLabel}
          </button>
          <button type="button" className="button button-plain" onClick={onCancel}>Cancelar</button>
        </div>
      </form>
      <ErrorBox error={error} />
    </section>
  )
}

function StudentDetailPanel({
  student,
  onEdit,
  onToggleStatus,
  onRequestDelete,
  statusPending,
}: {
  student: Student
  onEdit: (student: Student) => void
  onToggleStatus: (student: Student) => void
  onRequestDelete: (student: Student) => void
  statusPending: boolean
}) {
  const overview = useStudentOverview(student.id)
  const [detailTab, setDetailTab] = useState<DetailTab>('skills')

  return (
    <section className="surface padded stack">
      <div className="row-between">
        <div>
          <div className="actions">
            <h2>{student.display_name}</h2>
            <Badge status={student.active ? 'active' : 'inactive'} />
          </div>
          <p className="muted">Avance individual, evidencias y grupos de refuerzo asignados.</p>
        </div>
        <div className="actions">
          <button type="button" className="button button-secondary" onClick={() => onEdit(student)}>
            <Icon name="pencil-simple" />Editar
          </button>
          <button
            type="button"
            className="button button-secondary"
            disabled={statusPending}
            onClick={() => onToggleStatus(student)}
          >
            <Icon name={student.active ? 'prohibit' : 'check-circle'} />
            {student.active ? 'Desactivar' : 'Reactivar'}
          </button>
          <button
            type="button"
            className="button button-danger"
            onClick={() => onRequestDelete(student)}
          >
            <Icon name="trash" />Eliminar
          </button>
        </div>
      </div>

      {!student.active && (
        <Notice tone="warning">
          Estudiante inactivo: se conserva todo su historial académico, pero no aparecerá en nuevas entregas.
        </Notice>
      )}

      {overview.isPending && <Loading label="Cargando progreso del estudiante…" />}
      <ErrorBox error={overview.error} />

      {overview.data && (
        <div className="stack">
          <div className="student-kpis">
            <div className="question-card">
              <small className="muted">Promedio general</small>
              <div className="metric-amount">
                {overview.data.average_pct !== null ? `${number.format(overview.data.average_pct)} %` : '—'}
              </div>
            </div>
            <div className="question-card">
              <small className="muted">Entregas calificadas</small>
              <div className="metric-amount">
                {overview.data.completed_submissions} / {overview.data.assessments_total}
              </div>
            </div>
            <div className="question-card">
              <small className="muted">Hallazgos registrados</small>
              <div className="metric-amount">{overview.data.findings.length}</div>
            </div>
            <div className="question-card">
              <small className="muted">Grupos / Refuerzos</small>
              <div className="metric-amount">
                {overview.data.groups.length} / {overview.data.interventions.length}
              </div>
            </div>
          </div>

          <div className="segmented" role="tablist" aria-label="Detalle del estudiante">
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
                <div className="cards-grid">
                  {overview.data.findings.map(finding => (
                    <article className="question-card stack" key={finding.id}>
                      <div className="row-between">
                        <div>
                          <small className="muted">{finding.assessment_title}</small>
                          <h4>{finding.concept_name}</h4>
                        </div>
                        <Badge status={finding.status} />
                      </div>
                      <p>{finding.observed_issue}</p>
                      <blockquote className="evidence-text">{finding.step}</blockquote>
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
                            <ButtonLink to={examPath(group.assessment_id, 'refuerzo')} variant="plain">
                              Ir a refuerzo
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

export function Students() {
  const courses = useCourses()
  const courseList = courses.data ?? []
  const [classId, setClassId] = useState('')
  const activeCourse = courseList.find(item => item.id === classId) ?? courseList[0]
  const currentCourseId = activeCourse?.id ?? ''

  const [tab, setTab] = useState<StudentsTab>('roster')
  const [search, setSearch] = useState('')
  const [showInactive, setShowInactive] = useState(true)
  const [selectedId, setSelectedId] = useState('')
  const [formMode, setFormMode] = useState<'none' | 'create' | 'edit'>('none')
  const [editingStudent, setEditingStudent] = useState<Student | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null)
  const [deleteBlockedTarget, setDeleteBlockedTarget] = useState<Student | null>(null)
  const [feedback, setFeedback] = useState('')

  const students = useStudents(currentCourseId)
  const groups = useCourseGroups(currentCourseId)
  const skills = useApi<Concept[]>(['skills'], '/skills')

  const invalidations = [
    keys.students(currentCourseId),
    keys.courseGroups(currentCourseId),
    ...(selectedId ? [keys.studentOverview(selectedId)] : []),
  ]
  const createStudent = useSave<Student>([keys.students(currentCourseId)])
  const editStudent = useSave<Student>(invalidations)
  const statusSave = useSave<Student>(invalidations)
  const deleteSave = useSave(invalidations)

  const filteredStudents = (students.data ?? []).filter(item => {
    if (!showInactive && !item.active) return false
    const needle = search.trim().toLocaleLowerCase()
    if (!needle) return true
    return item.display_name.toLocaleLowerCase().includes(needle) || item.id.toLocaleLowerCase().includes(needle)
  })

  useEffect(() => {
    if (!filteredStudents.length) {
      setSelectedId('')
      return
    }
    if (!filteredStudents.some(item => item.id === selectedId)) {
      setSelectedId(filteredStudents[0].id)
    }
  }, [currentCourseId, students.data, showInactive, search])

  const selectedStudent = (students.data ?? []).find(item => item.id === selectedId) ?? null

  function handleSelectStudent(studentId: string) {
    setSelectedId(studentId)
    setTab('roster')
    setFeedback('')
  }

  function handleToggleStatus(student: Student) {
    setFeedback('')
    setDeleteBlockedTarget(null)
    statusSave.mutate(
      { path: `/students/${student.id}/status`, method: 'PATCH', data: { active: !student.active } },
      {
        onSuccess: updated => {
          setFeedback(
            updated.active
              ? `${updated.display_name} volvió a estar activo.`
              : `${updated.display_name} quedó desactivado conservando todo su historial.`
          )
        },
      },
    )
  }

  function confirmDelete() {
    if (!deleteTarget) return
    const target = deleteTarget
    setDeleteTarget(null)
    setFeedback('')
    deleteSave.mutate(
      { path: `/students/${target.id}`, method: 'DELETE' },
      {
        onSuccess: () => {
          setDeleteBlockedTarget(null)
          setFeedback(`Se eliminó a ${target.display_name} del curso.`)
          if (selectedId === target.id) setSelectedId('')
        },
        onError: () => {
          setDeleteBlockedTarget(target)
        },
      },
    )
  }

  return (
    <div className="stack page-stack">
      <PageTitle
        title="Estudiantes y grupos"
        detail="Nómina del curso, avance individual y grupos por deficiencia."
        action={
          tab === 'roster' && currentCourseId ? (
            <button
              type="button"
              className="button button-primary"
              onClick={() => {
                setEditingStudent(null)
                setFormMode(formMode === 'create' ? 'none' : 'create')
                setFeedback('')
              }}
            >
              <Icon name="user-plus" />Nuevo estudiante
            </button>
          ) : undefined
        }
      />

      <section className="surface compact-toolbar">
        <div className="compact-toolbar-inputs">
          <select
            aria-label="Curso"
            value={currentCourseId}
            onChange={event => {
              setClassId(event.target.value)
              setSelectedId('')
              setFormMode('none')
              setFeedback('')
            }}
          >
            {!courseList.length && <option value="">Sin cursos disponibles</option>}
            {courseList.map(course => (
              <option key={course.id} value={course.id}>{course.name}</option>
            ))}
          </select>
          {tab === 'roster' && (
            <input
              type="search"
              aria-label="Buscar estudiante"
              value={search}
              placeholder="Buscar estudiante…"
              onChange={event => setSearch(event.target.value)}
            />
          )}
        </div>

        <div className="actions">
          <div className="segmented" role="tablist" aria-label="Vistas de estudiantes">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'roster'}
              aria-pressed={tab === 'roster'}
              onClick={() => setTab('roster')}
            >
              <Icon name="user-circle" />Estudiantes y avance
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'groups'}
              aria-pressed={tab === 'groups'}
              onClick={() => setTab('groups')}
            >
              <Icon name="users-three" />Grupos ({groups.data?.length ?? 0})
            </button>
          </div>
          {tab === 'roster' && (
            <label className="check">
              <input
                type="checkbox"
                checked={showInactive}
                onChange={event => setShowInactive(event.target.checked)}
              />
              Inactivos
            </label>
          )}
        </div>
      </section>

      <ErrorBox error={courses.error ?? students.error ?? groups.error ?? statusSave.error ?? deleteSave.error} />
      {deleteBlockedTarget && deleteSave.error && (
        <div className="actions">
          <button
            type="button"
            className="button button-secondary"
            disabled={statusSave.isPending}
            onClick={() => handleToggleStatus(deleteBlockedTarget)}
          >
            <Icon name="prohibit" />Desactivar a {deleteBlockedTarget.display_name} ahora
          </button>
        </div>
      )}
      {feedback && <Notice tone="success">{feedback}</Notice>}

      {formMode === 'create' && currentCourseId && (
        <StudentForm
          title="Agregar estudiante al curso"
          pending={createStudent.isPending}
          error={createStudent.error}
          submitLabel="Agregar estudiante"
          onCancel={() => {
            setFormMode('none')
            createStudent.reset()
          }}
          onSubmit={data => {
            createStudent.mutate(
              { path: `/classes/${currentCourseId}/students`, data },
              {
                onSuccess: created => {
                  setFormMode('none')
                  setSelectedId(created.id)
                  setFeedback(`Se agregó a ${created.display_name}.`)
                },
              },
            )
          }}
        />
      )}

      {formMode === 'edit' && editingStudent && (
        <StudentForm
          key={editingStudent.id}
          title={`Editar datos de ${editingStudent.display_name}`}
          initial={editingStudent}
          pending={editStudent.isPending}
          error={editStudent.error}
          submitLabel="Guardar cambios"
          onCancel={() => {
            setFormMode('none')
            setEditingStudent(null)
            editStudent.reset()
          }}
          onSubmit={data => {
            editStudent.mutate(
              { path: `/students/${editingStudent.id}`, method: 'PUT', data },
              {
                onSuccess: updated => {
                  setFormMode('none')
                  setEditingStudent(null)
                  setFeedback(`Se actualizaron los datos de ${updated.display_name}.`)
                },
              },
            )
          }}
        />
      )}

      {tab === 'roster' ? (
        students.isPending ? (
          <Loading label="Cargando estudiantes…" />
        ) : !filteredStudents.length ? (
          <section className="surface">
            <Empty
              icon="user-circle"
              title="No hay estudiantes para mostrar"
              detail="Agrega estudiantes al curso o ajusta el filtro de búsqueda."
            />
          </section>
        ) : (
          <div className="students-layout">
            <section className="surface">
              <SectionTitle
                title="Nómina del curso"
                detail={`${filteredStudents.length} estudiante(s)`}
              />
              <ul className="student-list viewport-panel-scroll">
                {filteredStudents.map(student => (
                  <li key={student.id}>
                    <button
                      type="button"
                      title={student.display_name}
                      className={`student-item ${selectedId === student.id ? 'selected' : ''} ${!student.active ? 'inactive' : ''}`}
                      onClick={() => setSelectedId(student.id)}
                    >
                      <span className="student-item-main">
                        <span className="table-icon"><Icon name="user-circle" /></span>
                        <span>
                          <strong>{student.display_name}</strong>
                          <small>{student.id}</small>
                        </span>
                      </span>
                      <Badge status={student.active ? 'active' : 'inactive'} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            {selectedStudent ? (
              <StudentDetailPanel
                key={selectedStudent.id}
                student={selectedStudent}
                statusPending={statusSave.isPending}
                onEdit={student => {
                  setEditingStudent(student)
                  setFormMode('edit')
                }}
                onToggleStatus={handleToggleStatus}
                onRequestDelete={student => setDeleteTarget(student)}
              />
            ) : (
              <section className="surface">
                <Empty icon="user-circle" title="Selecciona un estudiante" detail="Elige un nombre de la lista para ver su avance." />
              </section>
            )}
          </div>
        )
      ) : groups.isPending ? (
        <Loading label="Consultando grupos por deficiencia…" />
      ) : !groups.data?.length ? (
        <section className="surface padded stack">
          <Empty
            icon="users-three"
            title="Aún no hay grupos por deficiencia en este curso"
            detail="Los grupos se crean automáticamente cuando 2 o más estudiantes comparten una dificultad en una evaluación o cuando el docente valida hallazgos."
            action={<ButtonLink to="/evaluaciones" variant="secondary">Ir a evaluaciones</ButtonLink>}
          />
        </section>
      ) : (
        <div className="cards-grid viewport-panel-scroll">
          {groups.data.map(group => (
            <article className="surface padded stack" key={group.id}>
              <div className="row-between">
                <div>
                  <small className="muted">{group.assessment_title}</small>
                  <h3>{group.label}</h3>
                  <small className="muted">
                    Habilidad: {skills.data?.find(s => s.id === group.skill_id)?.name ?? group.skill_name}
                  </small>
                </div>
                <Badge status={group.status} />
              </div>
              <p className="muted">
                {group.evidence_count} evidencia(s) · {group.members.length} estudiante(s) · {group.interventions_count} intervención(es)
              </p>
              <div className="actions">
                {group.members.map(member => (
                  <button
                    key={member.id}
                    type="button"
                    className="student-pill"
                    onClick={() => handleSelectStudent(member.id)}
                  >
                    <Icon name="user-circle" />
                    {member.display_name}
                    {!member.active && ' (inactivo)'}
                  </button>
                ))}
              </div>
              <div className="actions">
                <ButtonLink to={examPath(group.assessment_id, 'hallazgos')} variant="secondary" icon="magnifying-glass">
                  Ver hallazgos
                </ButtonLink>
                <ButtonLink to={examPath(group.assessment_id, 'refuerzo')} variant="plain" icon="lightbulb">
                  Ver refuerzo
                </ButtonLink>
              </div>
            </article>
          ))}
        </div>
      )}

      {deleteTarget && (
        <ConfirmDialog
          open
          danger
          title="Eliminar estudiante"
          message={`¿Quieres eliminar a ${deleteTarget.display_name}? Si ya tiene entregas o historial, se te pedirá desactivarlo para no perder sus evidencias.`}
          confirmLabel="Eliminar estudiante"
          close={() => setDeleteTarget(null)}
          confirm={confirmDelete}
        />
      )}
    </div>
  )
}
