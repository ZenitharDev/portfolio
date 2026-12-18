# -*- coding: utf-8 -*-
"""
Lee y escribe content/*.toml sin perder comentarios ni formato.

La interfaz manda el proyecto entero como JSON. Acá se compara campo por
campo con el archivo y solo se toca lo que cambió: si nada cambió, el archivo
queda byte por byte igual.

Reglas al guardar:
  - Un campo vacío ("", [], false o null) se borra del archivo.
  - Las claves que la interfaz no conoce no se tocan nunca.
  - Los textos largos se escriben como  \"\"\"...\"\"\"  igual que a mano.
  - En las listas de bloques ([[seccion]], [[boton]], ...) cada ítem trae
    "_i", su posición original. Así se reordenan moviendo las tablas
    existentes, con sus comentarios adentro.
"""

import copy
import os
import re
import tempfile
import tomllib
import unicodedata

import tomlkit
from tomlkit.items import AoT, String, StringType, Table, Trivia

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONTENT = os.path.join(ROOT, "content")
PLANTILLA = os.path.join(CONTENT, "_PLANTILLA.toml")

# Textos que se escriben siempre como bloque de varias líneas.
LARGOS = {"resumen", "descripcion", "intro", "impacto_texto"}

# Las claves que van multilínea cuando son listas de textos.
LISTAS_MULTILINEA = {"lista"}

# Orden de los bloques de primer nivel, para insertar uno nuevo en su lugar.
ORDEN_BLOQUES = ["hero", "boton", "panel", "aviso", "seccion"]

OBLIGATORIOS = ("titulo", "categoria", "portada", "resumen")


class ErrorDatos(Exception):
    pass


# ------------------------------------------------------------------ archivos

def ruta(slug):
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", slug or ""):
        raise ErrorDatos("Nombre de proyecto inválido: %r" % slug)
    return os.path.join(CONTENT, slug + ".toml")


def slugs():
    return sorted(f[:-5] for f in os.listdir(CONTENT)
                  if f.endswith(".toml") and not f.startswith("_"))


def leer_texto(slug):
    with open(ruta(slug), encoding="utf-8", newline="") as f:
        return f.read()


def escribir_texto(destino, texto):
    """Escritura atómica: temporal en la misma carpeta y después renombrar."""
    carpeta = os.path.dirname(destino)
    fd, tmp = tempfile.mkstemp(dir=carpeta, prefix=".tmp-", suffix=".toml")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as f:
            f.write(texto)
        os.replace(tmp, destino)
    except BaseException:
        if os.path.exists(tmp):
            os.remove(tmp)
        raise


def slugificar(texto):
    s = unicodedata.normalize("NFKD", texto or "")
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s or "proyecto"


# ------------------------------------------------------------- hacia la UI

def _anotar(v):
    """Agrega "_i" (posición original) a cada ítem de las listas de tablas."""
    if isinstance(v, dict):
        return {k: _anotar(x) for k, x in v.items()}
    if isinstance(v, list):
        if v and all(isinstance(x, dict) for x in v):
            return [dict(_anotar(x), _i=i) for i, x in enumerate(v)]
        return [_anotar(x) for x in v]
    return v


def cargar(slug):
    texto = leer_texto(slug)
    try:
        tomllib.loads(texto)
    except tomllib.TOMLDecodeError as e:
        raise ErrorDatos("Error de formato en content/%s.toml: %s" % (slug, e))
    datos = tomlkit.parse(texto).unwrap()
    return _anotar(datos)


def resumen_proyectos():
    lista = []
    for s in slugs():
        try:
            d = tomllib.loads(leer_texto(s))
            lista.append({"slug": s, "titulo": d.get("titulo", s),
                          "portada": d.get("portada", ""),
                          "orden": d.get("orden", 999), "error": None})
        except tomllib.TOMLDecodeError as e:
            lista.append({"slug": s, "titulo": s, "portada": "",
                          "orden": 999, "error": str(e)})
    lista.sort(key=lambda p: (p["orden"], p["slug"]))
    return lista


# -------------------------------------------------------- desde la UI: merge

def _vacio(v):
    if v is None or v is False:
        return True
    if isinstance(v, str):
        return not v.strip()
    if isinstance(v, (list, dict)):
        return len(v) == 0
    return False


def _texto_largo(valor):
    """\"\"\"\\n<texto>\\n\"\"\" tal como están escritos los archivos a mano."""
    crudo = valor.replace("\\", "\\\\").replace('"""', '""\\"')
    return String(StringType.MLB, valor + "\n", "\n" + crudo + "\n", Trivia())


