/* Backoffice del portfolio: toda la interfaz.
 *
 * El estado vive en S. Los campos escriben directo en S.datos (el proyecto
 * tal como lo devuelve el servidor) y marcan S.sucio. Guardar manda S.datos
 * entero; el servidor compara y solo toca lo que cambió.
 */
'use strict';

const S = {
    proyectos: [],
    slug: null,
    datos: null,
    nuevo: false,        // proyecto todavía sin archivo
    sucio: false,
    vista: 'vacio',      // vacio | proyecto | seccion | imagenes | config
    sec: 0,
    medioSel: 0,
    abiertos: new Set(['tarjeta', 'secciones']),
    apartados: {},       // bloques apagados, por si se vuelven a prender
    previa: 'escritorio',
    imagenes: null,
    config: null,
    actualizada: null,
};

const OBLIGATORIOS = { titulo: 'Título', categoria: 'Categoría', portada: 'Portada', resumen: 'Resumen' };

/* ================================================================ utilidades */

function h(tag, attrs, ...hijos) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
        if (v == null || v === false) continue;
        if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k === 'class') el.className = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else if (k === 'value') el.value = v;
        else if (k === 'checked') el.checked = !!v;
        else el.setAttribute(k, v === true ? '' : v);
    }
    agregar(el, hijos);
    return el;
}

function agregar(el, hijos) {
    for (const c of hijos.flat(Infinity)) {
        if (c == null || c === false) continue;
        el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
}

/* replaceChildren, pero ignorando false/null como h(). */
function poner(el, ...hijos) {
    el.replaceChildren();
    agregar(el, hijos);
    return el;
}

const ico = (nombre, extra) => h('i', { class: nombre + (extra ? ' ' + extra : ''), 'aria-hidden': 'true' });
const $ = (sel) => document.querySelector(sel);

function urlImagen(nombre) {
    if (!nombre) return '';
    if (/^https?:\/\//.test(nombre)) return nombre;
    return '/assets/img/' + encodeURIComponent(nombre);
}
const fondo = (nombre) => nombre ? { backgroundImage: `url("${urlImagen(nombre)}")` } : null;

async function api(metodo, url, cuerpo) {
    const opts = { method: metodo, headers: {} };
    if (cuerpo instanceof FormData) opts.body = cuerpo;
    else if (cuerpo !== undefined) {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(cuerpo);
    }
    let r;
    try { r = await fetch(url, opts); }
    catch { throw new Error('No hay conexión con el backoffice. ¿Está abierta la ventana del servidor?'); }
    let datos = null;
    try { datos = await r.json(); } catch { /* sin cuerpo */ }
    if (!r.ok || (datos && datos.ok === false && datos.error)) {
        const e = new Error((datos && datos.error) || `Error ${r.status}`);
        e.datos = datos;
        throw e;
    }
    return datos;
}

function toast(msg, mal) {
    const t = h('div', { class: mal ? 'mal' : '' }, msg);
    $('#toast').append(t);
    setTimeout(() => t.remove(), mal ? 6000 : 2600);
}

function sinAnotar(v) {
    if (Array.isArray(v)) return v.map(sinAnotar);
    if (v && typeof v === 'object') {
        const o = {};
        for (const [k, x] of Object.entries(v)) if (!k.startsWith('_')) o[k] = sinAnotar(x);
        return o;
    }
    return v;
}

function slugificar(t) {
    return (t || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function youtubeId(texto) {
    const m = String(texto || '').match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/vi\/)([\w-]{11})/);
    if (m) return m[1];
    return /^[\w-]{11}$/.test(String(texto || '').trim()) ? texto.trim() : null;
}

function pesoLegible(b) {
    return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB';
}

function hace(fecha) {
    const s = Math.round((Date.now() - fecha) / 1000);
    if (s < 5) return 'recién';
    if (s < 60) return `hace ${s} s`;
    return `hace ${Math.round(s / 60)} min`;
}

/* Arrastrar para reordenar. Se agarra solo desde el .grip para no pelear
 * con la selección de texto de los campos. */
function ordenable(contenedor, lista, alCambiar) {
    let desde = null;
    [...contenedor.children].forEach((el, i) => {
        if (el.dataset.fijo != null) return;
        const grip = el.querySelector('.grip');
        if (!grip) return;
        grip.addEventListener('mousedown', () => { el.draggable = true; });
        grip.addEventListener('click', (e) => e.stopPropagation());
        el.addEventListener('dragstart', (e) => {
            desde = i;
            el.classList.add('arrastrando');
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', String(i));
        });
        el.addEventListener('dragend', () => {
            el.draggable = false;
            el.classList.remove('arrastrando');
            limpiar();
        });
        el.addEventListener('dragover', (e) => {
            if (desde == null) return;
            e.preventDefault();
            limpiar();
            el.classList.add(i > desde ? 'destino-abajo' : 'destino');
        });
        el.addEventListener('drop', (e) => {
            if (desde == null) return;
            e.preventDefault();
            const a = desde;
            desde = null;
            if (a === i) return;
            const [x] = lista.splice(a, 1);
            lista.splice(i, 0, x);
            alCambiar(a, i);
        });
    });
    function limpiar() {
        contenedor.querySelectorAll('.destino, .destino-abajo')
            .forEach((x) => x.classList.remove('destino', 'destino-abajo'));
    }
}

/* ============================================================ estado sucio */

function marcar() {
    if (!S.sucio) {
        S.sucio = true;
        document.querySelectorAll('.sucio-marca').forEach((x) => { x.hidden = false; });
    }
}

function puedoSalir() {
    return !S.sucio || confirm('Tenés cambios sin guardar en este proyecto. ¿Descartarlos?');
}

window.addEventListener('beforeunload', (e) => {
    if (S.sucio) { e.preventDefault(); e.returnValue = ''; }
});

document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (S.datos && (S.vista === 'proyecto' || S.vista === 'seccion')) guardar();
    }
    if (e.key === 'Escape' && !$('#modal').hidden) cerrarModal(true);
});

/* ================================================================== campos */

function campoTexto(etiqueta, obj, clave, o = {}) {
    const input = h('input', {
        class: 'campo', type: o.tipo || 'text', value: obj[clave] ?? '',
        placeholder: o.placeholder, 'data-campo': o.req ? clave : null,
        oninput: (e) => {
            obj[clave] = e.target.value;
            e.target.classList.remove('falta');
            marcar();
            if (o.alCambiar) o.alCambiar(e.target.value);
        },
        onchange: o.alSoltar ? (e) => o.alSoltar(e.target) : null,
    });
    return h('div', { class: 'f' },
        etiqueta && h('label', {}, etiqueta, o.req && h('span', { class: 'req' }, ' *')),
        input,
        o.ayuda && h('div', { class: 'ayuda' }, o.ayuda));
}

function campoArea(etiqueta, obj, clave, o = {}) {
    const ta = h('textarea', {
        class: 'campo', rows: o.filas || 3, placeholder: o.placeholder,
        oninput: (e) => {
            obj[clave] = e.target.value;
            caja.classList.remove('falta');
            if (cont) cont.textContent = e.target.value.trim().length + ' caracteres';
            marcar();
        },
    });
    ta.value = String(obj[clave] ?? '').replace(/\r\n/g, '\n').trim();
    const envolver = (marca) => {
        const { selectionStart: a, selectionEnd: b, value: v } = ta;
        const sel = v.slice(a, b) || 'texto';
        ta.value = v.slice(0, a) + marca + sel + marca + v.slice(b);
        ta.focus();
        ta.setSelectionRange(a + marca.length, a + marca.length + sel.length);
        ta.dispatchEvent(new Event('input'));
    };
    const cont = o.contador ? h('span', { class: 'contador' }, ta.value.length + ' caracteres') : null;
    const caja = h('div', { class: 'area', 'data-campo': o.req ? clave : null },
        h('div', { class: 'area-barra' },
            h('button', { type: 'button', title: 'Negrita: **texto**', onclick: () => envolver('**') }, h('b', {}, 'B')),
            h('button', { type: 'button', title: 'Celeste del sitio: *texto*', onclick: () => envolver('*') }, h('span', { class: 'acento' }, 'Acento')),
            cont),
        ta);
    return h('div', { class: 'f' },
        etiqueta && h('label', {}, etiqueta, o.req && h('span', { class: 'req' }, ' *')),
        caja,
        o.ayuda && h('div', { class: 'ayuda' }, o.ayuda));
}

