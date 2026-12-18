# Backoffice del portfolio — Documento de diseño

Versión 1 · 2026-12-18

Este documento es autocontenido: alcanza para construir la v1 sin otra
referencia que el propio repo.

---

## 1. Resumen

Una herramienta local para editar los proyectos del portfolio sin tocar los
`.toml` a mano. Es una web que corre en la PC de Dylan: se abre con doble
clic, edita `content/*.toml` con un formulario, corre `tools/build.py`, muestra
la página real en una vista previa y publica con commit y push.

- **Uso:** recurrente. Cada vez que se agrega o actualiza un proyecto.
- **No reemplaza nada:** `content/*.toml` sigue siendo la fuente de verdad y
  `build.py` sigue armando el sitio. El backoffice es una interfaz encima de
  ese flujo. Editar a mano los `.toml` tiene que seguir funcionando.
- **Solo local:** el servidor escucha en `127.0.0.1`. No se publica, no tiene
  login, no se usa desde el celular.

## 2. Stack

| Pieza | Elección | Por qué |
|---|---|---|
| Servidor | Python 3.11+ con **Flask** | El repo ya es Python; `build.py` usa `tomllib` (3.11+). |
| Lectura y escritura de TOML | **tomlkit** | Conserva comentarios, orden y formato del archivo al guardar. |
| Interfaz | HTML + CSS + JS sin framework ni build | Se sirve tal cual desde Flask. Nada que compilar. |
| Arrastrar para reordenar | Función propia con drag and drop nativo (`ordenable()` en `app.js`) | Sin dependencias ni archivos de terceros. |
| Imágenes | **Pillow**, vía `tools/optimize-images.py` | Ya es dependencia del sitio. |
| Build | `tools/build.py` como **subproceso** | `build.py` termina con `sys.exit()` cuando hay errores: correrlo aparte evita que tire abajo el servidor y permite mostrar su salida. |
| Publicar | `git` por subproceso | Usa la configuración y las credenciales que Dylan ya tiene. |

Dependencias nuevas, en `_backoffice/requirements.txt`: `flask`, `tomlkit`,
`pillow`.

**Base de datos:** ninguna. Los datos son los `.toml`; las preferencias del
backoffice van en un JSON chico (ver §6).

## 3. Pantallas

La interfaz se ve en español, con tema oscuro, y toma el celeste del sitio
(`#00d4ff`) como color de acento, para que la vista previa no desentone.

### 3.1 Pantalla principal (editor de proyecto)

Tres columnas:

**Barra superior**
- Nombre "Portfolio · backoffice local".
- Indicador de cambios sin publicar: "N archivos sin publicar", sacado de
  `git status --porcelain`. Se actualiza después de cada guardado.
- Botón **Ver sitio**: abre `http://127.0.0.1:<puerto>/` en una pestaña
  nueva (el servidor sirve el sitio completo, ver §5.1).
- Botón **Publicar** (ver flujo §5.5).

**Columna izquierda: proyectos**
- Lista de los `.toml` de `content/` (sin los que empiezan con `_`), ordenados
  por `orden` y después por nombre, como en `build.py`. Cada fila muestra la
  miniatura de la `portada` y el título.
- Se reordena arrastrando. Al soltar, se reescribe `orden = 1, 2, 3…` en todos
  los archivos afectados, para que no queden valores repetidos.
- **Nuevo proyecto** (flujo §5.1).
- Abajo: **Imágenes** (biblioteca, §3.3) y **Configuración** (§6).
- Cuando se edita una sección, la columna se reduce a una tira de miniaturas
  de unos 40 px.

**Columna central: editor por bloques**
- Encabezado: título del proyecto y nombre del archivo
  (`content/<slug>.toml`).
- Acciones: **Guardar y construir** (botón principal), **Duplicar**,
  **Borrar**.
- Bloques plegables en el orden de la página. Cuando un bloque está cerrado,
  muestra un resumen ("At a Glance · 4 ítems", "sin imagen · NDA", "ninguno"):

| Bloque | Campos (claves del TOML) |
|---|---|
| Tarjeta en la home | `titulo`*, `categoria`*, `portada`* (selector de imagen), `tags` (chips), `resumen`* (texto con marcas) |
| Encabezado | `[hero]`: `tag`, `titulo`, `descripcion`, `imagen` + `alt`, `caption`, `video` (link de YouTube) |
| Botones | `[[boton]]`: `texto`, `url`, `icono` (nombre de Font Awesome, con vista previa del ícono), `primario` (casilla). Se pueden agregar, borrar y reordenar. |
| Panel de highlights | `[panel]`: `titulo`, `intro`; `[[panel.item]]`: `fuerte`, `texto`. Se pueden agregar, borrar y reordenar. Si se desactiva, se borra la tabla completa. |
| Aviso | `[aviso]`: `icono`, `titulo`, `texto`. Se activa y desactiva. |
| Opciones de página | `indice` (casilla), `indice_titulo`, `compacto` (casilla: agrega `class="project-compact"` al `<body>`) |
| Secciones | Lista de `[[seccion]]` por `titulo`. Se reordenan arrastrando, y cada una tiene duplicar y borrar. Al hacer clic se abre el editor de sección (§3.2). **Agregar sección.** |

