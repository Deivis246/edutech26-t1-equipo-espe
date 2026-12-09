from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_serializer, model_validator

from .math_notation import clean_procedure_steps, strip_continuation_equals


ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
OptionalName = Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)]
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
AnswerText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
Code = Annotated[str, StringConstraints(pattern=r"^[a-zA-Z0-9_.-]{1,80}$")]
Confidence = Annotated[float, Field(ge=0, le=1)]
Points = Annotated[float, Field(gt=0, le=1000)]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)


class TeacherProfileView(Model):
    display_name: str
    role: str
    institution: str
    department: str
    email: str
    phone_extension: str


class CourseView(Model):
    id: str
    name: str
    subject: str
    teacher_id: str


class CourseInput(Model):
    name: Annotated[ShortText, Field(max_length=160)]
    subject: Annotated[ShortText, Field(max_length=80)]


class StudentInput(Model):
    nombre1: Annotated[ShortText, Field(max_length=60)]
    nombre2: OptionalName = ""
    apellido1: Annotated[ShortText, Field(max_length=60)]
    apellido2: OptionalName = ""


class StudentStatusInput(Model):
    active: bool


class StudentView(Model):
    id: str
    class_id: str
    display_name: str
    nombre1: str
    nombre2: str
    apellido1: str
    apellido2: str
    active: bool = True


class ConceptFields(Model):
    name: Annotated[ShortText, Field(max_length=120)]
    description: Text
    activity: Text
    observable_errors: list[ShortText] = Field(default_factory=list, max_length=20)


class ConceptView(ConceptFields):
    id: Code


class RelationInput(Model):
    relation_type: Literal["se_apoya_en", "requiere", "es_parte_de", "se_evidencia_mediante"]


class ClassificationInput(Model):
    statement: Text
    topic: ShortText | None = None
    level: ShortText | None = None


class ClassificationDraft(Model):
    skill_id: Code
    reason: ShortText


class ClassificationDrafts(BaseModel):
    suggestions: list[ClassificationDraft]


class ClassificationSuggestion(ClassificationDraft):
    prerequisites: list[ConceptView]


class Criterion(Model):
    label: ShortText
    expected_step: Text
    points: Points
    match_rule: Literal["step", "equivalent"] = "step"


class Rubric(Model):
    problem: AnswerText = ""
    answer_points: float | None = Field(default=None, ge=0, le=1000)
    steps: list[Text] = Field(default_factory=list, max_length=100)
    partial_credit: bool = False
    criteria: list[Criterion] = Field(default_factory=list, max_length=12)

    @field_serializer("steps", when_used="json")
    def serialize_steps(self, steps: list[str]) -> list[str]:
        return clean_procedure_steps(steps)


class QuestionInput(Model):
    statement: Text
    question_type: Literal["open_response", "numeric", "expression", "equation", "modeling", "theoretical"] = "open_response"
    max_score: Points
    expected_answer: Text
    skill: Code
    rubric: Rubric = Field(default_factory=Rubric)

    @model_validator(mode="after")
    def validate_rubric(self):
        weight = self.rubric.answer_points
        if weight is not None:
            if weight > self.max_score or (weight < self.max_score and not self.rubric.steps):
                raise ValueError("Revisa los pesos e incluye el procedimiento que se calificará.")
            if self.rubric.criteria:
                raise ValueError("Esta pregunta usa ponderación global.")
        if sum(item.points for item in self.rubric.criteria) > self.max_score + 1e-8:
            raise ValueError("Los puntos de la rúbrica superan el puntaje de la pregunta.")
        return self


class QuestionPhotoDraft(Model):
    statement: str = ""
    problem: str = ""
    question_type: Literal["open_response", "numeric", "expression", "equation", "modeling"] | None = None
    expected_answer: str = ""
    procedure: str = ""
    answer_points: str = ""
    procedure_points: str = ""
    source: Literal["local_ocr"] = "local_ocr"


class TheoreticalPhotoDraft(Model):
    statement: AnswerText = ""
    expected_answer: AnswerText = ""
    max_score: Points | None = None


class QuestionView(QuestionInput):
    id: UUID
    assessment_id: UUID
    position: int
    rubric_version: int
    reference_image_url: str | None = None

    @field_serializer("expected_answer", when_used="json")
    def serialize_expected_answer(self, answer: str) -> str:
        return answer if self.question_type == "theoretical" else strip_continuation_equals(answer)


class AssessmentInput(Model):
    grade_scale: Points | None = None
    class_id: Code
    title: ShortText
    subject: Annotated[ShortText, Field(max_length=80)] = "Matemáticas"
    topic: Annotated[ShortText, Field(max_length=120)]
    subtopic: Annotated[ShortText, Field(max_length=120)] | None = None
    level: Annotated[ShortText, Field(max_length=80)]


