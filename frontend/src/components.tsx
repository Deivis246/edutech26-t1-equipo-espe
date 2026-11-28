import type { ReactNode } from 'react'
import { Link } from 'react-router'

export function Icon({ name, className = '' }: { name: string; className?: string }) {
  return <i aria-hidden="true" className={`ph ph-${name} ${className}`} />
}

export function Brand() {
  return <span className="brand"><span className="brand-mark"><Icon name="tree-structure" /></span><span>FALLARAÍZ</span></span>
}

export function PageTitle({ title, detail, action }: { title: string; detail?: string; action?: ReactNode }) {
  return <header className="page-title"><div><h1>{title}</h1>{detail && <p>{detail}</p>}</div>{action}</header>
}

export function SectionTitle({ title, detail, action }: { title: string; detail?: string; action?: ReactNode }) {
  return <header className="section-title"><div><h2>{title}</h2>{detail && <p>{detail}</p>}</div>{action}</header>
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null
  return <div role="alert" className="notice notice-error"><Icon name="warning-circle" />
    <span>{error instanceof Error ? error.message : String(error)}</span></div>
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warning' | 'success' }) {
  return <div role="status" className={`notice notice-${tone}`}><Icon name={tone === 'warning' ? 'warning' : tone === 'success' ? 'check-circle' : 'info'} /><span>{children}</span></div>
}

export function Loading({ label = 'Cargando…' }: { label?: string }) {
  return <div className="loading" role="status"><span className="spinner" />{label}</div>
}

export function Empty({ title, detail, icon = 'tray', action }: { title: string; detail?: string; icon?: string; action?: ReactNode }) {
  return <div className="empty"><span className="empty-icon"><Icon name={icon} /></span><h3>{title}</h3>{detail && <p>{detail}</p>}{action}</div>
}

const labels: Record<string, [string, string]> = {
  draft: ['Borrador', 'neutral'], published: ['Publicada', 'green'],
  pending: ['En cola', 'neutral'], processing: ['Procesando', 'blue'],
  completed: ['Calificada', 'green'], needs_review: ['Por revisar', 'amber'], failed: ['Fallida', 'red'],
  proposed: ['Propuesta', 'blue'], pending_review: ['Por validar', 'amber'], needs_more_evidence: ['Falta evidencia', 'amber'],
  accepted: ['Aceptado', 'green'], rejected: ['Descartado', 'neutral'], approved: ['Aprobado', 'green'],
  equivalent_skills: ['Habilidades equivalentes', 'green'],
  partially_comparable: ['Comparación parcial', 'amber'], not_comparable: ['Evaluaciones incompatibles', 'red'],
}

export function Badge({ status }: { status: string }) {
  const [label, tone] = labels[status] ?? [status, 'neutral']
  return <span className={`badge badge-${tone}`}>{label}</span>
}

export function ButtonLink({ to, icon, children, variant = 'primary' }: {
  to: string; icon?: string; children: ReactNode; variant?: 'primary' | 'secondary' | 'light' | 'plain'
}) {
  return <Link to={to} className={`button button-${variant}`}>{icon && <Icon name={icon} />}{children}</Link>
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
}

export const number = new Intl.NumberFormat('es-EC', { maximumFractionDigits: 2 })
export const dateLabel = (date: string) => new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'short', year: 'numeric' })
  .format(new Date(date.length === 10 ? date + 'T12:00:00' : date))
export const studentName = (students: { id: string; display_name: string }[], id: string) =>
  students.find(student => student.id === id)?.display_name ?? id
export const skillName = (skills: { id: string; name: string }[], id: string) =>
  skills.find(skill => skill.id === id)?.name ?? id.replaceAll('_', ' ')
export const examPath = (id: string, tab = 'configuracion') => `/evaluaciones/${id}/${tab}`