function campoCheck(etiqueta, obj, clave, alCambiar) {
    return h('label', { class: 'check' },
        h('input', {
            type: 'checkbox', checked: !!obj[clave],
            onchange: (e) => { obj[clave] = e.target.checked; marcar(); if (alCambiar) alCambiar(); },
        }),
        etiqueta);
}

function campoImagen(etiqueta, obj, clave, o = {}) {
    const caja = h('div', { class: 'img-campo', 'data-campo': o.req ? clave : null });
    const pintar = () => {
        poner(caja, 
            h('div', { class: 'vista', style: fondo(obj[clave]) }, !obj[clave] && ico('far fa-image')),
            h('span', { class: 'nombre' }, obj[clave] || 'Sin imagen'),
            h('button', {
                class: 'btn chico', type: 'button',
                onclick: () => elegirImagenes({ multiple: false }).then((n) => {
                    if (!n.length) return;
                    obj[clave] = n[0];
                    caja.classList.remove('falta');
                    marcar(); pintar();
                    if (o.alCambiar) o.alCambiar();
                }),
            }, 'Elegir'),
            obj[clave] && !o.req && h('button', {
                class: 'btn chico icono', type: 'button', title: 'Quitar',
                onclick: () => { obj[clave] = ''; marcar(); pintar(); if (o.alCambiar) o.alCambiar(); },
            }, ico('fas fa-xmark')));
    };
    pintar();
    return h('div', { class: 'f' },
        h('div', { class: 'lbl' }, etiqueta, o.req && h('span', { class: 'req' }, ' *')),
        caja,
        o.ayuda && h('div', { class: 'ayuda' }, o.ayuda));
}

function campoTags(etiqueta, obj, clave) {
    if (!Array.isArray(obj[clave])) obj[clave] = [];
    const caja = h('div', { class: 'tags' });
    const pintar = () => {
        const input = h('input', {
            placeholder: 'Agregar y Enter',
            onkeydown: (e) => {
                const v = e.target.value.trim();
                if ((e.key === 'Enter' || e.key === ',') && v) {
                    e.preventDefault();
                    obj[clave].push(v); marcar(); pintar();
                    caja.querySelector('input').focus();
                } else if (e.key === 'Backspace' && !e.target.value && obj[clave].length) {
                    obj[clave].pop(); marcar(); pintar();
                    caja.querySelector('input').focus();
                }
            },
        });
        poner(caja, 
            ...obj[clave].map((t, i) => h('span', { class: 'tag' }, t,
                h('button', { type: 'button', 'aria-label': 'Quitar ' + t, onclick: () => { obj[clave].splice(i, 1); marcar(); pintar(); } }, '×'))),
            input);
    };
    pintar();
    return h('div', { class: 'f' }, h('div', { class: 'lbl' }, etiqueta), caja);
}

function campoIcono(etiqueta, obj, clave) {
    const vista = h('span', { class: 'icono-vista' }, ico(obj[clave] || 'fas fa-question'));
    return h('div', { class: 'f' },
        h('label', {}, etiqueta),
        h('div', { style: { display: 'flex', gap: '8px' } },
            vista,
            h('input', {
                class: 'campo', value: obj[clave] || '', placeholder: 'fab fa-steam',
                oninput: (e) => { obj[clave] = e.target.value; poner(vista, ico(e.target.value || 'fas fa-question')); marcar(); },
            })),
        h('div', { class: 'ayuda' }, 'Nombre de Font Awesome: fab fa-steam, fab fa-itch-io, fas fa-lock…'));
}

function campoVideo(etiqueta, obj, clave, alCambiar) {
    return campoTexto(etiqueta, obj, clave, {
        placeholder: 'https://youtu.be/…',
        ayuda: 'Pegá el link de YouTube en cualquier formato.',
        alSoltar: (input) => {
            const id = youtubeId(input.value);
            if (id) {
                input.value = obj[clave] = 'https://www.youtube.com/embed/' + id;
                marcar();
                if (alCambiar) alCambiar(id);
            }
        },
    });
}

/* Lista de textos de un renglón (los puntos de la columna izquierda). */
function campoLista(obj, clave) {
    if (!Array.isArray(obj[clave])) obj[clave] = [];
    const caja = h('div', {});
    const pintar = (enfocar) => {
        const filas = obj[clave].map((t, i) => h('div', { class: 'fila' },
            h('span', { class: 'grip', title: 'Arrastrar' }, ico('fas fa-grip-vertical')),
            h('input', {
                class: 'campo', value: t, placeholder: 'Un punto de la lista',
                oninput: (e) => { obj[clave][i] = e.target.value; marcar(); },
                onkeydown: (e) => {
                    if (e.key === 'Enter') { e.preventDefault(); obj[clave].splice(i + 1, 0, ''); marcar(); pintar(i + 1); }
                },
            }),
            h('button', { class: 'btn chico icono', type: 'button', title: 'Borrar punto', onclick: () => { obj[clave].splice(i, 1); marcar(); pintar(); } }, ico('fas fa-xmark'))));
        const lista = h('div', {}, filas);
        poner(caja, lista,
            h('button', { class: 'link', type: 'button', style: { marginTop: '8px' }, onclick: () => { obj[clave].push(''); marcar(); pintar(obj[clave].length - 1); } },
                ico('fas fa-plus'), 'Agregar punto'));
        ordenable(lista, obj[clave], () => { marcar(); pintar(); });
        if (enfocar != null) lista.children[enfocar]?.querySelector('input').focus();
    };
    pintar();
    return caja;
}

/* Bloque plegable del editor. */
function bloque(id, titulo, resumen, contenido, o = {}) {
    const abierto = S.abiertos.has(id);
    const cuerpo = h('div', { class: 'bloque-cuerpo' });
    const el = h('div', { class: 'bloque' + (abierto ? '' : ' cerrado') + (o.apagado ? ' apagado' : ''), 'data-bloque': id },
        h('div', {
            class: 'bloque-cab', role: 'button', tabindex: '0', 'aria-expanded': String(abierto),
            onclick: (e) => {
                if (e.target.closest('.interruptor')) return;
                const ahora = el.classList.toggle('cerrado');
                ahora ? S.abiertos.delete(id) : S.abiertos.add(id);
                e.currentTarget.setAttribute('aria-expanded', String(!ahora));
                if (!ahora && !cuerpo.hasChildNodes()) agregar(cuerpo, [contenido()]);
            },
            onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } },
        },
        ico('fas fa-chevron-down', 'caret'), titulo,
        h('span', { class: 'resumen' }, resumen),
        o.interruptor),
        cuerpo);
    if (abierto) agregar(cuerpo, [contenido()]);
    return el;
}

/* Un bloque que se puede prender y apagar entero (panel, aviso). */
function interruptor(d, clave, base) {
    return h('label', { class: 'interruptor', title: 'Si lo apagás, se borra del archivo al guardar' },
        h('input', {
            type: 'checkbox', checked: !!d[clave],
            onchange: (e) => {
                if (e.target.checked) {
                    d[clave] = S.apartados[clave] || base();
                    S.abiertos.add(clave);
                } else {
                    S.apartados[clave] = d[clave];
                    d[clave] = null;
                }
                marcar();
                pintarMain();
            },
        }), 'Activo');
}

/* ============================================================ barra lateral */

function pintarSide() {
    const side = $('#side');
    const angosta = S.vista === 'seccion';
    side.classList.toggle('angosta', angosta);
    $('#cols').classList.toggle('angosta', angosta);

    const lista = h('div', {}, S.proyectos.map((p, i) => h('div', {
        class: 'item' + (p.slug === S.slug && !S.nuevo ? ' on' : ''),
        title: p.error ? 'Error de formato: ' + p.error : p.titulo,
        onclick: () => abrir(p.slug),
    },
    !angosta && h('span', { class: 'grip', title: 'Arrastrar para cambiar el orden en la home' }, ico('fas fa-grip-vertical')),
    !angosta && h('span', { class: 'num' }, i + 1),
    h('span', { class: 'mini', style: fondo(p.portada) }),
    !angosta && h('span', { class: 'nombre' }, p.titulo),
    !angosta && p.error && ico('fas fa-triangle-exclamation', 'error-ico'))));

    poner(side);
    agregar(side, [
        !angosta && h('div', { class: 'etiqueta' }, 'Proyectos · orden en la home'),
        lista,
        S.nuevo && h('div', { class: 'item on' }, h('span', { class: 'mini' }), !angosta && h('span', { class: 'nombre' }, (S.datos.titulo || 'Nuevo') + ' (sin guardar)')),
        h('button', { class: 'item', type: 'button', style: { color: 'var(--acento)' }, title: 'Nuevo proyecto', onclick: nuevoProyecto },
            ico('fas fa-plus'), !angosta && 'Nuevo proyecto'),
        !angosta && h('div', { class: 'etiqueta', style: { marginTop: '18px' } }, 'Biblioteca'),
        h('button', { class: 'item' + (S.vista === 'imagenes' ? ' on' : ''), type: 'button', title: 'Imágenes', onclick: () => irA('imagenes') },
            ico('far fa-images'), !angosta && 'Imágenes'),
        h('button', { class: 'item' + (S.vista === 'config' ? ' on' : ''), type: 'button', title: 'Configuración', onclick: () => irA('config') },
            ico('fas fa-gear'), !angosta && 'Configuración'),
    ]);

    if (!angosta) ordenable(lista, S.proyectos, guardarOrden);
}

