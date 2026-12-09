from datetime import date, datetime, timezone
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, JSON, String, Text, UniqueConstraint
from sqlalchemy import DateTime
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


DEMO_TEACHER_ID = "docente-demo"


def now():
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class TeacherProfile(Base):
    __tablename__ = "teacher_profiles"

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    display_name: Mapped[str] = mapped_column(String(160))
    role: Mapped[str] = mapped_column(String(100))
    institution: Mapped[str] = mapped_column(String(160))
    department: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(254))
    phone_extension: Mapped[str] = mapped_column(String(12))


class Course(Base):
    __tablename__ = "classes"

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    subject: Mapped[str] = mapped_column(String(80))
    teacher_id: Mapped[str] = mapped_column(String(80))


class Student(Base):
    __tablename__ = "students"

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    class_id: Mapped[str] = mapped_column(ForeignKey("classes.id"), index=True)
    display_name: Mapped[str] = mapped_column(String(100))
    nombre1: Mapped[str] = mapped_column(String(60), default="")
    nombre2: Mapped[str] = mapped_column(String(60), default="")
    apellido1: Mapped[str] = mapped_column(String(60), default="")
    apellido2: Mapped[str] = mapped_column(String(60), default="")
    active: Mapped[bool] = mapped_column(default=True)


class StudentActivityGrade(Base):
    __tablename__ = "student_activity_grades"
    __table_args__ = (
        CheckConstraint("kind IN ('homework','classwork','project')"),
        CheckConstraint("max_score > 0 AND max_score <= 1000"),
        CheckConstraint("score >= 0 AND score <= max_score"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    student_id: Mapped[str] = mapped_column(ForeignKey("students.id"), index=True)
    title: Mapped[str] = mapped_column(String(160))
    kind: Mapped[str] = mapped_column(String(16))
    activity_date: Mapped[date]
    score: Mapped[float]
    max_score: Mapped[float]
    is_demo: Mapped[bool] = mapped_column(default=False)


class Concept(Base):
    __tablename__ = "knowledge_concepts"

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str] = mapped_column(Text)
    activity: Mapped[str] = mapped_column(Text)
    observable_errors: Mapped[list[str]] = mapped_column(JSON, default=list)


class ConceptRelation(Base):
    __tablename__ = "concept_relations"

    target_id: Mapped[str] = mapped_column(ForeignKey("knowledge_concepts.id"), primary_key=True)
    prerequisite_id: Mapped[str] = mapped_column(ForeignKey("knowledge_concepts.id"), primary_key=True)
    relation_type: Mapped[str] = mapped_column(String(40), default="se_apoya_en")


class Assessment(Base):
    __tablename__ = "assessments"
    __table_args__ = (CheckConstraint("status IN ('draft','published')"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    grade_scale: Mapped[float | None]
    class_id: Mapped[str] = mapped_column(ForeignKey("classes.id"), index=True)
    title: Mapped[str] = mapped_column(String(160))
    subject: Mapped[str] = mapped_column(String(80))
    topic: Mapped[str] = mapped_column(String(120))
    subtopic: Mapped[str] = mapped_column(String(120))
    level: Mapped[str] = mapped_column(String(80))
    status: Mapped[str] = mapped_column(String(15), default="draft")
    configuration_version: Mapped[int] = mapped_column(default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    baseline_assessment_id: Mapped[UUID | None] = mapped_column(ForeignKey("assessments.id"))
    source_pdf_ref: Mapped[str | None] = mapped_column(String(500), default=None)


class Question(Base):
    __tablename__ = "questions"
    __table_args__ = (
        UniqueConstraint("assessment_id", "position"),
        CheckConstraint("max_score > 0"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    assessment_id: Mapped[UUID] = mapped_column(ForeignKey("assessments.id"), index=True)
    position: Mapped[int]
    statement: Mapped[str] = mapped_column(Text)
    question_type: Mapped[str] = mapped_column(String(20))
    max_score: Mapped[float]
    expected_answer: Mapped[str] = mapped_column(Text)
    skill: Mapped[str] = mapped_column(ForeignKey("knowledge_concepts.id"))
    rubric: Mapped[dict] = mapped_column(JSON)
    rubric_version: Mapped[int] = mapped_column(default=1)
    reference_image_ref: Mapped[str | None] = mapped_column(String(500), default=None)
    reference_image_mime: Mapped[str | None] = mapped_column(String(30), default=None)


class Submission(Base):
    __tablename__ = "submissions"
    __table_args__ = (
        UniqueConstraint("assessment_id", "student_id"),
        CheckConstraint("processing_status IN ('pending','processing','completed','needs_review','failed')"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    assessment_id: Mapped[UUID] = mapped_column(ForeignKey("assessments.id"), index=True)
    student_id: Mapped[str] = mapped_column(ForeignKey("students.id"))
    source: Mapped[str] = mapped_column(String(20))
    file_ref: Mapped[str | None] = mapped_column(String(500))
    file_mime: Mapped[str | None] = mapped_column(String(30))
    typed_answers: Mapped[list] = mapped_column(JSON, default=list)
    processing_status: Mapped[str] = mapped_column(String(20), default="pending")
    failure: Mapped[str | None] = mapped_column(Text)
    attempt_id: Mapped[UUID] = mapped_column(default=uuid4)
    graded_version: Mapped[int] = mapped_column(default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Analysis(Base):
    __tablename__ = "answer_analysis"
    __table_args__ = (
        UniqueConstraint("submission_id", "question_id"),
        CheckConstraint("score IS NULL OR (score >= 0 AND score <= max_score)"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    submission_id: Mapped[UUID] = mapped_column(ForeignKey("submissions.id"), index=True)
    question_id: Mapped[UUID] = mapped_column(ForeignKey("questions.id"))
    recognized_text: Mapped[str] = mapped_column(Text)
    corrected_text: Mapped[str | None] = mapped_column(Text)
    score: Mapped[float | None]
    max_score: Mapped[float]
    confidence: Mapped[float | None]
    review_required: Mapped[bool]
    skill: Mapped[str] = mapped_column(ForeignKey("knowledge_concepts.id"))
    error_category: Mapped[str | None] = mapped_column(String(40))
    evidence: Mapped[str] = mapped_column(Text)
    criteria_results: Mapped[list] = mapped_column(JSON, default=list)
    rubric_version: Mapped[int]
    engine_version: Mapped[str] = mapped_column(String(30))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    teacher_note: Mapped[str | None] = mapped_column(Text)


class Finding(Base):
    __tablename__ = "findings"
    __table_args__ = (
        UniqueConstraint("analysis_id", "finding_type", "concept_id", "step"),
        CheckConstraint("status IN ('proposed','pending_review','accepted','rejected','needs_more_evidence')"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    analysis_id: Mapped[UUID] = mapped_column(ForeignKey("answer_analysis.id"), index=True)
    finding_type: Mapped[str] = mapped_column(String(40))
    concept_id: Mapped[str] = mapped_column(ForeignKey("knowledge_concepts.id"))
    step: Mapped[str] = mapped_column(Text)
    observed_issue: Mapped[str] = mapped_column(Text)
    relationship: Mapped[str | None] = mapped_column(String(40))
    confidence: Mapped[float | None]
    verification_activity: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(25), default="pending_review")
    teacher_note: Mapped[str | None] = mapped_column(Text)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Group(Base):
    __tablename__ = "groups"
    __table_args__ = (
        UniqueConstraint("assessment_id", "skill_id"),
        CheckConstraint("status IN ('proposed','approved','rejected')"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    assessment_id: Mapped[UUID] = mapped_column(ForeignKey("assessments.id"), index=True)
    skill_id: Mapped[str] = mapped_column(ForeignKey("knowledge_concepts.id"))
    label: Mapped[str] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(12), default="proposed")


class GroupMember(Base):
    __tablename__ = "group_members"

    group_id: Mapped[UUID] = mapped_column(ForeignKey("groups.id"), primary_key=True)
    student_id: Mapped[str] = mapped_column(ForeignKey("students.id"), primary_key=True)


class Recommendation(Base):
    __tablename__ = "recommendations"
    __table_args__ = (CheckConstraint("status IN ('proposed','approved','rejected')"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    group_id: Mapped[UUID] = mapped_column(ForeignKey("groups.id"), unique=True)
    title: Mapped[str] = mapped_column(String(180))
    objective: Mapped[str] = mapped_column(Text)
    activity: Mapped[str] = mapped_column(Text)
    rationale: Mapped[str] = mapped_column(Text)
    study_meta: Mapped[dict | None] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(String(12), default="proposed")


class Intervention(Base):
    __tablename__ = "interventions"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    recommendation_id: Mapped[UUID] = mapped_column(ForeignKey("recommendations.id"), index=True)
    date_applied: Mapped[date]
    notes: Mapped[str] = mapped_column(Text)
    participant_ids: Mapped[list[str]] = mapped_column(JSON)
