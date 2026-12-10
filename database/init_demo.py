import argparse
from datetime import date
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import select

from backend.app.config import get_settings
from backend.app.database import database
from backend.app.models import (
    DEMO_TEACHER_ID, Assessment, Base, Concept, ConceptRelation, Course, Question, Student, StudentActivityGrade,
    TeacherProfile,
)


COURSE_ID = "mat-sec-demo"
DEMO_STUDENTS = (
    ("Ana", "María", "Pérez", "López"),
    ("Luis", "Andrés", "Guamán", "Cedeño"),
    ("Sofía", "Valentina", "Ortega", "Ríos"),
    ("Mateo", "Sebastián", "Almeida", "Viteri"),
    ("Camila", "Fernanda", "Torres", "Mena"),
)

DEMO_ACTIVITIES = (
    (3, "Deber de operaciones con enteros", "homework", 10, (7, 6, 8, 5, 8)),
    (5, "Práctica de fracciones equivalentes", "classwork", 20, (13, 14, 16, 11, 17)),
    (8, "Deber de suma de fracciones", "homework", 10, (7.5, 6.5, 9, 6, 8)),
    (10, "Taller de términos semejantes", "classwork", 5, (3.5, 4, 4.5, 3.5, 4)),
    (13, "Deber de propiedad distributiva", "homework", 20, (16, 15, 18, 13, 17)),
    (16, "Modelado de un presupuesto", "project", 10, (8, 7, 9, 6.5, 9.5)),
    (18, "Taller de ecuaciones de primer grado", "classwork", 20, (17, 16, 17, 14, 18)),
    (21, "Deber de verificación de soluciones", "homework", 10, (9, 8, 8.5, 7, 9)),
    (24, "Proyecto de problemas cotidianos", "project", 100, (88, 79, 94, 74, 92)),
    (26, "Actividad de cierre de álgebra", "classwork", 20, (18, 17, 19, 15, 19)),
)

CONCEPTS = [
    ("general", "Sin clasificar", "Ejercicio sin habilidad específica.", "Revisa el procedimiento con el estudiante.", []),
    ("suma_numeros_naturales", "Suma de números naturales", "Sumar números naturales de una o más cifras y comprobar el resultado.",
     "Resuelve sumas de dos cifras explicando unidades y decenas; comprueba cada resultado con una estimación.",
     ["Obtiene un total incorrecto al sumar unidades y decenas.", "No comprueba si el resultado es razonable."]),
    ("valor_posicional", "Valor posicional", "Comprender el valor de unidades, decenas y centenas al operar con números naturales.",
     "Descompón sumandos en unidades y decenas y represéntalos con material base diez antes de sumar.",
     ["Confunde el valor de una cifra según su posición.", "Desalineación de unidades y decenas al sumar."]),
    ("ecuaciones_primer_grado", "Operaciones inversas", "Aislar la incógnita aplicando la misma operación en ambos miembros.",
     "Resuelve tres ecuaciones de un paso y anota la operación aplicada en cada miembro.",
     ["Suma un término en vez de restarlo para despejar."]),
    ("suma_fracciones", "Suma de fracciones", "Sumar fracciones con denominadores iguales o diferentes.",
     "Representa dos sumas de fracciones con tiras e identifica un denominador común.",
     ["Suma numeradores y denominadores directamente."]),
    ("propiedad_distributiva", "Propiedad distributiva", "Multiplicar cada término dentro del paréntesis.",
     "Desarrolla tres productos con paréntesis y subraya todos los términos multiplicados.",
     ["Multiplica solo el primer término del paréntesis."]),
    ("trinomio_cuadrado_perfecto", "Factorización de trinomios cuadrados perfectos",
     "Reconocer el término central de un cuadrado de binomio y comprobar los factores multiplicándolos.",
     "Desarrolla (x+3)² y (x+3)(x−3). Compara el término central y el signo del término independiente con x²+6x+9.",
     ["Usa factores conjugados y pierde el término central.", "No comprueba la factorización al expandir el producto."]),
    ("traduccion_algebraica", "Traducción verbal-algebraica", "Representar relaciones verbales con ecuaciones.",
     "Escribe una ecuación para tres enunciados y explica qué representa cada término.",
     ["Confunde el orden de las operaciones al traducir."]),
    ("fracciones_equivalentes", "Fracciones equivalentes", "Cambiar denominador y numerador por el mismo factor.",
     "Escribe dos fracciones equivalentes a 1/2 y a 1/3, y busca un denominador común.",
     ["Suma los denominadores en lugar de construir fracciones equivalentes."]),
    ("sentido_igualdad", "Conservación de la igualdad", "Mantener la equivalencia al transformar una igualdad.",
     "Identifica en qué pasos de dos ecuaciones se conserva el equilibrio.",
     ["Aplica una operación en un solo miembro."]),
    ("multiplicacion", "Multiplicación de enteros", "Calcular el producto entre dos enteros.",
     "Comprueba con grupos iguales los productos 3 × 2, 3 × 4 y sus variantes con signo.",
     ["Calcula incorrectamente el producto de dos enteros."]),
    ("propiedades_potencias", "Propiedades de potencias y jerarquía de operaciones",
     "Aplicar leyes de exponentes (producto de igual base, potencia de potencia, cociente) y orden de operaciones.",
     "Resuelve dos ejercicios combinados de potencias indicando qué propiedad aplicas en cada paso.",
     ["Multiplica los exponentes al multiplicar potencias de igual base en vez de sumarlos.",
      "Confunde a^n con a · n (por ejemplo 3² = 6)."]),
    ("comprension_teorica", "Dominio conceptual del tema evaluado",
     "Explicar con precisión los conceptos clave, causas o procesos solicitados en el tema.",
     "Redacta un esquema o resumen con los puntos esenciales del tema y compáralo con la respuesta esperada.",
     ["Omite conceptos clave del tema o presenta definiciones imprecisas."]),
]