`*` = obligatorio para `build.py` (si falta, el build se corta). Validar en el
formulario antes de guardar.

**Columna derecha: vista previa**
- Un `iframe` con `pages/<slug>.html`, servido por el propio servidor.
- Selector **Escritorio / Celular**. Celular = `iframe` de 375 px de ancho
  (el sitio cambia a mobile por debajo de 768 px).
- Se recarga después de cada build y conserva la posición del scroll.
- Al pie: "Actualizada hace N s · pages/<slug>.html".

### 3.2 Editor de sección

Ocupa la columna central.

- Ruta arriba: `Proyecto › Secciones › <título>`, con "N de M", flechas para
  ir a la sección anterior o siguiente, **Volver** y **Guardar**.
- `titulo`. `subtitulo` e `id` **solo si el proyecto tiene `indice = true`**.
  El `id` se propone a partir del título (minúsculas, sin acentos, con
  guiones) y se puede editar.
- `intro`: texto con marcas.
- Dos columnas, igual que en la página:
  - **Columna izquierda:** `columna_titulo` y `lista`, con un punto por
    renglón, reordenables arrastrando, y "Agregar punto".
  - **Recuadro de impacto:** `impacto_titulo` e `impacto_texto` (texto con
    marcas).
- **Imágenes y videos:**
  - Selector **Galería / Carousel**: decide si los ítems se guardan como
    `[[seccion.galeria]]` o `[[seccion.carousel]]`. Cambiar de uno a otro
    traslada los ítems sin perderlos.
  - Grilla de miniaturas, reordenable arrastrando, con borrar en cada una.
  - Tres formas de agregar:
    1. **Soltar archivos** PNG, JPG o WebP en la zona de carga (flujo §5.3).
    2. **Biblioteca:** elegir de lo que ya está en `assets/img/`.
    3. **YouTube:** pegar un link en cualquier formato (`youtu.be/ID`,
       `watch?v=ID`, `embed/ID`). Se guarda
       `archivo = "https://img.youtube.com/vi/ID/maxresdefault.jpg"` y
       `video = "https://www.youtube.com/embed/ID"`.
  - Al elegir un ítem se muestran sus datos: `caption`, `alt` y, si es video,
    `video`. Si falta `alt`, aparece un aviso (no bloquea el guardado).
- La vista previa baja hasta esa sección y la marca. El HTML generado no
  tiene un `id` por sección cuando no hay índice: ubicarla por orden (la
  N-ésima `section.detail-section`) y marcarla desde el `iframe` con un
  estilo agregado por el backoffice, sin tocar el HTML publicado.

### 3.3 Biblioteca de imágenes

- Grilla de `assets/img/*.webp`, con el nombre y las medidas de cada una.
- Búsqueda por nombre.
- En cada imagen, "Usada en: …": qué proyectos la referencian (`portada`,
  `hero.imagen`, galerías y carousels).
- Subir imágenes (mismo flujo que §5.3).
- Borrar solo si no se usa en ningún proyecto. Borra el `.webp`; el original
  en `_originals/` queda como respaldo.

## 4. Datos

### 4.1 Archivos que lee y escribe

| Ruta | Lee | Escribe |
|---|---|---|
| `content/*.toml` | sí | sí (con tomlkit) |
| `content/_PLANTILLA.toml` | sí (base para proyectos nuevos) | no |
| `assets/img/` | sí | sí (subidas, vía `optimize-images.py`) |
| `pages/*.html`, `index.html`, `js/projects.js`, `assets/og/` | sí (vista previa) | solo a través de `build.py`, salvo al borrar un proyecto (§5.4) |
| `_backoffice/config.json` | sí | sí |

### 4.2 Cómo se guarda un `.toml`

- Cargar con `tomlkit.parse`, modificar el documento en el lugar y volver a
  escribirlo con `tomlkit.dumps`. Así se conservan los comentarios y el orden
  de las claves que no se tocaron.
- Los textos largos (`resumen`, `descripcion`, `intro`, `impacto_texto`,
  `panel.intro`) se escriben como strings multilínea `"""…"""`, con el mismo
  estilo que los archivos actuales.
