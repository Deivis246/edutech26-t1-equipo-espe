import { useState } from 'react'
import { Link } from 'react-router'
import { useActivityGrades } from '../api'
import { Badge, Empty, ErrorBox, Icon, Loading, dateLabel, examPath, number } from '../components'
import { activityKindLabels } from '../types'
import type { Processing, StudentSubmissionSummary } from '../types'

const kindLabels = { assessment: 'Evaluación', ...activityKindLabels } as const
type GradeKind = keyof typeof kindLabels
type HistoryItem = {
  id: string
  kind: GradeKind
  title: string
  date: string
  score: number | null
  maxScore: number
  pct: number | null
  status: Processing
  href?: string
  isDemo?: boolean
}
type ScoredItem = HistoryItem & { pct: number }

const kinds = Object.keys(kindLabels) as GradeKind[]
const shortDate = new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'short' })
const parseDate = (date: string) => new Date(date.length === 10 ? date + 'T12:00:00' : date)
const formatPct = (pct: number) => `${number.format(pct)} %`
const mean = (items: ScoredItem[]) => items.length ? items.reduce((sum, item) => sum + item.pct, 0) / items.length : null
const formatScore = (item: HistoryItem) => item.score === null
  ? '—' : `${number.format(item.score)} / ${number.format(item.maxScore)}`

