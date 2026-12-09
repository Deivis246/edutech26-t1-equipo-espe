import { createContext, useContext, useState } from 'react'
import type { FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, NavLink, Navigate, Outlet, Route, Routes, useLocation, useOutletContext, useParams } from 'react-router'
import { ApiError, useConnection, useExam, useHealth, useTeacherProfile } from './api'
import { Badge, Brand, ButtonLink, Empty, ErrorBox, Field, Icon, Loading, PageTitle, examPath } from './components'
import { Dashboard, Assessments, Courses } from './pages/home'
import { Students } from './pages/students'
import { Assistant, FloatingAssistant } from './pages/assistant'
import { AssessmentConfiguration, CreateAssessment } from './pages/configuration'
import { Submissions, SubmissionReview } from './pages/submissions'
import { Findings } from './pages/diagnosis'
import { Progress } from './pages/progress'
import { TeacherProfile } from './pages/teacher-profile'
import type { Exam } from './types'

const navigation = [
  { to: '/', icon: 'squares-four', label: 'Resumen de aula', shortLabel: 'Resumen' },
  { to: '/evaluaciones', icon: 'clipboard-text', label: 'Evaluaciones', shortLabel: 'Pruebas' },
  { to: '/estudiantes', icon: 'user-circle', label: 'Estudiantes', shortLabel: 'Alumnos' },
  { to: '/cursos', icon: 'users-three', label: 'Cursos', shortLabel: 'Cursos' },
]
const tabs = [
  ['configuracion', 'files', 'Configuración'],
  ['entregas', 'tray', 'Entregas'],
  ['hallazgos', 'magnifying-glass', 'Auditoría'],
  ['comparativa', 'chart-line-up', 'Comparativa'],
]

function Shell() {
  const { pathname } = useLocation()
  const health = useHealth()
  const profile = useTeacherProfile()
  const queryClient = useQueryClient()
  const { token, setToken } = useConnection()
  const [accessOpen, setAccessOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(() => localStorage.getItem('fallaraiz_sidebar_open') !== '0')
  const toggleSidebar = () => setSidebarOpen(prev => {
    const next = !prev
    localStorage.setItem('fallaraiz_sidebar_open', next ? '1' : '0')
    return next
  })
  const inaccessible = profile.error instanceof ApiError && profile.error.status === 401
  const active = navigation.find(item => item.to !== '/' && pathname.startsWith(item.to)) ?? navigation[0]
  const pageLabel = /^\/perfil\/?$/.test(pathname) ? 'Perfil docente' : active.label
  const unavailable = health.isError && !inaccessible
  return <div className={`app-shell${sidebarOpen ? '' : ' sidebar-collapsed'}`}>
    <aside className="sidebar">
      <Link to="/" className="brand-link" aria-label="FALLARAÍZ, inicio"><Brand /></Link>
      <nav className="main-nav" aria-label="Navegación principal">
        {navigation.map(item => <NavLink key={item.to} to={item.to} end={item.to === '/'} className="nav-link">
          <Icon name={item.icon} /><span>{item.label}</span>
        </NavLink>)}
      </nav>
      <div className="sidebar-footer">
        <NavLink className="account" to="/perfil">
          <span className="avatar"><Icon name="chalkboard-teacher" /></span>
          <span><strong>Espacio docente</strong><small>Ver perfil</small></span><Icon name="caret-right" />
        </NavLink>
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <div className="topbar-left">
          <button type="button" className="icon-button sidebar-toggle" onClick={toggleSidebar}
            title={sidebarOpen ? 'Ocultar panel izquierdo' : 'Mostrar panel izquierdo'}
            aria-label={sidebarOpen ? 'Ocultar panel izquierdo' : 'Mostrar panel izquierdo'}
            aria-expanded={sidebarOpen}>
            <Icon name={sidebarOpen ? 'sidebar-simple' : 'list'} />
          </button>
          <div className="breadcrumbs"><span>Espacio docente</span><Icon name="caret-right" /><strong>{pageLabel}</strong></div>
        </div>
        {!inaccessible && <NavLink to="/perfil" className="teacher-menu">
          <Icon name="user-circle" /><span>{profile.data?.display_name ?? 'Perfil docente'}</span>
        </NavLink>}
      </header>
      <main className="workspace-body" id="contenido">
        {inaccessible && <div className="surface access-prompt">
          <Empty icon="lock-key" title="Acceso docente" detail="Ingresa el token docente para continuar."
            action={<button className="button button-primary" onClick={() => setAccessOpen(true)}>Introducir token</button>} />
        </div>}
        {unavailable && <section className="surface padded stack">
          <ErrorBox error={health.error} />
          <button type="button" className="button button-secondary" disabled={health.isFetching}
            onClick={() => void queryClient.invalidateQueries()}><Icon name="arrow-clockwise" />Reintentar conexión</button>
        </section>}
        {!inaccessible && !unavailable && <Outlet />}
      </main>
    </div>
    {accessOpen && <AccessDialog initial={token} close={() => setAccessOpen(false)} onSave={setToken} />}
    {!inaccessible && !unavailable && <FloatingAssistant />}
    <nav className="mobile-bottom-nav" aria-label="Navegación móvil">
      {navigation.map(item => <NavLink key={item.to} to={item.to} end={item.to === '/'} className="mobile-nav-item">
        <Icon name={item.icon} /><span>{item.shortLabel}</span>
      </NavLink>)}
    </nav>
  </div>
}

function AccessDialog({ initial, close, onSave }: { initial: string; close: () => void; onSave: (value: string) => void }) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSave(String(new FormData(event.currentTarget).get('token') ?? ''))
    close()
  }
  return <dialog className="access-dialog" ref={node => { if (node && !node.open) node.showModal() }}
    onCancel={close} aria-labelledby="access-title">
    <form className="stack" onSubmit={submit}>
      <header className="section-title"><h2 id="access-title">Acceso docente</h2>
        <button type="button" className="icon-button" onClick={close} aria-label="Cerrar"><Icon name="x" /></button>
      </header>
      <Field label="Token docente" hint="El token se usa durante esta sesión.">
        <input name="token" type="password" defaultValue={initial} autoComplete="off" />
      </Field>
      <button className="button button-primary" type="submit">Aplicar acceso</button>
    </form>
  </dialog>
}