async function guardarOrden() {
    pintarSide();
    try {
        const r = await api('POST', '/api/orden', { slugs: S.proyectos.map((p) => p.slug) });
        if (r.cambiados.length) {
            mostrarBuild(r.build, 'Orden de la home actualizado');
            refrescarPrevia();
            refrescarEstado();
        }
    } catch (e) {
        toast(e.message, true);
        await cargarProyectos();
    }
}

async function cargarProyectos() {
    S.proyectos = await api('GET', '/api/proyectos');
    pintarSide();
}

/* ============================================================ navegación */

function irA(vista) {
    if ((S.vista === 'proyecto' || S.vista === 'seccion') && !puedoSalir()) return;
    if (S.vista === 'proyecto' || S.vista === 'seccion') { S.sucio = false; S.nuevo = false; }
    S.vista = vista;
    pintarTodo();
}

async function abrir(slug, { forzar = false } = {}) {
    if (!forzar && !puedoSalir()) return;
    try {
        const r = await api('GET', '/api/proyecto/' + encodeURIComponent(slug));
        Object.assign(S, { slug, datos: r.datos, nuevo: false, sucio: false, vista: 'proyecto', sec: 0, apartados: {} });
        pintarTodo();
        cargarPrevia();
    } catch (e) {
        toast(e.message, true);
    }
}

function abrirSeccion(i) {
    S.vista = 'seccion';
    S.sec = i;
    S.medioSel = 0;
    pintarTodo();
    marcarSeccionEnPrevia();
    $('#main').scrollTop = 0;
}

function pintarTodo() {
    pintarSide();
    pintarMain();
    pintarPreviaCab();
}

function pintarMain() {
    const main = $('#main');
    const scroll = main.scrollTop;
    let contenido;
    if (S.vista === 'proyecto') contenido = editorProyecto();
    else if (S.vista === 'seccion') contenido = editorSeccion();
    else if (S.vista === 'imagenes') contenido = vistaImagenes();
    else if (S.vista === 'config') contenido = vistaConfig();
    else contenido = h('div', { class: 'vacio' }, h('h2', {}, 'Elegí un proyecto'), 'O creá uno nuevo desde la lista de la izquierda.');
    poner(main, contenido);
    main.scrollTop = scroll;
}

/* ======================================================== editor proyecto */

function resumenPanel(p) {
    if (!p) return 'apagado';
    const n = (p.item || []).length;
    return [p.titulo, n + (n === 1 ? ' ítem' : ' ítems')].filter(Boolean).join(' · ');
}

function editorProyecto() {
    const d = S.datos;
    d.hero = d.hero || {};
    const hero = d.hero;
    const botones = d.boton = d.boton || [];
    const secciones = d.seccion = d.seccion || [];

    const cab = h('div', { class: 'cab' },
        h('h1', {}, d.titulo || 'Proyecto nuevo'),
        h('span', { class: 'archivo' }, `content/${S.slug}.toml`));

    const acciones = h('div', { class: 'acciones' },
        h('button', { class: 'btn primario', type: 'button', id: 'btn-guardar', onclick: guardar, title: 'Ctrl+S' },
            ico('fas fa-floppy-disk'), S.nuevo ? 'Crear proyecto' : 'Guardar y construir'),
        !S.nuevo && h('button', { class: 'btn', type: 'button', onclick: duplicarProyecto }, ico('far fa-copy'), 'Duplicar'),
        !S.nuevo && h('button', { class: 'btn peligro', type: 'button', onclick: borrarProyecto, title: 'Borrar proyecto' }, ico('far fa-trash-can')),
        S.nuevo && h('button', { class: 'btn', type: 'button', onclick: () => { S.sucio = false; S.nuevo = false; S.vista = 'vacio'; S.slug = null; pintarTodo(); cargarPrevia(); } }, 'Descartar'),
        h('span', { class: 'sucio-marca', hidden: !S.sucio }, '● Cambios sin guardar'));

    const tarjeta = bloque('tarjeta', 'Tarjeta en la home', 'título, portada, tags', () => h('div', {},
        h('div', { class: 'grid2' },
            h('div', {},
                campoTexto('Título', d, 'titulo', { req: true, alCambiar: (v) => { cab.firstChild.textContent = v || 'Proyecto nuevo'; } }),
                campoTexto('Categoría', d, 'categoria', { req: true, placeholder: 'Indie • Roguelike', ayuda: 'La etiqueta chica arriba de la tarjeta.' })),
            campoImagen('Portada', d, 'portada', { req: true, ayuda: 'También arma la imagen de preview para LinkedIn.' })),
        campoTags('Tags', d, 'tags'),
        campoArea('Resumen', d, 'resumen', { req: true, filas: 3, contador: true, ayuda: 'El texto de la tarjeta. También es la descripción al compartir el link.' })));

    const encabezado = bloque('hero', 'Encabezado', hero.imagen ? hero.imagen : 'sin imagen', () => h('div', {},
        h('div', { class: 'grid2' },
            campoTexto('Etiqueta', hero, 'tag', { placeholder: 'Indie | Unity' }),
            campoTexto('Título', hero, 'titulo')),
        campoArea('Descripción', hero, 'descripcion', { filas: 4 }),
        campoImagen('Imagen', hero, 'imagen', { ayuda: 'Si el proyecto está bajo NDA, dejala vacía: el panel de highlights ocupa ese lugar.' }),
        h('div', { class: 'grid2' },
            campoTexto('Texto alternativo', hero, 'alt', { placeholder: 'Qué se ve en la imagen' }),
            campoTexto('Epígrafe', hero, 'caption')),
        campoVideo('Video (la imagen se vuelve reproducible)', hero, 'video')));

    const bloqueBotones = bloque('botones', 'Botones', botones.length ? botones.length + (botones.length === 1 ? ' botón' : ' botones') : 'ninguno', () => {
        const caja = h('div', {});
        const pintar = () => {
            const lista = h('div', {}, botones.map((b, i) => h('div', { class: 'tarjeta-sub' },
                h('div', { class: 'sub-cab' },
                    h('span', { class: 'grip' }, ico('fas fa-grip-vertical')),
                    h('span', { class: 'tenue chico' }, 'Botón ' + (i + 1)),
                    h('span', { class: 'der' },
                        h('button', { class: 'btn chico icono peligro', type: 'button', title: 'Borrar botón', onclick: () => { botones.splice(i, 1); marcar(); pintar(); } }, ico('far fa-trash-can')))),
                h('div', { class: 'grid2' },
                    campoTexto('Texto', b, 'texto', { placeholder: 'Ver en Steam' }),
                    campoTexto('Link', b, 'url', { placeholder: 'https://…' })),
                h('div', { class: 'grid2' },
                    campoIcono('Ícono', b, 'icono'),
                    h('div', {}, campoCheck('Principal (celeste)', b, 'primario'))))));
            poner(caja, lista,
                h('button', { class: 'link', type: 'button', style: { marginTop: '10px' }, onclick: () => { botones.push({ texto: '', url: '', icono: '' }); marcar(); pintar(); } }, ico('fas fa-plus'), 'Agregar botón'));
            ordenable(lista, botones, () => { marcar(); pintar(); });
        };
        pintar();
        return caja;
    });

    const panel = d.panel;
    const bloquePanel = bloque('panel', 'Panel de highlights', resumenPanel(panel), () => {
        if (!d.panel) return h('div', { class: 'ayuda' }, 'Prendelo para agregar el recuadro de highlights del encabezado.');
        const p = d.panel;
        p.item = p.item || [];
        const caja = h('div', {});
        const pintar = () => {
            const lista = h('div', {}, p.item.map((it, i) => h('div', { class: 'fila' },
                h('span', { class: 'grip' }, ico('fas fa-grip-vertical')),
                h('input', { class: 'campo', style: { flex: '0 0 40%', fontWeight: '600' }, value: it.fuerte || '', placeholder: 'Lo que hiciste', oninput: (e) => { it.fuerte = e.target.value; marcar(); } }),
                h('input', { class: 'campo', value: it.texto || '', placeholder: 'La explicación en una línea', oninput: (e) => { it.texto = e.target.value; marcar(); } }),
                h('button', { class: 'btn chico icono', type: 'button', title: 'Borrar ítem', onclick: () => { p.item.splice(i, 1); marcar(); pintar(); } }, ico('fas fa-xmark')))));
            poner(caja, lista,
                h('button', { class: 'link', type: 'button', style: { marginTop: '8px' }, onclick: () => { p.item.push({ fuerte: '', texto: '' }); marcar(); pintar(); } }, ico('fas fa-plus'), 'Agregar ítem'));
            ordenable(lista, p.item, () => { marcar(); pintar(); });
        };
        pintar();
        return h('div', {},
            campoTexto('Título', p, 'titulo', { placeholder: 'Design Dashboard' }),
            campoArea('Intro', p, 'intro', { filas: 2 }),
            h('div', { class: 'f' }, h('div', { class: 'lbl' }, 'Ítems'), caja));
    }, { interruptor: interruptor(d, 'panel', () => ({ titulo: '', intro: '', item: [{ fuerte: '', texto: '' }] })), apagado: !panel });

    const bloqueAviso = bloque('aviso', 'Aviso', d.aviso ? (d.aviso.titulo || 'sin título') : 'apagado', () => {
        if (!d.aviso) return h('div', { class: 'ayuda' }, 'Una franja arriba de las secciones para aclarar algo de entrada: un NDA, un proyecto en desarrollo.');
        return h('div', {},
            h('div', { class: 'grid2' },
                campoIcono('Ícono', d.aviso, 'icono'),
                campoTexto('Título', d.aviso, 'titulo', { placeholder: 'Under NDA' })),
            campoArea('Texto', d.aviso, 'texto', { filas: 3 }));
    }, { interruptor: interruptor(d, 'aviso', () => ({ icono: 'fas fa-lock', titulo: '', texto: '' })), apagado: !d.aviso });

    const opciones = bloque('opciones', 'Opciones de página', [d.indice && 'con índice', d.compacto && 'compacta'].filter(Boolean).join(' · ') || 'normal', () => h('div', {},
        h('div', {}, campoCheck('Índice de secciones (tarjetas arriba, como en Unreal Engine Systems)', d, 'indice', pintarMain)),
        d.indice && campoTexto('Título del índice', d, 'indice_titulo', { placeholder: 'Systems Overview' }),
        h('div', {}, campoCheck('Medidas compactas', d, 'compacto')),
        h('div', { class: 'ayuda' }, 'Compacta usa las mismas reglas con medidas algo más ajustadas (class="project-compact").')));

    const bloqueSecciones = bloque('secciones', 'Secciones', String(secciones.length), () => {
        const caja = h('div', {});
        const pintar = () => {
            const lista = h('div', {}, secciones.map((s, i) => {
                const medios = (s.galeria || s.carousel || []).length;
                return h('div', { class: 'fila' },
                    h('span', { class: 'grip' }, ico('fas fa-grip-vertical')),
                    h('span', { class: 'txt', onclick: () => abrirSeccion(i) }, s.titulo || 'Sección sin título'),
                    medios ? h('span', { class: 'meta' }, ico('far fa-image'), ' ', medios) : null,
                    h('button', { class: 'btn chico icono', type: 'button', title: 'Duplicar sección', onclick: () => { secciones.splice(i + 1, 0, sinAnotar(structuredClone(s))); marcar(); pintar(); } }, ico('far fa-copy')),
                    h('button', {
                        class: 'btn chico icono peligro', type: 'button', title: 'Borrar sección',
                        onclick: () => { if (confirm(`¿Borrar la sección "${s.titulo || 'sin título'}"?`)) { secciones.splice(i, 1); marcar(); pintar(); } },
                    }, ico('far fa-trash-can')),
                    h('button', { class: 'btn chico icono', type: 'button', title: 'Editar', onclick: () => abrirSeccion(i) }, ico('fas fa-chevron-right')));
            }));
            poner(caja, lista,
                h('button', {
                    class: 'link', type: 'button', style: { marginTop: '10px' },
                    onclick: () => {
                        secciones.push({ titulo: 'Nueva sección', intro: '', columna_titulo: 'Qué hice', lista: [], impacto_titulo: 'Impacto', impacto_texto: '' });
                        marcar();
                        abrirSeccion(secciones.length - 1);
                    },
                }, ico('fas fa-plus'), 'Agregar sección'));
            ordenable(lista, secciones, () => { marcar(); pintar(); });
        };
        pintar();
        return caja;
    });

    return h('div', {}, cab, acciones, tarjeta, encabezado, bloquePanel, bloqueAviso, bloqueBotones, opciones, bloqueSecciones);
}