def _nuevo_texto(clave, valor):
    if clave in LARGOS or "\n" in valor:
        return _texto_largo(valor)
    return tomlkit.string(valor)


def _insertar(contenedor, clave, item, es_doc):
    """Pone un bloque nuevo en su lugar: [panel] antes de [[seccion]], etc."""
    if es_doc and clave in ORDEN_BLOQUES:
        despues = ORDEN_BLOQUES[ORDEN_BLOQUES.index(clave) + 1:]
        claves = [k.key if k is not None else None for k, _ in contenedor.body]
        for i, k in enumerate(claves):
            if k in despues:
                contenedor._insert_at(i, clave, item)
                return
    contenedor[clave] = item


def _fusionar_tabla(tabla, datos, es_doc=False):
    for clave, valor in datos.items():
        if clave.startswith("_"):
            continue
        actual = tabla.get(clave)

        if _vacio(valor):
            if clave in tabla:
                del tabla[clave]
            continue

        if isinstance(valor, dict):
            if isinstance(actual, Table):
                _fusionar_tabla(actual, valor)
                if len(actual) == 0:
                    del tabla[clave]
            else:
                nueva = tomlkit.table()
                _fusionar_tabla(nueva, valor)
                if len(nueva):
                    nueva.add(tomlkit.nl())
                    _insertar(tabla, clave, nueva, es_doc)
            continue

        if isinstance(valor, list) and any(isinstance(x, dict) for x in valor):
            _fusionar_aot(tabla, clave, [x for x in valor if isinstance(x, dict)], es_doc)
            continue

        if isinstance(valor, list):
            limpia = []
            for x in valor:
                if isinstance(x, str):
                    x = x.strip()
                    if not x:
                        continue
                limpia.append(x)
            if not limpia:
                if clave in tabla:
                    del tabla[clave]
                continue
            if actual is not None and _desenvolver(actual) == limpia:
                continue
            arr = tomlkit.array()
            arr.extend(limpia)
            if clave in LISTAS_MULTILINEA:
                arr.multiline(True)
            tabla[clave] = arr
            continue

        if isinstance(valor, bool):
            if actual is not True:
                tabla[clave] = True
            continue

        if isinstance(valor, (int, float)):
            if _desenvolver(actual) != valor or isinstance(_desenvolver(actual), bool):
                tabla[clave] = valor
            continue

        if isinstance(valor, str):
            nuevo = valor.strip().replace("\r\n", "\n")
            if isinstance(actual, str) and str(actual).replace("\r\n", "\n").strip() == nuevo:
                continue
            tabla[clave] = _nuevo_texto(clave, nuevo)
            continue

        raise ErrorDatos("No sé guardar el campo %r" % clave)


def _desenvolver(v):
    return v.unwrap() if hasattr(v, "unwrap") else v


def _fusionar_aot(tabla, clave, items, es_doc):
    actual = tabla.get(clave)
    viejas = list(actual) if isinstance(actual, AoT) else []
    usadas = set()
    nuevas = []
    for item in items:
        i = item.get("_i")
        if isinstance(i, int) and 0 <= i < len(viejas) and i not in usadas:
            t = viejas[i]
            usadas.add(i)
        else:
            t = tomlkit.table()
        _fusionar_tabla(t, item)
        if len(t) == 0:
            continue
        nuevas.append(t)

    if not nuevas:
        if clave in tabla:
            del tabla[clave]
        return

    if len(nuevas) == len(viejas) and all(a is b for a, b in zip(nuevas, viejas)):
        return  # mismo orden y mismos ítems: ya quedó editado en el lugar

    aot = tomlkit.aot()
    for t in nuevas:
        aot.append(t)
    # Una sola línea en blanco entre bloques, como a mano: cada uno termina
    # con una, y se saca el separador que tomlkit agrega al reordenar.
    for i, t in enumerate(nuevas):
        if i:
            t.trivia.indent = ""
        if not t.as_string().rstrip(" \t").endswith(("\n\n", "\r\n\r\n")):
            t.add(tomlkit.nl())
    if isinstance(actual, AoT):
        tabla[clave] = aot
    else:
        _insertar(tabla, clave, aot, es_doc)


