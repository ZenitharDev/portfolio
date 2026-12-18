# -*- coding: utf-8 -*-
"""
Backoffice local del portfolio.

    python _backoffice/app.py

Abre el navegador en http://127.0.0.1:<puerto>/admin. Edita content/*.toml,
corre tools/build.py y publica con git. Escucha solo en 127.0.0.1.
"""

import json
import os
import re
import socket
import sys
import threading
import unicodedata
import webbrowser

try:
    from flask import Flask, abort, jsonify, request, send_from_directory
except ImportError:
    sys.exit("Falta Flask. Instalá las dependencias con:\n"
             "    python -m pip install -r _backoffice/requirements.txt")

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_runner  # noqa: E402
import toml_store as store  # noqa: E402

AQUI = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(AQUI)
IMG = os.path.join(ROOT, "assets", "img")
CONFIG = os.path.join(AQUI, "config.json")

CONFIG_DEFECTO = {
    "puerto": 5173,
    "abrir_navegador": True,
    "vista_previa": "escritorio",
    "push_al_publicar": True,
}

EXT_IMAGEN = (".webp", ".png", ".jpg", ".jpeg")

app = Flask(__name__, static_folder=os.path.join(AQUI, "static"),
            static_url_path="/admin/static")
app.config["MAX_CONTENT_LENGTH"] = 200 * 1024 * 1024
app.json.sort_keys = False  # el orden de las claves es el orden del archivo

_lock = threading.Lock()  # un build o una escritura a la vez


# --------------------------------------------------------------- utilidades

def leer_config():
    cfg = dict(CONFIG_DEFECTO)
    if os.path.exists(CONFIG):
        try:
            with open(CONFIG, encoding="utf-8") as f:
                cfg.update({k: v for k, v in json.load(f).items() if k in CONFIG_DEFECTO})
        except (OSError, ValueError):
            pass
    return cfg


def guardar_config(cfg):
    with open(CONFIG, "w", encoding="utf-8") as f:
        json.dump(cfg, f, indent=2, ensure_ascii=False)


def error(msg, status=400, **extra):
    return jsonify(dict({"ok": False, "error": msg}, **extra)), status


@app.errorhandler(store.ErrorDatos)
def _error_datos(e):
    return error(str(e))


@app.after_request
def _sin_cache(resp):
    resp.headers["Cache-Control"] = "no-store"
    return resp


# ---------------------------------------------------------------- proyectos

@app.get("/api/proyectos")
def api_proyectos():
    return jsonify(store.resumen_proyectos())


@app.get("/api/proyecto/<slug>")
def api_proyecto(slug):
    if not os.path.exists(store.ruta(slug)):
        return error("No existe content/%s.toml" % slug, 404)
    return jsonify({"slug": slug, "datos": store.cargar(slug)})


@app.put("/api/proyecto/<slug>")
def api_guardar(slug):
    datos = (request.get_json(silent=True) or {}).get("datos")
    if not isinstance(datos, dict):
        return error("No llegaron los datos del proyecto.")
    with _lock:
        cambio = store.guardar(slug, datos)
        resultado = build_runner.build()
    return jsonify({"ok": True, "cambio": cambio, "build": resultado,
                    "datos": store.cargar(slug)})


@app.post("/api/proyectos")
def api_crear():
    cuerpo = request.get_json(silent=True) or {}
    slug = store.slugificar(cuerpo.get("slug") or "")
    origen = cuerpo.get("duplicar_de")
    with _lock:
        if origen:
            titulo = (cuerpo.get("titulo") or "").strip()
            if not titulo:
                return error("Falta el título.")
            store.duplicar(origen, slug, titulo)
        else:
            datos = cuerpo.get("datos")
            if not isinstance(datos, dict):
                return error("No llegaron los datos del proyecto.")
            store.crear(slug, datos)
        resultado = build_runner.build()
    return jsonify({"ok": True, "slug": slug, "build": resultado})


@app.delete("/api/proyecto/<slug>")
def api_borrar(slug):
    with _lock:
        store.borrar(slug)
        for extra in (os.path.join(ROOT, "pages", slug + ".html"),
                      os.path.join(ROOT, "assets", "og", slug + ".jpg")):
            if os.path.exists(extra):
                os.remove(extra)
        resultado = build_runner.build()
    return jsonify({"ok": True, "build": resultado})


@app.post("/api/orden")
def api_orden():
    lista = (request.get_json(silent=True) or {}).get("slugs") or []
    if sorted(lista) != store.slugs():
        return error("La lista de proyectos no coincide con content/. Recargá la página.")
    with _lock:
        cambiados = store.ordenar(lista)
        resultado = build_runner.build() if cambiados else None
    return jsonify({"ok": True, "cambiados": cambiados, "build": resultado})


@app.post("/api/build")
def api_build():
    with _lock:
        return jsonify(build_runner.build())


@app.get("/api/slug")
def api_slug():
    slug = store.slugificar(request.args.get("titulo", ""))
    return jsonify({"slug": slug, "existe": os.path.exists(store.ruta(slug))})


# ----------------------------------------------------------------- imágenes

_medidas = {}


def medidas(ruta):
    clave = (ruta, os.path.getmtime(ruta))
    if clave not in _medidas:
        try:
            from PIL import Image
            with Image.open(ruta) as im:
                _medidas[clave] = im.size
        except Exception:
            _medidas[clave] = (None, None)
    return _medidas[clave]