/* ========================================================= editor sección */

function editorSeccion() {
    const d = S.datos;
    const secciones = d.seccion;
    const s = secciones[S.sec];
    if (!s) { S.vista = 'proyecto'; return editorProyecto(); }

    const tituloRuta = h('span', { class: 'actual' }, s.titulo || 'Sin título');
    const ruta = h('div', { class: 'ruta' },
        h('button', { class: 'paso', type: 'button', onclick: volverAProyecto }, d.titulo || 'Proyecto'),
        ico('fas fa-chevron-right', 'sep'),
        h('button', { class: 'paso', type: 'button', onclick: volverAProyecto }, 'Secciones'),
        ico('fas fa-chevron-right', 'sep'),
        tituloRuta,
        h('span', { class: 'tenue chico' }, `${S.sec + 1} de ${secciones.length}`),
        h('span', { class: 'der' },
            h('button', { class: 'btn icono', type: 'button', title: 'Sección anterior', onclick: () => S.sec > 0 && abrirSeccion(S.sec - 1) }, ico('fas fa-arrow-up')),
            h('button', { class: 'btn icono', type: 'button', title: 'Sección siguiente', onclick: () => S.sec < secciones.length - 1 && abrirSeccion(S.sec + 1) }, ico('fas fa-arrow-down')),
            h('button', { class: 'btn', type: 'button', onclick: volverAProyecto }, ico('fas fa-arrow-left'), 'Volver'),
            h('button', { class: 'btn primario', type: 'button', onclick: guardar, title: 'Ctrl+S' }, ico('fas fa-floppy-disk'), S.nuevo ? 'Crear' : 'Guardar')));

    const idCampo = d.indice ? campoTexto('Id (para el índice)', s, 'id', { placeholder: slugificar(s.titulo), ayuda: 'Vacío: se completa solo con el título.' }) : null;

    return h('div', {},
        ruta,
        h('span', { class: 'sucio-marca', hidden: !S.sucio, style: { display: 'block', marginTop: '-6px', marginBottom: '6px' } }, '● Cambios sin guardar'),
        h('div', { class: d.indice ? 'grid2' : '' },
            campoTexto('Título', s, 'titulo', { alCambiar: (v) => { tituloRuta.textContent = v || 'Sin título'; } }),
            d.indice && campoTexto('Subtítulo en el índice', s, 'subtitulo', { placeholder: 'Melee y a distancia' })),
        idCampo,
        campoArea('Intro', s, 'intro', { filas: 4 }),
        h('div', { class: 'grid2' },
            h('div', { class: 'f' },
                h('div', { class: 'lbl' }, 'Columna izquierda'),
                h('div', { class: 'tarjeta-sub', style: { marginTop: 0 } },
                    campoTexto('Título de la columna', s, 'columna_titulo', { placeholder: 'Qué hice' }),
                    h('div', { class: 'f' }, h('div', { class: 'lbl' }, 'Puntos'), campoLista(s, 'lista')))),
            h('div', { class: 'f' },
                h('div', { class: 'lbl' }, 'Recuadro de impacto'),
                h('div', { class: 'tarjeta-sub', style: { marginTop: 0 } },
                    campoTexto('Título del recuadro', s, 'impacto_titulo', { placeholder: 'Impacto en el juego' }),
                    campoArea('Texto', s, 'impacto_texto', { filas: 5 })))),
        editorMedios(s));
}

function volverAProyecto() {
    S.vista = 'proyecto';
    pintarTodo();
    quitarMarcaPrevia();
}