RELATIONS = [
    ("suma_numeros_naturales", "valor_posicional"),
    ("suma_fracciones", "fracciones_equivalentes"),
    ("ecuaciones_primer_grado", "sentido_igualdad"),
    ("propiedad_distributiva", "multiplicacion"),
    ("trinomio_cuadrado_perfecto", "propiedad_distributiva"),
    ("traduccion_algebraica", "ecuaciones_primer_grado"),
]

QUESTIONS = [
    ("ecuaciones_primer_grado", "equation", "Resuelve 2x + 4 = 10.", "x = 3",
     "Resuelve 3x + 6 = 21.", "x = 5"),
    ("suma_fracciones", "numeric", "Calcula 1/2 + 1/3.", "5/6",
     "Calcula 1/3 + 1/4.", "7/12"),
    ("propiedad_distributiva", "expression", "Desarrolla 3(x + 2).", "3x + 6",
     "Desarrolla 4(x + 3).", "4x + 12"),
    ("traduccion_algebraica", "modeling", "Escribe una ecuación: el doble de x más 3 es igual a 11.", "2x + 3 = 11",
     "Escribe una ecuación: el triple de x menos 2 es igual a 10.", "3x - 2 = 10"),
]


def seed_activity_grades(session):
    student_ids = tuple(f"est-{index:02d}" for index in range(1, len(DEMO_STUDENTS) + 1))
    course_students = set(session.scalars(select(Student.id).where(
        Student.class_id == COURSE_ID, Student.id.in_(student_ids)
    )))
    grades = []
    for day, title, kind, max_score, scores in DEMO_ACTIVITIES:
        activity_date = date(2026, 11, day)
        for student_id, score in zip(student_ids, scores, strict=True):
            if student_id not in course_students:
                continue
            grade_id = uuid5(NAMESPACE_URL, f"fallaraiz:demo:actividad:{student_id}:{activity_date}")
            grades.append(StudentActivityGrade(
                id=grade_id, student_id=student_id, title=title, kind=kind, activity_date=activity_date,
                score=score, max_score=max_score, is_demo=True,
            ))
    if grades:
        existing_ids = set(session.scalars(select(StudentActivityGrade.id).where(
            StudentActivityGrade.id.in_([grade.id for grade in grades])
        )))
        session.add_all(grade for grade in grades if grade.id not in existing_ids)


def seed_concepts(session):
    for concept_id, name, description, activity, errors in CONCEPTS:
        if not session.get(Concept, concept_id):
            session.add(Concept(id=concept_id, name=name, description=description,
                                activity=activity, observable_errors=errors))
    session.flush()
    for target, prerequisite in RELATIONS:
        if not session.get(ConceptRelation, (target, prerequisite)):
            session.add(ConceptRelation(target_id=target, prerequisite_id=prerequisite))