def aplicar(texto, datos):
    """Devuelve el texto TOML con los datos aplicados."""
    doc = tomlkit.parse(texto)
    _fusionar_tabla(doc, datos, es_doc=True)
    nuevo = tomlkit.dumps(doc)
    # En Windows git deja los archivos con CRLF; lo nuevo tiene que seguir igual.
    if "\r\n" in texto:
        nuevo = re.sub(r"(?<!\r)\n", "\r\n", nuevo)
    try:
        tomllib.loads(nuevo)
    except tomllib.TOMLDecodeError as e:  # no debería pasar nunca
        raise ErrorDatos("El resultado no es TOML válido, no guardé nada: %s" % e)
    return nuevo


def validar(datos):
    faltan = [k for k in OBLIGATORIOS if _vacio(datos.get(k))]
    if faltan:
        raise ErrorDatos("Faltan datos obligatorios: " + ", ".join(faltan))


def guardar(slug, datos):
    """Guarda y devuelve True si el archivo cambió."""
    validar(datos)
    viejo = leer_texto(slug)
    nuevo = aplicar(viejo, datos)
    if nuevo == viejo:
        return False
    escribir_texto(ruta(slug), nuevo)
    return True


# ------------------------------------------------------- crear, ordenar, etc.

def _siguiente_orden():
    ordenes = [p["orden"] for p in resumen_proyectos() if p["orden"] != 999]
    return (max(ordenes) if ordenes else 0) + 1


def crear(slug, datos):
    destino = ruta(slug)
    if os.path.exists(destino):
        raise ErrorDatos("Ya existe content/%s.toml" % slug)
    validar(datos)
    datos = dict(datos)
    datos["orden"] = _siguiente_orden()
    cabecera = ("# %s. Se edita con el backoffice o a mano.\n"
                "# Después de editarlo a mano, corré: python tools/build.py\n\n"
                % str(datos.get("titulo", slug)).strip())
    # Primero los campos simples, después los bloques en el orden de la página.
    ordenados = {k: v for k, v in datos.items() if k not in ORDEN_BLOQUES}
    for k in ORDEN_BLOQUES:
        if k in datos:
            ordenados[k] = datos[k]
    texto = cabecera + aplicar("", ordenados)
    escribir_texto(destino, texto)


def duplicar(origen, slug, titulo):
    destino = ruta(slug)
    if os.path.exists(destino):
        raise ErrorDatos("Ya existe content/%s.toml" % slug)
    doc = tomlkit.parse(leer_texto(origen))
    doc["titulo"] = titulo
    hero = doc.get("hero")
    if isinstance(hero, Table) and "titulo" in hero:
        hero["titulo"] = titulo
    doc["orden"] = _siguiente_orden()
    escribir_texto(destino, tomlkit.dumps(doc))


def ordenar(lista_slugs):
    """Reescribe orden = 1, 2, 3... Devuelve los slugs que cambiaron."""
    cambiados = []
    for n, s in enumerate(lista_slugs, start=1):
        viejo = leer_texto(s)
        doc = tomlkit.parse(viejo)
        if doc.get("orden") == n:
            continue
        if "orden" in doc:
            doc["orden"] = n
        else:
            _fusionar_tabla(doc, {"orden": n}, es_doc=True)
        nuevo = tomlkit.dumps(doc)
        if nuevo != viejo:
            escribir_texto(ruta(s), nuevo)
            cambiados.append(s)
    return cambiados


def borrar(slug):
    os.remove(ruta(slug))


def imagenes_usadas():
    """{nombre_de_imagen: [slug, ...]} según lo que referencian los .toml."""
    usos = {}

    def anotar(nombre, slug):
        if isinstance(nombre, str) and nombre and "://" not in nombre:
            usos.setdefault(nombre, [])
            if slug not in usos[nombre]:
                usos[nombre].append(slug)

    for s in slugs():
        try:
            d = tomllib.loads(leer_texto(s))
        except tomllib.TOMLDecodeError:
            continue
        anotar(d.get("portada"), s)
        anotar((d.get("hero") or {}).get("imagen"), s)
        for sec in d.get("seccion") or []:
            for clave in ("galeria", "carousel"):
                for im in sec.get(clave) or []:
                    anotar(im.get("archivo"), s)
    return usos


def sin_anotaciones(v):
    """Copia de los datos sin las claves internas que empiezan con _."""
    if isinstance(v, dict):
        return {k: sin_anotaciones(x) for k, x in v.items() if not k.startswith("_")}
    if isinstance(v, list):
        return [sin_anotaciones(x) for x in v]
    return copy.copy(v)