function editorMedios(s) {
    const caja = h('div', { class: 'f', style: { marginTop: '20px' } });
    const modo = () => ((s.carousel || []).length ? 'carousel' : 'galeria');

    const pintar = () => {
        const m = modo();
        const items = s[m] = s[m] || [];
        if (S.medioSel >= items.length) S.medioSel = Math.max(0, items.length - 1);

        const cambiarModo = (nuevo) => {
            if (nuevo === m) return;
            if (!items.length) {
                toast('Agregá una imagen primero: el modo se guarda con las imágenes.');
                return;
            }
            s[nuevo] = items.map(sinAnotar);
            s[m] = [];
            marcar();
            pintar();
            refrescarPrevia({ silencioso: true });
        };

        const grilla = h('div', { class: 'medios' }, items.map((it, i) => {
            const id = it.video ? youtubeId(it.video) : null;
            return h('div', { class: 'medio' + (i === S.medioSel ? ' sel' : ''), onclick: () => { S.medioSel = i; pintar(); } },
                h('div', { class: 'vista', style: fondo(it.archivo) }, !it.archivo && ico('far fa-image')),
                id && h('span', { class: 'badge' }, ico('fab fa-youtube'), ' video'),
                h('span', { class: 'grip', title: 'Arrastrar' }, ico('fas fa-grip-vertical')),
                h('div', { class: 'pie' },
                    !String(it.alt || '').trim() && h('i', { class: 'fas fa-triangle-exclamation falta-alt', title: 'Falta el texto alternativo' }),
                    h('span', {}, it.caption || it.archivo || '—')));
        }));

        const sel = items[S.medioSel];
        const detalle = sel ? detalleMedio(sel, () => { items.splice(S.medioSel, 1); marcar(); pintar(); }, pintar) : null;

        const agregarNombres = (nombres) => {
            for (const n of nombres) items.push({ archivo: n, alt: '', caption: '' });
            if (nombres.length) { S.medioSel = items.length - 1; marcar(); pintar(); }
        };

        const zona = zonaSubida((nombres) => agregarNombres(nombres));
        const ytInput = h('input', { class: 'campo', placeholder: 'Pegá el link de YouTube y Enter', style: { display: 'none' } });
        ytInput.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const id = youtubeId(ytInput.value);
            if (!id) { toast('Ese link no parece de YouTube.', true); return; }
            items.push({
                archivo: `https://img.youtube.com/vi/${id}/maxresdefault.jpg`,
                alt: '', caption: '',
                video: `https://www.youtube.com/embed/${id}`,
            });
            S.medioSel = items.length - 1;
            marcar();
            pintar();
        });

        poner(caja, 
            h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
                h('span', { class: 'lbl', style: { margin: 0, fontSize: '12px', color: 'var(--tenue)' } }, 'Imágenes y videos'),
                h('span', { class: 'tenue chico' }, items.length ? `${items.length}` : ''),
                h('span', { class: 'seg', style: { marginLeft: 'auto' }, role: 'group', 'aria-label': 'Cómo se muestran' },
                    h('button', { type: 'button', class: m === 'galeria' ? 'on' : '', onclick: () => cambiarModo('galeria'), title: 'Grilla: pocas imágenes' }, 'Galería'),
                    h('button', { type: 'button', class: m === 'carousel' ? 'on' : '', onclick: () => cambiarModo('carousel'), title: 'Fila que se desliza: muchas imágenes' }, 'Carousel'))),
            items.length ? grilla : h('div', { class: 'ayuda' }, 'Sin imágenes. En el celular la galería y el carousel se deslizan con el dedo.'),
            h('div', { class: 'zona-fila' },
                zona,
                h('button', { class: 'btn', type: 'button', onclick: () => elegirImagenes({ multiple: true }).then(agregarNombres) }, ico('far fa-images'), 'Biblioteca'),
                h('button', { class: 'btn', type: 'button', onclick: () => { ytInput.style.display = ''; ytInput.focus(); } }, ico('fab fa-youtube'), 'YouTube')),
            h('div', { style: { marginTop: '6px' } }, ytInput),
            detalle);
        if (items.length) ordenable(grilla, items, (a, b) => { S.medioSel = b; marcar(); pintar(); });
    };
    pintar();
    return caja;
}

function detalleMedio(it, borrar, repintar) {
    const id = it.video ? youtubeId(it.video) : null;
    const esYoutube = /img\.youtube\.com/.test(it.archivo || '');
    const altAviso = h('div', { class: 'aviso-linea', hidden: !!String(it.alt || '').trim() }, ico('fas fa-triangle-exclamation'), ' Falta el texto alternativo: lo usan los lectores de pantalla.');
    return h('div', { class: 'tarjeta-sub', style: { marginTop: '12px' } },
        h('div', { class: 'sub-cab' },
            h('span', { class: 'tenue chico' }, id ? 'Video de YouTube' : 'Imagen'),
            h('span', { class: 'der' },
                h('button', { class: 'btn chico peligro', type: 'button', onclick: borrar }, ico('far fa-trash-can'), 'Quitar'))),
        esYoutube
            ? h('div', { class: 'ok-linea' }, ico('fas fa-check'), ' Miniatura sacada de YouTube automáticamente.')
            : campoImagen('Archivo', it, 'archivo', { alCambiar: repintar }),
        h('div', { class: 'grid2' },
            campoTexto('Epígrafe', it, 'caption', { placeholder: 'Lo que se ve encima de la imagen' }),
            campoTexto('Texto alternativo', it, 'alt', {
                placeholder: 'Qué se ve, para quien no puede verla',
                alCambiar: (v) => { altAviso.hidden = !!v.trim(); },
            })),
        altAviso,
        campoVideo('Video (opcional)', it, 'video', (nuevoId) => {
            if (!it.archivo || esYoutube) it.archivo = `https://img.youtube.com/vi/${nuevoId}/maxresdefault.jpg`;
            repintar();
        }));
}

/* ========================================================= subir imágenes */

function zonaSubida(alTerminar) {
    const input = h('input', { type: 'file', accept: '.png,.jpg,.jpeg,.webp', multiple: true, hidden: true,
        onchange: () => { subir([...input.files]); input.value = ''; } });
    const zona = h('div', {
        class: 'zona', role: 'button', tabindex: '0',
        onclick: () => input.click(),
        onkeydown: (e) => { if (e.key === 'Enter') input.click(); },
        ondragover: (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); zona.classList.add('encima'); } },
        ondragleave: () => zona.classList.remove('encima'),
        ondrop: (e) => {
            if (!e.dataTransfer.files.length) return;
            e.preventDefault();
            zona.classList.remove('encima');
            subir([...e.dataTransfer.files]);
        },
    }, ico('fas fa-upload'), ' Soltá imágenes acá o hacé clic: se pasan a WebP solas', input);

    async function subir(archivos) {
        if (!archivos.length) return;
        const fd = new FormData();
        archivos.forEach((a) => fd.append('archivos', a));
        poner(zona, ico('fas fa-spinner fa-spin'), ` Subiendo y convirtiendo ${archivos.length}…`);
        try {
            const r = await api('POST', '/api/imagenes', fd);
            S.imagenes = null;
            if (r.rechazadas.length) toast('No son imágenes: ' + r.rechazadas.join(', '), true);
            toast(r.nombres.length === 1 ? 'Imagen agregada' : `${r.nombres.length} imágenes agregadas`);
            refrescarEstado();
            alTerminar(r.nombres);
        } catch (e) {
            toast(e.message, true);
        } finally {
            poner(zona, ico('fas fa-upload'), ' Soltá imágenes acá o hacé clic: se pasan a WebP solas', input);
        }
    }
    return zona;
}

async function cargarImagenes() {
    if (!S.imagenes) S.imagenes = await api('GET', '/api/imagenes');
    return S.imagenes;
}