- Un campo opcional que queda vacío se **borra** del archivo, en vez de
  guardarse como `""`. Un bloque desactivado (panel, aviso, hero.imagen) se
  borra entero.
- Escritura atómica: escribir a un temporal y renombrar.
- Respetar los saltos de línea del archivo: en Windows git deja los `.toml`
  con CRLF, y lo nuevo tiene que seguir igual para no ensuciar el diff.
- La interfaz no manda `orden` al guardar un proyecto: lo maneja solo la
  lista de la izquierda, así un proyecto abierto no pisa un reordenamiento.
- Antes de escribir, validar que el resultado se pueda leer con `tomllib`
  (el mismo lector que usa `build.py`).

### 4.3 Marcas de texto

El sitio reconoce solo dos marcas, que `build.py` convierte:

| Marca | Resultado |
|---|---|
| `**texto**` | negrita |
| `*texto*` | celeste del sitio (`.highlight-text`) |

Los campos de texto son `textarea` comunes con dos botones, **B** y
**Acento**, que envuelven la selección con la marca correspondiente. No hace
falta un editor enriquecido: la vista previa ya muestra el resultado.

## 5. Flujos clave

### 5.1 Arrancar

1. Doble clic en `_backoffice/backoffice.bat`.
2. El `.bat` corre `python _backoffice/app.py` desde la raíz del repo.
3. El servidor arranca en `127.0.0.1:<puerto>` (por defecto 5173, o el
   siguiente libre) y abre el navegador en `/admin`.
4. El servidor sirve:
   - `/admin/*`: la interfaz del backoffice.
   - `/api/*`: los endpoints JSON.
   - `/` y todo lo demás: los archivos del repo tal cual, como hace
     `python -m http.server`, para que la vista previa y "Ver sitio" usen
     rutas reales.
5. Si falta alguna dependencia, el `.bat` muestra el comando
   `pip install -r _backoffice/requirements.txt` y no se cierra solo.

### 5.2 Crear un proyecto

1. **Nuevo proyecto** → pide el título.
2. Propone el slug (minúsculas, sin acentos, con guiones), que se puede
   editar. Avisa si ya existe un `content/<slug>.toml`.
3. Abre el editor con un borrador que tiene los campos de la plantilla y
   una sección. **El archivo no se crea hasta el primer guardado**, que exige
   los obligatorios (`titulo`, `categoria`, `portada`, `resumen`): si
   existiera un `.toml` incompleto, `build.py` se cortaría para todos los
   proyectos.
4. Al guardar crea `content/<slug>.toml`, con una cabecera de dos líneas de
   comentario, y le asigna `orden` = último + 1.
5. **Duplicar** sigue el mismo camino, pero copia todo el contenido del
   proyecto de origen.

### 5.3 Subir imágenes

1. Se sueltan uno o varios archivos en la zona de carga (editor de sección,
   selector de imagen o biblioteca).
2. El servidor los guarda en `assets/img/` con el nombre original limpio
   (sin espacios ni acentos). Si ya existe ese nombre **o su `.webp`**,
   agrega un sufijo `-2`, `-3`… (`optimize-images.py` saltea en silencio
   los archivos cuyo `.webp` ya existe, así que sin el sufijo la imagen
   nueva no se convertiría).
3. Corre `python tools/optimize-images.py` como subproceso: convierte a WebP
   y mueve los originales a `assets/img/_originals/`. Los `.webp` que se
   suban ya convertidos se dejan como están.
4. Devuelve los nombres `.webp` resultantes y los agrega al lugar desde donde
   se subieron.

### 5.4 Guardar y construir

1. **Guardar y construir** (o Ctrl+S).
2. Valida los obligatorios en el navegador. Si falta alguno, marca el campo
   y no envía nada.
