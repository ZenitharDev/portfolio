# -*- coding: utf-8 -*-
"""
Todo lo que corre como proceso aparte: build.py, optimize-images.py y git.

build.py termina con sys.exit() cuando encuentra un error. Corriéndolo aparte
el servidor sigue andando y se puede mostrar su salida tal cual.
"""

import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

_ENV = dict(os.environ, PYTHONUTF8="1", PYTHONIOENCODING="utf-8")


def _correr(args, timeout=180):
    try:
        r = subprocess.run(args, cwd=ROOT, capture_output=True, text=True,
                           encoding="utf-8", errors="replace", env=_ENV,
                           timeout=timeout)
        return r.returncode, (r.stdout or "") + (r.stderr or "")
    except FileNotFoundError as e:
        return 127, "No encontré el programa: %s" % e
    except subprocess.TimeoutExpired:
        return 124, "Tardó más de %d segundos y lo corté." % timeout


def build():
    code, salida = _correr([sys.executable, os.path.join("tools", "build.py")])
    avisos = [l.strip()[len("aviso:"):].strip() for l in salida.splitlines()
              if l.strip().startswith("aviso:")]
    return {"ok": code == 0, "codigo": code, "salida": salida.strip(), "avisos": avisos}


def optimizar_imagenes():
    code, salida = _correr([sys.executable, os.path.join("tools", "optimize-images.py")])
    return {"ok": code == 0, "codigo": code, "salida": salida.strip()}


def _git(*args, timeout=120):
    return _correr(["git", "-c", "core.quotepath=false"] + list(args), timeout=timeout)


def estado():
    code, rama = _git("rev-parse", "--abbrev-ref", "HEAD")
    if code != 0:
        return {"ok": False, "error": rama.strip(), "rama": None, "archivos": []}
    code, salida = _git("status", "--porcelain", "--untracked-files=all")
    archivos = []
    for linea in salida.splitlines():
        if len(linea) < 4:
            continue
        cod, ruta = linea[:2], linea[3:]
        if " -> " in ruta:
            ruta = ruta.split(" -> ", 1)[1]
        ruta = ruta.strip('"')
        archivos.append({"estado": cod.strip() or "?", "ruta": ruta,
                         "grupo": _grupo(ruta)})
    return {"ok": True, "rama": rama.strip(), "archivos": archivos}


def _grupo(ruta):
    if ruta.startswith("content/"):
        return "Contenido"
    if ruta.startswith("assets/img/"):
        return "Imágenes"
    if (ruta.startswith("pages/") or ruta.startswith("assets/og/")
            or ruta in ("index.html", "js/projects.js")):
        return "Páginas generadas"
    return "Otros"


def publicar(mensaje, push=True):
    pasos = []

    def paso(nombre, *args, timeout=120):
        code, salida = _git(*args, timeout=timeout)
        pasos.append({"paso": nombre, "ok": code == 0, "salida": salida.strip()})
        return code == 0

    if not paso("git add", "add", "-A"):
        return {"ok": False, "pasos": pasos, "commit": False}
    if not paso("git commit", "commit", "-m", mensaje):
        return {"ok": False, "pasos": pasos, "commit": False}
    if not push:
        return {"ok": True, "pasos": pasos, "commit": True, "push": False}
    # -u origin HEAD: funciona también en una rama que todavía no está en GitHub.
    ok = paso("git push", "push", "-u", "origin", "HEAD", timeout=180)
    return {"ok": ok, "pasos": pasos, "commit": True, "push": ok}