/* Selector de imágenes de la biblioteca. Devuelve una promesa con los nombres. */
function elegirImagenes({ multiple }) {
    return new Promise(async (resolver) => {
        let elegidas = [];
        let filtro = '';
        const grilla = h('div', { class: 'galeria-lib' });
        const contador = h('span', { class: 'tenue chico izq' });
        const listo = h('button', { class: 'btn primario', type: 'button', onclick: () => terminar(elegidas) }, 'Agregar');

        const pintar = async () => {
            const imgs = (await cargarImagenes()).filter((i) => i.nombre.toLowerCase().includes(filtro));
            poner(grilla, ...imgs.map((i) => h('div', {
                class: 'lib-item elegible' + (elegidas.includes(i.nombre) ? ' sel' : ''),
                title: i.nombre,
                onclick: () => {
                    if (!multiple) { terminar([i.nombre]); return; }
                    elegidas = elegidas.includes(i.nombre) ? elegidas.filter((x) => x !== i.nombre) : [...elegidas, i.nombre];
                    pintar();
                },
            },
            h('img', { src: urlImagen(i.nombre), alt: '', loading: 'lazy' }),
            ico('fas fa-circle-check', 'tilde'),
            h('div', { class: 'info' }, h('div', { class: 'n' }, i.nombre),
                h('div', { class: 'usos' }, i.ancho ? `${i.ancho}×${i.alto}` : '', i.usada_en.length ? ' · ' + i.usada_en.join(', ') : '')))));
            contador.textContent = multiple ? `${elegidas.length} elegidas` : '';
            listo.textContent = elegidas.length > 1 ? `Agregar ${elegidas.length}` : 'Agregar';
        };

        const terminar = (nombres) => { cerrarModal(); resolver(nombres); };

        abrirModal({
            titulo: multiple ? 'Elegir imágenes' : 'Elegir imagen',
            ancho: true,
            alCerrar: () => resolver([]),
            cuerpo: h('div', {},
                h('div', { class: 'zona-fila' },
                    h('input', { class: 'campo', placeholder: 'Buscar por nombre', style: { flex: '0 0 40%' }, oninput: (e) => { filtro = e.target.value.toLowerCase(); pintar(); } }),
                    zonaSubida((nombres) => {
                        if (!multiple && nombres.length) { terminar([nombres[0]]); return; }
                        elegidas = [...elegidas, ...nombres];
                        pintar();
                    })),
                grilla),
            pie: multiple ? [contador, h('button', { class: 'btn', type: 'button', onclick: () => terminar([]) }, 'Cancelar'), listo] : null,
        });
        pintar();
    });
}

/* ======================================================= vista imágenes */

function vistaImagenes() {
    const caja = h('div', {});
    let filtro = '';
    const grilla = h('div', { class: 'galeria-lib' });
    const pintar = async () => {
        const todas = await cargarImagenes();
        const imgs = todas.filter((i) => i.nombre.toLowerCase().includes(filtro));
        poner(grilla, ...imgs.map((i) => h('div', { class: 'lib-item', title: i.nombre },
            h('a', { href: urlImagen(i.nombre), target: '_blank', rel: 'noopener' }, h('img', { src: urlImagen(i.nombre), alt: '', loading: 'lazy' })),
            h('button', {
                class: 'btn chico icono borrar peligro', type: 'button', title: i.usada_en.length ? 'En uso: no se puede borrar' : 'Borrar imagen',
                onclick: async () => {
                    if (i.usada_en.length) { toast('La usa: ' + i.usada_en.join(', ') + '. Sacala de ahí primero.', true); return; }
                    if (!confirm(`¿Borrar assets/img/${i.nombre}? El original en _originals/ queda como respaldo.`)) return;
                    try { await api('DELETE', '/api/imagenes/' + encodeURIComponent(i.nombre)); S.imagenes = null; pintar(); refrescarEstado(); toast('Imagen borrada'); }
                    catch (e) { toast(e.message, true); }
                },
            }, ico('far fa-trash-can')),
            h('div', { class: 'info' },
                h('div', { class: 'n' }, i.nombre),
                h('div', { class: 'usos' }, [i.ancho ? `${i.ancho}×${i.alto}` : '', pesoLegible(i.peso)].filter(Boolean).join(' · ')),
                h('div', { class: 'usos', style: { color: i.usada_en.length ? 'var(--tenue)' : 'var(--muy-tenue)' } },
                    i.usada_en.length ? 'Usada en: ' + i.usada_en.map((s) => (S.proyectos.find((p) => p.slug === s) || {}).titulo || s).join(', ') : 'Sin usar')))));
        cont.textContent = `${todas.length} imágenes`;
    };
    const cont = h('span', { class: 'archivo' });
    caja.append(
        h('div', { class: 'cab' }, h('h1', {}, 'Imágenes'), cont),
        h('div', { class: 'zona-fila' },
            h('input', { class: 'campo', placeholder: 'Buscar por nombre', style: { flex: '0 0 40%' }, oninput: (e) => { filtro = e.target.value.toLowerCase(); pintar(); } }),
            zonaSubida(() => pintar())),
        grilla);
    S.imagenes = null;
    pintar();
    return caja;
}

/* ========================================================= configuración */

function vistaConfig() {
    const caja = h('div', {}, h('div', { class: 'cab' }, h('h1', {}, 'Configuración'), h('span', { class: 'archivo' }, '_backoffice/config.json')));
    (async () => {
        const cfg = S.config = await api('GET', '/api/config');
        const guardarCfg = async () => {
            try { S.config = await api('PUT', '/api/config', cfg); toast('Configuración guardada'); }
            catch (e) { toast(e.message, true); }
        };
        caja.append(
            h('div', { class: 'bloque' }, h('div', { class: 'bloque-cuerpo', style: { borderTop: 0 } },
                h('div', { class: 'f' }, h('label', {}, 'Puerto'),
                    h('input', { class: 'campo', type: 'number', value: cfg.puerto, style: { width: '140px' }, onchange: (e) => { cfg.puerto = parseInt(e.target.value, 10) || 5173; guardarCfg(); } }),
                    h('div', { class: 'ayuda' }, 'Se aplica la próxima vez que abras el backoffice. Si está ocupado, usa el siguiente libre.')),
                h('div', {}, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: cfg.abrir_navegador, onchange: (e) => { cfg.abrir_navegador = e.target.checked; guardarCfg(); } }), 'Abrir el navegador al arrancar')),
                h('div', {}, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: cfg.push_al_publicar, onchange: (e) => { cfg.push_al_publicar = e.target.checked; guardarCfg(); } }), 'Al publicar, hacer push a GitHub (si no, solo el commit)')))));
    })().catch((e) => toast(e.message, true));
    return caja;
}

/* ================================================================ guardar */

function validar() {
    const d = S.datos;
    const faltan = Object.keys(OBLIGATORIOS).filter((k) => !String(d[k] ?? '').trim());
    if (!faltan.length) return true;
    if (S.vista !== 'proyecto') { S.vista = 'proyecto'; pintarTodo(); }
    if (!S.abiertos.has('tarjeta')) { S.abiertos.add('tarjeta'); pintarMain(); }
    for (const k of faltan) document.querySelector(`[data-campo="${k}"]`)?.classList.add('falta');
    document.querySelector('.falta')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    toast('Falta completar: ' + faltan.map((k) => OBLIGATORIOS[k]).join(', '), true);
    return false;
}

/* Lo que se manda al servidor. Sin "orden": lo maneja la lista de la
 * izquierda, y así un proyecto abierto no pisa un reordenamiento. */
function datosParaGuardar() {
    const d = structuredClone(S.datos);
    delete d.orden;
    if (d.indice) for (const s of d.seccion || []) if (!String(s.id || '').trim()) s.id = slugificar(s.titulo);
    return d;
}

async function guardar() {
    if (!validar()) return;
    const botones = document.querySelectorAll('#btn-guardar, .ruta .btn.primario');
    botones.forEach((b) => b.setAttribute('aria-busy', 'true'));
    try {
        if (S.nuevo) {
            const r = await api('POST', '/api/proyectos', { slug: S.slug, datos: sinAnotar(datosParaGuardar()) });
            S.sucio = false;
            mostrarBuild(r.build, 'Proyecto creado');
            await cargarProyectos();
            await abrir(r.slug, { forzar: true });
        } else {
            const r = await api('PUT', '/api/proyecto/' + encodeURIComponent(S.slug), { datos: datosParaGuardar() });
            S.datos = r.datos;
            S.sucio = false;
            S.apartados = {};
            mostrarBuild(r.build, r.cambio ? 'Guardado y construido' : 'Sin cambios en el archivo; build corrido');
            pintarMain();
            await cargarProyectos();
            refrescarPrevia();
        }
        refrescarEstado();
    } catch (e) {
        toast(e.message, true);
    } finally {
        botones.forEach((b) => b.removeAttribute('aria-busy'));
    }
}

function mostrarBuild(b, msgOk) {
    const log = $('#log');
    if (!b) { log.hidden = true; return; }
    const cerrar = h('button', { class: 'btn chico', type: 'button', onclick: () => { log.hidden = true; } }, 'Cerrar');
    if (!b.ok) {
        log.className = 'log error';
        poner(log, ico('fas fa-circle-xmark'),
            h('div', { class: 'log-cuerpo' }, h('strong', {}, 'El build falló. '), 'El archivo quedó guardado; corregí esto y guardá de nuevo.', h('pre', {}, b.salida)),
            cerrar);
        log.hidden = false;
        return;
    }
    if (b.avisos.length) {
        const pre = h('pre', { hidden: true }, b.salida);
        log.className = 'log avisos';
        poner(log, ico('fas fa-triangle-exclamation'),
            h('div', { class: 'log-cuerpo' }, h('strong', {}, msgOk + ', con avisos:'),
                h('ul', {}, b.avisos.map((a) => h('li', {}, a))),
                h('button', { class: 'link', type: 'button', onclick: () => { pre.hidden = !pre.hidden; } }, 'Ver salida completa'), pre),
            cerrar);
        log.hidden = false;
        return;
    }
    log.hidden = true;
    toast(msgOk);
}

