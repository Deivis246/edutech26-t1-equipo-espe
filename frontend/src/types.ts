export type Course = { id: string; name: string; subject: string; teacher_id: string }
export type TeacherProfile = {
  display_name: string
  role: string
  institution: string
  department: string
  email: string
  phone_extension: string
}
export type Student = {
  id: string; class_id: string; nombre1: string; nombre2: string; apellido1: string; apellido2: string; display_name: string; active: boolean
}
export type Concept = { id: string; name: string; description: string; activity: string; observable_errors: string[] }
export type SkillSuggestion = { skill_id: string; reason: string; prerequisites: Concept[] }

export type AssessmentInput = {
  grade_scale?: number | null
  class_id: string
  title: string
  subject: string
  topic: string
  subtopic: string | null
  level: string
}
export type Assessment = AssessmentInput & {
  id: string
  status: 'draft' | 'published'
  created_at: string
  baseline_assessment_id: string | null
  source_pdf_url?: string | null
}
export type Criterion = { label: string; expected_step: string; points: number; match_rule: 'step' | 'equivalent' }
export type MathQuestionType = 'open_response' | 'numeric' | 'expression' | 'equation' | 'modeling'
export type QuestionType = MathQuestionType | 'theoretical'
export type QuestionInput = {
  statement: string
  question_type: QuestionType
  expected_answer: string
  max_score: number
  skill: string
  rubric: { problem?: string; answer_points?: number | null; steps: string[]; partial_credit: boolean; criteria: Criterion[] }
}
export type QuestionPhotoDraft = {
  statement: string
  problem: string
  question_type: QuestionType | null
  expected_answer: string
  procedure: string
  answer_points: string
  procedure_points: string
  source: 'local_ocr'
}
export type TheoreticalPhotoDraft = { statement: string; expected_answer: string; max_score: number | null }
export type Question = QuestionInput & {
  id: string; assessment_id: string; position: number; rubric_version: number; reference_image_url?: string | null
}
export type Exam = Assessment & { questions: Question[] }

export type Processing = 'pending' | 'processing' | 'completed' | 'needs_review' | 'failed'
export type Submission = {
  id: string; assessment_id: string; student_id: string; source: 'typed' | 'file'; processing_status: Processing
  failure: string | null; submitted_at: string; file_url: string | null; total_score: number | null; max_score: number | null
  needs_regrade: boolean
}
export type QuestionAnalysis = {
  id: string; question_id: string; recognized_text: string; corrected_text: string | null
  score: number | null; max_score: number; confidence: number | null; review_required: boolean
  evidence: string; error_category: string | null; teacher_note: string | null; rubric_version: number
  criteria_results: { label: string; status: string; points: number | null; evidence: string | null }[]
}
export type Analysis = { submission: Submission; total_score: number | null; max_score: number; results: QuestionAnalysis[] }
export type EvidenceStatus = 'proposed' | 'pending_review' | 'accepted' | 'rejected' | 'needs_more_evidence'
export type StudyResource = { kind: 'video' | 'lesson' | 'course'; title: string; publisher: string; url: string; focus: string }
export type Finding = {
  id: string; student_id: string; concept_id: string; label: string
  finding_type: 'expected_skill_gap' | 'additional_prerequisite_gap'
  evidence: { question_id: string; step: string; observed_issue: string }
  resources: StudyResource[]
  relationship: string | null; confidence: number | null; status: EvidenceStatus
  verification_activity: string; teacher_note: string | null
}
export type Approval = 'proposed' | 'approved' | 'rejected'
export type Group = {
  id: string; skill_id: string; label: string; status: Approval; student_ids: string[]; evidence_count: number
}
export type Diagnosis = { findings: Finding[]; groups: Group[]; skills: Record<string, { pending: number; accepted: number }> }
export type ActivityInput = { title: string; objective: string; activity: string; rationale: string }
export type Recommendation = ActivityInput & {
  id: string; group_id: string; skill: string; status: Approval; topic: string
  evidence: Finding['evidence'][]; resources: StudyResource[]
  source: 'gemini' | 'xai' | 'groq' | 'openrouter' | 'openai' | 'local' | 'teacher' | 'legacy'; can_regenerate: boolean
}
export type Intervention = { id: string; recommendation_id: string; date_applied: string; notes: string; participant_ids: string[] }
export type SkillProgress = { skill: string; baseline_pct: number; followup_pct: number; delta_pp: number; matched_students: number }
export type Comparison = {
  baseline_assessment_id: string; followup_assessment_id: string
  comparability: 'equivalent_skills' | 'partially_comparable' | 'not_comparable'
  baseline_only_skills: string[]; followup_only_skills: string[]; skills_without_paired_results: string[]
  skills: SkillProgress[]
  students: { student_id: string; skills: SkillProgress[] }[]
  groups: { group_id: string; skill: string; skills: SkillProgress[] }[]
  note: string
}
export type Health = { status: 'ok'; ai_mode: 'demo' | 'provider'; orchestrator: 'local' | 'n8n'; ai_providers?: string[] }

export type StudentSubmissionSummary = {
  submission_id: string; assessment_id: string; assessment_title: string; submitted_at: string
  processing_status: Processing; total_score: number | null; max_score: number; pct: number | null
}
export const activityKindLabels = { homework: 'Deber', classwork: 'Actividad en clase', project: 'Proyecto' } as const
export type StudentActivityGradeInput = {
  title: string; kind: keyof typeof activityKindLabels; activity_date: string; score: number; max_score: number
}
export type StudentActivityGrade = StudentActivityGradeInput & { id: string; is_demo: boolean }
export type StudentSkillSnapshot = {
  skill_id: string; skill_name: string; average_pct: number; attempts: number
  baseline_pct: number | null; followup_pct: number | null; delta_pp: number | null
}
export type StudentGroupSummary = {
  group_id: string; assessment_id: string; assessment_title: string; skill_id: string; skill_name: string
  label: string; status: Approval
}
export type StudentFindingSummary = {
  id: string; assessment_id: string; assessment_title: string; concept_id: string; concept_name: string
  finding_type: 'expected_skill_gap' | 'additional_prerequisite_gap'; observed_issue: string; step: string; status: EvidenceStatus
}
export type StudentInterventionSummary = { id: string; date_applied: string; title: string; notes: string }
export type StudentOverview = {
  student: Student; assessments_total: number; completed_submissions: number; average_pct: number | null
  submissions: StudentSubmissionSummary[]; skills: StudentSkillSnapshot[]; findings: StudentFindingSummary[]
  groups: StudentGroupSummary[]; interventions: StudentInterventionSummary[]
}

export type CourseGroupMember = { id: string; display_name: string; active: boolean }
export type CourseGroup = {
  id: string; assessment_id: string; assessment_title: string; skill_id: string; skill_name: string
  label: string; status: Approval; evidence_count: number; interventions_count: number; members: CourseGroupMember[]
}

export type ChartSeries = { name: string; values: number[] }
export type AssistantChart = {
  type: 'bar' | 'grouped_bar' | 'line'; title: string; subtitle?: string | null; unit: string
  labels: string[]; series: ChartSeries[]
}
export type AssistantHistoryItem = { role: 'user' | 'assistant'; text: string }
export type AssistantChatRequest = {
  class_id: string; student_id?: string | null; message: string; history: AssistantHistoryItem[]; input_mode: 'text' | 'voice'
}
export type AssistantChatResponse = {
  answer: string; chart: AssistantChart | null; provider_used: string; input_mode: 'text' | 'voice'
}