3. El servidor escribe el `.toml` (§4.2) y corre `python tools/build.py`.
4. Se muestra la salida del build en una franja plegable debajo de la barra:
   - Código de salida ≠ 0 → error en rojo con el mensaje de `build.py`. El
     `.toml` ya quedó guardado.
   - Líneas que empiezan con `aviso:` (por ejemplo "no encuentro
     assets/img/…") → avisos en amarillo.
5. Se recarga la vista previa y el indicador de cambios sin publicar.

**Borrar un proyecto:** pide confirmación con el nombre, y entonces borra
`content/<slug>.toml`, `pages/<slug>.html` y `assets/og/<slug>.jpg`, y corre
el build. Hoy `build.py` no borra la página vieja y solo avisa: el
backoffice se encarga de eso.

**Cambios sin guardar:** si hay cambios pendientes al cambiar de proyecto o
cerrar la pestaña, pedir confirmación.

### 5.5 Publicar

1. **Publicar** abre un diálogo con la lista de archivos cambiados
   (`git status --porcelain`), agrupados en Contenido, Páginas generadas e
   Imágenes.
2. Propone un mensaje de commit según lo que cambió (por ejemplo
   "Actualizar proyecto: Star Trek: Infinite"), que se puede editar.
3. **Confirmar** → `git add -A`, `git commit -m "<mensaje>"` y `git push`.
4. Muestra el resultado. Si el push falla (sin conexión, rama atrasada),
   muestra el error de git tal cual y deja el commit hecho, sin reintentar
   ni hacer `pull` automático.
5. Si la rama actual no es `main`, lo advierte en el diálogo, porque GitHub
   Pages publica desde `main`.

## 6. Configuración

`_backoffice/config.json`, editable desde la pantalla de Configuración:

| Opción | Por defecto |
|---|---|
| `puerto` | `5173` |
| `abrir_navegador` | `true` |
| `vista_previa` | `"escritorio"` (la última elegida) |
| `push_al_publicar` | `true` (si es `false`, solo hace el commit) |

Las rutas no se configuran: todo es relativo a la raíz del repo, que se
calcula desde la ubicación de `app.py`.

## 7. Alcance

### v1

- Lista de proyectos: crear, duplicar, borrar y reordenar arrastrando.
- Editor completo de todos los campos de `_PLANTILLA.toml`, más `compacto`.
- Editor de sección con lista reordenable e imágenes y videos en galería o
  carousel.
- Subida de imágenes con conversión a WebP; biblioteca con "usada en".
- Guardar y construir con la salida de `build.py` visible.
- Vista previa en vivo, en escritorio y celular.
- Publicar con diálogo de confirmación (commit y push).
- Conservar los comentarios de los `.toml`.

### Diferido

- Editar `pages/about.html` (está escrita a mano, no sale de un `.toml`).
- Edición desde el celular u otros dispositivos.
- Regenerar las imágenes de `assets/og/` a pedido, o con otro diseño.
- Historial y deshacer más allá de lo que da git.
- Clic en la vista previa para saltar al campo que lo genera.
- Edición de los textos de la home que no son tarjetas.

## 8. Notas para Claude Code

### Estructura

```
_backoffice/                 GitHub Pages no publica carpetas con _
  DISENO.md                  este documento
  backoffice.bat             doble clic para abrir
  requirements.txt           flask, tomlkit, pillow
  config.json                se crea al primer arranque (agregar a .gitignore)
  app.py                     Flask: rutas, arranque, abrir navegador
  toml_store.py              leer/escribir content/*.toml con tomlkit
  build_runner.py            subprocesos: build.py, optimize-images.py, git
  static/
    index.html               la app (una sola página)
    app.css
    app.js
```

### Cómo correrlo

```
pip install -r _backoffice/requirements.txt
python _backoffice/app.py
```

### Reglas

- **No modificar `tools/build.py` ni `tools/optimize-images.py`.** El sitio
  tiene que seguir construyéndose igual sin el backoffice. Si hace falta algo
  de ellos, correrlos como subproceso y leer su salida.
- No agregar nada al sitio publicado: ni archivos fuera de `_backoffice/`
  (salvo la línea de `.gitignore`), ni scripts en las páginas.
- El servidor escucha solo en `127.0.0.1`.
- Los textos de la interfaz en español rioplatense ("Guardar", "Publicar",
  "Soltá imágenes acá").
- Actualizar el `README.md` del repo con una sección corta "Editar con el
  backoffice".

### Criterios de "listo"

1. Abrir cada uno de los tres proyectos actuales y guardarlos sin cambios
   produce **cero diferencias** en `git diff` (ni en `content/` ni en las
   páginas generadas).
2. Cambiar un texto y guardar modifica solo esa línea del `.toml`; los
   comentarios siguen en su lugar.
3. Crear un proyecto nuevo desde el backoffice, con portada, dos secciones,
   una galería y un video de YouTube, genera una página que se ve bien en la
   vista previa de escritorio y de celular.
4. Reordenar proyectos en la lista cambia el orden de las tarjetas en
   `index.html` y no deja dos proyectos con el mismo `orden`.
5. Pasar una sección de galería a carousel y volver no pierde ninguna imagen
   ni dato.
6. Un `.toml` con un error de sintaxis, editado a mano, muestra el error de
   `build.py` en la interfaz y el servidor sigue andando.
7. Borrar un proyecto saca su página, su imagen de preview y su tarjeta, y
   `build.py` no avisa de páginas huérfanas.
8. Publicar muestra los archivos, hace el commit con el mensaje elegido y el
   push; con la red cortada, muestra el error y el commit queda hecho.