/* ===================================================== crear y duplicar */

function pedirNombre({ titulo, boton, valor = '' }) {
    return new Promise((resolver) => {
        let slugTocado = false;
        const err = h('div', { class: 'aviso-linea', hidden: true });
        const inSlug = h('input', { class: 'campo', value: slugificar(valor), oninput: () => { slugTocado = true; revisar(); } });
        const inTitulo = h('input', {
            class: 'campo', value: valor, placeholder: 'Mi juego nuevo',
            oninput: () => { if (!slugTocado) inSlug.value = slugificar(inTitulo.value); revisar(); },
            onkeydown: (e) => { if (e.key === 'Enter') ok(); },
        });
        let timer;
        const revisar = () => {
            clearTimeout(timer);
            timer = setTimeout(async () => {
                const s = slugificar(inSlug.value);
                if (!s) { err.hidden = true; return; }
                const r = await api('GET', '/api/slug?titulo=' + encodeURIComponent(s));
                err.textContent = `Ya existe content/${r.slug}.toml`;
                err.hidden = !r.existe;
            }, 200);
        };
        const ok = () => {
            const t = inTitulo.value.trim();
            const s = slugificar(inSlug.value);
            if (!t) { err.textContent = 'Escribí un título.'; err.hidden = false; return; }
            if (!s) { err.textContent = 'La dirección no puede quedar vacía.'; err.hidden = false; return; }
            if (S.proyectos.some((p) => p.slug === s)) { err.textContent = `Ya existe content/${s}.toml`; err.hidden = false; return; }
            cerrarModal();
            resolver({ titulo: t, slug: s });
        };
        abrirModal({
            titulo,
            alCerrar: () => resolver(null),
            cuerpo: h('div', {},
                h('div', { class: 'f' }, h('label', {}, 'Título'), inTitulo),
                h('div', { class: 'f' }, h('label', {}, 'Dirección'), inSlug,
                    h('div', { class: 'ayuda' }, 'Se publica en /pages/', h('span', {}, '…'), '.html. Sin espacios ni acentos.')),
                err),
            pie: [h('button', { class: 'btn', type: 'button', onclick: () => { cerrarModal(); resolver(null); } }, 'Cancelar'),
                h('button', { class: 'btn primario', type: 'button', onclick: ok }, boton)],
        });
        const actualizarAyuda = () => { $('#modal .ayuda span').textContent = slugificar(inSlug.value) || '…'; };
        inSlug.addEventListener('input', actualizarAyuda);
        inTitulo.addEventListener('input', actualizarAyuda);
        actualizarAyuda();
        inTitulo.focus();
        if (valor) revisar();
    });
}

async function nuevoProyecto() {
    if ((S.vista === 'proyecto' || S.vista === 'seccion') && !puedoSalir()) return;
    const r = await pedirNombre({ titulo: 'Nuevo proyecto', boton: 'Empezar' });
    if (!r) return;
    Object.assign(S, {
        slug: r.slug, nuevo: true, sucio: true, vista: 'proyecto', sec: 0, apartados: {},
        datos: {
            titulo: r.titulo, categoria: '', portada: '', tags: [], resumen: '',
            hero: { tag: '', titulo: r.titulo, descripcion: '' },
            seccion: [{ titulo: 'Primera sección', intro: '', columna_titulo: 'Qué hice', lista: [], impacto_titulo: 'Impacto', impacto_texto: '' }],
        },
    });
    S.abiertos = new Set(['tarjeta', 'hero', 'secciones']);
    pintarTodo();
    cargarPrevia();
}

async function duplicarProyecto() {
    if (!puedoSalir()) return;
    const r = await pedirNombre({ titulo: `Duplicar "${S.datos.titulo}"`, boton: 'Duplicar', valor: S.datos.titulo + ' (copia)' });
    if (!r) return;
    try {
        const res = await api('POST', '/api/proyectos', { duplicar_de: S.slug, slug: r.slug, titulo: r.titulo });
        S.sucio = false;
        mostrarBuild(res.build, 'Proyecto duplicado');
        await cargarProyectos();
        await abrir(res.slug, { forzar: true });
        refrescarEstado();
    } catch (e) { toast(e.message, true); }
}

function borrarProyecto() {
    const slug = S.slug;
    const titulo = S.datos.titulo || slug;
    abrirModal({
        titulo: `¿Borrar "${titulo}"?`,
        cuerpo: h('div', {},
            h('p', {}, 'Se borran estos archivos y la tarjeta sale de la home:'),
            h('ul', { class: 'lista-cambios' },
                h('li', {}, `content/${slug}.toml`), h('li', {}, `pages/${slug}.html`), h('li', {}, `assets/og/${slug}.jpg`)),
            h('p', { class: 'tenue chico' }, 'Las imágenes quedan en la biblioteca. Hasta que publiques, podés recuperarlo con git.')),
        pie: [h('button', { class: 'btn', type: 'button', onclick: cerrarModal }, 'Cancelar'),
            h('button', {
                class: 'btn peligro lleno', type: 'button',
                onclick: async (e) => {
                    e.currentTarget.setAttribute('aria-busy', 'true');
                    try {
                        const r = await api('DELETE', '/api/proyecto/' + encodeURIComponent(slug));
                        cerrarModal();
                        Object.assign(S, { slug: null, datos: null, sucio: false, vista: 'vacio' });
                        mostrarBuild(r.build, 'Proyecto borrado');
                        await cargarProyectos();
                        pintarTodo();
                        cargarPrevia();
                        refrescarEstado();
                    } catch (err) { toast(err.message, true); cerrarModal(); }
                },
            }, 'Borrar')],
    });
}

/* ================================================================ modal */

let alCerrarModal = null;

