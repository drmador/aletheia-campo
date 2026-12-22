// ============================================================
//  ALETHEIA CAMPO — pantallas y funcionamiento general
// ============================================================
import { CONFIG } from './config.js';
import * as auth from './auth.js';
import { kv, cache, pendientes, borrarTodo } from './almacen.js';
import { crearGraph } from './graph.js';
import { crearOperaciones } from './operaciones.js';
import * as L from './logica.js';
import * as B from './bloqueo.js';
import { h, vistaDatos, vistaVehiculos, vistaPropiedades, minimizar, CLAVES_FOTOS, NOMBRES_CAMPOS, lugarConMapa, linkMapa, PLANTILLA_VEHICULO } from './vistas.js';

const VERSION_APP = '1.33.0';
const app = document.getElementById('app');
const graph = crearGraph({ token: auth.token });

let desbloqueada = false;
// Atajo del icono (mantener pulsado): ./?accion=nota|entrada|inicio|fin → en el último expediente
const ACCIONES = { nota: ['notaVoz', {}], entrada: ['nuevaEntrada', {}], inicio: ['nuevaEntrada', { tipo: 'inicio' }], fin: ['nuevaEntrada', { tipo: 'fin' }], marca: ['expediente', { pestana: 'historial' }], servicio: ['nuevaEntrada', { tipo: 'inicio' }] };
let accionPendiente = new URLSearchParams(location.search).get('accion');
if (accionPendiente) history.replaceState(null, '', location.pathname);
let ocultaDesde = 0;
let alSincronizar = null;      // lo que hay que repintar cuando termina una subida
let antesDeSalir = null;       // aviso si hay un borrador sin guardar
const vistas = {};

// ---------------------------------------------------------------- utilidades
const sinAcentos = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const enLinea = () => navigator.onLine;

// ---- Modo noche discreto (preferencia de este móvil: se guarda en el navegador)
const leerNoche = () => { try { return localStorage.getItem('modoNoche') === '1'; } catch { return false; } };
function aplicarNoche(si) {
  document.documentElement.toggleAttribute('data-noche', si);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', si ? '#000000' : '#23395b');
  document.querySelectorAll('.boton-noche').forEach((b) => { b.textContent = si ? '☀' : '🌙'; b.setAttribute('aria-label', si ? 'Quitar modo noche' : 'Modo noche'); });
}
function cambiarNoche() {
  const si = !document.documentElement.hasAttribute('data-noche');
  try { localStorage.setItem('modoNoche', si ? '1' : '0'); } catch { /* sin almacenamiento: dura hasta cerrar */ }
  aplicarNoche(si);
}
aplicarNoche(leerNoche());

function pantalla(titulo, { atras = false, acciones = [] } = {}, ...contenido) {
  const main = h('main', {}, ...contenido);
  const noche = document.documentElement.hasAttribute('data-noche');
  app.replaceChildren(
    h('header', { class: 'barra' },
      atras ? h('button', { 'aria-label': 'Atrás', onclick: () => history.back() }, '←') : null,
      h('h1', {}, titulo),
      ...acciones,
      h('button', { class: 'boton-noche', 'aria-label': noche ? 'Quitar modo noche' : 'Modo noche', onclick: cambiarNoche }, noche ? '☀' : '🌙')),
    main);
  window.scrollTo(0, 0);
  ponerAvisoVersion();
  return main;
}

// ---------------------------------------------------------------- aviso de versión nueva
// version.json (en GitHub) dice cuál es la última versión publicada. Si es más nueva que la que está abierta,
// se avisa en la lista, el expediente y los ajustes; nunca a mitad de una entrada, una nota de voz o un vídeo.
let versionNueva = null, ultimaComprobacionVersion = 0;
const VISTAS_CON_AVISO = ['directorio', 'expediente', 'ajustes', undefined];
function ponerAvisoVersion() {
  document.querySelector('.aviso-version')?.remove();
  if (!versionNueva || !VISTAS_CON_AVISO.includes(estadoActual?.vista)) return;
  app.querySelector('main')?.prepend(h('div', { class: 'aviso-version' },
    h('span', {}, `Hay una versión nueva (${versionNueva}).`),
    h('button', { class: 'boton', type: 'button', onclick: () => location.reload() }, 'Actualizar')));
}
async function comprobarVersion(forzar = false) {
  if (!enLinea() || (!forzar && Date.now() - ultimaComprobacionVersion < 15 * 60000)) return;
  ultimaComprobacionVersion = Date.now();
  try {
    const r = await fetch('version.json', { cache: 'no-store' });
    if (!r.ok) return;
    const v = (await r.json())?.version;
    if (v && L.compararVersiones(v, VERSION_APP) > 0) { versionNueva = v; ponerAvisoVersion(); }
  } catch { /* sin conexión o sin version.json: no se avisa */ }
}

function estado(main, texto, tipo = '') {
  let e = main.querySelector(':scope > .estado');
  if (!texto) { e?.remove(); return; }
  if (!e) { e = h('p', { class: 'estado' }); main.prepend(e); }
  e.className = 'estado ' + tipo;
  e.textContent = texto;
}

// Navegación con el botón «atrás» de Android
function ir(vista, args = {}, { reemplazar = false } = {}) {
  const st = { vista, args };
  reemplazar ? history.replaceState(st, '') : history.pushState(st, '');
  mostrar(st);
}
let estadoActual = null;
function mostrar(st) {
  estadoActual = st;
  alSincronizar = null;
  antesDeSalir = null;
  (vistas[st?.vista] || vistas.directorio)(st?.args || {});
}
addEventListener('popstate', (e) => {
  if (!desbloqueada) return;
  if (antesDeSalir && !antesDeSalir()) { history.pushState(estadoActual, ''); return; }
  mostrar(e.state);
});

// Miniaturas de OneDrive (máximo 4 a la vez)
const urlsMini = new Map();
const colaMini = [];
let activasMini = 0;
function pedirMini(tarea) {
  colaMini.push(tarea);
  (function siguiente() {
    while (activasMini < 4 && colaMini.length) {
      const t = colaMini.shift();
      activasMini++;
      t().catch(() => {}).finally(() => { activasMini--; siguiente(); });
    }
  })();
}

/**
 * Visor a pantalla completa. Se abre al momento con la miniatura grande (si la hay) y
 * luego pone la foto original. Pellizca para ampliar, arrastra para moverte, doble toque para 1×/2,5×.
 */
function verFoto(src, pie, { cargar = null } = {}) {
  const img = h('img', { alt: pie || 'Foto', draggable: false });
  const estadoV = h('div', { class: 'visor-estado' }, cargar ? 'Cargando la foto original…' : '');
  const zona = h('div', { class: 'visor-zona' }, img);
  let urlBlob = null;
  const cerrar = () => { v.remove(); if (urlBlob) URL.revokeObjectURL(urlBlob); history.state?.visor && history.back(); };
  const v = h('div', { class: 'visor', role: 'dialog' },
    zona,
    h('button', { 'aria-label': 'Cerrar', onclick: cerrar }, '✕'),
    estadoV,
    pie ? h('div', { class: 'pie' }, pie) : null);
  if (src) img.src = src;
  document.body.append(v);
  // El botón «atrás» del móvil cierra el visor en vez de salir del expediente
  history.pushState({ ...(history.state || {}), visor: true }, '');
  const alAtras = (e) => { e.stopImmediatePropagation(); window.removeEventListener('popstate', alAtras, true); if (v.isConnected) { v.remove(); if (urlBlob) URL.revokeObjectURL(urlBlob); } };
  window.addEventListener('popstate', alAtras, true);
  if (cargar) cargar().then((blob) => {
    if (!v.isConnected) return;
    urlBlob = URL.createObjectURL(blob);
    img.src = urlBlob; estadoV.textContent = '';
  }).catch((e) => { estadoV.textContent = src ? '' : 'No se pudo cargar la foto: ' + (e?.message || e); });

  // --- Ampliar con los dedos
  let esc = 1, x = 0, y = 0, toques = new Map(), inicio = null, ultimoToque = 0;
  const aplicar = () => {
    esc = Math.min(8, Math.max(1, esc));
    if (esc === 1) { x = 0; y = 0; }
    const mx = (zona.clientWidth * (esc - 1)) / 2, my = (zona.clientHeight * (esc - 1)) / 2;
    x = Math.min(mx, Math.max(-mx, x)); y = Math.min(my, Math.max(-my, y));
    img.style.transform = `translate(${x}px, ${y}px) scale(${esc})`;
  };
  const datosToques = () => {
    const p = [...toques.values()];
    if (p.length < 2) return { cx: p[0].x, cy: p[0].y, d: 0 };
    return { cx: (p[0].x + p[1].x) / 2, cy: (p[0].y + p[1].y) / 2, d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) };
  };
  zona.addEventListener('pointerdown', (e) => {
    zona.setPointerCapture(e.pointerId);
    toques.set(e.pointerId, { x: e.clientX, y: e.clientY });
    inicio = { ...datosToques(), esc, x, y };
    if (toques.size === 1) {
      const ahora = Date.now();
      if (ahora - ultimoToque < 300) { esc = esc > 1 ? 1 : 2.5; aplicar(); }
      ultimoToque = ahora;
    }
  });
  zona.addEventListener('pointermove', (e) => {
    if (!toques.has(e.pointerId)) return;
    toques.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = datosToques();
    if (toques.size >= 2 && inicio.d) esc = inicio.esc * d.d / inicio.d;
    x = inicio.x + d.cx - inicio.cx; y = inicio.y + d.cy - inicio.cy;
    aplicar();
  });
  const soltar = (e) => { toques.delete(e.pointerId); if (toques.size) inicio = { ...datosToques(), esc, x, y }; };
  zona.addEventListener('pointerup', soltar); zona.addEventListener('pointercancel', soltar);
  zona.addEventListener('wheel', (e) => { e.preventDefault(); esc *= e.deltaY < 0 ? 1.2 : 1 / 1.2; aplicar(); }, { passive: false });
}

/** Pinta una lista de fotos de la ficha [{ruta, pie}] o rutas sueltas. */
function rejillaFotos(carpeta, fotos) {
  return h('div', { class: 'rejilla' }, fotos.map((f) => {
    const ruta = typeof f === 'string' ? f : f.ruta;
    const pie = typeof f === 'string' ? '' : f.pie || f.origen || '';
    const caja = h('div', { class: 'mini', title: ruta }, L.esRutaWindows(ruta) ? 'Foto guardada fuera del expediente (solo en el PC)' : '…');
    if (L.esRutaWindows(ruta)) return caja;
    const rel = L.rutaRelativaLimpia(ruta);
    const clave = carpeta.id + '|' + rel;
    const poner = (url) => { caja.textContent = ''; caja.append(h('img', { src: url, alt: pie || rel, loading: 'lazy' })); };
    if (urlsMini.has(clave)) poner(urlsMini.get(clave));
    else (async () => {
      // Primero la miniatura guardada en el móvil (expedientes ⭐): funciona sin cobertura o con «señal sin datos»
      const g = await cache.get('mini:' + clave).catch(() => null);
      if (g?.blob) { const u = URL.createObjectURL(g.blob); urlsMini.set(clave, u); poner(u); return; }
      if (!enLinea()) { caja.textContent = 'Sin conexión'; return; }
      pedirMini(async () => {
        try {
          const it = await graph.itemPorRuta(carpeta.driveId, carpeta.id, rel);
          if (!it) { caja.textContent = 'No encontrada: ' + rel; return; }
          const url = await graph.miniatura(carpeta.driveId, it.id);
          if (url) { urlsMini.set(clave, url); poner(url); } else caja.textContent = it.name;
        } catch { caja.textContent = 'Sin conexión'; }
      });
    })();
    caja.addEventListener('click', () => {
      if (L.esRutaWindows(ruta)) return;
      if (!enLinea()) { if (urlsMini.has(clave)) verFoto(urlsMini.get(clave), pie); return; }
      // Se abre ya con la miniatura grande y se descarga el original (por enlace directo o, si no lo hay, por /content)
      verFoto(urlsMini.get(clave) || null, pie, { cargar: async () => {
        const it = await graph.itemPorRuta(carpeta.driveId, carpeta.id, rel);
        if (!it) throw new Error('no se encuentra en OneDrive');
        const tipo = /\.png$/i.test(it.name) ? 'image/png' : /\.webp$/i.test(it.name) ? 'image/webp' : /\.gif$/i.test(it.name) ? 'image/gif' : 'image/jpeg';
        return new Blob([await graph.bytes(it)], { type: tipo });
      } });
    });
    return h('div', {}, caja, pie ? h('p', { class: 'pie-foto sub' }, pie) : null);
  }));
}

// ---------------------------------------------------------------- arranque
async function iniciar() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!auth.configurada()) {
    return pantalla('Aletheia Campo', {}, h('div', { class: 'centro' },
      h('img', { class: 'logo', src: 'icons/icono.svg', alt: '' }),
      h('p', {}, 'Falta el «ID de cliente» de Microsoft.'),
      h('p', { class: 'sub' }, 'Ábrelo en js/config.js y sigue la GUIA.md, paso 2.')));
  }
  try {
    if (await auth.procesarVuelta()) {
      await kv.del('usuario');
      if (!(await comprobarCuenta())) return; // otra cuenta: fuera
    }
  } catch (e) {
    return pantallaEntrar(e.message);
  }
  if (!(await auth.hayCuenta())) return pantallaEntrar();
  if (!(await B.tienePin())) return pantallaPin({ crear: true });
  bloquear();
}

// ---- Uso privado: solo la cuenta de CONFIG.CUENTA_ID
const mismaCuenta = (id) => !CONFIG.CUENTA_ID || String(id || '').toLowerCase() === String(CONFIG.CUENTA_ID).toLowerCase();
async function comprobarCuenta() {
  if (!CONFIG.CUENTA_ID) return true;
  let yo;
  try { yo = await graph.yo(); } catch { return true; } // sin conexión: se comprobará en otro momento
  await kv.set('cuentaId', yo.id);
  if (mismaCuenta(yo.id)) return true;
  // Se descarta la sesión de esa otra cuenta (sus permisos no se guardan). Lo tuyo pendiente de subir no se toca.
  await kv.del('sesion'); await kv.del('usuario'); await kv.del('cuentaId');
  pantalla('Aletheia Campo', {}, h('div', { class: 'centro' },
    h('img', { class: 'logo', src: 'icons/icono.svg', alt: '' }),
    h('h2', {}, '🔒 App de uso privado'),
    h('p', {}, 'Esta aplicación solo funciona con la cuenta de su titular.'),
    h('button', { class: 'boton', onclick: () => location.replace(`https://login.microsoftonline.com/${CONFIG.TENANT}/oauth2/v2.0/logout?post_logout_redirect_uri=${encodeURIComponent(auth.urlRetorno())}`) }, 'Salir')));
  return false;
}

function pantallaEntrar(error) {
  const main = pantalla('Aletheia Campo', {}, h('div', { class: 'centro' },
    h('img', { class: 'logo', src: 'icons/icono.svg', alt: '' }),
    h('h2', {}, 'Aletheia Campo'),
    h('p', { class: 'sub' }, 'Consulta de expedientes e historial sobre el terreno.'),
    h('button', { class: 'boton ancho', onclick: () => auth.entrar() }, 'Entrar con mi cuenta de Microsoft'),
    h('p', { class: 'sub' }, 'Los datos van directamente de este móvil a tu OneDrive.')));
  if (error) estado(main, error, 'error');
}

// ---------------------------------------------------------------- PIN y huella
function teclado({ titulo, subtitulo, alAceptar, huella }) {
  let pin = '';
  const puntos = h('div', { class: 'pin', 'aria-live': 'polite' });
  const msg = h('p', { class: 'sub' }, subtitulo || '');
  const pintar = () => puntos.replaceChildren(...Array.from({ length: Math.max(4, pin.length) }, (_, i) => h('span', { class: i < pin.length ? 'lleno' : '' })));
  const tecla = (t) => h('button', { type: 'button', onclick: async () => {
    if (t === '⌫') pin = pin.slice(0, -1);
    else if (t === '✓') { if (pin.length >= 4) { const p = pin; pin = ''; pintar(); await alAceptar(p, msg); } return; }
    else if (pin.length < 8) pin += t;
    pintar();
  } }, t);
  pintar();
  return h('div', { class: 'centro' },
    h('img', { class: 'logo', src: 'icons/icono.svg', alt: '' }),
    h('h2', {}, titulo), msg, puntos,
    h('div', { class: 'teclado' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✓'].map(tecla)),
    huella ? h('p', {}, h('button', { class: 'boton sec', onclick: huella }, '☝ Usar huella')) : null);
}

function pantallaPin({ crear = false, cambiar = false } = {}) {
  let primero = null;
  const main = pantalla(crear ? 'Crear PIN' : 'Cambiar PIN', { atras: cambiar });
  main.append(teclado({
    titulo: 'Elige un PIN',
    subtitulo: 'Entre 4 y 8 cifras. Lo pedirá cada vez que abras la app.',
    alAceptar: async (pin, msg) => {
      if (!primero) { primero = pin; msg.textContent = 'Repítelo para confirmar.'; return; }
      if (pin !== primero) { primero = null; msg.textContent = 'No coinciden. Empieza otra vez.'; return; }
      await B.fijarPin(pin);
      if (cambiar) { history.back(); return; }
      desbloqueada = true;
      if (await B.huellaDisponible()) {
        const m2 = pantalla('Huella');
        m2.append(h('div', { class: 'centro' },
          h('p', {}, '¿Quieres abrir la app también con la huella?'),
          h('div', { class: 'botones' },
            h('button', { class: 'boton', onclick: async () => { try { await B.activarHuella(); } catch { /* el usuario canceló */ } trasDesbloquear(); } }, 'Sí, activar'),
            h('button', { class: 'boton sec', onclick: trasDesbloquear }, 'Ahora no'))));
      } else trasDesbloquear();
    },
  }));
}

/** Tapa la app con la pantalla de bloqueo (lo que hubiera debajo no se pierde). */
async function bloquear() {
  desbloqueada = false;
  if (document.querySelector('.capa-bloqueo')) return;
  const capa = h('div', { class: 'capa-bloqueo' });
  const quitar = () => { capa.remove(); const primera = !app.querySelector('header'); desbloqueada = true; if (primera) trasDesbloquear(); else sincronizar(); };
  const conHuella = await B.tieneHuella();
  const usarHuella = async () => { try { if (await B.comprobarHuella()) quitar(); } catch { /* cancelado */ } };
  capa.append(teclado({
    titulo: 'Aletheia Campo',
    subtitulo: 'Introduce tu PIN',
    huella: conHuella ? usarHuella : null,
    alAceptar: async (pin, msg) => {
      const r = await B.comprobarPin(pin);
      if (r.ok) return quitar();
      msg.textContent = r.esperar ? `Demasiados intentos. Espera ${r.esperar} s.` : `PIN incorrecto (${r.fallos}).`;
    },
  }));
  document.body.append(capa);
  if (conHuella) usarHuella();
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) comprobarVersion();
  if (document.hidden) ocultaDesde = Date.now();
  else if (desbloqueada && ocultaDesde && Date.now() - ocultaDesde > CONFIG.MINUTOS_BLOQUEO * 60000) bloquear();
});

async function trasDesbloquear() {
  desbloqueada = true;
  if (CONFIG.CUENTA_ID && enLinea() && !(await comprobarCuenta())) { desbloqueada = false; return; }
  navigator.storage?.persist?.().catch(() => {}); // que Android no borre las entradas pendientes
  comprobarVersion(true);
  limpiarFichasViejas().catch(() => {});
  setTimeout(() => prepararSinCobertura().catch(() => {}), 4000); // los ⭐, si hay Wi-Fi
  // Notas de voz que se quedaron «en edición» (p. ej. Android cerró la app en la cámara): ya se pueden subir
  // (las marcas rápidas sin completar siguen esperando: solo suben al completarlas o con «Subir así»)
  for (const p of await pendientes.todos()) if (p.esperando && !p.marca) await pendientes.guardar({ ...p, esperando: false });
  const raiz = await kv.get('raiz');
  // Si se entró por un atajo del icono: directo al último expediente y a la acción
  // («atrás» lleva al expediente y luego a la lista, sin dibujar nada por medio)
  const accion = ACCIONES[accionPendiente];
  accionPendiente = null;
  const ultimo = accion ? await kv.get('ultimoExpediente') : null;
  if (raiz && accion && ultimo) {
    if (accion === ACCIONES.marca) { // ⏱ Marca rápida: se guarda la hora de este instante y se abre el expediente
      await marcaRapida(ultimo);
      history.replaceState({ vista: 'directorio', args: {} }, '');
      ir('expediente', { carpeta: ultimo, pestana: 'historial' });
      return sincronizar();
    }
    history.replaceState({ vista: 'directorio', args: {} }, '');
    history.pushState({ vista: 'expediente', args: { carpeta: ultimo } }, '');
    let args = accion[1];
    if (accion === ACCIONES.servicio) {
      // Un solo atajo para los dos: si hay un servicio abierto en ese expediente, «Fin»; si no, «Inicio»
      const ficha = await cache.get('ficha:' + ultimo.id);
      const pend = (await pendientes.todos()).filter((p) => p.carpetaId === ultimo.id && p.tipo !== 'vehiculo').sort((a, b) => a.creado - b.creado);
      const todas = L.sinAnuladas([...(Array.isArray(ficha?.obj?.valores?.HISTORIAL) ? ficha.obj.valores.HISTORIAL : []), ...pend.map((p) => p.entrada)]);
      args = { tipo: L.servicioAbierto(todas) || L.servicioSinCerrar(todas) ? 'fin' : 'inicio', ...(L.servicioSinCerrar(todas) ? { olvidado: true } : {}) };
    }
    ir(accion[0], { carpeta: ultimo, ...args });
  } else {
    ir(raiz ? 'directorio' : 'elegirRaiz', {}, { reemplazar: true });
  }
  sincronizar();
}

// ---------------------------------------------------------------- subida de pendientes
let sincronizando = false;
let ultimoErrorSesion = false;

async function obtenerOps() {
  let usuario = await kv.get('usuario');
  if (!usuario) {
    const yo = await graph.yo();
    usuario = yo.displayName || yo.userPrincipalName || 'Usuario';
    await kv.set('usuario', usuario);
  }
  return crearOperaciones(graph, { ordenador: CONFIG.ORDENADOR, usuario }, {
    progreso: (p, v, x) => { progresoSubida = { id: p.id, texto: `subiendo vídeo ${Math.round(x * 100)} %` }; },
  });
}