@app.get("/api/imagenes")
def api_imagenes():
    usos = store.imagenes_usadas()
    lista = []
    for f in sorted(os.listdir(IMG), key=str.lower):
        ruta = os.path.join(IMG, f)
        if not os.path.isfile(ruta) or not f.lower().endswith(EXT_IMAGEN):
            continue
        w, h = medidas(ruta)
        lista.append({"nombre": f, "ancho": w, "alto": h,
                      "peso": os.path.getsize(ruta), "usada_en": usos.get(f, [])})
    return jsonify(lista)


def nombre_limpio(nombre):
    base, ext = os.path.splitext(os.path.basename(nombre or ""))
    base = unicodedata.normalize("NFKD", base)
    base = "".join(c for c in base if not unicodedata.combining(c))
    base = re.sub(r"[^A-Za-z0-9_-]+", "-", base).strip("-") or "imagen"
    return base, ext.lower()


def nombre_libre(base, ext):
    """Que no choque ni con el archivo ni con su .webp (optimize-images
    saltea en silencio los archivos cuyo .webp ya existe)."""
    n, candidato = 1, base
    while (os.path.exists(os.path.join(IMG, candidato + ext))
           or os.path.exists(os.path.join(IMG, candidato + ".webp"))):
        n += 1
        candidato = "%s-%d" % (base, n)
    return candidato


@app.post("/api/imagenes")
def api_subir():
    archivos = request.files.getlist("archivos")
    if not archivos:
        return error("No llegó ninguna imagen.")
    finales, rechazadas, hay_que_convertir = [], [], False
    with _lock:
        for a in archivos:
            base, ext = nombre_limpio(a.filename)
            if ext not in EXT_IMAGEN:
                rechazadas.append(a.filename)
                continue
            base = nombre_libre(base, ext)
            a.save(os.path.join(IMG, base + ext))
            finales.append(base + ".webp")
            hay_que_convertir = hay_que_convertir or ext != ".webp"
        conversion = build_runner.optimizar_imagenes() if hay_que_convertir else None
    faltan = [f for f in finales if not os.path.exists(os.path.join(IMG, f))]
    if faltan:
        return error("No se pudieron convertir: " + ", ".join(faltan),
                     conversion=conversion)
    return jsonify({"ok": True, "nombres": finales, "rechazadas": rechazadas,
                    "conversion": conversion})


@app.delete("/api/imagenes/<path:nombre>")
def api_borrar_imagen(nombre):
    if "/" in nombre or "\\" in nombre or nombre.startswith("."):
        return error("Nombre inválido.")
    ruta = os.path.join(IMG, nombre)
    if not os.path.isfile(ruta):
        return error("No existe assets/img/%s" % nombre, 404)
    usada = store.imagenes_usadas().get(nombre)
    if usada:
        return error("La usa: " + ", ".join(usada) + ". Sacala de ahí primero.")
    os.remove(ruta)
    return jsonify({"ok": True})


# ---------------------------------------------------------------- git y config

@app.get("/api/estado")
def api_estado():
    return jsonify(build_runner.estado())


@app.post("/api/publicar")
def api_publicar():
    mensaje = ((request.get_json(silent=True) or {}).get("mensaje") or "").strip()
    if not mensaje:
        return error("Escribí un mensaje para el commit.")
    with _lock:
        return jsonify(build_runner.publicar(mensaje, leer_config()["push_al_publicar"]))


@app.get("/api/config")
def api_config():
    return jsonify(leer_config())


@app.put("/api/config")
def api_guardar_config():
    cfg = leer_config()
    nuevo = request.get_json(silent=True) or {}
    for k, v in nuevo.items():
        if k in CONFIG_DEFECTO and type(v) is type(CONFIG_DEFECTO[k]):
            cfg[k] = v
    guardar_config(cfg)
    return jsonify(cfg)


# ------------------------------------------------------- interfaz y el sitio

@app.get("/admin")
@app.get("/admin/")
def admin():
    return send_from_directory(app.static_folder, "index.html")


@app.get("/")
def sitio_inicio():
    return send_from_directory(ROOT, "index.html")


@app.get("/<path:ruta>")
def sitio(ruta):
    """El sitio tal cual, como python -m http.server."""
    partes = ruta.replace("\\", "/").split("/")
    if any(p.startswith(".") for p in partes) or partes[0] == "_backoffice":
        abort(404)
    completa = os.path.join(ROOT, *partes)
    if os.path.isdir(completa):
        return send_from_directory(completa, "index.html")
    return send_from_directory(ROOT, ruta)


# ----------------------------------------------------------------- arranque

def puerto_libre(desde):
    for p in range(desde, desde + 50):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", p))
                return p
            except OSError:
                continue
    sys.exit("No encontré un puerto libre entre %d y %d." % (desde, desde + 49))


def main():
    cfg = leer_config()
    if not os.path.exists(CONFIG):
        guardar_config(cfg)
    puerto = puerto_libre(int(cfg["puerto"]))
    url = "http://127.0.0.1:%d/admin" % puerto
    print("\n  Backoffice del portfolio: %s" % url)
    print("  Cerrá esta ventana (o Ctrl+C) para apagarlo.\n")
    if cfg["abrir_navegador"] and "--sin-navegador" not in sys.argv:
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()
    app.run(host="127.0.0.1", port=puerto, debug=False, threaded=True)


if __name__ == "__main__":
    main()