class AssessmentSummary(Model):
    grade_scale: float | None
    id: UUID
    class_id: str
    title: str
    subject: str
    topic: str
    subtopic: str
    level: str
    status: Literal["draft", "published"]
    created_at: datetime
    baseline_assessment_id: UUID | None
    source_pdf_url: str | None = None


class AssessmentView(AssessmentSummary):
    questions: list[QuestionView]


class BaselineInput(Model):
    baseline_assessment_id: UUID


class TypedAnswer(Model):
    question_id: UUID
    text: AnswerText = ""


class SubmissionInput(Model):
    assessment_id: UUID
    student_id: Code
    answers: list[TypedAnswer] = Field(min_length=1, max_length=30)


class SubmissionView(Model):
    id: UUID
    assessment_id: UUID
    student_id: str
    source: Literal["typed", "file"]
    processing_status: Literal["pending", "processing", "completed", "needs_review", "failed"]
    failure: str | None
    submitted_at: datetime
    file_url: str | None = None
    total_score: float | None = None
    max_score: float | None = None
    needs_regrade: bool = False


class OCRAnswer(TypedAnswer):
    confidence: Confidence
    ambiguous: bool


class OCRResult(BaseModel):
    answers: list[OCRAnswer]


class CriterionResult(Model):
    label: str
    status: Literal["verified", "not_verified", "covered_by_final_answer"]
    points: float | None
    evidence: str | None


class AnalysisView(Model):
    id: UUID
    submission_id: UUID
    question_id: UUID
    recognized_text: str
    corrected_text: str | None
    score: float | None
    max_score: float
    confidence: float | None
    review_required: bool
    skill: str
    error_category: str | None
    evidence: str
    criteria_results: list[CriterionResult]
    rubric_version: int
    engine_version: str
    reviewed_at: datetime | None
    teacher_note: str | None


class AnalysisReview(Model):
    corrected_text: AnswerText | None = None
    score: float | None = Field(default=None, ge=0)
    note: Text | None = None


class SubmissionAnalysis(Model):
    submission: SubmissionView
    total_score: float | None
    max_score: float
    results: list[AnalysisView]


class FindingProposal(Model):
    question_id: UUID
    concept_id: Code
    step: Text
    observed_issue: Text
    confidence: Confidence
    finding_type: Literal["expected_skill_gap", "additional_prerequisite_gap"] | None = None


class FindingProposals(BaseModel):
    findings: list[FindingProposal]


class FindingEvidence(Model):
    question_id: UUID
    step: str
    observed_issue: str


class StudyResource(Model):
    kind: Literal["video", "lesson", "course"]
    title: str
    publisher: str
    url: str
    focus: str


class FindingView(Model):
    id: UUID
    analysis_id: UUID
    student_id: str
    finding_type: Literal["expected_skill_gap", "additional_prerequisite_gap"]
    concept_id: str
    label: str
    evidence: FindingEvidence
    resources: list[StudyResource] = Field(default_factory=list)
    relationship: str | None
    confidence: float | None
    verification_activity: str
    status: Literal["proposed", "pending_review", "accepted", "rejected", "needs_more_evidence"]
    teacher_note: str | None
    decided_at: datetime | None


class FindingDecision(Model):
    status: Literal["accepted", "rejected", "pending_review", "needs_more_evidence"]
    note: Text | None = None


class GroupView(Model):
    id: UUID
    assessment_id: UUID
    skill_id: str
    label: str
    status: Literal["proposed", "approved", "rejected"]
    student_ids: list[str]
    evidence_count: int


class GroupDecision(Model):
    status: Literal["proposed", "approved", "rejected"]
    student_ids: list[Code] | None = Field(default=None, min_length=1, max_length=100)


class DiagnosisSkill(Model):
    pending: int
    accepted: int


class DiagnosisView(Model):
    assessment_id: UUID
    findings: list[FindingView]
    groups: list[GroupView]
    skills: dict[str, DiagnosisSkill]


class RecommendationView(Model):
    id: UUID
    group_id: UUID
    skill: str
    topic: str
    title: str
    objective: str
    activity: str
    rationale: str
    evidence: list[FindingEvidence] = Field(default_factory=list)
    resources: list[StudyResource] = Field(default_factory=list)
    source: Literal["gemini", "xai", "groq", "openrouter", "openai", "local", "teacher", "legacy"]
    can_regenerate: bool = False
    status: Literal["proposed", "approved", "rejected"]
    requires_teacher_approval: bool