def seed(session):
    if session.get(TeacherProfile, DEMO_TEACHER_ID) is None:
        session.add(TeacherProfile(
            id=DEMO_TEACHER_ID,
            display_name="Valeria Andrade Molina",
            role="Docente de Matemáticas",
            institution="Colegio Aula Horizonte",
            department="Matemáticas · Secundaria",
            email="valeria.andrade@example.org",
            phone_extension="204",
        ))
    seed_concepts(session)
    if not session.get(Course, COURSE_ID):
        session.add(Course(id=COURSE_ID, name="Matemáticas de secundaria · Demo",
                           subject="Matemáticas", teacher_id=DEMO_TEACHER_ID))
    session.flush()
    for index, names in enumerate(DEMO_STUDENTS, 1):
        student_id = f"est-{index:02d}"
        if not session.get(Student, student_id):
            session.add(Student(id=student_id, class_id=COURSE_ID,
                                display_name=" ".join(names), nombre1=names[0], nombre2=names[1],
                                apellido1=names[2], apellido2=names[3]))
        else:
            student = session.get(Student, student_id)
            if student.display_name == f"Estudiante {index:02d}":
                student.display_name = " ".join(names)
                student.nombre1, student.nombre2, student.apellido1, student.apellido2 = names

    ids = []
    for index, title in enumerate(("Diagnóstico inicial de Matemáticas", "Reevaluación de Matemáticas")):
        assessment = session.scalar(select(Assessment).where(Assessment.class_id == COURSE_ID,
                                                              Assessment.title == title))
        if assessment is None:
            assessment = Assessment(title=title, class_id=COURSE_ID, subject="Matemáticas",
                                    topic="Álgebra y aritmética", subtopic="Expresiones y ecuaciones",
                                    level="Secundaria", status="published",
                                    baseline_assessment_id=ids[0] if index else None)
            session.add(assessment)
            session.flush()
            for position, (skill, question_type, initial, answer, followup, next_answer) in enumerate(QUESTIONS, 1):
                session.add(Question(assessment_id=assessment.id, position=position,
                                     statement=followup if index else initial, question_type=question_type,
                                     max_score=2, expected_answer=next_answer if index else answer, skill=skill,
                                     rubric={"steps": ["Comprueba el resultado y muestra el procedimiento."],
                                             "partial_credit": False, "criteria": []}))
        ids.append(assessment.id)
    seed_activity_grades(session)
    return ids


def main():
    parser = argparse.ArgumentParser(description="Crea tablas y, opcionalmente, datos ficticios de FALLARAÍZ.")
    parser.add_argument("--seed", action="store_true")
    args = parser.parse_args()
    factory = database(get_settings())
    with factory.begin() as session:
        Base.metadata.create_all(session.connection())
        session.connection().exec_driver_sql(
            "ALTER TABLE assessments ADD COLUMN IF NOT EXISTS grade_scale DOUBLE PRECISION"
        )
        session.connection().exec_driver_sql(
            "ALTER TABLE assessments ADD COLUMN IF NOT EXISTS source_pdf_ref VARCHAR(500)"
        )
        session.connection().exec_driver_sql(
            "ALTER TABLE assessments ADD COLUMN IF NOT EXISTS configuration_version INTEGER NOT NULL DEFAULT 1"
        )
        session.connection().exec_driver_sql(
            "ALTER TABLE submissions ADD COLUMN IF NOT EXISTS graded_version INTEGER NOT NULL DEFAULT 0"
        )
        session.connection().exec_driver_sql(
            "ALTER TABLE submissions ALTER COLUMN file_ref TYPE VARCHAR(500)"
        )
        session.connection().exec_driver_sql(
            "ALTER TABLE recommendations ADD COLUMN IF NOT EXISTS study_meta JSON"
        )
        for column in ("nombre1", "nombre2", "apellido1", "apellido2"):
            session.connection().exec_driver_sql(
                f"ALTER TABLE students ADD COLUMN IF NOT EXISTS {column} VARCHAR(60) NOT NULL DEFAULT ''"
            )
        session.connection().exec_driver_sql(
            "ALTER TABLE students ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE"
        )
        session.connection().exec_driver_sql(
            "ALTER TABLE questions ADD COLUMN IF NOT EXISTS reference_image_ref VARCHAR(500)"
        )
        session.connection().exec_driver_sql(
            "ALTER TABLE questions ADD COLUMN IF NOT EXISTS reference_image_mime VARCHAR(30)"
        )
        demo_names = {f"est-{index:02d}": names for index, names in enumerate(DEMO_STUDENTS, 1)}
        for student in session.scalars(select(Student)).all():
            if student.id in demo_names and student.display_name.startswith("Estudiante "):
                names = demo_names[student.id]
                student.nombre1, student.nombre2, student.apellido1, student.apellido2 = names
                student.display_name = " ".join(names)
            elif not all((student.nombre1, student.nombre2, student.apellido1, student.apellido2)):
                parts = student.display_name.split()
                if len(parts) >= 4:
                    student.nombre1, student.nombre2, student.apellido1, student.apellido2 = parts[:4]
        session.connection().exec_driver_sql(
            "UPDATE submissions SET graded_version = assessments.configuration_version "
            "FROM assessments WHERE submissions.assessment_id = assessments.id "
            "AND submissions.processing_status IN ('completed', 'needs_review') AND submissions.graded_version = 0"
        )
        seed_concepts(session)
        if args.seed:
            baseline, followup = seed(session)
            print(f"Evaluación inicial: {baseline}\nReevaluación: {followup}")


if __name__ == "__main__":
    main()
