from urllib.parse import urlencode

from .schemas import StudyResource


def khan(kind, title, path, focus):
    return StudyResource(kind=kind, title=title, publisher="Khan Academy",
                         url=f"https://es.khanacademy.org{path}", focus=focus)


FRACTION_SUM_VIDEO = khan(
    "video", "Sumar fracciones con denominadores diferentes",
    "/v/adding-fractions-with-unlike-denominators",
    "Fíjate en cómo se igualan los denominadores antes de sumar.",
)
EQUATION_REVIEW = khan(
    "lesson", "Repaso de ecuaciones de un paso",
    "/math/6-grado-innova-schools/x4950ce693411a6d9%3Acambio-y-relaciones/"
    "x4950ce693411a6d9%3Aintroduccion-a-las-ecuaciones/a/one-step-equation-review",
    "Observa cómo aplicar la misma operación en ambos lados mantiene la igualdad.",
)

BY_SKILL = {
    "trinomio_cuadrado_perfecto": (
        khan("video", "Factorizar cuadrados perfectos",
             "/math/algebra/polynomial-factorization/v/factoring-perfect-square-trinomials",
             "Mira cómo el término central permite reconocer un binomio al cuadrado en otros trinomios."),
        khan("lesson", "Cómo elegir el patrón de factorización",
             "/math/algebra/x2f8bb11595b61c86%3Aquadratics-multiplying-factoring/"
             "x2f8bb11595b61c86%3Afactor-quadratics-strategy/a/factoring-quadratics-in-any-form",
             "Lee las secciones de trinomios cuadrados perfectos y diferencia de cuadrados. Compara cuándo se cancela el término central."),
    ),
    "suma_numeros_naturales": (
        khan("lesson", "Suma y resta de números mayores que 1.000",
             "/math/arithmetic-home/addition-subtraction/add-sub-greater-1000",
             "Repasa cómo alinear cifras y reagrupar antes de comprobar una suma con una estimación."),
    ),
    "valor_posicional": (
        khan("lesson", "Valor posicional", "/math/arithmetic-home/arith-place-value",
             "Repasa cómo cambia el valor de una cifra según ocupe el lugar de las unidades, decenas o centenas."),
    ),
    "ecuaciones_primer_grado": (EQUATION_REVIEW,),
    "sentido_igualdad": (EQUATION_REVIEW,),
    "suma_fracciones": (FRACTION_SUM_VIDEO,),
    "fracciones_equivalentes": (
        khan("lesson", "Fracciones equivalentes", "/math/arithmetic-home/arith-review-fractions/equivalent-fractions-1",
             "Observa por qué multiplicar el numerador y el denominador por el mismo número conserva el valor."),
    ),
    "propiedad_distributiva": (
        khan("video", "Propiedad distributiva con variables",
             "/math/mat-8-basico-cl/xf0975509bbfc9db1%3Aexpresiones-algebraicas/"
             "xf0975509bbfc9db1%3Apropiedad-distributiva-aplicada-a-expresiones-algebraicas/v/distributive-property-with-variables-exercise",
             "Sigue cómo el factor multiplica a cada término dentro del paréntesis."),
    ),
    "traduccion_algebraica": (
        khan("video", "Modelar con ecuaciones de un solo paso",
             "/math/pre-algebra/pre-algebra-equations-expressions/pre-algebra-equation-word-problems/v/constructing-basic-equations-examples",
             "Identifica qué cantidad representa la incógnita y cómo escribir la relación del enunciado."),
    ),
    "multiplicacion": (
        khan("video", "Multiplicar números positivos y negativos", "/v/multiplying-positive-and-negative-numbers",
             "Compara el signo del producto cuando los factores tienen signos iguales o distintos."),
    ),
    "propiedades_potencias": (
        khan("video", "Propiedades de los exponentes",
             "/math/algebra/x2f8bb11595b61c86%3Arational-exponents-radicals/x2f8bb11595b61c86%3Aexponent-properties-review/v/multiplying-and-dividing-powers-with-integer-exponents",
             "Observa cuándo se suman los exponentes (misma base multiplicándose) y cuándo se multiplican (potencia de una potencia)."),
        khan("lesson", "Orden de las operaciones con exponentes",
             "/math/cc-sixth-grade-math/cc-6th-arithmetic-operations/cc-6th-order-of-operations/a/order-of-operations-review",
             "Repasa el orden correcto: paréntesis, potencias, multiplicación/división y sumas."),
    ),
}


def resources_for(skill_id):
    return list(BY_SKILL.get(skill_id, ()))


def resource_search(kind, topic):
    label = {"video": "video", "lesson": "lección", "course": "curso"}[kind]
    return StudyResource(
        kind=kind, title=f"Buscar {label} sobre {topic}", publisher="Búsqueda web",
        url="https://www.google.com/search?" + urlencode({"q": f"{label} educativo {topic} en español"}),
        focus="Elige un recurso que explique el tema con un ejemplo distinto y adecuado para el nivel.",
    )