const ExamHeaderSlotContext = createContext<HTMLDivElement | null>(null)
export const useExamHeaderSlot = () => useContext(ExamHeaderSlotContext)

function ExamLayout() {
  const { id = '' } = useParams()
  const { pathname } = useLocation()
  const query = useExam(id)
  const [headerSlot, setHeaderSlot] = useState<HTMLDivElement | null>(null)
  if (query.isPending) return <Loading label="Cargando evaluación…" />
  if (!query.data) return <ErrorBox error={query.error} />
  const exam = query.data
  const isViewportTab = /\/evaluaciones\/[^/]+\/(configuracion|entregas|hallazgos|comparativa)\/?$/.test(pathname)
  return <div className={`stack page-stack exam-layout${isViewportTab ? ' exam-layout-viewport' : ''}`}>
    <div className="detail-heading">
      <Link className="back-link" to="/evaluaciones"><Icon name="caret-left" /> Evaluaciones</Link>
      <PageTitle title={exam.title} detail={[exam.subject, exam.topic, exam.level].filter(Boolean).join(' · ')}
        action={<div className="actions exam-header-actions"><div ref={setHeaderSlot} className="actions" /><Badge status={exam.status} /></div>} />
    </div>
    <nav className="tabs" aria-label="Flujo de la evaluación">
      {tabs.map(([slug, icon, title]) => <NavLink key={slug} to={examPath(id, slug)} className="tab">
        <Icon name={icon} />{title}
      </NavLink>)}
    </nav>
    <ExamHeaderSlotContext.Provider value={headerSlot}>
      <Outlet key={exam.id} context={exam} />
    </ExamHeaderSlotContext.Provider>
  </div>
}

export function useCurrentExam() {
  return useOutletContext<Exam>()
}

export function App() {
  return <Routes>
    <Route element={<Shell />}>
      <Route index element={<Dashboard />} />
      <Route path="cursos" element={<Courses />} />
      <Route path="perfil" element={<TeacherProfile />} />
      <Route path="estudiantes" element={<Students />} />
      <Route path="asistente" element={<Assistant />} />
      <Route path="evaluaciones" element={<Assessments />} />
      <Route path="evaluaciones/nueva" element={<CreateAssessment />} />
      <Route path="evaluaciones/:id" element={<ExamLayout />}>
        <Route index element={<Navigate replace to="configuracion" />} />
        <Route path="configuracion" element={<AssessmentConfiguration />} />
        <Route path="entregas" element={<Submissions />} />
        <Route path="entregas/:submissionId" element={<SubmissionReview />} />
        <Route path="hallazgos" element={<Findings />} />
        <Route path="refuerzo" element={<Navigate replace to="../hallazgos" relative="path" />} />
        <Route path="comparativa" element={<Progress />} />
      </Route>
      <Route path="*" element={<Empty title="Página no encontrada"
        action={<ButtonLink to="/">Volver al resumen</ButtonLink>} />} />
    </Route>
  </Routes>
}
