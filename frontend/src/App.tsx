import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, NavLink, Navigate, Outlet, Route, Routes, useLocation, useOutletContext, useParams } from 'react-router'
import { ApiError, useConnection, useCourses, useExam, useHealth } from './api'
import { Badge, Brand, ButtonLink, Empty, ErrorBox, Field, Icon, Loading, PageTitle, examPath } from './components'
import { Dashboard, Assessments, Courses } from './pages/home'
import { Students } from './pages/students'
import { Assistant, FloatingAssistant } from './pages/assistant'
import { AssessmentConfiguration, CreateAssessment } from './pages/configuration'
import { Submissions, SubmissionReview } from './pages/submissions'
import { Findings, Reinforcement } from './pages/diagnosis'
import { Progress } from './pages/progress'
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
  ['hallazgos', 'magnifying-glass', 'Hallazgos'],
  ['refuerzo', 'lightbulb', 'Refuerzo'],
  ['comparativa', 'chart-line-up', 'Comparativa'],
]

function Shell() {
  const { pathname } = useLocation()
  const health = useHealth()
  const courses = useCourses()
  const queryClient = useQueryClient()
  const { token, setToken } = useConnection()
  const [accessOpen, setAccessOpen] = useState(false)
  const inaccessible = courses.error instanceof ApiError && courses.error.status === 401
  const active = navigation.find(item => item.to !== '/' && pathname.startsWith(item.to)) ?? navigation[0]
  const connected = health.data && !health.isError
  const unavailable = health.isError && !inaccessible
  const databaseUnavailable = health.error instanceof ApiError && health.error.status === 503
  return <div className="app-shell">
    <aside className="sidebar">
      <Link to="/" className="brand-link" aria-label="FALLARAÍZ, inicio"><Brand /></Link>
      <nav className="main-nav" aria-label="Navegación principal">
        {navigation.map(item => <NavLink key={item.to} to={item.to} end={item.to === '/'} className="nav-link">
          <Icon name={item.icon} /><span>{item.label}</span>
        </NavLink>)}
      </nav>
      <div className="sidebar-footer">
        <button className="account" type="button" onClick={() => setAccessOpen(true)}>
          <span className="avatar"><Icon name="chalkboard-teacher" /></span>
          <span><strong>Espacio docente</strong><small>Acceso a la API</small></span><Icon name="gear-six" />
        </button>
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <div className="breadcrumbs"><span>Espacio docente</span><Icon name="caret-right" /><strong>{active.label}</strong></div>
        <div className="top-actions">
          {connected && <span className="mode-label">{health.data?.ai_mode === 'demo' ? 'Modo demo' : 'Visión activa'}</span>}
          {connected || inaccessible ?
            <button className="connection" type="button" onClick={() => setAccessOpen(true)} title="Configurar acceso a FastAPI">
              <span className={`status-dot ${inaccessible ? '' : 'online'}`} />
              {inaccessible ? 'Acceso requerido' : 'API conectada'}
            </button> :
            <span className="connection"><span className="status-dot" />
              {databaseUnavailable ? 'Base de datos no disponible' : health.isPending ? 'Comprobando API' : 'API sin conexión'}
            </span>}
        </div>
      </header>
      <main className="workspace-body" id="contenido">
        {inaccessible && <div className="surface access-prompt">
          <Empty icon="lock-key" title="Conecta tu acceso docente" detail="Escribe el token configurado en FastAPI para ver las evaluaciones."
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
      <header className="section-title"><h2 id="access-title">Acceso a FastAPI</h2>
        <button type="button" className="icon-button" onClick={close} aria-label="Cerrar"><Icon name="x" /></button>
      </header>
      <Field label="Token docente" hint="El token se usa durante esta sesión. En local puedes dejarlo vacío si usas FastAPI sin token.">
        <input name="token" type="password" defaultValue={initial} autoComplete="off" />
      </Field>
      <button className="button button-primary" type="submit">Aplicar acceso</button>
    </form>
  </dialog>
}

function ExamLayout() {
  const { id = '' } = useParams()
  const { pathname } = useLocation()
  const query = useExam(id)
  if (query.isPending) return <Loading label="Cargando evaluación…" />
  if (!query.data) return <ErrorBox error={query.error} />
  const exam = query.data
  const isViewportTab = /\/evaluaciones\/[^/]+\/(entregas|refuerzo|comparativa)\/?$/.test(pathname)
  return <div className={`stack page-stack exam-layout${isViewportTab ? ' exam-layout-viewport' : ''}`}>
    <div className="detail-heading">
      <Link className="back-link" to="/evaluaciones"><Icon name="caret-left" /> Evaluaciones</Link>
      <PageTitle title={exam.title} detail={[exam.subject, exam.topic, exam.level].filter(Boolean).join(' · ')}
        action={<Badge status={exam.status} />} />
    </div>
    <nav className="tabs" aria-label="Flujo de la evaluación">
      {tabs.map(([slug, icon, title]) => <NavLink key={slug} to={examPath(id, slug)} className="tab">
        <Icon name={icon} />{title}
      </NavLink>)}
    </nav>
    <Outlet key={exam.id} context={exam} />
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
        <Route path="refuerzo" element={<Reinforcement />} />
        <Route path="comparativa" element={<Progress />} />
      </Route>
      <Route path="*" element={<Empty title="Página no encontrada"
        action={<ButtonLink to="/">Volver al resumen</ButtonLink>} />} />
    </Route>
  </Routes>
}