let progresoSubida = null;
const tieneVideoSinSubir = (p) => (p.videos || []).some((v) => !v.ruta);
/** ¿Hay Wi-Fi? (o «no se sabe», o el detective permite subir vídeos con datos) */
async function hayWifi() {
  const soloWifi = (await kv.get('videosSoloWifi')) ?? true;
  if (!soloWifi) return true;
  const t = navigator.connection?.type;
  return !t || t === 'wifi' || t === 'ethernet';
}
const tamañoTexto = (b) => (b >= 1024 * 1024 * 1024 ? (b / 1024 / 1024 / 1024).toFixed(1) + ' GB' : b >= 1024 * 1024 ? Math.round(b / 1024 / 1024) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');

let enCursoId = null; // la entrada pendiente que se está subiendo ahora mismo (esa no se puede corregir)
async function sincronizar() {
  if (sincronizando || !enLinea() || !desbloqueada) return;
  sincronizando = true; // se marca ANTES de esperar nada: así nunca hay dos subidas a la vez
  // Las notas de voz que el detective aún está completando (lugar, fotos) esperan a que pulse «Listo».
  // Las entradas con vídeo sin subir esperan al Wi-Fi (si así está configurado), salvo que se pida subir con datos.
  const wifi = await hayWifi();
  // (los cambios de vehículo en conflicto no se reintentan solos: los decide el detective en la pestaña Vehículos)
  const lista = (await pendientes.todos()).filter((p) => !p.esperando && !p.conflicto && (wifi || p.conDatos || !tieneVideoSinSubir(p))).sort((a, b) => a.creado - b.creado);
  if (!lista.length) { sincronizando = false; return actualizarChip(); }
  actualizarChip();
  let subidas = 0;
  try {
    const ops = await obtenerOps();
    ultimoErrorSesion = false;
    for (const p0 of lista) {
      // Se vuelve a leer justo antes: puede haberse corregido, completado o descartado mientras tanto
      const p = await pendientes.get(p0.id);
      if (!p || p.esperando || p.conflicto) continue;
      enCursoId = p.id;
      try {
        // (el último error se mantiene visible mientras se reintenta; desaparece solo al subir de verdad)
        await (p.tipo === 'vehiculo' ? ops.procesarVehiculo : ops.procesarPendiente)(p, (q) => pendientes.guardar({ ...q }));
        await pendientes.quitar(p.id); // solo después de confirmar en OneDrive (ver operaciones.js)
        subidas++;
      } catch (e) {
        if (e instanceof auth.SesionCaducada) throw e;
        if (e.conflicto) continue; // ya guardado como conflicto
        await pendientes.guardar({ ...p, error: e.message, intentos: (p.intentos || 0) + 1 });
        if (!enLinea()) break;
      }
    }
  } catch (e) {
    if (e instanceof auth.SesionCaducada) ultimoErrorSesion = true;
  } finally {
    progresoSubida = null;
    enCursoId = null;
    sincronizando = false;
    actualizarChip();
    if (alSincronizar) alSincronizar(subidas);
  }
}
addEventListener('online', () => { sincronizar(); actualizarChip(); });
navigator.connection?.addEventListener?.('change', () => sincronizar()); // al pasar a Wi-Fi, suben los vídeos
addEventListener('offline', actualizarChip);
setInterval(sincronizar, 60000);

async function actualizarChip() {
  const chip = document.querySelector('.chip-pend');
  if (!chip) return;
  const n = await pendientes.contar();
  chip.hidden = n === 0 && enLinea() && !ultimoErrorSesion;
  chip.textContent = ultimoErrorSesion ? '⚠ Entrar' : sincronizando ? `⟳ ${n}` : !enLinea() ? `Sin red${n ? ' · ' + n : ''}` : `⇪ ${n}`;
}
function chipPendientes() {
  const b = h('button', { class: 'chip-pend', hidden: true, title: 'Entradas pendientes de subir',
    onclick: () => (ultimoErrorSesion ? auth.entrar() : sincronizar()) });
  setTimeout(actualizarChip);
  return b;
}

// ---------------------------------------------------------------- elegir carpeta raíz
vistas.elegirRaiz = async () => {
  const pila = [];
  const main = pantalla('Carpeta de expedientes', { atras: !!(await kv.get('raiz')) });
  const migas = h('div', { class: 'migas' });
  const info = h('p', { class: 'sub' });
  const usar = h('button', { class: 'boton ancho' }, 'Usar esta carpeta');
  const lista = h('ul', { class: 'lista' });
  main.append(h('p', {}, 'Busca la carpeta donde están todas las carpetas de expedientes («0440 - EDP0150 - …»).'), migas, info, usar, h('p'), lista);

  async function abrir(carpeta) {
    lista.replaceChildren(h('li', { class: 'sub' }, 'Cargando…'));
    usar.disabled = true;
    try {
      const hijos = (await graph.hijos(carpeta.driveId, carpeta.id)).filter((x) => x.folder);
      const nExp = hijos.filter((x) => L.leerNombreCarpeta(x.name)).length;
      migas.textContent = pila.map((p) => p.name).join(' › ');
      info.textContent = nExp ? `Contiene ${nExp} carpetas de expediente.` : 'Esta carpeta no contiene expedientes.';
      usar.disabled = nExp === 0;
      usar.onclick = async () => {
        await kv.set('raiz', { driveId: carpeta.driveId, id: carpeta.id, name: carpeta.name, ruta: migas.textContent });
        await cache.set('directorio', null);
        ir('directorio', {}, { reemplazar: true });
      };
      lista.replaceChildren(
        ...(pila.length > 1 ? [h('li', { onclick: () => { pila.pop(); abrir(pila.at(-1)); } }, h('span', {}, '⬑'), h('div', { class: 'crece' }, 'Subir un nivel'))] : []),
        ...hijos.filter((x) => !L.leerNombreCarpeta(x.name)).sort((a, b) => a.name.localeCompare(b.name, 'es')).map((x) =>
          h('li', { onclick: () => { const c = { driveId: carpeta.driveId, id: x.id, name: x.name }; pila.push(c); abrir(c); } },
            h('span', {}, '📁'), h('div', { class: 'crece' }, h('div', {}, x.name), h('div', { class: 'sub' }, `${x.folder.childCount} elementos`)))));
    } catch (e) {
      estado(main, e.message, 'error');
    }
  }
  try {
    const r = await graph.raiz();
    const c = { driveId: r.parentReference.driveId, id: r.id, name: 'Mi OneDrive' };
    pila.push(c);
    abrir(c);
  } catch (e) {
    estado(main, enLinea() ? e.message : 'Hace falta conexión para elegir la carpeta.', 'error');
  }
};

// ---------------------------------------------------------------- directorio
vistas.directorio = async () => {
  const raiz = await kv.get('raiz');
  if (!raiz) return ir('elegirRaiz', {}, { reemplazar: true });
  const main = pantalla('Expedientes', { acciones: [chipPendientes(), h('button', { 'aria-label': 'Mi día', onclick: () => ir('miDia') }, '📅'), h('button', { 'aria-label': 'Ajustes', onclick: () => ir('ajustes') }, '⚙')] });
  const avisosServicio = h('div', { class: 'avisos-servicio' });
  const buscar = h('input', { type: 'search', placeholder: 'Buscar por número, EDP o nombre…', autocomplete: 'off' });
  const ultimo = await kv.get('ultimoExpediente');
  if (ultimo) main.append(h('button', { class: 'boton sec ancho ultimo-exp', onclick: () => ir('expediente', { carpeta: ultimo }) },
    '↩ Último: ', h('strong', {}, ultimo.numero), ' · ', ultimo.investigado || ultimo.edp || ultimo.name));
  const lista = h('ul', { class: 'lista' });
  const avisoAtasco = h('div');
  // Expedientes activos (⭐) y su estado de «listos sin cobertura»
  let fijados = new Set((await kv.get('fijados')) || []);
  const estadoPrep = h('div', { class: 'estado-preparado' });
  const pintarPreparado = async () => {
    if (!fijados.size) return estadoPrep.replaceChildren();
    const info = await kv.get('preparado') || {};
    const listos = [...fijados].filter((id) => info[id]);
    const ult = Math.max(0, ...listos.map((id) => info[id].cuando || 0));
    estadoPrep.replaceChildren(
      h('span', {}, preparando ? '📥 Preparando los ⭐ para usarlos sin cobertura…'
        : listos.length ? `📥 ${listos.length} de ${fijados.size} ⭐ listos sin cobertura (${listos.reduce((t, id) => t + (info[id].fotos || 0), 0)} fotos) · ${new Date(ult).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`
        : '📥 Los ⭐ se preparan para usarlos sin cobertura cuando haya Wi-Fi.'),
      preparando ? null : h('button', { class: 'enlace', type: 'button', onclick: async () => {
        if (!enLinea()) return estado(main, 'Sin conexión.', 'aviso');
        if (!(await hayWifi()) && !confirm('No hay Wi-Fi. ¿Preparar ahora con datos móviles? Se descargan las fotos (en pequeño) de los ⭐.')) return;
        prepararSinCobertura({ forzar: true }).then(pintarPreparado).catch((e) => estado(main, 'No se pudo preparar: ' + e.message, 'error'));
        setTimeout(pintarPreparado, 100);
      } }, ' Preparar ahora'));
  };
  main.append(avisoAtasco, avisosServicio, buscar, estadoPrep, lista);
  pintarPreparado();
  prepararSinCobertura().then(pintarPreparado).catch(() => {});
  atascadas().then((l) => {
    const c = cajaAtascadas(l, { conExpediente: true });
    avisoAtasco.replaceChildren(...(c ? [c, h('div', { class: 'botones' }, h('button', { class: 'boton sec', type: 'button', onclick: () => { sincronizar(); estado(main, enLinea() ? 'Reintentando…' : 'Sin conexión: se subirán solas cuando vuelva la cobertura.', 'aviso'); } }, 'Reintentar ahora'),
      h('button', { class: 'boton sec', type: 'button', onclick: () => ir('expediente', { carpeta: (datos?.lista || []).find((x) => x.id === l[0].p.carpetaId) || { id: l[0].p.carpetaId, driveId: l[0].p.driveId, numero: l[0].p.numero, investigado: l[0].p.investigado, name: l[0].p.numero }, pestana: 'historial' }) }, 'Ver la primera'))] : []));
  }).catch(() => {});
  let datos = (await cache.get('directorio')) || null;
  // ¿Algún servicio iniciado y sin cerrar desde hace más de 10 h? (con las fichas guardadas y lo pendiente)
  historialesGuardados().then((hs) => {
    const avisos = hs.map((x) => ({ ...x, olvidado: L.servicioSinCerrar(x.entradas) })).filter((x) => x.olvidado); // (ya sin anuladas)
    avisosServicio.replaceChildren(...avisos.map((x) => h('button', { class: 'servicio-abierto olvidado aviso-dir', type: 'button', onclick: () => ir('expediente', { carpeta: x.carpeta, pestana: 'historial' }) },
      h('strong', {}, `⚠ ${x.carpeta.numero}: servicio sin cerrar`), ` desde el ${x.olvidado.entrada.FECHA} a las ${x.olvidado.entrada.HORA}. Toca para ponerle el fin.`)));
  }).catch(() => {});
  buscar.value = sessionStorage.getItem('busqueda') || '';

  // Expedientes activos (⭐): salen arriba. Se guarda solo en este móvil.
  const pintar = () => {
    sessionStorage.setItem('busqueda', buscar.value);
    const q = sinAcentos(buscar.value).trim().split(/\s+/).filter(Boolean);
    const filas = (datos?.lista || []).filter((x) => {
      const t = sinAcentos(`${x.numero} ${x.edp} ${x.investigado} ${x.name}`);
      return q.every((p) => t.includes(p));
    });
    const fila = (x) => h('li', { class: fijados.has(x.id) ? 'fijado' : '', onclick: () => ir('expediente', { carpeta: x, pestana: 'historial' }) },
      h('span', { class: 'num' }, x.numero),
      h('div', { class: 'crece' }, h('div', {}, x.investigado || (x.edp ? '(sin nombre)' : x.name)), h('div', { class: 'sub' }, x.edp)),
      h('button', { class: 'estrella', type: 'button', 'aria-label': fijados.has(x.id) ? 'Quitar de activos' : 'Marcar como activo', title: fijados.has(x.id) ? 'Quitar de activos' : 'Marcar como activo',
        onclick: async (ev) => {
          ev.stopPropagation();
          if (fijados.has(x.id)) { fijados.delete(x.id); await quitarPreparado(x.id); } else fijados.add(x.id);
          await kv.set('fijados', [...fijados]); pintar(); pintarPreparado();
          if (fijados.has(x.id)) prepararSinCobertura().then(pintarPreparado).catch(() => {});
        } }, fijados.has(x.id) ? '⭐' : '☆'));
    const arriba = filas.filter((x) => fijados.has(x.id)), resto = filas.filter((x) => !fijados.has(x.id));
    lista.replaceChildren(...(filas.length ? [
      ...(arriba.length ? [h('li', { class: 'cab-lista' }, '⭐ Activos'), ...arriba.map(fila), h('li', { class: 'cab-lista' }, 'Todos')] : []),
      ...resto.map(fila)] :
      [h('li', { class: 'vacio' }, datos ? 'Ningún expediente coincide.' : 'Cargando…')]));
  };
  buscar.addEventListener('input', pintar);
  pintar();

  if (!enLinea()) { estado(main, datos ? 'Sin conexión: lista guardada en el móvil.' : 'Sin conexión y sin lista guardada.', 'aviso'); return; }
  try {
    const hijos = await graph.hijos(raiz.driveId, raiz.id);
    const lista2 = hijos.filter((x) => x.folder).map((x) => ({ ...L.leerNombreCarpeta(x.name), id: x.id, name: x.name, driveId: raiz.driveId }))
      .filter((x) => x.numero).sort((a, b) => Number(b.numero) - Number(a.numero) || b.name.localeCompare(a.name));
    datos = { lista: lista2, cuando: Date.now() };
    await cache.set('directorio', datos);
    pintar();
    // Carpetas que no parecen expedientes: se enseñan aparte para poder ver por qué no salen
    const otras = hijos.filter((x) => x.folder && !L.leerNombreCarpeta(x.name)).map((x) => x.name).sort();
    if (otras.length) main.append(h('details', { class: 'otras-carpetas' },
      h('summary', {}, `Otras carpetas que no parecen expedientes (${otras.length})`),
      h('p', { class: 'sub' }, 'Para que una carpeta salga en la lista, su nombre tiene que empezar por el número del expediente, por ejemplo «0446 - EDP0163 - Nombre».'),
      h('ul', {}, ...otras.map((n) => h('li', {}, `«${n}»`)))));
  } catch (e) {
    if (e instanceof auth.SesionCaducada) { ultimoErrorSesion = true; actualizarChip(); estado(main, 'La sesión de Microsoft ha caducado: pulsa «⚠ Entrar» arriba.', 'aviso'); }
    else estado(main, 'No se pudo actualizar: ' + e.message, 'error');
  }
};

// ---------------------------------------------------------------- expediente
const PESTANAS = [['historial', 'Historial'], ['datos', 'Datos'], ['vehiculos', 'Vehículos'], ['propiedades', 'Propiedades'], ['fotos', 'Fotos'], ['pdf', 'PDF']];

vistas.expediente = async ({ carpeta, pestana = 'historial' }) => {
  kv.set('ultimoExpediente', carpeta); // para los atajos del icono y el acceso rápido del directorio
  const main = pantalla(`${carpeta.numero} · ${carpeta.investigado || carpeta.edp || carpeta.name}`, { atras: true, acciones: [
    chipPendientes(),
    h('button', { 'aria-label': 'Actualizar', title: 'Volver a leer la ficha de OneDrive', onclick: () => { estado(main, enLinea() ? 'Leyendo la ficha de OneDrive…' : '', ''); cargar(); } }, '↻')] });
  const nav = h('nav', { class: 'pestanas', role: 'tablist' });
  const cuerpo = h('div');
  const barraPend = h('div', { class: 'barra-pendientes', hidden: true });
  const avisoConflicto = h('div', { class: 'aviso-conflicto', hidden: true });
  main.before(nav);
  main.append(avisoConflicto, barraPend, cuerpo);

  // Copias en conflicto de OneDrive en la carpeta del expediente: solo se avisa, no se toca nada
  async function revisarConflictos() {
    try {
      const hijos = await graph.hijos(carpeta.driveId, carpeta.id);
      const nombres = L.copiasEnConflicto(hijos.filter((x) => x.file).map((x) => x.name));
      avisoConflicto.hidden = !nombres.length;
      if (!nombres.length) return;
      const fecha = (n) => { const it = hijos.find((x) => x.name === n); return it?.lastModifiedDateTime ? new Date(it.lastModifiedDateTime).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : ''; };
      avisoConflicto.replaceChildren(
        h('strong', {}, nombres.length === 1 ? '⚠ Hay una copia en conflicto en este expediente' : `⚠ Hay ${nombres.length} copias en conflicto en este expediente`),
        h('ul', {}, nombres.map((n) => h('li', {}, n, h('span', { class: 'sub' }, ' · ' + fecha(n))))),
        h('div', {}, 'OneDrive guardó dos versiones a la vez. Revísala en el PC: puede tener datos que no están en la ficha. La app no la toca.'));
    } catch { /* el aviso es solo una ayuda */ }
  }
  // «⏳ N pendientes · Reintentar ahora» (lo de este expediente que aún no está confirmado en OneDrive)
  const pintarBarra = async () => {
    const mias = (await pendientes.todos()).filter((p) => p.carpetaId === carpeta.id);
    barraPend.hidden = !mias.length;
    if (!mias.length) return;
    const conError = mias.find((p) => p.error);
    const esperandoWifi = !(await hayWifi()) ? mias.filter((p) => tieneVideoSinSubir(p) && !p.conDatos) : [];
    const prog = progresoSubida && mias.some((p) => p.id === progresoSubida.id) ? progresoSubida.texto : '';
    barraPend.replaceChildren(...[
      h('span', {}, `⏳ ${mias.length} ${mias.length === 1 ? 'pendiente' : 'pendientes'} · `),
      sincronizando && esperandoWifi.length < mias.length ? h('span', {}, 'subiendo…') :
        h('button', { class: 'enlace', type: 'button', onclick: () => { if (!enLinea()) { barraPend.querySelector('.ultimo')?.remove(); barraPend.append(h('div', { class: 'ultimo' }, 'Sin conexión: se subirá sola cuando vuelva la cobertura.')); return; } sincronizar(); setTimeout(pintarBarra, 100); } }, 'Reintentar ahora'),
      prog ? h('div', { class: 'ultimo' }, '🎬 ' + prog) : null,
      esperandoWifi.length ? h('div', { class: 'ultimo' }, `🎬 ${esperandoWifi.length === 1 ? 'Una entrada con vídeo espera' : esperandoWifi.length + ' entradas con vídeo esperan'} al Wi-Fi. `,
        h('button', { class: 'enlace', type: 'button', onclick: async () => {
          if (!confirm('¿Subir ahora los vídeos con datos móviles? Pueden ocupar mucho.')) return;
          for (const p of esperandoWifi) await pendientes.guardar({ ...p, conDatos: true });
          sincronizar(); setTimeout(pintarBarra, 200);
        } }, 'Subir ahora con datos')) : null,
      conError ? h('div', { class: 'ultimo' }, 'Último aviso: ' + conError.error) : null,
      cajaAtascadas(await atascadas(carpeta.id))].filter(Boolean));
  };
  pintarBarra();
  const intervaloBarra = setInterval(() => { if (!document.body.contains(barraPend)) clearInterval(intervaloBarra); else pintarBarra(); }, 3000);
  let ficha = await cache.get('ficha:' + carpeta.id);
  if (ficha) cache.set('ficha:' + carpeta.id, { ...ficha, abierta: Date.now() }).catch(() => {});

  const elegir = (p) => {
    pestana = p;
    history.replaceState({ vista: 'expediente', args: { carpeta, pestana } }, '');
    nav.replaceChildren(...PESTANAS.map(([id, txt]) => h('button', { role: 'tab', 'aria-selected': String(id === p), onclick: () => elegir(id) }, txt)));
    pintar();
  };

  async function pintar() {
    const v = ficha?.obj?.valores;
    if (pestana === 'historial') return cuerpo.replaceChildren(...(await vistaHistorial(carpeta, v, pintar)));
    if (pestana === 'pdf') return cuerpo.replaceChildren(vistaPdf(carpeta));
    if (!v) return cuerpo.replaceChildren(h('p', { class: 'vacio' }, enLinea() ? 'Cargando ficha…' : 'Esta ficha no está guardada en el móvil. Ábrela una vez con conexión.'));
    if (pestana === 'datos') cuerpo.replaceChildren(...[vistaDatos(v, (fotos) => rejillaFotos(carpeta, fotos), abrirPdf)].flat());
    if (pestana === 'vehiculos') {
      const pendV = (await pendientes.todos()).filter((p) => p.carpetaId === carpeta.id && p.tipo === 'vehiculo').sort((a, b) => a.creado - b.creado);
      cuerpo.replaceChildren(...[vistaVehiculos(v, (fotos) => rejillaFotos(carpeta, fotos), abrirPdf, {
        pendientes: pendV,
        alNuevo: () => ir('vehiculo', { carpeta }),
        alEditar: (pos) => ir('vehiculo', { carpeta, pos }),
        alDescartar: async (p) => { if (!confirm('¿Descartar este cambio del vehículo? Las fotos que ya se subieron se quedan en OneDrive (no se borra nada).')) return; await pendientes.quitar(p.id); pintar(); },
        alComoNuevo: async (p) => { await pendientes.guardar({ ...p, accion: 'nuevo', conflicto: false, error: '', cambios: { ...(p.base || {}), ...p.cambios } }); sincronizar(); pintar(); },
        alPasar: async (g) => { await pasarDeHistorial(carpeta, v, g); pintar(); },
      })].flat());
    }
    if (pestana === 'propiedades') cuerpo.replaceChildren(...[vistaPropiedades(v, (fotos) => rejillaFotos(carpeta, fotos))].flat());
    if (pestana === 'fotos') {
      const fotos = L.recogerFotos(v, null, NOMBRES_CAMPOS); // todas las fotos de la ficha (también las de datos nuevos del PC)
      cuerpo.replaceChildren(fotos.length ? rejillaFotos(carpeta, fotos) : h('p', { class: 'vacio' }, 'La ficha no tiene fotos.'));
    }
  }

  // Abrir un PDF de la ficha (p. ej. el informe de la DGT). Si la ruta es del PC («F:\\OneDrive\\…\\0440 - …\\Documentos\\…»),
  // se busca la parte que está dentro de la carpeta del expediente y se abre desde OneDrive.
  async function abrirPdf(ruta) {
    const partes = String(ruta).replace(/\\/g, '/').split('/');
    const i = partes.findIndex((p) => p.normalize('NFC').toLowerCase() === carpeta.name.normalize('NFC').toLowerCase());
    const rel = L.esRutaWindows(ruta) ? (i >= 0 ? partes.slice(i + 1).join('/') : null) : L.rutaRelativaLimpia(ruta);
    if (!rel) return estado(main, 'Ese PDF está fuera de la carpeta del expediente: solo se puede abrir en el PC.', 'aviso');
    if (!enLinea()) return estado(main, 'Hace falta conexión para abrir el PDF.', 'aviso');
    try {
      const it = await graph.itemPorRuta(carpeta.driveId, carpeta.id, rel);
      if (!it) return estado(main, 'No se encuentra en OneDrive: ' + rel, 'aviso');
      window.open(it.webUrl, '_blank', 'noopener');
    } catch (e) { estado(main, 'No se pudo abrir el PDF: ' + e.message, 'error'); }
  }

  async function cargar() {
    if (!enLinea()) {
      estado(main, ficha ? `Sin conexión: ficha guardada el ${new Date(ficha.cuando).toLocaleString('es-ES')}.` : 'Sin conexión.', 'aviso');
      return;
    }
    try {
      const ops = await obtenerOps();
      let fichaId = ficha?.fichaId;
      if (!fichaId) {
        const f = await ops.buscarFicha(carpeta.driveId, carpeta.id, carpeta.numero);
        if (!f) { estado(main, 'Esta carpeta no tiene ficha JSON («Información ' + carpeta.numero + '.json»).', 'aviso'); return; }
        fichaId = f.id;
      }
      let leida;
      try { leida = await ops.leerFicha(carpeta.driveId, fichaId); } catch (e) {
        if (e.estado !== 404) throw e;
        const f = await ops.buscarFicha(carpeta.driveId, carpeta.id, carpeta.numero);
        if (!f) throw new Error('No se encuentra la ficha JSON.');
        fichaId = f.id;
        leida = await ops.leerFicha(carpeta.driveId, fichaId);
      }
      // En el móvil solo se guarda lo que la app enseña (sin contrato, cliente, informe…)
      ficha = { obj: { ...leida.obj, valores: minimizar(leida.obj.valores) }, fichaId, cuando: Date.now(), abierta: Date.now() };
      await cache.set('ficha:' + carpeta.id, ficha);
      estado(main, '');
      pintar();
      revisarConflictos();
    } catch (e) {
      if (e instanceof auth.SesionCaducada) { ultimoErrorSesion = true; actualizarChip(); }
      estado(main, (ficha ? 'Mostrando la copia guardada. ' : '') + 'No se pudo leer de OneDrive: ' + e.message, 'error');
    }
  }

  alSincronizar = (subidas) => { pintarBarra(); if (subidas) cargar(); else if (pestana === 'historial') pintar(); };
  elegir(pestana);
  cargar();
  sincronizar(); // al abrir el expediente se reintenta lo pendiente
};

async function vistaHistorial(carpeta, valores, pintarDeNuevo = () => {}) {
  const pend = (await pendientes.todos()).filter((p) => p.carpetaId === carpeta.id && p.tipo !== 'vehiculo').sort((a, b) => b.creado - a.creado);
  // Más recientes arriba; si coinciden fecha y hora, la añadida después va primero
  const hist = (Array.isArray(valores?.HISTORIAL) ? valores.HISTORIAL : []).map((e, i) => [e, i])
    .sort(([a, ia], [b, ib]) => L.ordenEntrada(b).localeCompare(L.ordenEntrada(a)) || ib - ia).map(([e]) => e);
  const tarjeta = (e, { pendiente, error } = {}) => h('article', { class: 'tarjeta entrada' + (pendiente ? ' pendiente' : '') },
    h('div', { class: 'cab' }, h('span', {}, `${e.FECHA} · ${e.HORA}`),
      pendiente ? h('span', { class: 'etiqueta' + (error ? ' error' : '') }, error ? '⏳ No se pudo subir · se reintentará' : '⏳ Pendiente de subir') : null),
    // Con GPS, el mapa va a las coordenadas exactas; sin GPS, a la dirección escrita
    e.GPS ? h('div', { class: 'lugar' }, e.LUGAR || 'GPS ' + e.GPS, ' ', linkMapa(e.GPS.replace(/\s/g, ''))) :
      e.LUGAR ? h('div', { class: 'lugar' }, lugarConMapa(e.LUGAR)) : null,
    e._audioSinSubir
      ? h('div', { class: 'texto nota-voz' }, '🎙 Audio pendiente de subir', e.AUDIO_DURACION ? h('span', { class: 'sub' }, ' · ' + duracionTexto(e.AUDIO_DURACION)) : null)
      : e.AUDIO && (L.limpiaTexto(e.AUDIO_ESTADO) === 'pendiente' || !L.limpiaTexto(e.TEXTO))
        ? h('div', { class: 'texto nota-voz' }, '🎙 Nota de voz pendiente de transcribir', e.AUDIO_DURACION ? h('span', { class: 'sub' }, ' · ' + duracionTexto(e.AUDIO_DURACION)) : null)
        : h('div', { class: 'texto' }, e.TEXTO || ''),
    e.KM ? h('span', { class: 'etiqueta-km' }, `🚗 ${L.formatoKM(e.KM)}\u00a0km`) : null,
    L.limpiaTexto(e.COLABORADOR) ? h('span', { class: 'etiqueta-colab' }, '👤 ' + L.limpiaTexto(e.COLABORADOR)) : null,
    L.tipoTrayecto(e) && L.limpiaTexto(e.TRAYECTO) ? h('span', { class: 'etiqueta-colab' }, '🏢 Trayecto (solo para facturar)') : null,
    L.tipoPausa(e) ? h('span', { class: 'etiqueta-colab' }, L.tipoPausa(e) === 'pausa' ? '⏸ Km en pausa (no se facturan)' : '▶ Km reanudados') : null,
    error ? h('p', { class: 'sub' }, error) : null);
  // ¿Hay un servicio iniciado sin finalizar? (con lo de la ficha y lo pendiente de subir; sin las entradas anuladas)
  const todasBrutas = [...(Array.isArray(valores?.HISTORIAL) ? valores.HISTORIAL : []), ...[...pend].reverse().map((p) => p.entrada)];
  const anul = L.anulaciones(todasBrutas);
  const todas = L.sinAnuladas(todasBrutas);
  const olvidado = L.servicioSinCerrar(todas);
  const abierto = olvidado ? null : L.servicioAbierto(todas);
  const out = [];
  // Resumen de hoy (lo de la ficha + lo pendiente de subir)
  const rd = L.resumenDia(todas, L.fechaES());
  const textoResumen = (rd) => {
    const partes = [];
    if (rd.tramos.length) partes.push('servicio ' + rd.tramos.map(([a, b]) => `${a}–${b}`).join(', ') + ` (${L.duracionHM(rd.minutos)})`);
    if (rd.abiertoDesde) partes.push(`en curso desde las ${rd.abiertoDesde}`);
    if (rd.viaje) {
      // Viaje de varios días: los km facturables son los del viaje entero y se cuentan el día de la llegada
      const v = rd.viaje;
      partes.push((v.enCurso && v.desde === L.fechaES() ? '🏢 de ruta desde el despacho (los km facturables se cuentan al llegar)' : `🧳 viaje desde el ${v.desde}` + (v.enCurso ? ' (sigue en curso)' : ` hasta el ${v.hasta}`))
        + (rd.kmFacturables != null ? `: 🚗 ${L.formatoKM(rd.kmFacturables)}\u00a0km facturables en total` : v.enCurso ? '' : ': faltan km en la salida o la llegada'));
      if (rd.kmPausas) partes.push(`⏸ en pausa ${L.formatoKM(rd.kmPausas)}\u00a0km (descontados)`);
      if (rd.kmServicio != null) partes.push(`servicio ${L.formatoKM(rd.kmServicio)}\u00a0km`);
      if (rd.kmDia != null) partes.push(`recorrido del día ${L.formatoKM(rd.kmDia)}\u00a0km`);
    } else if (rd.kmFacturables != null) {
      const det = [rd.kmServicio != null ? `servicio ${L.formatoKM(rd.kmServicio)}` : '', rd.kmTrayecto != null ? `trayecto ${L.formatoKM(rd.kmTrayecto)}` : ''].filter(Boolean).join(' · ');
      partes.push(`🚗 ${rd.conTrayecto || rd.kmPausas ? 'facturables ' : ''}${L.formatoKM(rd.kmFacturables)}\u00a0km` + (det ? ` (${det})` : ''));
      if (rd.kmPausas) partes.push(`⏸ en pausa ${L.formatoKM(rd.kmPausas)}\u00a0km (descontados)`);
    }
    partes.push(`${rd.entradas} ${rd.entradas === 1 ? 'entrada' : 'entradas'}`, `${rd.fotos} ${rd.fotos === 1 ? 'foto' : 'fotos'}`);
    return partes.join(' · ');
  };
  if (rd) out.push(h('div', { class: 'resumen-dia' }, h('strong', {}, 'Hoy: '), textoResumen(rd)));
  const enRuta = L.trayectoAbierto(todas);
  // Km en pausa (tiempo muerto): mientras dure, se ofrece reanudar; si no, pausar (cuando se está de ruta o de servicio)
  const enPausa = L.pausaAbierta(todas);
  const botonPausa = () => h('button', { class: 'boton sec', type: 'button', onclick: () => ir('nuevaEntrada', { carpeta, tipo: 'pausa' }) }, '⏸ Pausar km');
  if (enPausa) out.push(h('div', { class: 'servicio-abierto en-pausa' },
    h('div', {}, h('strong', {}, `⏸ Km en pausa desde las ${enPausa.HORA}`), enPausa.FECHA !== L.fechaES() ? ` del ${enPausa.FECHA}` : '', enPausa.KM ? ` · 🚗\u00a0${L.formatoKM(enPausa.KM)}\u00a0km` : '',
      h('div', { class: 'sub' }, 'Lo que recorras hasta reanudar no se factura.')),
    h('button', { class: 'boton', type: 'button', onclick: () => ir('nuevaEntrada', { carpeta, tipo: 'reanudar' }) }, '▶ Reanudar km')));
  if (enRuta && !abierto) out.push(h('div', { class: 'servicio-abierto en-ruta' },
    h('div', {}, h('strong', {}, enRuta.FECHA !== L.fechaES() ? `🧳 De viaje: saliste del despacho el ${enRuta.FECHA} a las ${enRuta.HORA}` : `🏢 Saliste del despacho a las ${enRuta.HORA}`), enRuta.KM ? ` · 🚗\u00a0${L.formatoKM(enRuta.KM)}\u00a0km` : '',
      enRuta.FECHA !== L.fechaES() ? h('div', { class: 'sub' }, 'Los km del viaje (llegada − salida) se contarán cuando pulses «Llegada al despacho».') : null),
    h('div', { class: 'botones' }, h('button', { class: 'boton', type: 'button', onclick: () => ir('nuevaEntrada', { carpeta, tipo: 'llegada' }) }, '🏢 Llegada al despacho'), enPausa ? null : botonPausa())));
  if (olvidado) out.push(h('div', { class: 'servicio-abierto olvidado' },
    h('div', {}, h('strong', {}, `⚠ El servicio iniciado el ${olvidado.entrada.FECHA} a las ${olvidado.entrada.HORA} sigue abierto`),
      ` (${olvidado.horas >= 48 ? Math.floor(olvidado.horas / 24) + ' días' : olvidado.horas + ' h'}). ¿Se te olvidó poner el fin?`),
    h('button', { class: 'boton', type: 'button', onclick: () => ir('nuevaEntrada', { carpeta, tipo: 'fin', olvidado: true }) }, '■ Poner el fin de servicio')));
  if (abierto) out.push(h('div', { class: 'servicio-abierto' },
    h('div', {}, h('strong', {}, `▶ Servicio iniciado a las ${abierto.HORA}`), abierto.FECHA !== L.fechaES() ? ` del ${abierto.FECHA}` : '', abierto.KM ? ` · 🚗\u00a0${L.formatoKM(abierto.KM)}\u00a0km` : ''),
    h('div', { class: 'botones' }, h('button', { class: 'boton', type: 'button', onclick: () => ir('nuevaEntrada', { carpeta, tipo: 'fin' }) }, '■ Finalizar servicio'), enPausa ? null : botonPausa())));
  out.push(h('div', { class: 'botones' },
    h('button', { class: 'boton', onclick: () => ir('nuevaEntrada', { carpeta }) }, '＋ Nueva entrada'),
    h('button', { class: 'boton grabar', onclick: () => ir('notaVoz', { carpeta }) }, '🎙 Nota de voz')),
  h('div', { class: 'botones servicio' },
    h('button', { class: 'boton sec marca-rapida', onclick: () => marcaRapida(carpeta, pintarDeNuevo) }, '⏱ Marca rápida'),
    h('button', { class: 'boton sec', onclick: () => ir('vehiculo', { carpeta }) }, '🚗 Vehículo')),
  h('div', { class: 'botones servicio' },
    h('button', { class: 'boton sec', onclick: () => ir('nuevaEntrada', { carpeta, tipo: 'salida' }) }, '🏢 Salida del despacho'),
    h('button', { class: 'boton sec', onclick: () => ir('nuevaEntrada', { carpeta, tipo: 'inicio' }) }, '▶ Inicio de servicio')),
  h('div', { class: 'botones servicio' },
    h('button', { class: 'boton sec', onclick: () => ir('nuevaEntrada', { carpeta, tipo: 'fin' }) }, '■ Fin de servicio'),
    h('button', { class: 'boton sec', onclick: () => ir('nuevaEntrada', { carpeta, tipo: 'llegada' }) }, '🏢 Llegada al despacho')));
  // Ver un día concreto (◀ ▶ o el desplegable) y buscador (texto, lugar, matrícula, km…). Se pueden combinar.
  const tarjetas = [];
  if (pend.length + hist.length > 1) {
    const cuenta = h('span', { class: 'sub' });
    const caja = h('input', { type: 'search', placeholder: '🔎 Buscar en el historial (texto, lugar, matrícula…)', autocomplete: 'off', class: 'buscar-historial' });
    // Días con entradas, del más reciente al más antiguo
    const valorFecha = (f) => { const [d, m, a] = String(f).split('/').map(Number); return a * 10000 + m * 100 + d; };
    const porDia = new Map();
    for (const e of todas) if (L.esFechaES(L.limpiaTexto(e?.FECHA))) porDia.set(L.limpiaTexto(e.FECHA), (porDia.get(L.limpiaTexto(e.FECHA)) || 0) + 1);
    const dias = [...porDia.keys()].sort((a, b) => valorFecha(b) - valorFecha(a));
    const nombreDia = (f) => { const [d, m, a] = f.split('/').map(Number); return new Date(a, m - 1, d).toLocaleDateString('es-ES', { weekday: 'short' }); };
    const hoyF = L.fechaES(), ayerF = L.fechaES(new Date(Date.now() - 86400000));
    const selDia = h('select', { class: 'sel-dia', 'aria-label': 'Día' }, h('option', { value: '' }, `Todos los días (${todas.length})`),
      ...dias.map((f) => h('option', { value: f }, `${f === hoyF ? 'Hoy' : f === ayerF ? 'Ayer' : nombreDia(f)} · ${f} (${porDia.get(f)})`)));
    const resumenSel = h('div', { class: 'resumen-dia', hidden: true });
    const mover = (paso) => { // ◀ = día anterior (más antiguo), ▶ = siguiente (más reciente)
      const i = dias.indexOf(selDia.value);
      const j = i < 0 ? (paso < 0 ? 0 : -1) : i - paso;
      selDia.value = j >= 0 && j < dias.length ? dias[j] : '';
      filtrar();
    };
    const filtrar = () => {
      const dia = selDia.value;
      let n = 0;
      for (const [el, e] of tarjetas) {
        const si = (!dia || L.limpiaTexto(e?.FECHA) === dia) && L.coincideBusqueda(e, caja.value);
        el.hidden = !si; if (si) n++;
      }
      cuenta.textContent = dia || caja.value.trim() ? `${n} de ${tarjetas.length} entradas` : '';
      const r = dia ? L.resumenDia(todas, dia) : null;
      resumenSel.hidden = !r || dia === hoyF;
      if (r && dia !== hoyF) resumenSel.replaceChildren(h('strong', {}, `${dia}: `), textoResumen(r));
      btAnt.disabled = dia === dias[dias.length - 1]; btSig.disabled = !dia;
    };
    const btAnt = h('button', { class: 'boton sec', type: 'button', 'aria-label': 'Día anterior', onclick: () => mover(-1) }, '◀');
    const btSig = h('button', { class: 'boton sec', type: 'button', 'aria-label': 'Día siguiente', onclick: () => mover(1) }, '▶');
    selDia.addEventListener('change', filtrar);
    caja.addEventListener('input', filtrar);
    out.push(h('div', { class: 'nav-dia historial-dia' }, btAnt, selDia, btSig,
      h('button', { class: 'boton sec', type: 'button', 'aria-label': 'Resumen del mes', title: 'Resumen del mes', onclick: () => ir('resumenMes', { carpeta, mes: (selDia.value || L.fechaES()).slice(3) }) }, '📊'),
      h('button', { class: 'boton sec', type: 'button', 'aria-label': 'Copiar resumen del día', title: 'Copiar resumen del día', onclick: () => copiarResumen(carpeta, todasBrutas, selDia.value || (dias.includes(L.fechaES()) ? L.fechaES() : dias[0])) }, '📋'),
      h('button', { class: 'boton sec', type: 'button', 'aria-label': 'Ver la ruta del día', title: 'Ver la ruta del día en Google Maps', onclick: () => {
        const f = selDia.value || (dias.includes(L.fechaES()) ? L.fechaES() : dias[0]);
        const r = L.enlaceRutaDia(todasBrutas, f);
        if (!r) return aviso(`El ${f} no tiene al menos dos sitios distintos con GPS.`);
        window.open(r.url, '_blank', 'noopener');
      } }, '🗺')),
      resumenSel, h('div', { class: 'fila-buscar' }, caja, cuenta));
    setTimeout(filtrar, 0);
  }
  for (const p of pend) {
    const t = tarjeta(p.audio ? { ...p.entrada, AUDIO: p.audio.nombre, AUDIO_ESTADO: 'pendiente', AUDIO_DURACION: p.audio.duracion, _audioSinSubir: !p.audio.ruta } : p.entrada, { pendiente: true, error: p.error });
    if (p.audio) {
      // Estado del audio: «en el móvil» (aún completándola), «pendiente de subir» o «subido»
      t.append(p.audio.ruta ? etiquetaAudio('subido') : p.esperando ? etiquetaAudio('movil') : etiquetaAudio('pendiente'));
      if (p.audio.blob) t.append(h('audio', { controls: true, preload: 'metadata', src: URL.createObjectURL(p.audio.blob), class: 'audio' }));
      else if (p.audio.ruta) t.append(reproductorAudio(carpeta, p.audio.ruta));
    }
    for (const v of (p.videos || []).filter((x) => x.blob)) t.append(h('video', { controls: true, preload: 'metadata', src: URL.createObjectURL(v.blob), class: 'video' }), h('div', { class: 'sub' }, `🎬 ${v.nombre} · ${tamañoTexto(v.blob.size)}${tieneVideoSinSubir(p) && !p.conDatos ? ' · se subirá con Wi-Fi' : ''}`));
    const locales = p.fotos.filter((f) => f.blob);
    if (locales.length) t.append(h('div', { class: 'rejilla' }, locales.map((f) => {
      const url = URL.createObjectURL(f.blob);
      return h('div', { class: 'mini', onclick: () => verFoto(url, f.pie) }, h('img', { src: url, alt: f.pie || f.nombre }));
    })));
    // Marca rápida sin completar, y corregir lo pendiente (mientras no se esté subiendo ya)
    if (p.marca && p.esperando) t.insertBefore(h('div', { class: 'etiqueta-marca' }, '⏱ Marca rápida · sin completar (no se sube hasta que la completes)'), t.children[1]);
    if (p.fase !== 'registro' && !(p.audio && p.esperando && !p.marca)) {
      t.append(h('div', { class: 'botones acciones-pend' },
        h('button', { class: 'boton sec', type: 'button', onclick: () => ir('corregirPendiente', { carpeta, id: p.id }) }, p.marca && p.esperando ? '✏ Completar' : '✏ Corregir'),
        p.marca && p.esperando ? h('button', { class: 'boton sec', type: 'button', onclick: async () => {
          const q = await pendientes.get(p.id); if (!q) return;
          // con los segundos: dos marcas del mismo minuto no se confunden (una no se toma por la otra)
          await pendientes.guardar({ ...q, esperando: false, marca: false, entrada: { ...q.entrada, TEXTO: L.limpiaTexto(q.entrada.TEXTO) || `Marca rápida (${q.horaExacta || q.entrada.HORA}).` } });
          sincronizar(); pintarDeNuevo();
        } }, 'Subir así') : null));
    }
    tarjetas.push([t, { ...p.entrada, FOTOS: p.fotos.map((f) => ({ pie: f.pie })) }]);
    out.push(t);
  }
  for (const e of hist) {
    const t = tarjeta(e);
    const anulada = anul.get(L.claveEntrada(e));
    if (e.ANULA) t.classList.add('anulacion');
    else if (anulada) {
      t.classList.add('anulada');
      t.append(h('div', { class: 'etiqueta-anulada' }, `🚫 Anulada el ${anulada.FECHA} a las ${anulada.HORA}` + (anulada.ANULA?.MOTIVO ? ` · ${anulada.ANULA.MOTIVO}` : '') + ' (no cuenta; el PC puede quitarla)'));
    }
    if (e.AUDIO) t.append(etiquetaAudio('subido'), reproductorAudio(carpeta, e.AUDIO, pend));
    if (Array.isArray(e.FOTOS) && e.FOTOS.length) t.append(rejillaFotos(carpeta, e.FOTOS));
    if (Array.isArray(e.VIDEOS) && e.VIDEOS.length) t.append(...e.VIDEOS.map((v) => botonVideo(carpeta, v)));
    if (!e.ANULA && !anulada) t.append(h('button', { class: 'enlace anular', type: 'button', onclick: () => anularEntrada(carpeta, e, pintarDeNuevo) }, 'Anular esta entrada'));
    tarjetas.push([t, e]);
    out.push(t);
  }
  if (!pend.length && !hist.length) out.push(h('p', { class: 'vacio' }, valores ? 'El historial está vacío.' : 'Historial no disponible todavía.'));
  return out;
}

/** Un vídeo ya subido: se abre con el reproductor de OneDrive (no se descarga entero al móvil) */
function botonVideo(carpeta, v) {
  const nombre = String(v?.ruta || '').split('/').pop();
  const b = h('button', { class: 'boton sec', type: 'button', onclick: async () => {
    if (!enLinea()) { b.textContent = 'Sin conexión para ver el vídeo'; return; }
    try {
      const it = await graph.itemPorRuta(carpeta.driveId, carpeta.id, L.rutaRelativaLimpia(v.ruta));
      if (!it) { b.textContent = 'El vídeo no está en OneDrive'; return; }
      window.open(it.webUrl, '_blank', 'noopener');
    } catch (e) { b.textContent = 'No se pudo abrir: ' + e.message; }
  } }, `🎬 Ver vídeo (${nombre})`);
  return h('div', { class: 'video-subido' }, b, v.pie ? h('div', { class: 'sub' }, v.pie) : null);
}

const duracionTexto = (seg) => { const s = Math.round(Number(seg) || 0); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

const ETIQUETAS_AUDIO = {
  movil: ['📱 En el móvil', 'audio-movil'],
  pendiente: ['⏳ Pendiente de subir', 'audio-pendiente'],
  subido: ['☁ Subido', 'audio-subido'],
  falta: ['⚠ No está en OneDrive', 'audio-falta'],
};
const etiquetaAudio = (k) => h('span', { class: 'estado-audio ' + ETIQUETAS_AUDIO[k][1] }, ETIQUETAS_AUDIO[k][0]);

// Audios descargados de OneDrive en esta sesión (caché temporal: solo en memoria, se pierde al cerrar la app)
const audiosDescargados = new Map();

/**
 * Botón «Escuchar» de una nota de voz.
 * 1.º si el audio sigue en el móvil (pendiente), se usa esa copia;
 * 2.º si no, se descarga de OneDrive (aunque se haya movido o renombrado) a una caché temporal.
 */
function reproductorAudio(carpeta, ruta, pend = []) {
  const rel = L.rutaRelativaLimpia(ruta);
  const nombre = rel.split('/').pop();
  const clave = carpeta.id + '|' + rel.toLowerCase();
  const caja = h('div', { class: 'audio-caja' });
  const poner = (url, nota) => caja.replaceChildren(...[h('audio', { controls: true, autoplay: true, src: url, class: 'audio' }), nota ? h('p', { class: 'sub' }, nota) : null].filter(Boolean));
  const marcar = (k) => { const et = caja.previousElementSibling; if (et?.classList.contains('estado-audio')) et.replaceWith(etiquetaAudio(k)); };
  const boton = h('button', { class: 'boton sec', type: 'button', onclick: async () => {
    // Copia en el móvil
    const local = pend.find((p) => p.audio?.blob && (p.audio.ruta === rel || p.audio.nombre === nombre));
    if (local) return poner(URL.createObjectURL(local.audio.blob));
    if (audiosDescargados.has(clave)) return poner(audiosDescargados.get(clave));
    if (!enLinea()) { boton.textContent = 'Sin conexión: no se puede descargar ahora'; return; }
    boton.disabled = true; boton.textContent = 'Descargando audio…';
    try {
      const ops = await obtenerOps();
      const hallado = await ops.buscarAudio(carpeta.driveId, carpeta.id, rel);
      caja.querySelector('.estado')?.remove();
      if (!hallado) {
        marcar('falta');
        boton.disabled = false;
        boton.textContent = '▶ Reintentar';
        caja.append(h('p', { class: 'estado error' }, `El audio no está en el móvil ni en OneDrive (${rel}).`));
        return;
      }
      const datos = await graph.bytes(hallado.item); // por enlace de descarga o, si no lo da, por /content
      const url = URL.createObjectURL(new Blob([datos], { type: tipoAudio(hallado.item.name) }));
      audiosDescargados.set(clave, url);
      poner(url, hallado.ruta.toLowerCase() !== rel.toLowerCase() ? `Encontrado en OneDrive como «${hallado.ruta}».` : null);
    } catch (e) {
      boton.disabled = false;
      boton.textContent = '▶ Reintentar';
      caja.querySelector('.estado')?.remove();
      caja.append(h('p', { class: 'estado error' }, 'No se pudo descargar el audio de OneDrive: ' + e.message));
    }
  } }, '▶ Escuchar nota de voz');
  caja.append(boton);
  return caja;
}
const tipoAudio = (n) => ({ m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', webm: 'audio/webm', ogg: 'audio/ogg', opus: 'audio/ogg', mp3: 'audio/mpeg', wav: 'audio/wav' })[(n.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';

function vistaPdf(carpeta) {
  const caja = h('div', {}, h('p', { class: 'vacio' }, enLinea() ? 'Buscando PDF…' : 'Hace falta conexión para abrir los PDF.'));
  if (!enLinea()) return caja;
  (async () => {
    const encontrados = [];
    const recorrer = async (id, ruta, nivel) => {
      for (const x of await graph.hijos(carpeta.driveId, id)) {
        if (x.folder && nivel < 3) await recorrer(x.id, ruta + x.name + '/', nivel + 1);
        else if (x.file && /\.pdf$/i.test(x.name)) encontrados.push({ ...x, ruta });
      }
    };
    try {
      await recorrer(carpeta.id, '', 0);
      encontrados.sort((a, b) => (b.lastModifiedDateTime || '').localeCompare(a.lastModifiedDateTime || ''));
      caja.replaceChildren(encontrados.length ? h('ul', { class: 'lista' }, encontrados.map((x) =>
        h('li', { onclick: () => window.open(x.webUrl, '_blank', 'noopener') },
          h('span', {}, '📄'),
          h('div', { class: 'crece' }, h('div', {}, x.name), h('div', { class: 'sub' }, (x.ruta || 'Carpeta principal') + ' · ' + new Date(x.lastModifiedDateTime).toLocaleDateString('es-ES')))))) :
        h('p', { class: 'vacio' }, 'No hay PDF en este expediente.'));
    } catch (e) {
      caja.replaceChildren(h('p', { class: 'estado error' }, e.message));
    }
  })();
  return caja;
}

// ---------------------------------------------------------------- nueva entrada
async function ubicacionActual() {
  const pos = await new Promise((ok, mal) => navigator.geolocation.getCurrentPosition(ok, mal, { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 }));
  const { latitude: la, longitude: lo, accuracy } = pos.coords;
  return { texto: await direccionDe(la, lo), gps: L.formatoGPS(la, lo), accuracy };
}

/** Dirección aproximada de unas coordenadas (OpenStreetMap; solo se envían las coordenadas). '' si no. */
async function direccionDe(la, lo) {
  const autom = (await kv.get('direccionAuto')) ?? true;
  if (autom && enLinea()) {
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&accept-language=es&lat=${la}&lon=${lo}`, { referrerPolicy: 'origin' });
      const j = await r.json();
      const a = j.address || {};
      const calle = [a.road || a.pedestrian || a.footway || a.square, a.house_number].filter(Boolean).join(' ');
      const sitio = a.city || a.town || a.village || a.municipality || a.county || '';
      const texto = [calle || a.neighbourhood || a.suburb, sitio].filter(Boolean).join(', ');
      if (texto) return texto;
    } catch { /* sin dirección: el lugar lo escribe el usuario */ }
  }
  return '';
}

/** Cuándo (y dónde) se hizo una foto: EXIF del JPEG o, si no, la fecha del nombre del archivo. */
/** Cuándo se grabó un vídeo: fecha interna del MP4/MOV (principio o final del archivo) o la del nombre. */
async function datosDeVideo(file) {
  let fecha = null;
  try {
    const cab = await file.slice(0, 512 * 1024).arrayBuffer();
    const fin = file.size > 512 * 1024 ? await file.slice(Math.max(0, file.size - 4 * 1024 * 1024)).arrayBuffer() : null;
    fecha = L.leerFechaMp4(cab, fin);
  } catch { /* nada */ }
  return { fecha: fecha || L.fechaDeNombre(file.name), gps: null };
}

async function datosDeFoto(file) {
  let r = { fecha: null, gps: null };
  try { if (/jpe?g/i.test(file.type) || /\.jpe?g$/i.test(file.name || '')) r = L.leerExif(await file.slice(0, 256 * 1024).arrayBuffer()); } catch { /* nada */ }
  if (!r.fecha) r.fecha = L.fechaDeNombre(file.name);
  return r;
}

function extension(file) {
  const m = (file.name || '').match(/\.(\w{2,5})$/);
  if (m) return m[1].toLowerCase();
  return ({ 'image/png': 'png', 'image/heic': 'heic', 'image/webp': 'webp' })[file.type] || 'jpg';
}

// Botones rápidos: el PC calcula horas y km del servicio a partir de estos textos
const RAPIDAS = {
  salida: { titulo: '🏢 Salida del despacho', texto: 'Salida del despacho.', trayecto: 'salida' },
  inicio: { titulo: '▶ Inicio de servicio', texto: 'Se inicia servicio.' },
  fin: { titulo: '■ Fin de servicio', texto: 'Finaliza servicio.' },
  llegada: { titulo: '🏢 Llegada al despacho', texto: 'Llegada al despacho.', trayecto: 'llegada' },
  pausa: { titulo: '⏸ Pausar km', texto: 'Pausa de km (no facturable).', trayecto: 'pausa', pideKm: true },
  reanudar: { titulo: '▶ Reanudar km', texto: 'Se reanudan los km.', trayecto: 'reanuda', pideKm: true },
};

vistas.nuevaEntrada = async ({ carpeta, tipo, olvidado = false, matricula = '', pos = null, marca = '', modelo = '', color = '' }) => {
  const ahora = new Date();
  const fotos = [];
  const rapida = RAPIDAS[tipo] || null;
  const esVehiculo = tipo === 'vehiculo';
  const main = pantalla(rapida ? rapida.titulo : esVehiculo ? '🚗 Vehículo identificado' : 'Nueva entrada', { atras: true });
  const km = h('input', { inputMode: 'numeric', type: 'text', placeholder: 'Ej. 84120', autocomplete: 'off', enterKeyHint: 'done', class: 'km' });
  const fecha = h('input', { inputMode: 'numeric', value: L.fechaES(ahora), placeholder: 'dd/mm/aaaa' });
  const hora = h('input', { inputMode: 'numeric', value: L.horaES(ahora), placeholder: 'hh:mm' });
  const lugar = h('input', { placeholder: 'Calle, número, localidad' });
  const notaGps = h('div', { class: 'sub' });
  let gpsActual = null; // coordenadas de esta entrada (se guardan aparte, en GPS)
  const texto = h('textarea', { placeholder: esVehiculo ? 'Dónde estaba, quién lo conducía, etc. (opcional)' : 'Qué ha pasado…', value: rapida ? rapida.texto : '' });
  const textoInicial = texto.value;
  const rejilla = h('div', { class: 'rejilla grande' });
  const camara = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
  const entradaVideo = h('input', { type: 'file', accept: 'video/*', multiple: true, hidden: true });
  const videos = [];
  const listaVideos = h('div', { class: 'lista-videos' });
  const pintarVideos = () => listaVideos.replaceChildren(...videos.map((v, i) => h('div', { class: 'video-item' },
    h('video', { src: v.url, controls: true, preload: 'metadata', class: 'video' }),
    h('div', { class: 'sub' }, `${v.marca ? '🎥' : '🎬'} ${v.nombre} · ${tamañoTexto(v.blob.size)}${v.marca ? ' · con marca de tiempo' : ''}`),
    h('div', { class: 'fila-video' },
      h('input', { placeholder: 'Pie (opcional)', value: v.pie, oninput: (e) => { v.pie = e.target.value; } }),
      h('button', { class: 'boton sec', type: 'button', onclick: () => { URL.revokeObjectURL(v.url); videos.splice(i, 1); pintarVideos(); } }, '✕')))));
  entradaVideo.addEventListener('change', () => {
    for (const file of entradaVideo.files) {
      const ext = (file.name.match(/\.(\w{2,5})$/) || [, (file.type.split('/')[1] || 'mp4')])[1].toLowerCase();
      const v = { nombre: L.nombreFotoMovil(new Date()).replace(/\.jpg$/, '.' + ext), blob: file, pie: '', url: URL.createObjectURL(file), esVideo: true };
      videos.push(v);
      datosDeVideo(file).then((dato) => { v.dato = dato; pintarSugerencia(); });
    }
    entradaVideo.value = '';
    pintarVideos();
  });
  const galeria = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const guardar = h('button', { class: 'boton ancho' }, 'Guardar entrada');

  const gps = async () => {
    notaGps.textContent = 'Buscando ubicación…';
    try {
      const u = await ubicacionActual();
      gpsActual = u.gps;
      if (u.texto && (!lugar.value.trim() || lugar.dataset.auto === '1')) { lugar.value = u.texto; lugar.dataset.auto = '1'; }
      notaGps.replaceChildren(
        `GPS: ${u.gps} (precisión aprox. ${Math.round(u.accuracy)} m). `,
        u.texto ? 'Puedes corregir la dirección. ' : 'Escribe el lugar; las coordenadas se guardan aparte. ',
        h('button', { type: 'button', class: 'enlace', onclick: () => { gpsActual = null; notaGps.textContent = 'Sin coordenadas GPS en esta entrada.'; } }, 'Quitar GPS'));
    } catch (e) {
      gpsActual = null;
      notaGps.textContent = e.code === 1 ? 'Sin permiso de ubicación. Escribe el lugar a mano.' : 'No se pudo obtener la ubicación. Escribe el lugar a mano.';
    }
  };
  lugar.addEventListener('input', () => { lugar.dataset.auto = '0'; });

  // --- HORA de la entrada: la del reloj del móvil en el momento de lo que se anota (nunca la del GPS)
  //  · botones rápidos (salida, inicio, fin, llegada): cuando se pulsó el botón;
  //  · con foto o vídeo hecho desde la app: cuando se hizo la primera foto o empezó el vídeo;
  //  · solo texto: cuando se pulsa «Guardar».
  //  Si la cambias a mano, se respeta lo que escribas.
  let horaManual = olvidado, momento = rapida ? ahora : null;
  const notaHora = h('div', { class: 'sub' });
  const pintarNotaHora = () => {
    notaHora.textContent = horaManual ? 'Hora puesta a mano: se guardará esta.'
      : rapida ? 'Hora en que pulsaste el botón.'
      : momento ? 'Hora de la primera foto o vídeo hecho aquí.' : 'Se pondrá la hora en que guardes (o la de la primera foto o vídeo que hagas aquí).';
  };
  const ponerMomento = (d) => {
    if (!(d instanceof Date) || isNaN(d)) return;
    if (!momento || d < momento) momento = d;
    if (!horaManual) { fecha.value = L.fechaES(momento); hora.value = L.horaES(momento); }
    pintarNotaHora();
  };
  for (const c of [fecha, hora]) c.addEventListener('input', () => { horaManual = true; pintarNotaHora(); });
  // Mientras no haya foto ni hora a mano, el campo va siguiendo al reloj
  const relojHora = setInterval(() => {
    if (!hora.isConnected) return clearInterval(relojHora);
    if (!horaManual && !momento) { const n = new Date(); fecha.value = L.fechaES(n); hora.value = L.horaES(n); }
  }, 5000);
  // Hora de una foto hecha con la cámara: la que le pone el móvil al hacerla (si es razonable) o la de ahora
  const horaDeCaptura = (file) => {
    const n = Date.now(), t = file?.lastModified;
    return new Date(t && t <= n + 60000 && n - t < 15 * 60000 ? t : n);
  };
  pintarNotaHora();

  const pintarFotos = () => rejilla.replaceChildren(...fotos.map((f, i) => h('div', {},
    h('div', { class: 'mini' }, h('img', { src: f.url, alt: '' }),
      h('button', { class: 'quitar', type: 'button', 'aria-label': 'Quitar foto', onclick: () => { URL.revokeObjectURL(f.url); fotos.splice(i, 1); pintarFotos(); } }, '✕')),
    h('input', { placeholder: 'Pie (opcional)', value: f.pie, oninput: (e) => { f.pie = e.target.value; } }))));
  const añadir = (lista) => {
    for (const file of lista) {
      const d = new Date();
      const nombre = L.nombreFotoMovil(d).replace(/\.jpg$/, '.' + extension(file));
      const f = { nombre, blob: file, pie: '', url: URL.createObjectURL(file) };
      fotos.push(f);
      datosDeFoto(file).then((dato) => { f.dato = dato; pintarSugerencia(); });
    }
    pintarFotos();
  };

  // Si la foto se hizo en otro momento (galería, dash cam…), ofrecer su hora (y su lugar, si lo trae)
  const sugerenciaFoto = h('div', { class: 'sugerencia-foto', hidden: true });
  function pintarSugerencia() {
    const conFecha = [...fotos, ...videos].filter((f) => f.dato?.fecha && !f.marca).sort((a, b) => a.dato.fecha - b.dato.fecha);
    const f = conFecha[0];
    const [d, m, a] = fecha.value.split('/').map(Number), [hh, mm] = hora.value.split(':').map(Number);
    const actual = new Date(a, (m || 1) - 1, d || 1, hh || 0, mm || 0);
    const fm = f && new Date(f.dato.fecha.getFullYear(), f.dato.fecha.getMonth(), f.dato.fecha.getDate(), f.dato.fecha.getHours(), f.dato.fecha.getMinutes());
    if (!f || Math.abs(fm - actual) < 60000) { sugerenciaFoto.hidden = true; return; }
    const F = L.fechaES(f.dato.fecha), H = L.horaES(f.dato.fecha), g = f.dato.gps;
    sugerenciaFoto.hidden = false;
    sugerenciaFoto.replaceChildren(
      h('div', {}, f.esVideo ? `🎬 El vídeo se grabó el ${F} a las ${H}` : `📷 La foto se hizo el ${F} a las ${H}`, g ? ' y trae su posición GPS.' : '.'),
      h('button', { class: 'boton sec', type: 'button', onclick: async () => {
        fecha.value = F; hora.value = H; horaManual = true; pintarNotaHora();
        if (g) {
          gpsActual = L.formatoGPS(g.lat, g.lon);
          notaGps.replaceChildren(`GPS de la foto: ${gpsActual}. `, h('button', { type: 'button', class: 'enlace', onclick: () => { gpsActual = null; notaGps.textContent = 'Sin coordenadas GPS en esta entrada.'; } }, 'Quitar GPS'));
          if (!lugar.value.trim() || lugar.dataset.auto === '1') { lugar.value = ''; lugar.dataset.auto = '1'; const t = await direccionDe(g.lat, g.lon); if (t && lugar.dataset.auto === '1') lugar.value = t; }
        } else if (gpsActual) {
          notaGps.replaceChildren('⚠ Ojo: el GPS es el de ahora, no el de la foto. ', h('button', { type: 'button', class: 'enlace', onclick: () => { gpsActual = null; notaGps.textContent = 'Sin coordenadas GPS en esta entrada.'; } }, 'Quitar GPS'));
        }
        sugerenciaFoto.hidden = true;
      } }, g ? 'Usar la hora y el lugar de la foto' : f.esVideo ? 'Usar la hora del vídeo' : 'Usar la hora de la foto'));
  }
  fecha.addEventListener('input', pintarSugerencia);
  hora.addEventListener('input', pintarSugerencia);
  camara.addEventListener('change', () => { for (const f of camara.files) ponerMomento(horaDeCaptura(f)); añadir(camara.files); camara.value = ''; });
  galeria.addEventListener('change', () => { añadir(galeria.files); galeria.value = ''; });

  antesDeSalir = () => ((texto.value.trim() === textoInicial.trim() || !texto.value.trim()) && !fotos.length && !videos.length && !km.value.trim()) || confirm('¿Salir sin guardar esta entrada?');

  // Guardar (conKm = false → botón «Saltar»: se guarda sin km)
  const guardarEntrada = async (conKm = true) => {
    if (!horaManual && !momento) { const n = new Date(); fecha.value = L.fechaES(n); hora.value = L.horaES(n); } // solo texto: al guardar
    const F = fecha.value.trim(), Hh = hora.value.trim();
    if (!L.esFechaES(F)) return estado(main, 'La fecha debe ser dd/mm/aaaa.', 'error');
    if (!L.esHoraES(Hh)) return estado(main, 'La hora debe ser hh:mm.', 'error');
    const k = conKm ? L.limpiarKM(km.value) : { km: '' };
    if (k.error) { km.focus(); return estado(main, k.error, 'error'); }
    // Basta con texto, con una foto o con los km (ya no hace falta poner un punto)
    const veh = esVehiculo ? L.datosVehiculo(leerVehiculo()) : null;
    if (esVehiculo && !veh?.MATRICULA && !veh?.MARCA && !veh?.MODELO && !fotos.length) return estado(main, 'Pon al menos la matrícula, la marca o el modelo, o añade una foto.', 'error');
    if (!esVehiculo && !texto.value.trim() && !fotos.length && !videos.length && !k.km) return estado(main, 'Escribe una descripción o añade una foto.', 'error');
    if (rapida?.pideKm && !k.km) return estado(main, 'Pon los km del coche: sin ellos no se puede descontar la pausa.', 'error');
    guardar.disabled = true;
    // Huella digital de cada foto y vídeo, aquí, en el móvil, antes de subir nada
    const total = [...fotos, ...videos].reduce((s, f) => s + f.blob.size, 0) || 1;
    let hecho = 0;
    for (const f of [...fotos, ...videos]) {
      if (!f.sha256) f.sha256 = await L.huellaSha256(f.blob, (x) => estado(main, `Calculando la huella digital… ${Math.round(((hecho + x * f.blob.size) / total) * 100)} %`, ''));
      hecho += f.blob.size;
    }
    const cacheFicha = await cache.get('ficha:' + carpeta.id);
    await pendientes.guardar({
      id: crypto.randomUUID(), creado: Date.now(), fase: 'fotos',
      driveId: carpeta.driveId, carpetaId: carpeta.id, numero: carpeta.numero, investigado: carpeta.investigado,
      fichaId: cacheFicha?.fichaId || null,
      expNumero: String(cacheFicha?.obj?.valores?.EXP_NUMERO ?? '').trim() || null,
      entrada: { FECHA: F, HORA: Hh, LUGAR: lugar.value.trim(), ...(gpsActual ? { GPS: gpsActual } : {}), TEXTO: veh ? L.textoVehiculo(veh, texto.value.trim()) : texto.value.trim(), ...(k.km ? { KM: k.km } : {}), ...(rapida?.trayecto ? { TRAYECTO: rapida.trayecto } : {}), ...(veh ? { VEHICULO: veh } : {}) },
      fotos: fotos.map((f) => ({ nombre: f.nombre, blob: f.blob, pie: f.pie.trim(), sha256: f.sha256, ...(f.marca ? { marca: true } : {}) })),
      videos: videos.map((v) => ({ nombre: v.nombre, blob: v.blob, pie: v.pie.trim(), sha256: v.sha256, ...(v.marca ? { marca: true } : {}) })),
    });
    fotos.forEach((f) => URL.revokeObjectURL(f.url));
    videos.forEach((v) => URL.revokeObjectURL(v.url));
    antesDeSalir = null;
    history.back();
    setTimeout(sincronizar, 300);
  };
  guardar.addEventListener('click', () => guardarEntrada(true));
  km.addEventListener('input', () => { if (main.querySelector(':scope > .estado.error')) estado(main, ''); });
  km.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); guardarEntrada(true); } });

  const campoKm = [h('label', {}, 'Km del coche (opcional)'), km];

  // Matrículas de los vehículos de la ficha: un toque las escribe en la descripción
  const fichaGuardada = await cache.get('ficha:' + carpeta.id);
  const mats = L.matriculasDeFicha(fichaGuardada?.obj?.valores);
  // --- Vehículo identificado: matrícula, marca, modelo y color.
  // Si es uno que ya tienes (de la ficha, con o sin matrícula, o uno identificado antes en campo) se enlaza con él;
  // si cambias su matrícula, eliges si es una CORRECCIÓN (estaba mal escrita) o OTRO vehículo.
  const vMat = h('input', { placeholder: 'Ej. 1234 BCD', autocomplete: 'off', autocapitalize: 'characters', class: 'campo-matricula' });
  const vMarca = h('input', { placeholder: 'Ej. Seat', autocomplete: 'off' });
  const vModelo = h('input', { placeholder: 'Ej. León', autocomplete: 'off' });
  const vColor = h('input', { placeholder: 'Ej. gris', autocomplete: 'off' });
  const notaOrigen = h('div', { class: 'sub' });
  const valoresF = fichaGuardada?.obj?.valores || {};
  const vc = L.vehiculosDeCampo(valoresF);
  const descDe = (v) => [[v.marca, v.modelo].filter(Boolean).join(' '), v.color].filter(Boolean).join(' · ');
  // Vehículos de la ficha (con la matrícula que se les haya visto o corregido en campo)
  const vehsFicha = (Array.isArray(valoresF.DETALLE_VEHICULOS) ? valoresF.DETALLE_VEHICULOS : []).map((v, k) => {
    const g = vc.porPos.get(k + 1);
    const ficha = { matricula: String(v?.MATRICULA ?? '').trim(), marca: String(v?.MARCA ?? '').trim(), modelo: String(v?.MODELO ?? '').trim(), color: String(v?.COLOR ?? '').trim() };
    return { tipo: 'ficha', pos: k + 1, ficha, matricula: g?.matricula || ficha.matricula, marca: g?.marca || ficha.marca, modelo: g?.modelo || ficha.modelo, color: g?.color || ficha.color };
  }).filter((v) => v.matricula || v.marca || v.modelo || v.color);
  const vehsCampo = vc.nuevos.map((g) => ({ tipo: 'campo', matricula: g.matricula, marca: g.marca, modelo: g.modelo, color: g.color }));
  let ref = null; // vehículo que ya tienes, elegido
  const avisoBloqueo = h('div', { class: 'sub', hidden: true }, 'Para cambiar esta matrícula usa «✏ Corregir matrícula» en la tarjeta del vehículo (pestaña Vehículos).');
  const buscarPorMat = (m) => (m.trim() ? [...vehsFicha, ...vehsCampo].find((v) => v.matricula && L.claveMatricula(v.matricula) === L.claveMatricula(m))
    || vehsFicha.find((v) => v.ficha.matricula && L.claveMatricula(v.ficha.matricula) === L.claveMatricula(m)) : null) || null;
  const pintarOrigen = () => {
    const m = vMat.value.trim();
    if (!ref) { const r = buscarPorMat(m); if (r) { rellenar(r); return; } } // escribes una matrícula que ya tienes: es ese
    const nombre = ref ? (ref.matricula || descDe(ref) + ', sin matrícula') : '';
    notaOrigen.textContent = ref
      ? (ref.tipo === 'ficha' ? `✓ Vehículo de la ficha (${nombre})` : `✓ Vehículo identificado antes en campo (${nombre})`)
        + (!ref.matricula && m ? ': la matrícula que pongas quedará como suya.' : ': se añadirán las fotos y notas a ese vehículo.')
      : (m || vMarca.value.trim() || vModelo.value.trim()) ? 'Vehículo nuevo: el PC podrá pasarlo a «Vehículos» de la ficha.' : '';
  };
  for (const c of [vMat, vMarca, vModelo]) c.addEventListener('input', pintarOrigen);
  vMat.addEventListener('blur', () => {
    const r = buscarPorMat(vMat.value);
    vMat.value = r && L.claveMatricula(r.matricula) === L.claveMatricula(vMat.value) ? r.matricula : L.normalizarMatricula(vMat.value);
    pintarOrigen();
  });
  const leerVehiculo = () => {
    const base = { MATRICULA: ref?.matricula || vMat.value, MARCA: vMarca.value, MODELO: vModelo.value, COLOR: vColor.value };
    if (!ref || ref.tipo === 'campo') return { ...base, ORIGEN: 'nuevo' };
    return { ...base, ORIGEN: 'ficha', FICHA_POS: ref.pos, FICHA_DESC: [ref.ficha.matricula, descDe(ref.ficha)].filter(Boolean).join(' · ') };
  };
  function rellenar(m) {
    ref = m.tipo ? m : null;
    vMat.value = m.matricula || ''; vMarca.value = m.marca || ''; vModelo.value = m.modelo || ''; vColor.value = m.color || '';
    // Si ya tiene matrícula, aquí no se cambia (se corrige con «✏ Corregir matrícula»): así no se duplican vehículos
    vMat.readOnly = !!ref?.matricula; avisoBloqueo.hidden = !ref?.matricula;
    pintarOrigen();
    if (!m.matricula) vMat.focus();
  }
  if (esVehiculo && pos) { const v = vehsFicha.find((x) => x.pos === Number(pos)); if (v) rellenar(v); }
  else if (esVehiculo && matricula) rellenar(buscarPorMat(matricula) || { matricula });
  else if (esVehiculo && (marca || modelo || color)) rellenar(vehsCampo.find((v) => !v.matricula && v.marca === marca && v.modelo === modelo && v.color === color) || { marca, modelo, color });
  // Elegir uno que ya tienes
  const yaTienes = [...vehsFicha, ...vehsCampo];
  const bloqueVehiculo = esVehiculo ? [
    yaTienes.length ? h('div', { class: 'matriculas' }, h('span', { class: 'sub' }, '¿Es uno que ya tienes? Tócalo para completarlo o corregirlo:'),
      h('div', { class: 'chips' }, yaTienes.map((m) => h('button', { type: 'button', class: 'chip-mat', onclick: () => rellenar(m) },
        h('span', { class: m.matricula ? 'matricula' : 'sin-matricula' }, m.matricula || 'Sin matrícula'), descDe(m) ? h('span', { class: 'sub' }, ' ' + descDe(m)) : null,
        h('span', { class: 'sub de' }, m.tipo === 'ficha' ? (m.matricula && m.matricula !== m.ficha.matricula ? ' (de la ficha, vista en campo)' : ' (de la ficha)') : ' (identificado en campo)'))))) : null,
    h('label', {}, 'Matrícula'), vMat, avisoBloqueo, notaOrigen,
    h('div', { class: 'fila2' }, h('div', {}, h('label', {}, 'Marca'), vMarca), h('div', {}, h('label', {}, 'Modelo'), vModelo)),
    h('label', {}, 'Color'), vColor,
    h('button', { class: 'enlace', type: 'button', onclick: () => rellenar({}) }, 'Empezar de cero (vehículo nuevo)'), h('p')].filter(Boolean) : [];
  const filaMatriculas = !esVehiculo && mats.length ? [h('div', { class: 'matriculas' },
    h('span', { class: 'sub' }, 'Vehículos de la ficha (toca para escribir la matrícula):'),
    h('div', { class: 'chips' }, mats.map((m) => h('button', { type: 'button', class: 'chip-mat', onclick: () => {
      const pos = document.activeElement === texto ? texto.selectionStart : (ultimaPos ?? texto.value.length);
      const r = L.insertarEnTexto(texto.value, pos, m.matricula);
      texto.value = r.texto; texto.focus(); texto.setSelectionRange(r.pos, r.pos); ultimaPos = r.pos;
    } }, h('span', { class: 'matricula' }, m.matricula), m.detalle ? h('span', { class: 'sub' }, ' ' + m.detalle) : null, m.de ? h('span', { class: 'sub de' }, ' (' + m.de + ')') : null))))] : [];
  let ultimaPos = null;
  texto.addEventListener('blur', () => { ultimaPos = texto.selectionStart; });
  main.append(
    // En los botones rápidos, lo primero es pedir los km (con «Saltar» para no ponerlos)
    ...(rapida ? [...campoKm, h('div', { class: 'botones' },
      h('button', { class: 'boton', type: 'button', onclick: () => guardarEntrada(true) }, 'Guardar'),
      h('button', { class: 'boton sec', type: 'button', onclick: () => guardarEntrada(false) }, 'Saltar')), h('p')] : []),
    h('div', { class: 'fila2' }, h('div', {}, h('label', {}, 'Fecha'), fecha), h('div', {}, h('label', {}, 'Hora'), hora)), notaHora,
    h('label', {}, 'Lugar'), lugar,
    h('div', { class: 'botones' }, h('button', { class: 'boton sec', type: 'button', onclick: gps }, '📍 Ubicación actual')),
    notaGps, h('p'),
    ...bloqueVehiculo,
    h('label', {}, rapida ? 'Descripción (puedes añadir más texto)' : esVehiculo ? 'Notas (opcional)' : 'Descripción'), texto,
    ...filaMatriculas,
    ...(rapida || esVehiculo ? [] : campoKm), // en «Vehículo identificado» no: se confundiría con los km de ese coche
    h('label', {}, 'Fotos'),
    h('div', { class: 'botones' },
      h('button', { class: 'boton sec', type: 'button', onclick: () => camara.click() }, '📷 Cámara'),
      h('button', { class: 'boton sec', type: 'button', onclick: () => galeria.click() }, '🖼 Galería'),
      h('button', { class: 'boton sec', type: 'button', onclick: async () => {
        const r = await hacerFotosConMarca(carpeta);
        for (const x of r?.fotos || []) { ponerMomento(x.fecha); fotos.push({ nombre: L.nombreFotoMovil(x.fecha).replace(/\.jpg$/, '_marca.jpg'), blob: x.blob, pie: '', url: URL.createObjectURL(x.blob), marca: true }); }
        if (r?.fotos?.length) pintarFotos();
      } }, '📸 Foto con marca'),
      h('button', { class: 'boton sec', type: 'button', onclick: () => entradaVideo.click() }, '🎬 Vídeo'),
      h('button', { class: 'boton sec', type: 'button', onclick: async () => {
        const r = await grabarConMarca(carpeta);
        if (!r) return;
        ponerMomento(r.inicio);
        videos.push({ nombre: L.nombreFotoMovil(r.inicio).replace(/\.jpg$/, '_marca.' + r.ext), blob: r.blob, pie: '', url: URL.createObjectURL(r.blob), esVideo: true, marca: true });
        pintarVideos();
      } }, '🎥 Vídeo con marca')),
    camara, galeria, entradaVideo, rejilla, sugerenciaFoto, listaVideos, h('p'),
    guardar,
    h('p', { class: 'sub' }, enLinea() ? 'Se subirá a OneDrive al guardar.' : 'Sin conexión: se guarda en el móvil y se subirá sola cuando vuelva la cobertura.'));
  gps();
  if (olvidado) estado(main, 'Servicio sin cerrar: pon la fecha y la hora a las que terminó de verdad (abajo) y, si los tienes, los km.', 'aviso');
  if (rapida) setTimeout(() => km.focus(), 50); // abre el teclado de números
};

// ---------------------------------------------------------------- vídeo con marca de tiempo
// Graba con la cámara del móvil y escribe en cada fotograma la fecha, la hora (con segundos),
// el expediente y el GPS. La marca nace con el vídeo: el original ya la lleva y su huella la cubre.
// Solo graba con la pantalla delante; si la app pasa a segundo plano, se para y se guarda lo grabado.
const MAX_SEGUNDOS_VIDEO = 30 * 60;

// ---------------------------------------------------------------- pantalla negra (modo discreto)
// Tapa toda la pantalla de negro mientras se sigue grabando (en pantallas OLED, el negro es como apagada).
// Abajo, muy tenue, el tiempo de grabación. Un toque en cualquier sitio la quita.
function pantallaNegra(textoTenue = () => '') {
  const txt = h('div', { class: 'negra-texto' });
  const capa = h('div', { class: 'capa-negra', role: 'button', 'aria-label': 'Volver a ver la pantalla' }, txt);
  let wake = null;
  navigator.wakeLock?.request('screen').then((w) => { wake = w; }).catch(() => {});
  const pintar = () => { txt.textContent = [textoTenue(), 'toca para volver'].filter(Boolean).join(' · '); };
  pintar();
  const reloj = setInterval(pintar, 1000);
  const quitar = () => { clearInterval(reloj); wake?.release?.().catch(() => {}); capa.remove(); };
  capa.addEventListener('click', quitar);
  document.body.append(capa);
  return quitar;
}

// Franja con la marca de tiempo (la misma en vídeos y fotos)
function dibujarFranja(ctx, W, H, d, lineaExp) {
  const dos = (n) => String(n).padStart(2, '0');
  const t = Math.max(14, Math.round(Math.min(W, H) * 0.04));
  const lineas = [`${dos(d.getDate())}/${dos(d.getMonth() + 1)}/${d.getFullYear()}  ${dos(d.getHours())}:${dos(d.getMinutes())}:${dos(d.getSeconds())}`, lineaExp];
  const alto = t * 1.35 * lineas.length + t * 0.6;
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, H - alto, W, alto);
  ctx.fillStyle = '#ffffff'; ctx.font = `600 ${t}px system-ui, sans-serif`; ctx.textBaseline = 'top';
  lineas.forEach((l, i) => ctx.fillText(l, t * 0.5, H - alto + t * 0.3 + i * t * 1.35, W - t));
}

/** Fotos con marca de tiempo: abre la misma cámara que el vídeo con marca, pero con «📸 Hacer foto». */
const hacerFotosConMarca = (carpeta) => grabarConMarca(carpeta, { foto: true });

function grabarConMarca(carpeta, { foto = false } = {}) {
  return new Promise(async (resolver) => {
    const fotosHechas = [];
    let quitarSensor = () => {};
    let flujo = null, grabador = null, wake = null, anim = 0, reloj = 0, gpsWatch = null, gpsTxt = '', partes = [], inicio = null, cerrado = false;
    const video = h('video', { muted: true, playsInline: true, autoplay: true });
    const lienzo = h('canvas', { class: 'lienzo-marca' });
    const tiempo = h('span', { class: 'tiempo' }, '0:00');
    const aviso = h('div', { class: 'sub' }, 'Preparando la cámara…');
    const boton = h('button', { class: 'boton peligro grande', type: 'button', disabled: true }, foto ? '📸 Hacer foto' : '● Grabar');
    const cancelar = h('button', { class: 'boton sec', type: 'button' }, 'Cancelar');
    const botonNegra = h('button', { class: 'boton sec', type: 'button', title: 'Pantalla negra' }, '🌑');
    video.className = 'video-fuente';
    const marco = h('div', { class: 'marco-lienzo' }, lienzo);
    // Zoom y cambio de cámara (solo aparecen si el móvil los ofrece al navegador)
    const zoom = h('input', { type: 'range', class: 'zoom-camara', 'aria-label': 'Zoom' });
    const zoomTxt = h('span', { class: 'zoom-valor' }, '1×');
    const filaZoom = h('div', { class: 'fila-zoom', hidden: true }, h('span', {}, '🔍'), zoom, zoomTxt);
    const botonCamara = h('button', { class: 'boton sec cambiar-camara', type: 'button', hidden: true }, '🔄 Cámara');
    const capa = h('div', { class: 'capa-grabadora' + (foto ? ' modo-foto' : '') }, video, marco, h('div', { class: 'controles-grabadora' }, h('div', { class: 'grabando-indicador pequeño' }, h('span', { class: 'punto' }), tiempo), filaZoom, aviso, h('div', { class: 'botones' }, boton, botonCamara, ...(foto ? [] : [botonNegra]), cancelar)));
    document.body.append(capa);
    const ctx = lienzo.getContext('2d');
    const dos = (n) => String(n).padStart(2, '0');
    const exp = `Exp. ${carpeta.numero}${carpeta.edp ? ' · ' + carpeta.edp : ''}`;
    let quitarNegra = null;
    const terminar = (resultado) => {
      if (cerrado) return; cerrado = true;
      quitarNegra?.();
      cancelAnimationFrame(anim); clearInterval(reloj);
      if (gpsWatch != null) navigator.geolocation.clearWatch(gpsWatch);
      quitarSensor();
      flujo?.getTracks().forEach((t) => t.stop());
      wake?.release?.().catch(() => {});
      document.removeEventListener('visibilitychange', alOcultar);
      capa.remove();
      resolver(resultado);
    };
    const parar = () => { if (grabador?.state === 'recording') { boton.disabled = true; aviso.textContent = 'Guardando…'; grabador.stop(); } };
    const alOcultar = () => { if (document.hidden) { if (grabador?.state === 'recording') parar(); else terminar(foto && fotosHechas.length ? { fotos: fotosHechas } : null); } };
    cancelar.onclick = () => {
      if (foto) return terminar(fotosHechas.length ? { fotos: fotosHechas } : null);
      if (grabador?.state === 'recording') { grabador.onstop = () => terminar(null); grabador.stop(); } else terminar(null);
    };
    botonNegra.onclick = () => { quitarNegra = pantallaNegra(() => (grabador?.state === 'recording' ? '● ' + tiempo.textContent : '')); };
    try {
      flujo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: !foto });
    } catch (e) {
      aviso.textContent = e.name === 'NotAllowedError' ? 'Sin permiso para la cámara o el micrófono. Actívalo en los ajustes de Chrome.' : 'No se pudo usar la cámara: ' + e.message;
      cancelar.textContent = 'Cerrar';
      return;
    }
    video.srcObject = new MediaStream(flujo.getVideoTracks());
    await new Promise((ok) => { if (video.readyState >= 1) ok(); else video.onloadedmetadata = ok; });
    await video.play().catch(() => {});

    // --- Zoom: el que deja usar el móvil en la cámara actual (deslizador o pellizco con dos dedos)
    let pistaVideo = flujo.getVideoTracks()[0];
    const prepararZoom = () => {
      const caps = pistaVideo.getCapabilities?.() || {};
      if (!caps.zoom || !(caps.zoom.max > caps.zoom.min)) { filaZoom.hidden = true; return; }
      Object.assign(zoom, { min: caps.zoom.min, max: caps.zoom.max, step: caps.zoom.step || 0.1 });
      zoom.value = pistaVideo.getSettings?.().zoom ?? caps.zoom.min;
      zoomTxt.textContent = `${Number(zoom.value).toFixed(1)}×`;
      filaZoom.hidden = false;
    };
    let zoomPendiente = null, aplicando = false;
    const ponerZoom = async (v) => {
      v = Math.min(Number(zoom.max), Math.max(Number(zoom.min), v));
      zoom.value = v; zoomTxt.textContent = `${v.toFixed(1)}×`;
      zoomPendiente = v; if (aplicando) return;
      aplicando = true;
      while (zoomPendiente != null) { const z = zoomPendiente; zoomPendiente = null; await pistaVideo.applyConstraints({ advanced: [{ zoom: z }] }).catch(() => {}); }
      aplicando = false;
    };
    zoom.addEventListener('input', () => ponerZoom(Number(zoom.value)));
    let pellizco = null;
    const distancia = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    marco.addEventListener('touchstart', (e) => { if (e.touches.length === 2 && !filaZoom.hidden) pellizco = { d: distancia(e.touches), z: Number(zoom.value) }; }, { passive: true });
    marco.addEventListener('touchmove', (e) => { if (pellizco && e.touches.length === 2) { e.preventDefault(); ponerZoom(pellizco.z * distancia(e.touches) / pellizco.d); } }, { passive: false });
    marco.addEventListener('touchend', () => { pellizco = null; });
    prepararZoom();

    // --- Enfoque: automático continuo (como la cámara normal) y, si tocas la imagen, enfoca en ese punto
    const modosFoco = () => pistaVideo.getCapabilities?.().focusMode || [];
    const prepararEnfoque = async () => {
      if (modosFoco().includes('continuous')) await pistaVideo.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
    };
    await prepararEnfoque();
    marco.addEventListener('click', async (e) => {
      const modos = modosFoco();
      if (!modos.length) return;
      // Punto tocado, de 0 a 1, en la imagen tal como la ves (la vista previa ya está girada como la cámara)
      const caja = lienzo.getBoundingClientRect();
      const fw = video.videoWidth || caja.width, fh = video.videoHeight || caja.height;
      const esc2 = Math.min(caja.width / fw, caja.height / fh);
      const iw = fw * esc2, ih = fh * esc2, ix = caja.left + (caja.width - iw) / 2, iy = caja.top + (caja.height - ih) / 2;
      const punto = { x: Math.min(1, Math.max(0, (e.clientX - ix) / iw)), y: Math.min(1, Math.max(0, (e.clientY - iy) / ih)) };
      const marca = h('div', { class: 'foco-toque' });
      const m = marco.getBoundingClientRect();
      marca.style.left = `${e.clientX - m.left}px`; marca.style.top = `${e.clientY - m.top}px`;
      marco.append(marca); setTimeout(() => marca.remove(), 900);
      const modo = modos.includes('continuous') ? 'continuous' : modos.includes('single-shot') ? 'single-shot' : null;
      try { await pistaVideo.applyConstraints({ advanced: [{ pointsOfInterest: [punto], ...(modo ? { focusMode: modo } : {}) }] }); }
      catch {
        // Sin «punto de interés»: al menos se vuelve a enfocar
        if (modos.includes('single-shot')) await pistaVideo.applyConstraints({ advanced: [{ focusMode: 'single-shot' }] }).catch(() => {});
        if (modos.includes('continuous')) setTimeout(() => pistaVideo.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {}), 1500);
      }
    });

    // --- Cambiar entre las cámaras traseras que el móvil deja ver al navegador (gran angular, tele…)
    let camaras = [];
    try {
      camaras = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput' && !/front|frontal|delantera|user/i.test(d.label));
    } catch { /* nada */ }
    if (camaras.length > 1) {
      botonCamara.hidden = false;
      let i = Math.max(0, camaras.findIndex((c) => c.deviceId === pistaVideo.getSettings?.().deviceId));
      const rotulo = () => { botonCamara.textContent = `🔄 Cámara ${i + 1}/${camaras.length}`; };
      rotulo();
      // Espera como mucho «ms»: algunos móviles no contestan nunca y el botón se quedaba bloqueado
      const conLimite = (promesa, ms) => Promise.race([promesa, new Promise((_, mal) => setTimeout(() => mal(new Error('la cámara no responde')), ms))]);
      // Android no deja abrir dos cámaras a la vez: primero se cierra la actual y luego se abre la otra.
      const abrir = async (n) => {
        const nuevo = await conLimite(navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: camaras[n].deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } } }), 8000);
        const pista = nuevo.getVideoTracks()[0];
        flujo.addTrack(pista); pistaVideo = pista; i = n;
        video.srcObject = new MediaStream([pista]);
        video.play().catch(() => {}); // sin esperar: en algunos móviles esta promesa no termina nunca
        rotulo();
        prepararZoom();
        prepararEnfoque();
      };
      let ocupado = false;
      botonCamara.onclick = async () => {
        if (ocupado) return;
        ocupado = true; botonCamara.textContent = '⏳ Cambiando…';
        const anterior = i, sig = (i + 1) % camaras.length;
        try {
          flujo.removeTrack(pistaVideo); pistaVideo.stop();
          await new Promise((ok) => setTimeout(ok, 300));
          try { await abrir(sig); aviso.textContent = `Usando la cámara ${sig + 1} de ${camaras.length}.`; }
          catch {
            aviso.textContent = 'Esa cámara no se puede usar desde la app. Sigue con la anterior.';
            await new Promise((ok) => setTimeout(ok, 300));
            try { await abrir(anterior); } catch (e2) { aviso.textContent = 'No se pudo volver a abrir la cámara: ' + e2.message; }
          }
        } finally { ocupado = false; rotulo(); }
      };
    }
    // Orientación real del móvil (la app está fija en vertical): se mira la gravedad.
    // fisico = 0 vertical, 90 girado a la izquierda, 180 boca abajo, 270 girado a la derecha.
    // Antes de grabar sigue al móvil; al pulsar «Grabar» se queda fija para todo el vídeo, como en la cámara normal.
    let fisico = 0, fijada = null;
    const alMover = (e) => {
      const g = e.accelerationIncludingGravity; if (!g || g.x == null) return;
      const ax = Math.abs(g.x), ay = Math.abs(g.y);
      if (Math.max(ax, ay) < 5 || Math.abs(ax - ay) < 2.5) return; // plano o en diagonal: no se cambia
      fisico = L.orientacionPorGravedad(g.x, g.y);
    };
    window.addEventListener('devicemotion', alMover);
    quitarSensor = () => window.removeEventListener('devicemotion', alMover);
    const anguloPantalla = () => (screen.orientation?.angle ?? window.orientation ?? 0);
    const ajustarLienzo = () => {
      const fw = video.videoWidth || 1280, fh = video.videoHeight || 720;
      const r = L.giroNecesario(fijada ?? fisico, anguloPantalla());
      const [w, h2] = r % 180 ? [fh, fw] : [fw, fh];
      if (lienzo.width !== w || lienzo.height !== h2) { lienzo.width = w; lienzo.height = h2; }
    };
    ajustarLienzo();
    gpsWatch = navigator.geolocation?.watchPosition((p) => { gpsTxt = 'GPS ' + L.formatoGPS(p.coords.latitude, p.coords.longitude); }, () => {}, { enableHighAccuracy: true, maximumAge: 5000 });
    // Cada fotograma: la imagen de la cámara + una franja con la marca de tiempo
    const pintar = () => {
      if (fijada == null) ajustarLienzo(); // antes de grabar, el lienzo sigue al móvil
      const W = lienzo.width, H = lienzo.height, d = new Date();
      // La imagen de la cámara llega «de pie» respecto a la pantalla: se gira para que quede de pie en la realidad
      const r = L.giroNecesario(fijada ?? fisico, anguloPantalla());
      const fw = video.videoWidth || W, fh = video.videoHeight || H;
      const [vw, vh] = r % 180 ? [fh, fw] : [fw, fh];
      const esc = Math.max(W / vw, H / vh); // llenar el lienzo sin deformar
      ctx.save();
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
      ctx.translate(W / 2, H / 2); ctx.rotate(-r * Math.PI / 180);
      ctx.drawImage(video, -fw * esc / 2, -fh * esc / 2, fw * esc, fh * esc);
      ctx.restore();
      // En pantalla, la vista previa se gira al revés para que la veas de pie con el móvil en la mano
      // (el archivo sí queda girado y con la marca abajo, como debe verse al reproducirlo).
      const mw = marco.clientWidth, mh = marco.clientHeight;
      const estiloVista = r % 180 ? `width:${mh}px;height:${mw}px;transform:translate(-50%,-50%) rotate(${r}deg)` : `width:${mw}px;height:${mh}px;transform:translate(-50%,-50%) rotate(${r}deg)`;
      if (lienzo.dataset.vista !== estiloVista) { lienzo.dataset.vista = estiloVista; lienzo.style.cssText = estiloVista; }
      dibujarFranja(ctx, W, H, d, [exp, gpsTxt].filter(Boolean).join('  ·  '));
      anim = requestAnimationFrame(pintar);
    };
    pintar();
    document.addEventListener('visibilitychange', alOcultar);
    const tipos = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    const tipo = tipos.find((x) => window.MediaRecorder?.isTypeSupported?.(x)) || '';
    aviso.textContent = foto
      ? 'La marca de tiempo queda grabada en la foto. Toca la imagen para enfocar. Puedes hacer varias.'
      : 'La marca de tiempo queda grabada en la imagen. Pon el móvil en vertical u horizontal antes de pulsar «Grabar». Toca la imagen para enfocar. 🌑 = pantalla negra.';
    boton.disabled = false;
    if (foto) {
      // Foto: a la máxima resolución que dé la cámara (si el navegador lo permite) y, si no, el fotograma de la vista previa
      const conLimiteF = (promesa, ms) => Promise.race([promesa, new Promise((_, mal) => setTimeout(() => mal(new Error('tiempo')), ms))]);
      boton.onclick = async () => {
        if (boton.disabled) return;
        boton.disabled = true;
        const d = new Date();
        const r = L.giroNecesario(fisico, anguloPantalla());
        let fuente = video, fw = video.videoWidth, fh = video.videoHeight;
        try {
          if ('ImageCapture' in window) {
            const b = await conLimiteF(new ImageCapture(pistaVideo).takePhoto(), 6000);
            const bmp = await createImageBitmap(b, { imageOrientation: 'from-image' });
            // Solo se usa si viene orientada igual que la vista previa (si no, no se sabe hacia dónde girarla)
            if ((bmp.width > bmp.height) === (fw > fh)) { fuente = bmp; fw = bmp.width; fh = bmp.height; }
          }
        } catch { /* se usa el fotograma de la vista previa */ }
        const c = document.createElement('canvas');
        [c.width, c.height] = r % 180 ? [fh, fw] : [fw, fh];
        const cx = c.getContext('2d');
        cx.translate(c.width / 2, c.height / 2); cx.rotate(-r * Math.PI / 180);
        cx.drawImage(fuente, -fw / 2, -fh / 2, fw, fh);
        cx.setTransform(1, 0, 0, 1, 0, 0);
        dibujarFranja(cx, c.width, c.height, d, [exp, gpsTxt].filter(Boolean).join('  ·  '));
        const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
        if (blob) {
          fotosHechas.push({ blob, fecha: d });
          capa.classList.add('flash'); setTimeout(() => capa.classList.remove('flash'), 180);
          aviso.textContent = `${fotosHechas.length} ${fotosHechas.length === 1 ? 'foto hecha' : 'fotos hechas'} (${c.width}×${c.height}). Pulsa «Listo» para añadirlas a la entrada.`;
          cancelar.textContent = `Listo (${fotosHechas.length})`;
        } else aviso.textContent = 'No se pudo hacer la foto. Inténtalo otra vez.';
        boton.disabled = false;
      };
      return;
    }
    boton.onclick = async () => {
      if (grabador?.state === 'recording') return parar();
      fijada = fisico; ajustarLienzo(); // la orientación queda fija durante todo el vídeo
      const salida = lienzo.captureStream(30);
      flujo.getAudioTracks().forEach((a) => salida.addTrack(a));
      grabador = new MediaRecorder(salida, { ...(tipo ? { mimeType: tipo } : {}), videoBitsPerSecond: lienzo.width * lienzo.height >= 1920 * 1080 ? 6000000 : 3500000 });
      grabador.ondataavailable = (e) => { if (e.data?.size) partes.push(e.data); };
      grabador.onstop = () => {
        const mime = (grabador.mimeType || tipo || 'video/webm').split(';')[0];
        const blob = new Blob(partes, { type: mime });
        terminar(blob.size ? { blob, ext: /mp4/.test(mime) ? 'mp4' : 'webm', inicio } : null);
      };
      inicio = new Date();
      grabador.start(1000);
      try { wake = await navigator.wakeLock?.request('screen'); } catch { /* nada */ }
      capa.classList.add('grabando');
      boton.textContent = '■ Parar y guardar';
      aviso.textContent = 'Grabando con marca de tiempo…';
      reloj = setInterval(() => {
        const s = Math.floor((Date.now() - inicio) / 1000);
        tiempo.textContent = `${Math.floor(s / 60)}:${dos(s % 60)}`;
        if (s >= MAX_SEGUNDOS_VIDEO) parar();
      }, 250);
    };
  });
}

// ---------------------------------------------------------------- nota de voz
// Graba SOLO mientras esta pantalla está delante y el detective no pulsa «Parar».
// No transcribe nada: el audio va tal cual a OneDrive y lo transcribe el PC sin internet.
const MAX_SEGUNDOS_NOTA = 300;

vistas.notaVoz = async ({ carpeta }) => {
  let inicio = new Date(); // se vuelve a tomar justo al empezar a grabar (después del permiso del micrófono)
  const fotos = [];
  let gpsActual = null, grabador = null, flujo = null, wake = null, reloj = null, partes = [];
  let estadoNota = 'preparando'; // preparando → grabando → guardando → guardada
  let registro = null;           // la nota ya guardada en el móvil (se va completando)

  const main = pantalla('Nota de voz', { atras: true });
  const indicador = h('div', { class: 'grabando-indicador', 'aria-live': 'polite' }, h('span', { class: 'punto' }), h('span', { class: 'tiempo' }, '0:00'), h('span', { class: 'sub' }, ' / 5:00'));
  const aviso = h('p', { class: 'sub centro' }, 'Preparando el micrófono…');
  const parar = h('button', { class: 'boton peligro ancho grande', type: 'button', disabled: true }, '■ Parar y guardar');
  const lugar = h('input', { placeholder: 'Calle, número, localidad' });
  const notaGps = h('div', { class: 'sub' }, 'Buscando ubicación…');
  const zonaFin = h('div', { hidden: true });
  const cab = h('p', { class: 'sub' }, `${L.fechaES(inicio)} · ${L.horaES(inicio)} (hora de inicio)`);
  const botonNegra = h('button', { class: 'boton sec ancho', type: 'button', onclick: () => {
    const quitar = pantallaNegra(() => (estadoNota === 'grabando' ? '● ' + indicador.querySelector('.tiempo').textContent : ''));
    const vigilar = setInterval(() => { if (estadoNota !== 'grabando') { clearInterval(vigilar); quitar(); } }, 500);
  } }, '🌑 Pantalla negra (sigue grabando)');
  main.append(cab, indicador, aviso, parar, h('p'), botonNegra, h('p'), h('label', {}, 'Lugar'), lugar, notaGps, zonaFin);

  // Ubicación (misma lógica que las entradas normales), en paralelo a la grabación
  ubicacionActual().then((u) => {
    gpsActual = u.gps;
    if (u.texto && !lugar.value.trim()) lugar.value = u.texto;
    notaGps.replaceChildren(`GPS: ${u.gps} (precisión aprox. ${Math.round(u.accuracy)} m). `,
      h('button', { type: 'button', class: 'enlace', onclick: () => { gpsActual = null; notaGps.textContent = 'Sin coordenadas GPS en esta nota.'; guardarCambios(); } }, 'Quitar GPS'));
    guardarCambios();
  }).catch((e) => { notaGps.textContent = e?.code === 1 ? 'Sin permiso de ubicación. Escribe el lugar a mano.' : 'No se pudo obtener la ubicación. Escribe el lugar a mano.'; });
  lugar.addEventListener('change', () => guardarCambios());

  const segundos = () => (Date.now() - inicio.getTime()) / 1000;
  const liberar = () => {
    clearInterval(reloj);
    flujo?.getTracks().forEach((t) => t.stop()); // apaga el micrófono
    wake?.release?.().catch(() => {});
    document.removeEventListener('visibilitychange', alOcultar);
  };
  const alOcultar = () => { if (document.hidden && estadoNota === 'grabando') detener('La grabación se paró porque la app pasó a segundo plano. Lo grabado está guardado.'); };

  async function guardarCambios() {
    if (!registro) return;
    registro.entrada.LUGAR = lugar.value.trim();
    if (gpsActual) registro.entrada.GPS = gpsActual; else delete registro.entrada.GPS;
    for (const f of fotos) if (!f.sha256) f.sha256 = await L.huellaSha256(f.blob);
    registro.fotos = fotos.map((f) => ({ nombre: f.nombre, blob: f.blob, pie: (f.pie || '').trim(), sha256: f.sha256 }));
    await pendientes.guardar(registro);
  }

  function detener(motivo) {
    if (estadoNota !== 'grabando') return;
    estadoNota = 'guardando';
    parar.disabled = true;
    aviso.textContent = 'Guardando…';
    if (motivo) estado(main, motivo, 'aviso');
    grabador.stop();
  }

  async function alParar() {
    liberar();
    const duracion = Math.round(segundos() * 10) / 10;
    const mime = grabador.mimeType || formato.tipo || 'audio/webm';
    const blob = new Blob(partes, { type: mime.split(';')[0] });
    if (!blob.size) { estadoNota = 'guardada'; aviso.textContent = 'No se grabó nada.'; estado(main, 'El micrófono no envió sonido. No se ha guardado ninguna nota.', 'error'); return; }
    const cacheFicha = await cache.get('ficha:' + carpeta.id);
    registro = {
      id: crypto.randomUUID(), creado: Date.now(), fase: 'fotos', esperando: true,
      driveId: carpeta.driveId, carpetaId: carpeta.id, numero: carpeta.numero, investigado: carpeta.investigado,
      fichaId: cacheFicha?.fichaId || null,
      expNumero: String(cacheFicha?.obj?.valores?.EXP_NUMERO ?? '').trim() || null,
      entrada: { FECHA: L.fechaES(inicio), HORA: L.horaES(inicio), LUGAR: '', TEXTO: '' },
      audio: { nombre: L.nombreNotaVoz(inicio, L.extensionAudio(mime, formato.ext)), blob, duracion, sha256: await L.huellaSha256(blob) },
      fotos: [],
    };
    await guardarCambios(); // ya está a salvo en el móvil
    estadoNota = 'guardada';
    indicador.classList.add('parado');
    indicador.querySelector('.punto').textContent = '✓';
    aviso.textContent = `Nota guardada (${duracionTexto(duracion)}). Se subirá a OneDrive y el PC la transcribirá.`;
    parar.hidden = true; botonNegra.hidden = true;
    pintarFin(blob);
  }

  // Tras parar: escuchar, corregir el lugar y (si se quiere) añadir fotos a la misma entrada
  function pintarFin(blob) {
    const rejilla = h('div', { class: 'rejilla grande' });
    const camara = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
    const galeria = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
    const pintar = () => rejilla.replaceChildren(...fotos.map((f, i) => h('div', {},
      h('div', { class: 'mini' }, h('img', { src: f.url, alt: '' }),
        h('button', { class: 'quitar', type: 'button', 'aria-label': 'Quitar foto', onclick: () => { URL.revokeObjectURL(f.url); fotos.splice(i, 1); pintar(); guardarCambios(); } }, '✕')),
      h('input', { placeholder: 'Pie (opcional)', value: f.pie, oninput: (e) => { f.pie = e.target.value; }, onchange: () => guardarCambios() }))));
    const añadir = (lista) => {
      for (const file of lista) fotos.push({ nombre: L.nombreFotoMovil(new Date()).replace(/\.jpg$/, '.' + extension(file)), blob: file, pie: '', url: URL.createObjectURL(file) });
      pintar(); guardarCambios();
    };
    camara.addEventListener('change', () => { añadir(camara.files); camara.value = ''; });
    galeria.addEventListener('change', () => { añadir(galeria.files); galeria.value = ''; });
    zonaFin.hidden = false;
    zonaFin.replaceChildren(
      h('p'), h('label', {}, 'Escuchar'), h('audio', { controls: true, src: URL.createObjectURL(blob), class: 'audio' }),
      h('p'), h('label', {}, 'Fotos de esta nota (opcional)'),
      h('div', { class: 'botones' },
        h('button', { class: 'boton sec', type: 'button', onclick: () => camara.click() }, '📷 Cámara'),
        h('button', { class: 'boton sec', type: 'button', onclick: () => galeria.click() }, '🖼 Galería')),
      camara, galeria, rejilla, h('p'),
      h('button', { class: 'boton ancho', type: 'button', onclick: () => history.back() }, 'Listo'),
      h('p'),
      h('button', { class: 'boton sec ancho', type: 'button', onclick: descartar }, '🗑 Descartar y volver a grabar'),
      h('p', { class: 'sub' }, 'Solo mientras no pulses «Listo»: la nota aún está únicamente en el móvil.'));
  }

  // Descartar la nota recién grabada (solo existe en el móvil: en OneDrive no se toca nada) y grabar otra
  async function descartar() {
    if (!registro) return;
    const actual = await pendientes.get(registro.id);
    if (!actual || !actual.esperando || actual.audio?.ruta) {
      estado(main, 'Esta nota ya se está subiendo a OneDrive y no se puede descartar. Graba otra nota y descarta esta en el PC al revisar.', 'aviso');
      return;
    }
    if (!confirm('¿Descartar esta nota de voz? Se borrará del móvil y no se podrá recuperar.')) return;
    await pendientes.quitar(registro.id);
    registro = null;
    fotos.forEach((f) => URL.revokeObjectURL(f.url));
    antesDeSalir = null;
    ir('notaVoz', { carpeta }, { reemplazar: true }); // empieza a grabar de nuevo
  }

  // Al salir de la pantalla: si está grabando, para y guarda; si ya está guardada, se libera para subir
  antesDeSalir = () => {
    if (estadoNota === 'grabando') { detener(); return false; }
    if (estadoNota === 'guardando') return false;
    liberar();
    if (registro) {
      guardarCambios().then(() => pendientes.guardar({ ...registro, esperando: false })).then(() => setTimeout(sincronizar, 300));
    }
    return true;
  };

  // --- empezar a grabar (solo porque el detective ha pulsado «Nota de voz»)
  const formato = L.elegirFormatoAudio((t) => !!window.MediaRecorder?.isTypeSupported?.(t));
  try {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('Este móvil no permite grabar audio desde la app.');
    flujo = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    if (estadoNota !== 'preparando' || !document.body.contains(main)) { liberar(); return; } // el detective ya se fue
    grabador = new MediaRecorder(flujo, { ...(formato.tipo ? { mimeType: formato.tipo } : {}), audioBitsPerSecond: 48000 });
  } catch (e) {
    liberar();
    estadoNota = 'guardada';
    aviso.textContent = '';
    indicador.hidden = true;
    estado(main, e.name === 'NotAllowedError' ? 'Sin permiso para usar el micrófono. Actívalo en los ajustes del móvil (Chrome → Configuración de sitios → Micrófono).' : 'No se pudo usar el micrófono: ' + e.message, 'error');
    return;
  }
  grabador.ondataavailable = (ev) => { if (ev.data?.size) partes.push(ev.data); };
  grabador.onstop = () => { alParar().catch((e) => estado(main, 'Error al guardar la nota: ' + e.message, 'error')); };
  inicio = new Date(); // HORA de la entrada y nombre del audio salen de este mismo instante
  cab.textContent = `${L.fechaES(inicio)} · ${L.horaES(inicio)} (hora de inicio)`;
  grabador.start(1000); // trozos de 1 s: si algo falla, lo grabado hasta ahí no se pierde
  estadoNota = 'grabando';
  try { wake = await navigator.wakeLock?.request('screen'); } catch { /* sin bloqueo de pantalla */ }
  document.addEventListener('visibilitychange', alOcultar);
  aviso.textContent = 'Grabando. Pulsa «Parar» al terminar.';
  parar.disabled = false;
  parar.onclick = () => detener();
  const tiempo = indicador.querySelector('.tiempo');
  reloj = setInterval(() => {
    const s = segundos();
    tiempo.textContent = duracionTexto(Math.floor(s));
    if (s >= MAX_SEGUNDOS_NOTA) detener('Se ha llegado al límite de 5 minutos. Para seguir, graba otra nota.');
  }, 250);
};

// ---------------------------------------------------------------- ajustes
vistas.ajustes = async () => {
  const main = pantalla('Ajustes', { atras: true });
  const raiz = await kv.get('raiz');
  const usuario = (await kv.get('usuario')) || '—';
  const n = await pendientes.contar();
  const huellaPosible = await B.huellaDisponible();
  const conHuella = await B.tieneHuella();
  const dirAuto = (await kv.get('direccionAuto')) ?? true;

  const interruptor = (texto, valor, cambiar, ayuda) => {
    const c = h('input', { type: 'checkbox', checked: valor, onchange: async (e) => { try { await cambiar(e.target.checked); } catch { e.target.checked = !e.target.checked; } } });
    return h('div', {}, h('label', { class: 'interruptor' }, h('span', {}, texto), c), ayuda ? h('p', { class: 'sub' }, ayuda) : null);
  };

  main.append(
    h('section', { class: 'tarjeta' }, h('h3', {}, 'Cuenta'), h('p', {}, usuario)),
    tarjetaUsoPrivado(),
    h('section', { class: 'tarjeta' }, h('h3', {}, 'Carpeta de expedientes'),
      h('p', {}, raiz?.ruta || raiz?.name || '—'),
      h('button', { class: 'boton sec', onclick: () => ir('elegirRaiz') }, 'Cambiar carpeta')),
    h('section', { class: 'tarjeta' }, h('h3', {}, 'Entradas pendientes'),
      h('p', {}, n ? `${n} entrada(s) esperando a subir.` : 'Todo está subido.'),
      n ? h('button', { class: 'boton sec', onclick: () => { sincronizar(); history.back(); } }, 'Subir ahora') : null),
    h('section', { class: 'tarjeta' }, h('h3', {}, 'Seguridad'),
      h('div', { class: 'botones' }, h('button', { class: 'boton sec', onclick: () => ir('cambiarPin') }, 'Cambiar PIN')),
      huellaPosible ? interruptor('Abrir con huella', conHuella, (v) => (v ? B.activarHuella() : B.desactivarHuella())) : h('p', { class: 'sub' }, 'Este móvil no permite huella en apps web.')),
    h('section', { class: 'tarjeta' }, h('h3', {}, 'Vídeos'),
      interruptor('Subir vídeos solo con Wi-Fi', (await kv.get('videosSoloWifi')) ?? true, (v) => kv.set('videosSoloWifi', v),
        'Las entradas con vídeo esperan al Wi-Fi para no gastar datos. Desde el expediente puedes pedir «Subir ahora con datos».')),
    h('section', { class: 'tarjeta' }, h('h3', {}, 'Ubicación'),
      interruptor('Convertir GPS en dirección', dirAuto, (v) => kv.set('direccionAuto', v),
        'Usa OpenStreetMap: se envían solo las coordenadas, sin ningún dato del expediente. Las coordenadas se guardan siempre aparte (dato GPS); si lo desactivas, tú escribes el lugar.')),
    tarjetaFichasGuardadas(),
    h('section', { class: 'tarjeta' }, h('h3', {}, 'Cerrar sesión'),
      h('p', { class: 'sub' }, 'Borra del móvil todo lo guardado por la app (lista, fichas, PIN). No borra nada de OneDrive.'),
      h('button', { class: 'boton peligro ancho', onclick: cerrarSesion }, 'Cerrar sesión y borrar datos del móvil')),
    h('p', { class: 'sub centro' }, `Aletheia Campo ${VERSION_APP}`));
};
vistas.cambiarPin = () => pantallaPin({ cambiar: true });

// ---------------------------------------------------------------- entradas atascadas (desde 1.31)
// Lo que lleva más de HORAS_ATASCO sin subirse, con el motivo, para que no pase desapercibido.
const HORAS_ATASCO = 3;
async function atascadas(carpetaId = null) {
  const limite = Date.now() - HORAS_ATASCO * 3600000;
  const wifi = await hayWifi();
  return (await pendientes.todos()).filter((p) => (!carpetaId || p.carpetaId === carpetaId) && p.creado < limite).sort((a, b) => a.creado - b.creado).map((p) => {
    const que = p.tipo === 'vehiculo' ? `vehículo ${p.cambios?.MATRICULA || p.base?.MATRICULA || ''}`.trim()
      : `${p.entrada?.FECHA} ${p.entrada?.HORA}` + (p.entrada?.TEXTO ? ` («${L.limpiaTexto(p.entrada.TEXTO).slice(0, 40)}${L.limpiaTexto(p.entrada.TEXTO).length > 40 ? '…' : ''}»)` : '');
    const motivo = p.conflicto ? 'el vehículo cambió en el PC: decide en la pestaña Vehículos'
      : p.marca && p.esperando ? 'marca rápida sin completar'
      : p.audio && p.esperando ? 'nota de voz sin terminar («Listo»)'
      : tieneVideoSinSubir(p) && !p.conDatos && !wifi ? 'el vídeo espera al Wi-Fi'
      : p.error ? 'error al subir: ' + p.error
      : !enLinea() ? 'sin conexión' : 'aún no se ha podido subir';
    return { p, que, motivo, horas: Math.floor((Date.now() - p.creado) / 3600000) };
  });
}
function cajaAtascadas(lista, { conExpediente = false } = {}) {
  if (!lista.length) return null;
  const n = lista.length;
  return h('div', { class: 'aviso-atascadas', role: 'alert' },
    h('strong', {}, `⚠ ${n === 1 ? 'Una entrada lleva' : n + ' entradas llevan'} más de ${HORAS_ATASCO} h sin subirse`),
    h('ul', {}, lista.slice(0, 6).map((x) => h('li', {},
      conExpediente ? h('strong', {}, x.p.numero + ': ') : null, `${x.que} · hace ${x.horas >= 48 ? Math.floor(x.horas / 24) + ' días' : x.horas + ' h'} · `, h('em', {}, x.motivo)))),
    n > 6 ? h('div', { class: 'sub' }, `…y ${n - 6} más.`) : null,
    h('div', { class: 'sub' }, 'Siguen guardadas en el móvil: no se pierden. No cierres sesión hasta que suban.'));
}

// ---------------------------------------------------------------- expedientes ⭐ listos sin cobertura (desde 1.32)
// Con Wi-Fi (o si se pide), se guarda en el móvil la ficha de cada ⭐ y las miniaturas de sus fotos
// (investigado, vehículos, direcciones…; no las del historial). Se borra al quitar la ⭐ o al cerrar sesión.
let preparando = false;
const MAX_FOTOS_PREPARAR = 150;
async function prepararSinCobertura({ forzar = false } = {}) {
  if (preparando || !enLinea()) return;
  const fijados = (await kv.get('fijados')) || [];
  if (!fijados.length || (!forzar && !(await hayWifi()))) return;
  const info = (await kv.get('preparado')) || {};
  // Sin forzar, como mucho una vez cada 6 horas por expediente
  const toca = fijados.filter((id) => forzar || !info[id] || Date.now() - info[id].cuando > 6 * 3600000);
  if (!toca.length) return;
  preparando = true;
  try {
    const ops = await obtenerOps();
    const dir = (await cache.get('directorio'))?.lista || [];
    for (const id of toca) {
      const carpeta = dir.find((x) => x.id === id);
      if (!carpeta) continue;
      try {
        const antes = await cache.get('ficha:' + id);
        let fichaId = antes?.fichaId;
        if (!fichaId) { const f = await ops.buscarFicha(carpeta.driveId, carpeta.id, carpeta.numero); if (!f) continue; fichaId = f.id; }
        const leida = await ops.leerFicha(carpeta.driveId, fichaId);
        const valores = minimizar(leida.obj.valores);
        await cache.set('ficha:' + id, { obj: { ...leida.obj, valores }, fichaId, cuando: Date.now(), abierta: antes?.abierta || Date.now() });
        let n = 0;
        const fotos = L.recogerFotos(valores, CLAVES_FOTOS.filter((c) => c !== 'HISTORIAL'), NOMBRES_CAMPOS).slice(0, MAX_FOTOS_PREPARAR);
        for (const f of fotos) {
          if (L.esRutaWindows(f.ruta)) continue;
          const rel = L.rutaRelativaLimpia(f.ruta);
          const clave = 'mini:' + id + '|' + rel;
          if (await cache.get(clave)) { n++; continue; }
          try {
            const it = await graph.itemPorRuta(carpeta.driveId, carpeta.id, rel);
            const url = it && (await graph.miniatura(carpeta.driveId, it.id));
            if (!url) continue;
            const r = await fetch(url);
            if (!r.ok) continue;
            await cache.set(clave, { blob: await r.blob(), cuando: Date.now() });
            n++;
          } catch { /* una foto que falla no para las demás */ }
        }
        info[id] = { cuando: Date.now(), fotos: n };
        await kv.set('preparado', info);
      } catch (e) {
        if (e instanceof auth.SesionCaducada) throw e;
      }
    }
  } finally { preparando = false; }
}
async function quitarPreparado(id) {
  for (const k of await cache.claves()) if (typeof k === 'string' && k.startsWith('mini:' + id + '|')) await cache.del(k);
  const info = (await kv.get('preparado')) || {};
  delete info[id];
  await kv.set('preparado', info);
}

// ---------------------------------------------------------------- copiar el resumen de un día (desde 1.32)
async function copiarResumen(carpeta, entradas, fecha) {
  const guardadas = { ...L.opcionesCopiaPorDefecto(), ...((await kv.get('opcionesCopia')) || {}) };
  const opciones = { ...guardadas };
  const vista = h('textarea', { class: 'vista-copia', readonly: true, rows: 10 });
  const pintarV = () => { vista.value = L.textoResumenDia(entradas, fecha, opciones, carpeta) || '(nada que copiar con estas opciones)'; };
  const casillas = L.OPCIONES_COPIA.map(([k, texto]) => h('label', { class: 'opcion' },
    h('input', { type: 'checkbox', checked: !!opciones[k], onchange: (ev) => { opciones[k] = ev.target.checked; kv.set('opcionesCopia', opciones); pintarV(); } }), ' ', texto));
  const cerrar = () => capa.remove();
  const capa = h('div', { class: 'capa-dialogo', role: 'dialog' }, h('div', { class: 'dialogo tarjeta' },
    h('h3', {}, `📋 Copiar el resumen del ${fecha}`),
    h('div', { class: 'opciones-copia' }, casillas),
    vista,
    h('p', { class: 'sub' }, 'Lleva datos de la investigación: tú decides dónde lo pegas. La app recuerda qué casillas marcas.'),
    h('div', { class: 'botones' },
      h('button', { class: 'boton', type: 'button', onclick: async () => {
        try { await navigator.clipboard.writeText(vista.value); aviso('📋 Resumen copiado'); cerrar(); }
        catch { vista.removeAttribute('readonly'); vista.select(); aviso('Mantén pulsado el texto y elige «Copiar»'); }
      } }, 'Copiar'),
      navigator.share ? h('button', { class: 'boton sec', type: 'button', onclick: async () => {
        try { await navigator.share({ text: vista.value }); cerrar(); } catch { /* cancelado */ }
      } }, 'Enviar…') : null,
      h('button', { class: 'boton sec', type: 'button', onclick: cerrar }, 'Cerrar'))));
  pintarV();
  document.body.append(capa);
}

// ---------------------------------------------------------------- marca rápida (desde 1.30)
// Un toque: guarda la hora de ese instante y, en cuanto la tiene, la posición GPS. No se sube hasta que la completes
// (o pulses «Subir así»), para poder escribir luego con calma qué pasó.
async function marcaRapida(carpeta, alTerminar = () => {}) {
  const ahora = new Date();
  const cacheFicha = await cache.get('ficha:' + carpeta.id);
  const id = crypto.randomUUID();
  await pendientes.guardar({
    id, creado: Date.now(), fase: 'fotos', esperando: true, marca: true,
    driveId: carpeta.driveId, carpetaId: carpeta.id, numero: carpeta.numero, investigado: carpeta.investigado,
    fichaId: cacheFicha?.fichaId || null,
    expNumero: String(cacheFicha?.obj?.valores?.EXP_NUMERO ?? '').trim() || null,
    entrada: { FECHA: L.fechaES(ahora), HORA: L.horaES(ahora), LUGAR: '', TEXTO: '' },
    horaExacta: L.horaSegES(ahora),
    fotos: [], videos: [],
  });
  navigator.vibrate?.(60);
  aviso(`⏱ Marca guardada a las ${L.horaES(ahora)}. Complétala cuando puedas.`);
  alTerminar();
  try {
    const u = await ubicacionActual();
    const q = await pendientes.get(id);
    if (q && !q.entrada.GPS) {
      await pendientes.guardar({ ...q, entrada: { ...q.entrada, GPS: u.gps, LUGAR: q.entrada.LUGAR || u.texto || '' } });
      alTerminar();
    }
  } catch { /* sin GPS: el lugar se escribe al completarla */ }
}

/** Aviso breve abajo de la pantalla */
function aviso(texto) {
  const t = h('div', { class: 'toast', role: 'status' }, texto);
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}

// ---------------------------------------------------------------- anular una entrada (desde 1.30)
// No borra nada: añade una entrada que dice qué entrada anula y por qué. En el móvil se ve tachada y no cuenta.
function anularEntrada(carpeta, e, alTerminar = () => {}) {
  let motivo = 'Duplicada';
  const otro = h('input', { placeholder: 'Escribe el motivo', hidden: true });
  const opcion = (m) => h('label', { class: 'opcion' }, h('input', { type: 'radio', name: 'motivo-anular', checked: m === motivo, onchange: () => { motivo = m; otro.hidden = m !== 'Otro'; } }), ' ', m);
  const cerrar = () => capa.remove();
  const capa = h('div', { class: 'capa-dialogo', role: 'dialog' }, h('div', { class: 'dialogo tarjeta' },
    h('h3', {}, 'Anular entrada'),
    h('p', {}, `${e.FECHA} · ${e.HORA}`, h('br'), h('span', { class: 'sub' }, L.limpiaTexto(e.TEXTO).slice(0, 120) || (e.AUDIO ? 'Nota de voz' : '(sin texto)'))),
    h('div', { class: 'eleccion-matricula' }, opcion('Duplicada'), opcion('Puesta por error'), opcion('Otro'), otro),
    h('p', { class: 'sub' }, 'No se borra nada: se añade una nota que la anula. En el móvil se verá tachada y no contará (km, horas, resúmenes). Quitarla de la ficha se hace en el PC.'),
    h('div', { class: 'botones' },
      h('button', { class: 'boton peligro', type: 'button', onclick: async () => {
        const m = motivo === 'Otro' ? otro.value.trim() : motivo;
        const a = L.datosAnulacion(e, m);
        const ahora = new Date();
        const cacheFicha = await cache.get('ficha:' + carpeta.id);
        await pendientes.guardar({
          id: crypto.randomUUID(), creado: Date.now(), fase: 'fotos',
          driveId: carpeta.driveId, carpetaId: carpeta.id, numero: carpeta.numero, investigado: carpeta.investigado,
          fichaId: cacheFicha?.fichaId || null, expNumero: String(cacheFicha?.obj?.valores?.EXP_NUMERO ?? '').trim() || null,
          entrada: { FECHA: L.fechaES(ahora), HORA: L.horaES(ahora), LUGAR: '', TEXTO: L.textoAnulacion(a), ANULA: a },
          fotos: [], videos: [],
        });
        cerrar(); setTimeout(sincronizar, 300); alTerminar();
      } }, 'Anular'),
      h('button', { class: 'boton sec', type: 'button', onclick: cerrar }, 'Cancelar'))));
  document.body.append(capa);
}

// ---------------------------------------------------------------- corregir una entrada pendiente (desde 1.30)
// Mientras no se haya subido: fecha, hora, lugar, texto, km y fotos (quitar, cambiar el pie o añadir).
vistas.corregirPendiente = async ({ carpeta, id }) => {
  const p = await pendientes.get(id);
  const main = pantalla(p?.marca && p?.esperando ? '⏱ Completar marca' : '✏ Corregir entrada', { atras: true });
  if (!p || p.fase === 'registro') { estado(main, 'Esta entrada ya se ha subido a OneDrive: ya no se puede corregir desde el móvil (puedes anularla).', 'aviso'); return; }
  const e = p.entrada;
  const fecha = h('input', { value: e.FECHA, placeholder: 'dd/mm/aaaa', inputmode: 'numeric' });
  const hora = h('input', { value: e.HORA, placeholder: 'hh:mm', inputmode: 'numeric' });
  const lugar = h('input', { value: e.LUGAR || '', placeholder: 'Calle, número, población' });
  const texto = h('textarea', { placeholder: 'Qué ha pasado…' }, '');
  texto.value = e.TEXTO || '';
  const conKm = !!(e.KM || e.TRAYECTO);
  const km = h('input', { value: e.KM || '', inputmode: 'numeric', class: 'km' });
  const fotos = p.fotos.map((f) => ({ ...f, url: f.blob ? URL.createObjectURL(f.blob) : null }));
  const nuevas = [];
  const rejilla = h('div', { class: 'rejilla grande' });
  const pintarFotos = () => rejilla.replaceChildren(...[...fotos, ...nuevas].map((f) => h('div', {},
    h('div', { class: 'mini' }, f.url ? h('img', { src: f.url, alt: '' }) : h('div', { class: 'sub' }, '☁ ya subida'),
      h('button', { class: 'quitar', type: 'button', 'aria-label': 'Quitar foto', onclick: () => {
        const l = fotos.includes(f) ? fotos : nuevas; l.splice(l.indexOf(f), 1); pintarFotos();
      } }, '✕')),
    h('input', { placeholder: 'Pie (opcional)', value: f.pie || '', oninput: (ev) => { f.pie = ev.target.value; } }))));
  pintarFotos();
  const camara = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
  const galeria = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const añadir = (files) => { for (const file of files) nuevas.push({ nombre: L.nombreFotoMovil(new Date()).replace(/\.jpg$/, '.' + extension(file)), blob: file, pie: '', url: URL.createObjectURL(file) }); pintarFotos(); };
  camara.addEventListener('change', () => { añadir(camara.files); camara.value = ''; });
  galeria.addEventListener('change', () => { añadir(galeria.files); galeria.value = ''; });
  const guardar = h('button', { class: 'boton ancho', type: 'button' }, p.marca && p.esperando ? 'Guardar y subir' : 'Guardar cambios');
  guardar.onclick = async () => {
    const F = fecha.value.trim(), H = hora.value.trim();
    if (!L.esFechaES(F) || !/^\d{2}:\d{2}$/.test(H)) return estado(main, 'Revisa la fecha (dd/mm/aaaa) y la hora (hh:mm).', 'error');
    const k = conKm ? L.limpiarKM(km.value) : { km: '' };
    if (k.error) return estado(main, k.error, 'error');
    if (!texto.value.trim() && !fotos.length && !nuevas.length && !p.audio && !k.km) return estado(main, 'Escribe una descripción o deja alguna foto.', 'error');
    guardar.disabled = true;
    for (const f of nuevas) f.sha256 = await L.huellaSha256(f.blob);
    const q = await pendientes.get(id); // lo más reciente (la subida pudo avanzar con las fotos)
    if (!q || q.fase === 'registro' || enCursoId === id) { guardar.disabled = false; return estado(main, q ? 'Se está subiendo ahora mismo: espera un momento y vuelve a intentarlo.' : 'Esta entrada ya no está pendiente.', 'aviso'); }
    const porNombre = new Map(q.fotos.map((f) => [f.nombre, f]));
    await pendientes.guardar({ ...q, esperando: q.marca ? false : q.esperando, marca: false, error: '',
      entrada: { ...q.entrada, FECHA: F, HORA: H, LUGAR: lugar.value.trim(), TEXTO: texto.value.trim(), ...(conKm ? { KM: k.km } : {}) },
      // las que quedan (con lo que ya se hubiera subido de ellas) y las nuevas
      fotos: [...fotos.map((f) => ({ ...(porNombre.get(f.nombre) || f), pie: (f.pie || '').trim(), url: undefined })),
        ...nuevas.map((f) => ({ nombre: f.nombre, blob: f.blob, pie: (f.pie || '').trim(), sha256: f.sha256 }))] });
    antesDeSalir = null;
    history.back();
    setTimeout(sincronizar, 300);
  };
  const descartar = h('button', { class: 'enlace peligro-txt', type: 'button', onclick: async () => {
    if (!confirm('¿Descartar esta entrada pendiente? Se quita del móvil y no se subirá. Lo que ya se hubiera subido a OneDrive (alguna foto) se queda allí: no se borra nada.')) return;
    const q = await pendientes.get(id);
    if (q && (q.fase === 'registro' || enCursoId === id)) return estado(main, 'Se está subiendo ahora mismo: ya no se puede descartar (puedes anularla cuando suba).', 'aviso');
    await pendientes.quitar(id);
    antesDeSalir = null;
    history.back();
  } }, '🗑 Descartar esta entrada pendiente');
  antesDeSalir = () => confirm('¿Salir sin guardar los cambios?');
  main.append(...[
    p.marca && p.esperando ? h('p', { class: 'sub' }, `Marca hecha el ${e.FECHA} a las ${e.HORA}${e.GPS ? ' · GPS ' + e.GPS : ''}. Escribe qué pasó y pulsa «Guardar y subir».`) : null,
    h('div', { class: 'fila2' }, h('div', {}, h('label', {}, 'Fecha'), fecha), h('div', {}, h('label', {}, 'Hora'), hora)),
    h('label', {}, 'Lugar'), lugar,
    p.audio ? h('p', { class: 'sub' }, '🎙 Lleva una nota de voz (se transcribe en el PC).') : null,
    h('label', {}, p.audio ? 'Texto (opcional)' : 'Descripción'), texto,
    conKm ? [h('label', {}, 'Km del coche'), km] : null,
    h('label', {}, 'Fotos'),
    h('div', { class: 'botones' },
      h('button', { class: 'boton sec', type: 'button', onclick: () => camara.click() }, '📷 Cámara'),
      h('button', { class: 'boton sec', type: 'button', onclick: () => galeria.click() }, '🖼 Galería')),
    camara, galeria, rejilla, h('p'),
    (p.fotos || []).some((f) => f.ruta) ? h('p', { class: 'sub' }, 'Las fotos marcadas «☁ ya subida» ya están en OneDrive: si las quitas, no saldrán en la entrada, pero el archivo se queda allí.') : null,
    guardar, h('p'), descartar].flat().filter(Boolean));
  setTimeout(() => (p.marca && p.esperando ? texto : null)?.focus(), 50);
};

// ---------------------------------------------------------------- resumen del mes (desde 1.30)
vistas.resumenMes = async ({ carpeta, mes }) => {
  const main = pantalla(`📊 ${carpeta.numero} · resumen del mes`, { atras: true });
  const ficha = await cache.get('ficha:' + carpeta.id);
  const pend = (await pendientes.todos()).filter((p) => p.carpetaId === carpeta.id && p.tipo !== 'vehiculo').sort((a, b) => a.creado - b.creado);
  const entradas = [...(Array.isArray(ficha?.obj?.valores?.HISTORIAL) ? ficha.obj.valores.HISTORIAL : []), ...pend.map((p) => ({ ...p.entrada, FOTOS: p.fotos || [] }))];
  const meses = L.mesesConEntradas(entradas);
  if (!meses.length) { main.append(h('p', { class: 'vacio' }, 'No hay entradas en el historial.')); return; }
  const m = meses.includes(mes) ? mes : meses[0];
  const i = meses.indexOf(m);
  const nombreMes = (x) => { const [mm, aa] = x.split('/').map(Number); const t = new Date(aa, mm - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }); return t[0].toUpperCase() + t.slice(1); };
  main.append(h('div', { class: 'nav-dia' },
    h('button', { class: 'boton sec', type: 'button', 'aria-label': 'Mes anterior', disabled: i >= meses.length - 1, onclick: () => ir('resumenMes', { carpeta, mes: meses[i + 1] }, { reemplazar: true }) }, '◀'),
    h('select', { class: 'sel-dia', onchange: (ev) => ir('resumenMes', { carpeta, mes: ev.target.value }, { reemplazar: true }) }, meses.map((x) => h('option', { value: x, selected: x === m }, nombreMes(x)))),
    h('button', { class: 'boton sec', type: 'button', 'aria-label': 'Mes siguiente', disabled: i <= 0, onclick: () => ir('resumenMes', { carpeta, mes: meses[i - 1] }, { reemplazar: true }) }, '▶')));
  const r = L.resumenMes(entradas, m);
  main.append(h('section', { class: 'tarjeta total-dia' }, h('h3', {}, nombreMes(m)),
    h('p', {}, `📅 ${r.diasTrabajados} ${r.diasTrabajados === 1 ? 'día' : 'días'} con entradas`),
    h('p', {}, `⏱ ${L.duracionHM(r.minutos)} de servicio`),
    r.conKm ? h('p', {}, `🚗 ${L.formatoKM(r.km)}\u00a0km facturables`) : h('p', { class: 'sub' }, '🚗 Sin km anotados'),
    h('p', {}, `${r.entradas} ${r.entradas === 1 ? 'entrada' : 'entradas'} · ${r.fotos} ${r.fotos === 1 ? 'foto' : 'fotos'}`)));
  for (const { fecha, rd } of [...r.dias].reverse()) {
    const [d, mm, a] = fecha.split('/').map(Number);
    const partes = [];
    if (rd.tramos.length) partes.push('▶ ' + rd.tramos.map(([x, y]) => `${x}–${y}`).join(', ') + ` (${L.duracionHM(rd.minutos)})`);
    if (rd.viaje) partes.push(`🧳 viaje ${rd.viaje.desde}${rd.viaje.hasta ? '–' + rd.viaje.hasta : ' (en curso)'}`);
    if (rd.kmFacturables != null) partes.push(`🚗 ${L.formatoKM(rd.kmFacturables)}\u00a0km`);
    if (rd.kmPausas) partes.push(`⏸ −${L.formatoKM(rd.kmPausas)}\u00a0km`);
    partes.push(`${rd.entradas} ${rd.entradas === 1 ? 'entrada' : 'entradas'}`);
    main.append(h('button', { class: 'tarjeta fila-dia', type: 'button', onclick: () => ir('expediente', { carpeta, pestana: 'historial' }) },
      h('div', {}, h('strong', {}, new Date(a, mm - 1, d).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' })), ' · ', fecha),
      h('div', { class: 'sub' }, partes.join(' · '))));
  }
  main.append(h('p', { class: 'sub' }, 'Con lo guardado en el móvil y lo pendiente de subir. Las entradas anuladas no cuentan. Los km de un viaje de varios días se cuentan el día de la llegada.'));
};

// ---------------------------------------------------------------- vehículos de la ficha (desde 1.25)
// El móvil edita «Vehículos» de la ficha directamente (no el historial). Cada cambio se guarda en el móvil
// y se sube como los demás: solo se tocan los campos cambiados; si el PC cambió el mismo, manda el PC.
const CAMPOS_V = [['MATRICULA', 'Matrícula'], ['MARCA', 'Marca'], ['MODELO', 'Modelo'], ['COLOR', 'Color'], ['OBSERVACIONES', 'Observaciones']];

/** Cómo quedará el vehículo `pos` con los cambios del móvil que aún no se han subido (para seguir editando encima). */
function vehiculoConPendientes(veh, pend) {
  const v = { ...veh };
  for (const p of pend) for (const [c, x] of Object.entries(p.cambios || {})) v[c] = x;
  return v;
}

async function guardarCambioVehiculo(carpeta, datos) {
  const cacheFicha = await cache.get('ficha:' + carpeta.id);
  await pendientes.guardar({
    id: crypto.randomUUID(), creado: Date.now(), tipo: 'vehiculo', fase: 'fotos',
    driveId: carpeta.driveId, carpetaId: carpeta.id, numero: carpeta.numero, investigado: carpeta.investigado,
    fichaId: cacheFicha?.fichaId || null,
    expNumero: String(cacheFicha?.obj?.valores?.EXP_NUMERO ?? '').trim() || null,
    plantilla: PLANTILLA_VEHICULO, fotos: [], ...datos,
  });
  setTimeout(sincronizar, 300);
}

/** Pasa a «Vehículos» lo que versiones anteriores anotaron en el historial (las fotos ya están en OneDrive). */
async function pasarDeHistorial(carpeta, valores, g) {
  const lista = Array.isArray(valores?.DETALLE_VEHICULOS) ? valores.DETALLE_VEHICULOS : [];
  const fotos = g.entradas.flatMap((x) => (Array.isArray(x.entrada.FOTOS) ? x.entrada.FOTOS : []).filter((f) => f?.ruta).map((f) => ({ ruta: f.ruta, pie: f.pie || '', sha256: f.sha256 })));
  const datos = { MATRICULA: g.matricula || '', MARCA: g.marca || '', MODELO: g.modelo || '', COLOR: g.color || '' };
  const etiqueta = g.pos ? 'pos:' + g.pos : 'mat:' + (g.matricula || g.marca + g.modelo);
  if (g.pos && lista[g.pos - 1]) {
    const veh = lista[g.pos - 1];
    const base = Object.fromEntries(CAMPOS_V.map(([c]) => [c, String(veh[c] ?? '').trim()]));
    // Solo se rellenan los campos vacíos de la ficha, salvo la matrícula si en campo se descubrió o corrigió
    const cambios = {};
    for (const [c, x] of Object.entries(datos)) if (x && (!base[c] || (c === 'MATRICULA' && L.claveMatricula(x) !== L.claveMatricula(base[c])))) cambios[c] = x;
    await guardarCambioVehiculo(carpeta, { accion: 'editar', pos: g.pos, base, cambios, fotos, deHistorial: etiqueta });
  } else {
    await guardarCambioVehiculo(carpeta, { accion: 'nuevo', base: {}, cambios: Object.fromEntries(Object.entries(datos).filter(([, x]) => x)), fotos, deHistorial: etiqueta });
  }
}

// Pantalla para añadir un vehículo nuevo o editar uno de la ficha (matrícula, marca, modelo, color, observaciones y fotos)
vistas.vehiculo = async ({ carpeta, pos = null }) => {
  const cacheFicha = await cache.get('ficha:' + carpeta.id);
  const valores = cacheFicha?.obj?.valores || {};
  const lista = Array.isArray(valores.DETALLE_VEHICULOS) ? valores.DETALLE_VEHICULOS : [];
  const vehFicha = pos ? lista[pos - 1] : null;
  const main = pantalla(vehFicha ? 'Editar vehículo' : 'Añadir vehículo', { atras: true });
  if (pos && !vehFicha) { estado(main, 'Ese vehículo ya no está en la ficha guardada en el móvil. Vuelve atrás y pulsa ↻.', 'error'); return; }
  const pendV = (await pendientes.todos()).filter((p) => p.tipo === 'vehiculo' && p.carpetaId === carpeta.id && p.accion === 'editar' && p.pos === pos && !p.conflicto).sort((a, b) => a.creado - b.creado);
  const actual = vehFicha ? vehiculoConPendientes(vehFicha, pendV) : {};
  const base = Object.fromEntries(CAMPOS_V.map(([c]) => [c, String(actual[c] ?? '').trim()]));
  const inputs = Object.fromEntries(CAMPOS_V.map(([c]) => [c, c === 'OBSERVACIONES'
    ? h('textarea', { value: base[c], placeholder: 'Dónde suele estar, quién lo conduce, etc.' })
    : h('input', { value: base[c], autocomplete: 'off', ...(c === 'MATRICULA' ? { class: 'campo-matricula', autocapitalize: 'characters', placeholder: 'Ej. 1234 BCD' } : {}) })]));
  const avisoMat = h('div', { class: 'sub' });
  inputs.MATRICULA.addEventListener('blur', () => { if (L.claveMatricula(inputs.MATRICULA.value) !== L.claveMatricula(base.MATRICULA)) inputs.MATRICULA.value = L.normalizarMatricula(inputs.MATRICULA.value); });
  inputs.MATRICULA.addEventListener('input', () => {
    const k = L.claveMatricula(inputs.MATRICULA.value);
    const i = k ? lista.findIndex((v, n) => n !== (pos || 0) - 1 && L.claveMatricula(String(v?.MATRICULA ?? '')) === k) : -1;
    avisoMat.replaceChildren(...(i >= 0 ? ['Esa matrícula ya está en otro vehículo de la ficha. ',
      h('button', { type: 'button', class: 'enlace', onclick: () => ir('vehiculo', { carpeta, pos: i + 1 }, { reemplazar: true }) }, 'Editar ese vehículo')] : []));
  });

  // Fotos: las que ya tiene (solo se ven) y las nuevas (cámara, galería, foto con marca)
  const fotos = [];
  const rejilla = h('div', { class: 'rejilla grande' });
  const camara = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
  const galeria = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const pintarFotos = () => rejilla.replaceChildren(...fotos.map((f, i) => h('div', {},
    h('div', { class: 'mini' }, h('img', { src: f.url, alt: '' }),
      h('button', { class: 'quitar', type: 'button', 'aria-label': 'Quitar foto', onclick: () => { URL.revokeObjectURL(f.url); fotos.splice(i, 1); pintarFotos(); } }, '✕')),
    h('input', { placeholder: 'Pie (opcional)', value: f.pie, oninput: (e) => { f.pie = e.target.value; } }))));
  const añadir = (files) => { for (const file of files) fotos.push({ nombre: L.nombreFotoMovil(new Date()).replace(/\.jpg$/, '.' + extension(file)), blob: file, pie: '', url: URL.createObjectURL(file) }); pintarFotos(); };
  camara.addEventListener('change', () => { añadir(camara.files); camara.value = ''; });
  galeria.addEventListener('change', () => { añadir(galeria.files); galeria.value = ''; });
  const yaTiene = vehFicha && Array.isArray(vehFicha.FOTOS) && vehFicha.FOTOS.length ? rejillaFotos(carpeta, vehFicha.FOTOS.map((f) => (typeof f === 'string' ? { ruta: f, pie: '' } : f))) : null;

  const guardar = h('button', { class: 'boton ancho', type: 'button' }, 'Guardar');
  guardar.onclick = async () => {
    // La matrícula se escribe «1234 BCD», salvo que sea la misma que ya tenía (entonces se deja como está en la ficha)
    const matIgual = L.claveMatricula(inputs.MATRICULA.value) === L.claveMatricula(base.MATRICULA);
    const valoresNuevos = Object.fromEntries(CAMPOS_V.map(([c]) => [c, (c === 'MATRICULA' ? (matIgual ? base.MATRICULA : L.normalizarMatricula(inputs[c].value)) : inputs[c].value).trim()]));
    const cambios = Object.fromEntries(Object.entries(valoresNuevos).filter(([c, x]) => x !== base[c]));
    if (!Object.keys(cambios).length && !fotos.length) return estado(main, vehFicha ? 'No has cambiado nada.' : 'Pon al menos la matrícula, la marca o el modelo, o añade una foto.', 'error');
    guardar.disabled = true;
    for (const f of fotos) f.sha256 = await L.huellaSha256(f.blob);
    await guardarCambioVehiculo(carpeta, {
      accion: vehFicha ? 'editar' : 'nuevo', pos, base: vehFicha ? base : {}, cambios,
      fotos: fotos.map((f) => ({ nombre: f.nombre, blob: f.blob, pie: (f.pie || '').trim(), sha256: f.sha256 })),
    });
    antesDeSalir = null;
    history.back();
  };
  antesDeSalir = () => (!fotos.length && CAMPOS_V.every(([c]) => inputs[c].value.trim() === base[c])) || confirm('¿Salir sin guardar los cambios del vehículo?');

  main.append(...[
    pendV.length ? h('p', { class: 'sub' }, '⏳ Este vehículo tiene cambios del móvil aún sin subir: ya se muestran aquí.') : null,
    h('label', {}, 'Matrícula'), inputs.MATRICULA, avisoMat,
    h('div', { class: 'fila2' }, h('div', {}, h('label', {}, 'Marca'), inputs.MARCA), h('div', {}, h('label', {}, 'Modelo'), inputs.MODELO)),
    h('label', {}, 'Color'), inputs.COLOR,
    h('label', {}, 'Observaciones'), inputs.OBSERVACIONES,
    yaTiene ? [h('label', {}, 'Fotos que ya tiene'), yaTiene] : null,
    h('label', {}, vehFicha ? 'Añadir fotos' : 'Fotos'),
    h('div', { class: 'botones' },
      h('button', { class: 'boton sec', type: 'button', onclick: () => camara.click() }, '📷 Cámara'),
      h('button', { class: 'boton sec', type: 'button', onclick: () => galeria.click() }, '🖼 Galería'),
      h('button', { class: 'boton sec', type: 'button', onclick: async () => {
        const r = await hacerFotosConMarca(carpeta);
        for (const x of r?.fotos || []) fotos.push({ nombre: L.nombreFotoMovil(x.fecha).replace(/\.jpg$/, '_marca.jpg'), blob: x.blob, pie: '', url: URL.createObjectURL(x.blob) });
        if (r?.fotos?.length) pintarFotos();
      } }, '📸 Foto con marca')),
    camara, galeria, rejilla, h('p'),
    guardar,
    h('p', { class: 'sub' }, 'Se guarda directamente en «Vehículos» de la ficha (no en el historial). Solo se cambia lo que toques; si el PC cambió lo mismo mientras tanto, se queda lo del PC. Las fotos solo se añaden: quitarlas se hace en el PC.')].flat().filter(Boolean));
};

// ---------------------------------------------------------------- historiales guardados en el móvil
// Para «Mi día» y los avisos: el historial de cada ficha guardada en el móvil más sus entradas pendientes.
async function historialesGuardados() {
  const dir = (await cache.get('directorio'))?.lista || [];
  const ultimo = await kv.get('ultimoExpediente');
  const pend = await pendientes.todos();
  const out = new Map();
  for (const k of await cache.claves()) {
    if (typeof k !== 'string' || !k.startsWith('ficha:')) continue;
    const id = k.slice(6);
    const f = await cache.get(k);
    const carpeta = dir.find((x) => x.id === id) || (ultimo?.id === id ? ultimo : null);
    if (!carpeta) continue;
    out.set(id, { carpeta, entradas: Array.isArray(f?.obj?.valores?.HISTORIAL) ? [...f.obj.valores.HISTORIAL] : [] });
  }
  for (const p of pend.filter((x) => x.tipo !== 'vehiculo').sort((a, b) => a.creado - b.creado)) {
    if (!out.has(p.carpetaId)) {
      const carpeta = dir.find((x) => x.id === p.carpetaId) || { id: p.carpetaId, driveId: p.driveId, numero: p.numero, investigado: p.investigado, name: p.numero };
      out.set(p.carpetaId, { carpeta, entradas: [] });
    }
    out.get(p.carpetaId).entradas.push({ ...p.entrada, FOTOS: p.fotos || [] });
  }
  return [...out.values()].map((x) => ({ ...x, entradas: L.sinAnuladas(x.entradas) })); // lo anulado no cuenta
}

// ---------------------------------------------------------------- Mi día
// Resumen de una fecha con todos los expedientes guardados en el móvil: servicios, horas, km y entradas.
vistas.miDia = async ({ fecha } = {}) => {
  const dia = fecha && L.esFechaES(fecha) ? fecha : L.fechaES();
  const [d, m, a] = dia.split('/').map(Number);
  const main = pantalla('Mi día', { atras: true });
  const mover = (dias) => ir('miDia', { fecha: L.fechaES(new Date(a, m - 1, d + dias)) }, { reemplazar: true });
  const selector = h('input', { type: 'date', value: `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, class: 'fecha-dia',
    onchange: (e) => { const [y, mo, da] = e.target.value.split('-').map(Number); if (y) ir('miDia', { fecha: L.fechaES(new Date(y, mo - 1, da)) }, { reemplazar: true }); } });
  const hoy = dia === L.fechaES();
  main.append(h('div', { class: 'nav-dia' },
    h('button', { class: 'boton sec', type: 'button', 'aria-label': 'Día anterior', onclick: () => mover(-1) }, '◀'),
    selector,
    h('button', { class: 'boton sec', type: 'button', 'aria-label': 'Día siguiente', disabled: hoy, onclick: () => mover(1) }, '▶')),
    h('p', { class: 'sub centro' }, hoy ? 'Hoy' : new Date(a, m - 1, d).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })));
  const filas = (await historialesGuardados()).map((x) => ({ ...x, rd: L.resumenDia(x.entradas, dia) })).filter((x) => x.rd)
    .sort((x, y) => String(x.carpeta.numero).localeCompare(String(y.carpeta.numero)));
  if (!filas.length) {
    main.append(h('p', { class: 'vacio' }, 'No hay entradas de este día en los expedientes guardados en el móvil.'));
  } else {
    let minutos = 0, km = 0, conKm = false, entradas = 0, fotosT = 0;
    for (const { carpeta, rd } of filas) {
      minutos += rd.minutos; entradas += rd.entradas; fotosT += rd.fotos;
      if (rd.kmFacturables != null) { km += rd.kmFacturables; conKm = true; }
      const partes = [];
      if (rd.tramos.length) partes.push('▶ ' + rd.tramos.map(([x, y]) => `${x}–${y}`).join(', ') + ` (${L.duracionHM(rd.minutos)})`);
      if (rd.abiertoDesde) partes.push(`en curso desde las ${rd.abiertoDesde}`);
      if (rd.viaje) partes.push(`🧳 viaje desde el ${rd.viaje.desde}${rd.viaje.enCurso ? ' (en curso)' : ' hasta el ' + rd.viaje.hasta}` + (rd.kmFacturables != null ? `: 🚗 ${L.formatoKM(rd.kmFacturables)}\u00a0km facturables del viaje` : ''));
      else if (rd.kmFacturables != null) partes.push(`🚗 ${rd.conTrayecto ? 'facturables ' : ''}${L.formatoKM(rd.kmFacturables)}\u00a0km`);
      partes.push(`${rd.entradas} ${rd.entradas === 1 ? 'entrada' : 'entradas'}`, `${rd.fotos} ${rd.fotos === 1 ? 'foto' : 'fotos'}`);
      main.append(h('button', { class: 'tarjeta fila-dia', type: 'button', onclick: () => ir('expediente', { carpeta, pestana: 'historial' }) },
        h('div', {}, h('strong', {}, carpeta.numero), ' · ', carpeta.investigado || carpeta.edp || carpeta.name || ''),
        h('div', { class: 'sub' }, partes.join(' · '))));
    }
    main.append(h('section', { class: 'tarjeta total-dia' }, h('h3', {}, 'Total del día'),
      h('p', {}, `⏱ ${L.duracionHM(minutos)} de servicio`),
      conKm ? h('p', {}, `🚗 ${L.formatoKM(km)}\u00a0km facturables`) : null,
      h('p', {}, `${entradas} ${entradas === 1 ? 'entrada' : 'entradas'} · ${fotosT} ${fotosT === 1 ? 'foto' : 'fotos'}`)));
  }
  main.append(h('p', { class: 'sub' }, 'Incluye los expedientes que has abierto en este móvil (últimos 30 días) y lo pendiente de subir. Lo hecho solo desde el PC no aparece hasta que abras ese expediente aquí.'));
};

// ---------------------------------------------------------------- fichas guardadas en el móvil (RGPD)
// Solo se guarda en el móvil lo necesario: las fichas que llevan más de 30 días sin abrirse se borran solas
// (del móvil; en OneDrive no se toca nada). Se conservan la del último expediente y las que tienen algo pendiente.
const DIAS_FICHAS = 30;
async function fichasGuardadas() {
  const out = [];
  for (const k of await cache.claves()) {
    if (typeof k !== 'string' || !k.startsWith('ficha:')) continue;
    const f = await cache.get(k);
    out.push({ carpetaId: k.slice(6), cuando: f?.cuando, abierta: f?.abierta });
  }
  return out;
}
async function idsAConservar() {
  const ultimo = await kv.get('ultimoExpediente');
  return [ultimo?.id, ...((await kv.get('fijados')) || []), ...(await pendientes.todos()).map((p) => p.carpetaId)].filter(Boolean);
}
async function limpiarFichasViejas() {
  const viejas = L.fichasCaducadas(await fichasGuardadas(), { dias: DIAS_FICHAS, conservar: await idsAConservar() });
  for (const id of viejas) await cache.del('ficha:' + id);
  return viejas.length;
}
function tarjetaFichasGuardadas() {
  const texto = h('p', {}, '…');
  const pintar = async () => {
    const n = (await fichasGuardadas()).length;
    texto.textContent = n ? `${n} ficha(s) guardada(s) en el móvil para consultarlas sin cobertura.` : 'No hay fichas guardadas en el móvil.';
  };
  pintar();
  return h('section', { class: 'tarjeta' }, h('h3', {}, 'Fichas guardadas en el móvil'), texto,
    h('p', { class: 'sub' }, `Las que llevan más de ${DIAS_FICHAS} días sin abrirse se borran solas del móvil. En OneDrive no se borra nada.`),
    h('button', { class: 'boton sec', type: 'button', onclick: async () => {
      if (!confirm('¿Borrar del móvil las fichas guardadas? Se conservan la del último expediente y las que tienen entradas pendientes. En OneDrive no se borra nada.')) return;
      const conservar = new Set(await idsAConservar());
      for (const f of await fichasGuardadas()) if (!conservar.has(f.carpetaId)) await cache.del('ficha:' + f.carpetaId);
      pintar();
    } }, 'Borrar fichas guardadas ahora'));
}

function tarjetaUsoPrivado() {
  const caja = h('section', { class: 'tarjeta' }, h('h3', {}, 'Uso privado'));
  if (CONFIG.CUENTA_ID) { caja.append(h('p', {}, '🔒 Activado: la app solo funciona con tu cuenta de Microsoft.')); return caja; }
  const p = h('p', { class: 'sub' }, enLinea() ? 'Leyendo el código de tu cuenta…' : 'Hace falta conexión para ver el código de tu cuenta.');
  caja.append(h('p', {}, 'Para que la app rechace cualquier otra cuenta, copia este código y pégalo en GitHub, en js/config.js, en la línea CUENTA_ID (entre las comillas).'), p);
  if (enLinea()) graph.yo().then((yo) => {
    p.replaceChildren(h('code', { class: 'codigo-cuenta' }, yo.id), ' ',
      h('button', { class: 'boton sec', type: 'button', onclick: async (ev) => {
        try { await navigator.clipboard.writeText(yo.id); ev.target.textContent = '✓ Copiado'; } catch { ev.target.textContent = 'Cópialo a mano'; }
      } }, 'Copiar'));
  }).catch(() => { p.textContent = 'No se pudo leer el código ahora.'; });
  return caja;
}

async function cerrarSesion() {
  const n = await pendientes.contar();
  if (n && !confirm(`ATENCIÓN: hay ${n} entrada(s) que todavía NO se han subido a OneDrive y se perderán.\n\n¿Cerrar sesión de todas formas?`)) return;
  if (!n && !confirm('¿Cerrar sesión y borrar los datos guardados en este móvil?')) return;
  await borrarTodo();
  location.replace(`https://login.microsoftonline.com/${CONFIG.TENANT}/oauth2/v2.0/logout?post_logout_redirect_uri=${encodeURIComponent(auth.urlRetorno())}`);
}

iniciar();