function GradeTrend({ items }: { items: ScoredItem[] }) {
  const [selectedId, setSelectedId] = useState('')
  const selected = items.find(item => item.id === selectedId) ?? items.at(-1)
  const dateLabelStep = items.length > 8 ? 2 : 1
  return <section className="academic-chart academic-trend stack">
    <div><h3>Evolución de las notas</h3><small className="muted">Hasta 12 notas recientes · escala de 0 a 100 %</small></div>
    {selected ? <>
      <div className="academic-plot" role="group" aria-label="Notas en orden cronológico, de la más antigua a la más reciente">
        <div className="academic-axis" aria-hidden="true"><span>100 %</span><span>50 %</span><span>0 %</span></div>
        <div className="academic-chart-scroll">
          <div className="academic-columns" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(34px, 1fr))` }}>
            {items.map((item, index) => <div className="academic-column" key={item.id}>
              <button className={`academic-mark academic-${item.kind}`} type="button" aria-pressed={selected.id === item.id}
                aria-label={`${item.title}, ${dateLabel(item.date)}, ${formatPct(item.pct)}`}
                title={`${item.title} · ${formatPct(item.pct)}`} onClick={() => setSelectedId(item.id)}>
                <span aria-hidden="true" style={{ height: `${Math.min(100, Math.max(0, item.pct))}%` }} />
              </button>
              <small aria-hidden="true">
                {(items.length - 1 - index) % dateLabelStep === 0 ? shortDate.format(parseDate(item.date)) : '\u00a0'}
              </small>
            </div>)}
          </div>
        </div>
      </div>
      <div className="academic-point" aria-live="polite">
        <span><strong>{selected.title}</strong><small>{kindLabels[selected.kind]} · {dateLabel(selected.date)}</small></span>
        <strong className="points">{formatScore(selected)} · {formatPct(selected.pct)}</strong>
      </div>
    </> : <p className="muted">Sin notas para este filtro.</p>}
  </section>
}

function GradeBreakdown({ items }: { items: ScoredItem[] }) {
  return <section className="academic-chart academic-breakdown stack">
    <div><h3>Promedio por tipo</h3><small className="muted">Todas las notas calificadas</small></div>
    <ul className="academic-breakdown-list">
      {kinds.map(kind => {
        const entries = items.filter(item => item.kind === kind)
        const average = mean(entries)
        return <li className={`academic-${kind}`} key={kind}>
          <div><strong>{kindLabels[kind]}</strong><small>{entries.length} {entries.length === 1 ? 'nota' : 'notas'}</small></div>
          <strong>{average === null ? '—' : formatPct(average)}</strong>
          <div className="academic-track" aria-hidden="true"><span style={{ width: `${average ?? 0}%` }} /></div>
        </li>
      })}
    </ul>
  </section>
}

export function StudentAcademicHistory({ studentId, submissions }: { studentId: string; submissions: StudentSubmissionSummary[] }) {
  const grades = useActivityGrades(studentId)
  const [filter, setFilter] = useState<GradeKind | 'all'>('all')
  if (grades.isPending) return <Loading label="Cargando historial académico…" />
  if (!grades.data) return <ErrorBox error={grades.error} />

  const history: HistoryItem[] = [
    ...submissions.map((submission): HistoryItem => ({
      id: submission.submission_id,
      kind: 'assessment',
      title: submission.assessment_title,
      date: submission.submitted_at,
      score: submission.total_score,
      maxScore: submission.max_score,
      pct: submission.pct,
      status: submission.processing_status,
      href: examPath(submission.assessment_id, `entregas/${submission.submission_id}`),
    })),
    ...grades.data.map((grade): HistoryItem => ({
      id: grade.id, kind: grade.kind, title: grade.title, date: grade.activity_date,
      score: grade.score, maxScore: grade.max_score, pct: grade.score / grade.max_score * 100,
      status: 'completed', isDemo: grade.is_demo,
    })),
  ]
  history.sort((a, b) => parseDate(b.date).getTime() - parseDate(a.date).getTime())
  if (!history.length) return <Empty icon="chart-bar" title="Sin historial académico"
    detail="Las evaluaciones y las notas registradas desde Cursos aparecerán aquí." />

  const scored = history.filter((item): item is ScoredItem => item.pct !== null)
  const average = mean(scored)
  const scoredExams = scored.filter(item => item.kind === 'assessment').length
  const visible = history.filter(item => filter === 'all' || item.kind === filter)
  const recent = scored.filter(item => filter === 'all' || item.kind === filter).slice(0, 12).reverse()

  return <div className="stack academic-dashboard">
    <dl className="academic-kpis">
      <div className="academic-kpi academic-kpi-average">
        <dt><Icon name="chart-line-up" />Promedio general</dt>
        <dd>{average === null ? '—' : formatPct(average)}</dd>
        <small>Promedio simple de las notas en porcentaje</small>
      </div>
      <div className="academic-kpi"><dt><Icon name="clipboard-text" />Evaluaciones calificadas</dt><dd>{scoredExams}</dd></div>
      <div className="academic-kpi"><dt><Icon name="notebook" />Deberes y actividades</dt><dd>{grades.data.length}</dd></div>
    </dl>
    <div className="academic-history-filter">
      <label>Tipo de nota
        <select value={filter} onChange={event => setFilter(event.target.value as GradeKind | 'all')}>
          <option value="all">Todos los tipos</option>
          {kinds.map(kind => <option key={kind} value={kind}>{kindLabels[kind]}</option>)}
        </select>
      </label>
    </div>
    <div className="academic-charts">
      <GradeTrend items={recent} />
      <GradeBreakdown items={scored} />
    </div>
    <section className="academic-chart stack" aria-label="Registro de notas">
      <div><h3>Registro de notas</h3><small className="muted">{visible.length} {visible.length === 1 ? 'registro' : 'registros'}</small></div>
      {visible.length ? <div className="table-scroll">
        <table className="academic-history-table">
          <thead><tr><th>Actividad</th><th>Fecha</th><th>Nota</th><th>Resultado</th></tr></thead>
          <tbody>{visible.map(item => <tr key={item.id}>
            <td>
              {item.href ? <Link to={item.href}>{item.title}</Link> : <strong>{item.title}</strong>}
              <small className={`academic-kind academic-${item.kind}`}>{kindLabels[item.kind]}{item.isDemo && ' · Ejemplo'}</small>
            </td>
            <td>{dateLabel(item.date)}</td>
            <td>{formatScore(item)}</td>
            <td>{item.pct === null ? <Badge status={item.status === 'completed' ? 'pending' : item.status} /> : formatPct(item.pct)}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p className="muted">No hay registros de este tipo.</p>}
    </section>
  </div>
}
