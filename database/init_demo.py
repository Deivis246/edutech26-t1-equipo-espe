import argparse

from sqlalchemy import select

from backend.app.config import get_settings
from backend.app.database import database
from backend.app.models import Assessment, Base, Concept, ConceptRelation, Course, Question, Student


COURSE_ID = "mat-sec-demo"

CONCEPTS = [
    ("ecuaciones_primer_grado", "Operaciones inversas", "Aislar la incógnita aplicando la misma operación en ambos miembros.",
     "Resuelve tres ecuaciones de un paso y anota la operación aplicada en cada miembro.",
     ["Suma un término en vez de restarlo para despejar."]),
    ("suma_fracciones", "Suma de fracciones", "Sumar fracciones con denominadores iguales o diferentes.",
     "Representa dos sumas de fracciones con tiras e identifica un denominador común.",
     ["Suma numeradores y denominadores directamente."]),
    ("propiedad_distributiva", "Propiedad distributiva", "Multiplicar cada término dentro del paréntesis.",
     "Desarrolla tres productos con paréntesis y subraya todos los términos multiplicados.",
     ["Multiplica solo el primer término del paréntesis."]),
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
]

RELATIONS = [
    ("suma_fracciones", "fracciones_equivalentes"),
    ("ecuaciones_primer_grado", "sentido_igualdad"),
    ("propiedad_distributiva", "multiplicacion"),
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


def seed(session):
    for concept_id, name, description, activity, errors in CONCEPTS:
        if not session.get(Concept, concept_id):
            session.add(Concept(id=concept_id, name=name, description=description,
                                activity=activity, observable_errors=errors))
    if not session.get(Course, COURSE_ID):
        session.add(Course(id=COURSE_ID, name="Matemáticas de secundaria · Demo",
                           subject="Matemáticas", teacher_id="docente-demo"))
    session.flush()

    for target, prerequisite in RELATIONS:
        if not session.get(ConceptRelation, (target, prerequisite)):
            session.add(ConceptRelation(target_id=target, prerequisite_id=prerequisite))
    for index in range(1, 6):
        student_id = f"est-{index:02d}"
        if not session.get(Student, student_id):
            session.add(Student(id=student_id, class_id=COURSE_ID, display_name=f"Estudiante {index:02d}"))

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
    return ids


def main():
    parser = argparse.ArgumentParser(description="Crea tablas y, opcionalmente, datos ficticios de FALLARAÍZ.")
    parser.add_argument("--seed", action="store_true")
    args = parser.parse_args()
    factory = database(get_settings())
    with factory.begin() as session:
        Base.metadata.create_all(session.connection())
        if args.seed:
            baseline, followup = seed(session)
            print(f"Evaluación inicial: {baseline}\nReevaluación: {followup}")


if __name__ == "__main__":
    main()