class StudyAdvice(Model):
    topic: ShortText
    objective: Text
    rationale: Text
    activity: Text
    resource_kind: Literal["video", "lesson", "course"]
    resource_query: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=120,
                                                     pattern=r"^[\p{L}\p{N}\s(),.+-]+$")]


class RecommendationEdit(Model):
    title: ShortText
    objective: Text
    activity: Text
    rationale: Text


class InterventionInput(Model):
    recommendation_id: UUID
    date_applied: date
    notes: Text
    participant_ids: list[Code] = Field(min_length=1, max_length=100)


class InterventionView(InterventionInput):
    id: UUID


class SkillProgress(Model):
    skill: str
    baseline_pct: float
    followup_pct: float
    delta_pp: float
    matched_students: int


class StudentProgress(Model):
    student_id: str
    skills: list[SkillProgress]


class GroupProgress(Model):
    group_id: UUID
    skill: str
    skills: list[SkillProgress]


class Comparison(Model):
    baseline_assessment_id: UUID
    followup_assessment_id: UUID
    comparability: Literal["equivalent_skills", "partially_comparable", "not_comparable"]
    baseline_only_skills: list[str]
    followup_only_skills: list[str]
    skills_without_paired_results: list[str]
    skills: list[SkillProgress]
    students: list[StudentProgress]
    groups: list[GroupProgress]
    note: str


class StudentActivityGradeInput(Model):
    title: ShortText
    kind: Literal["homework", "classwork", "project"]
    activity_date: date
    score: Annotated[float, Field(ge=0, le=1000)]
    max_score: Points

    @model_validator(mode="after")
    def validate_score(self):
        if self.score > self.max_score:
            raise ValueError("La nota no puede superar el puntaje máximo.")
        return self


class StudentActivityGradeView(StudentActivityGradeInput):
    id: UUID
    is_demo: bool


class StudentSubmissionSummary(Model):
    submission_id: UUID
    assessment_id: UUID
    assessment_title: str
    submitted_at: datetime
    processing_status: Literal["pending", "processing", "completed", "needs_review", "failed"]
    total_score: float | None
    max_score: float
    pct: float | None


class StudentSkillSnapshot(Model):
    skill_id: str
    skill_name: str
    average_pct: float
    attempts: int
    baseline_pct: float | None = None
    followup_pct: float | None = None
    delta_pp: float | None = None


class StudentGroupSummary(Model):
    group_id: UUID
    assessment_id: UUID
    assessment_title: str
    skill_id: str
    skill_name: str
    label: str
    status: Literal["proposed", "approved", "rejected"]


class StudentFindingSummary(Model):
    id: UUID
    assessment_id: UUID
    assessment_title: str
    concept_id: str
    concept_name: str
    finding_type: Literal["expected_skill_gap", "additional_prerequisite_gap"]
    observed_issue: str
    step: str
    status: Literal["proposed", "pending_review", "accepted", "rejected", "needs_more_evidence"]


class StudentInterventionSummary(Model):
    id: UUID
    date_applied: date
    title: str
    notes: str


class StudentOverview(Model):
    student: StudentView
    assessments_total: int
    completed_submissions: int
    average_pct: float | None
    submissions: list[StudentSubmissionSummary]
    skills: list[StudentSkillSnapshot]
    findings: list[StudentFindingSummary]
    groups: list[StudentGroupSummary]
    interventions: list[StudentInterventionSummary]


class CourseGroupMember(Model):
    id: str
    display_name: str
    active: bool


class CourseGroupView(Model):
    id: UUID
    assessment_id: UUID
    assessment_title: str
    skill_id: str
    skill_name: str
    label: str
    status: Literal["proposed", "approved", "rejected"]
    evidence_count: int
    interventions_count: int
    members: list[CourseGroupMember]


class AssistantHistoryItem(Model):
    role: Literal["user", "assistant"]
    text: Text


class ChartSeries(Model):
    name: ShortText
    values: list[float]


class AssistantChart(Model):
    type: Literal["bar", "grouped_bar", "line"]
    title: ShortText
    subtitle: str | None = None
    unit: str = "%"
    labels: list[str]
    series: list[ChartSeries]


class AssistantLLMResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")
    answer: str
    chart: AssistantChart | None = None


class AssistantChatRequest(Model):
    class_id: Code
    student_id: Code | None = None
    message: Text
    history: list[AssistantHistoryItem] = Field(default_factory=list, max_length=12)
    input_mode: Literal["text", "voice"] = "text"


class AssistantChatResponse(Model):
    answer: str
    chart: AssistantChart | None = None
    provider_used: str
    input_mode: Literal["text", "voice"]
