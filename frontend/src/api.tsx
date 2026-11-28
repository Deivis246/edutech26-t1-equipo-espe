import { createContext, useContext, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Assessment, Concept, Course, CourseGroup, Exam, Health, Student, StudentActivityGrade, StudentOverview, Submission, TeacherProfile } from './types'

const apiBase = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '')
const connection = createContext({ token: '', setToken: (_value: string) => {} })

export function ConnectionProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState('')
  const query = useQueryClient()
  const value = useMemo(() => ({
    token,
    setToken(next: string) {
      query.clear()
      setToken(next.trim())
    },
  }), [token, query])
  return <connection.Provider value={value}>{children}</connection.Provider>
}

export const useConnection = () => useContext(connection)

export class ApiError extends Error {
  constructor(message: string, public readonly status = 0) {
    super(message)
  }
}

function detailMessage(detail: unknown) {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) return detail.map(item => item.msg).filter(Boolean).join(' · ')
  return ''
}

async function request(path: string, token: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  let response: Response
  try {
    response = await fetch(path, { ...options, headers })
  } catch (error) {
    if (options.signal?.aborted) throw error
    throw new ApiError('No se pudo conectar con FastAPI. Comprueba que el backend esté activo.')
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const fallback = response.status === 500 ? 'El servidor no pudo completar la solicitud. Revisa la terminal de FastAPI.'
      : `La API devolvió el código ${response.status}.`
    throw new ApiError(detailMessage(body?.detail) || fallback, response.status)
  }
  return response
}

export async function getJson<T>(path: string, token: string, signal?: AbortSignal): Promise<T> {
  const url = path.startsWith('/health') ? new URL(path, new URL(apiBase, location.origin)).href : apiBase + path
  const response = await request(url, token, { signal })
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new ApiError('La respuesta de la API no es válida. Comprueba la URL del backend.')
  }
  return response.json()
}

export async function writeJson<T>(path: string, token: string, method: string, data?: unknown): Promise<T> {
  const isForm = data instanceof FormData
  const response = await request(apiBase + path, token, {
    method,
    headers: data !== undefined && !isForm ? { 'Content-Type': 'application/json' } : undefined,
    body: data === undefined ? undefined : isForm ? data : JSON.stringify(data),
  })
  return response.status === 204 ? undefined as T : response.json()
}

export async function originalFile(path: string, token: string, signal: AbortSignal) {
  const target = new URL(path, new URL(apiBase, location.origin))
  // Only attach the teacher token to the configured API origin.
  if (target.origin !== new URL(apiBase, location.origin).origin) throw new ApiError('La URL del archivo no es válida.')
  return (await request(target.href, token, { signal })).blob()
}

export async function speakAudio(text: string, token: string, signal?: AbortSignal): Promise<Blob> {
  const response = await request(apiBase + '/assistant/speak', token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
    signal,
  })
  return response.blob()
}

export const keys = {
  courses: ['courses'] as const,
  students: (id: string) => ['students', id] as const,
  activityGrades: (id: string) => ['activity-grades', id] as const,
  studentOverview: (id: string) => ['student-overview', id] as const,
  courseGroups: (id: string) => ['course-groups', id] as const,
  assessments: ['assessments'] as const,
  exam: (id: string) => ['exam', id] as const,
  submissions: (id: string) => ['submissions', id] as const,
  analysis: (id: string) => ['analysis', id] as const,
  diagnosis: (id: string) => ['diagnosis', id] as const,
  recommendations: (id: string) => ['recommendations', id] as const,
  interventions: (id: string) => ['interventions', id] as const,
  comparison: ['comparison'] as const,
}
export const processing = (status: Submission['processing_status']) => status === 'processing'

export function useApi<T>(queryKey: readonly string[], path: string, options: {
  enabled?: boolean
  poll?: (data: T | undefined) => number | false
} = {}) {
  const { token } = useConnection()
  return useQuery<T>({
    queryKey,
    queryFn: ({ signal }) => getJson<T>(path, token, signal),
    enabled: options.enabled,
    refetchInterval: query => options.poll?.(query.state.data) ?? false,
  })
}

export const useHealth = () => useApi<Health>(['health'], '/health/ready', { poll: () => 15000 })
export const useTeacherProfile = () => useApi<TeacherProfile>(['teacher-profile'], '/teacher/profile')
export const useCourses = () => useApi<Course[]>(keys.courses, '/classes')
export const useSkills = () => useApi<Concept[]>(['skills'], '/skills')
export const useStudents = (classId: string) => useApi<Student[]>(keys.students(classId), `/classes/${classId}/students`, { enabled: Boolean(classId) })
export const useActivityGrades = (id: string) => useApi<StudentActivityGrade[]>(keys.activityGrades(id), `/students/${id}/activity-grades`, { enabled: Boolean(id) })
export const useStudentOverview = (studentId: string) => useApi<StudentOverview>(keys.studentOverview(studentId), `/students/${studentId}/overview`, { enabled: Boolean(studentId) })
export const useCourseGroups = (classId: string) => useApi<CourseGroup[]>(keys.courseGroups(classId), `/classes/${classId}/groups`, { enabled: Boolean(classId) })
export const useAssessments = () => useApi<Assessment[]>(keys.assessments, '/assessments')
export const useExam = (id: string) => useApi<Exam>(keys.exam(id), `/assessments/${id}`, { enabled: Boolean(id) })
export const useSubmissions = (id: string) => useApi<Submission[]>(keys.submissions(id), `/assessments/${id}/submissions`, {
  enabled: Boolean(id),
  poll: items => items?.some(item => processing(item.processing_status)) ? 2000 : false,
})

export function useSave<T = unknown>(invalidate: (readonly string[])[] = []) {
  const { token } = useConnection()
  const query = useQueryClient()
  return useMutation({
    mutationFn: ({ path, method = 'POST', data }: { path: string; method?: string; data?: unknown }) =>
      writeJson<T>(path, token, method, data),
    onSuccess: async () => {
      await Promise.all(invalidate.map(queryKey => query.invalidateQueries({ queryKey })))
    },
  })
}