function abrirModal({ titulo, cuerpo, pie, ancho, alCerrar }) {
    alCerrarModal = alCerrar || null;
    const m = $('#modal');
    poner(m, h('div', { class: 'modal' + (ancho ? ' ancho' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo },
        h('div', { class: 'modal-cab' }, titulo,
            h('button', { class: 'btn chico icono cerrar', type: 'button', 'aria-label': 'Cerrar', onclick: () => cerrarModal(true) }, ico('fas fa-xmark'))),
        h('div', { class: 'modal-cuerpo' }, cuerpo),
        pie && h('div', { class: 'modal-pie' }, pie)));
    m.hidden = false;
    m.onclick = (e) => { if (e.target === m) cerrarModal(true); };
}

function cerrarModal(cancelado = false) {
    const m = $('#modal');
    if (m.hidden) return;
    m.hidden = true;
    poner(m);
    const cb = alCerrarModal;
    alCerrarModal = null;
    if (cancelado && cb) cb();
}

/* ============================================================== publicar */

function mensajeSugerido(archivos) {
    const contenido = archivos.filter((a) => a.grupo === 'Contenido' && a.ruta.endsWith('.toml'));
    const titulo = (ruta) => {
        const slug = ruta.replace(/^content\//, '').replace(/\.toml$/, '');
        return (S.proyectos.find((p) => p.slug === slug) || {}).titulo || slug;
    };
    if (contenido.length === 1) {
        const a = contenido[0];
        if (a.estado === '??' || a.estado === 'A') return 'Nuevo proyecto: ' + titulo(a.ruta);
        if (a.estado === 'D') return 'Borrar proyecto: ' + titulo(a.ruta);
        return 'Actualizar proyecto: ' + titulo(a.ruta);
    }
    if (contenido.length > 1) return 'Actualizar proyectos: ' + contenido.map((a) => titulo(a.ruta)).join(', ');
    if (archivos.length && archivos.every((a) => a.grupo === 'Imágenes')) return 'Agregar imágenes';
    return 'Actualizar portfolio';
}

async function publicar() {
    if (S.sucio && !confirm('Tenés cambios sin guardar: no se van a publicar. ¿Seguir igual?')) return;
    let est;
    try { est = await api('GET', '/api/estado'); }
    catch (e) { toast(e.message, true); return; }
    if (!est.ok) { toast('Git: ' + est.error, true); return; }
    if (!est.archivos.length) { toast('No hay nada para publicar: todo está al día.'); return; }

    const grupos = {};
    for (const a of est.archivos) (grupos[a.grupo] = grupos[a.grupo] || []).push(a);
    const orden = ['Contenido', 'Páginas generadas', 'Imágenes', 'Otros'];
    const mensaje = h('input', { class: 'campo', value: mensajeSugerido(est.archivos) });
    const resultado = h('div', {});
    const cfg = S.config || await api('GET', '/api/config').catch(() => ({ push_al_publicar: true }));
    const confirmar = h('button', { class: 'btn primario', type: 'button' }, ico('fas fa-cloud-arrow-up'), cfg.push_al_publicar ? 'Commit y push' : 'Hacer commit');
    confirmar.onclick = async () => {
        if (!mensaje.value.trim()) { mensaje.classList.add('falta'); return; }
        confirmar.setAttribute('aria-busy', 'true');
        try {
            const r = await api('POST', '/api/publicar', { mensaje: mensaje.value.trim() });
            mostrarPasos(r);
        } catch (e) {
            if (e.datos && e.datos.pasos) mostrarPasos(e.datos);
            else poner(resultado, h('div', { class: 'aviso-linea' }, e.message));
        } finally {
            confirmar.removeAttribute('aria-busy');
            refrescarEstado();
        }
    };
    const mostrarPasos = (r) => {
        poner(resultado, 
            h('div', { class: r.ok ? 'ok-linea' : 'aviso-linea', style: { fontSize: '13px', marginTop: '14px' } },
                r.ok ? (r.push ? 'Publicado. GitHub Pages tarda uno o dos minutos en mostrarlo.' : 'Commit hecho (sin push).')
                    : r.commit ? 'El commit quedó hecho, pero el push falló. Revisá la conexión y probá de nuevo, o hacé git push a mano.'
                        : 'No se pudo hacer el commit.'),
            r.pasos.map((p) => h('div', { class: 'resultado-paso' },
                h('div', { class: 'chico', style: { color: p.ok ? 'var(--ok)' : 'var(--peligro)' } }, ico(p.ok ? 'fas fa-check' : 'fas fa-xmark'), ' ', p.paso),
                p.salida && h('pre', {}, p.salida))));
        if (r.ok) { confirmar.remove(); }
    };

    abrirModal({
        titulo: 'Publicar',
        cuerpo: h('div', {},
            est.rama !== 'main' && h('div', { class: 'aviso-linea', style: { fontSize: '13px', marginTop: '10px' } },
                ico('fas fa-triangle-exclamation'), ` Estás en la rama "${est.rama}". GitHub Pages publica desde main: esto no va a aparecer en el sitio hasta que lo mezcles.`),
            orden.filter((g) => grupos[g]).map((g) => [
                h('div', { class: 'grupo-cambios' }, g, h('span', { class: 'tenue' }, ` · ${grupos[g].length}`)),
                h('ul', { class: 'lista-cambios' }, grupos[g].map((a) => h('li', {}, h('span', { class: 'cod' }, a.estado), a.ruta))),
            ]),
            h('div', { class: 'f', style: { marginTop: '16px' } }, h('label', {}, 'Mensaje del commit'), mensaje),
            resultado),
        pie: [h('button', { class: 'btn', type: 'button', onclick: () => cerrarModal() }, 'Cerrar'), confirmar],
    });
}

async function refrescarEstado() {
    const el = $('#estado');
    try {
        const est = await api('GET', '/api/estado');
        if (!est.ok) { el.textContent = 'git no disponible'; el.className = 'estado'; return; }
        const n = est.archivos.length;
        el.textContent = n ? `${n} ${n === 1 ? 'archivo' : 'archivos'} sin publicar` : 'Todo publicado';
        el.className = 'estado' + (n ? ' pendiente' : '');
        el.title = `Rama: ${est.rama}` + (n ? '\n' + est.archivos.map((a) => a.estado + ' ' + a.ruta).join('\n') : '');
    } catch { el.textContent = 'sin conexión'; el.className = 'estado'; }
}

/* ============================================================ vista previa */

const frame = () => $('#frame');

function pintarPreviaCab() {
    document.querySelectorAll('[data-previa]').forEach((b) => b.classList.toggle('on', b.dataset.previa === S.previa));
    $('#previa-donde').textContent = S.vista === 'seccion' && S.datos ? `sección ${S.sec + 1}` : '';
}

function cargarPrevia() {
    const vacia = $('#previa-vacia');
    const f = frame();
    let src;
    if (S.slug && !S.nuevo && (S.vista === 'proyecto' || S.vista === 'seccion')) src = `/pages/${S.slug}.html`;
    else if (S.nuevo) { vacia.textContent = 'La vista previa aparece cuando creás el proyecto.'; }
    else src = '/';
    vacia.hidden = !!src;
    f.hidden = !src;
    if (src && f.dataset.src !== src) {
        f.dataset.src = src;
        f.src = src + '?t=' + Date.now();
    }
    S.actualizada = Date.now();
    escalarPrevia();
}

function refrescarPrevia({ silencioso } = {}) {
    if (silencioso) return;
    const f = frame();
    if (!f.dataset.src) { cargarPrevia(); return; }
    let y = 0;
    try { y = f.contentWindow.scrollY; } catch { /* nada */ }
    f.addEventListener('load', () => {
        try { f.contentWindow.scrollTo(0, y); } catch { /* nada */ }
        if (S.vista === 'seccion') marcarSeccionEnPrevia(false);
    }, { once: true });
    f.src = f.dataset.src + '?t=' + Date.now();
    S.actualizada = Date.now();
}

function documentoPrevia() {
    try { return frame().contentDocument; } catch { return null; }
}

function quitarMarcaPrevia() {
    documentoPrevia()?.querySelectorAll('.bo-marca').forEach((x) => x.classList.remove('bo-marca'));
}

function marcarSeccionEnPrevia(desplazar = true) {
    const doc = documentoPrevia();
    if (!doc || !doc.body) return;
    if (!doc.getElementById('bo-estilo')) {
        const st = doc.createElement('style');
        st.id = 'bo-estilo';
        st.textContent = '.bo-marca{outline:2px solid #00d4ff;outline-offset:10px;border-radius:4px}';
        doc.head.append(st);
    }
    quitarMarcaPrevia();
    const sec = doc.querySelectorAll('section.detail-section')[S.sec];
    if (!sec) return;
    sec.classList.add('bo-marca');
    sec.classList.add('active'); // la clase que pone scroll-animations.js al aparecer
    if (desplazar) sec.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

function escalarPrevia() {
    const marco = $('#marco');
    const f = frame();
    const W = marco.clientWidth;
    const H = marco.clientHeight;
    if (!W || !H) return;
    const ancho = S.previa === 'celular' ? 390 : 1440;
    const escala = Math.min(1, W / ancho);
    marco.classList.toggle('celular', S.previa === 'celular');
    f.style.width = ancho + 'px';
    f.style.height = Math.round(H / escala) + 'px';
    f.style.transform = `scale(${escala})`;
    f.style.left = S.previa === 'celular' ? Math.max(0, Math.round((W - ancho * escala) / 2)) + 'px' : '0';
}

function pie() {
    const p = $('#previa-pie');
    if (frame().hidden || !S.actualizada) { p.textContent = ''; return; }
    p.textContent = `Actualizada ${hace(S.actualizada)} · ${frame().dataset.src || ''}`.replace(/^\//, '');
}

/* =================================================================== inicio */

async function iniciar() {
    document.querySelectorAll('[data-previa]').forEach((b) => b.addEventListener('click', () => {
        S.previa = b.dataset.previa;
        pintarPreviaCab();
        escalarPrevia();
        api('PUT', '/api/config', { vista_previa: S.previa }).catch(() => {});
    }));
    $('#btn-publicar').addEventListener('click', publicar);
    frame().addEventListener('load', () => { if (S.vista === 'seccion') marcarSeccionEnPrevia(); });
    new ResizeObserver(escalarPrevia).observe($('#marco'));
    setInterval(pie, 5000);
    setInterval(refrescarEstado, 30000);

    try {
        S.config = await api('GET', '/api/config');
        S.previa = S.config.vista_previa === 'celular' ? 'celular' : 'escritorio';
    } catch { /* valores por defecto */ }

    await cargarProyectos().catch((e) => toast(e.message, true));
    refrescarEstado();
    if (S.proyectos.length) await abrir(S.proyectos[0].slug, { forzar: true });
    else { pintarTodo(); cargarPrevia(); }
    pie();
}

iniciar();
