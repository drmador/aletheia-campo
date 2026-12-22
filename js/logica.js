// ============================================================
//  LÓGICA PURA (sin red ni pantalla). Es la parte que protege
//  los datos del PC, por eso tiene pruebas propias en /pruebas.
// ============================================================

export const PROGRAMA = 'Generador de Fichas';
// «0446 - EDP0163 - Nombre», pero también con guion largo, «_», «EDP 0163», «EDP-0163» o sin EDP.
export const RE_EXPEDIENTE = /^(\d{3,})(?:\s*[-–—_.]?\s*(EDP)\s*[-_]?\s*(\d+))?/i;
export const CARPETA_FOTOS_MOVIL = 'Imagenes/Aportaciones';

const nfc = (s) => (s ?? '').toString().normalize('NFC');
const dos = (n) => String(n).padStart(2, '0');

// "0440 - EDP0150 - Ana Ejemplo" -> {numero:'0440', edp:'EDP0150', investigado:'Ana Ejemplo'}
export function leerNombreCarpeta(nombre) {
  // Quita espacios, espacios duros y caracteres invisibles del principio (pasa al copiar y pegar nombres)
  const n = nfc(nombre).replace(/^[\s\u00a0\u200b-\u200f\u2060\ufeff]+/, '');
  const m = n.match(RE_EXPEDIENTE);
  if (!m) return null;
  const resto = n.slice(m[0].length).replace(/^[\s\-–—_.]+/, '').trim();
  return { numero: m[1], edp: m[2] ? 'EDP' + m[3] : '', investigado: resto };
}

export const numero4 = (num) => String(num).replace(/\D/g, '').padStart(4, '0');
export const nombreFicha = (num) => `Información ${numero4(num)}.json`;
// Igual que el PC: «Registro de actividad {EXP_NUMERO}.txt», con el número tal cual (0440, 99999…)
export const nombreRegistro = (num) => {
  const s = String(num ?? '').trim();
  return `Registro de actividad ${/^\d{4,}$/.test(s) ? s : numero4(s)}.txt`;
};

// ¿Este nombre de archivo es la ficha? (acepta "ó" escrita de cualquier forma)
export function esNombreFicha(nombre, num) {
  const n = nfc(nombre).toLowerCase();
  const re = /^informaci[oó]n\s+(\d+)\.json$/;
  const m = n.match(re);
  if (!m) return false;
  return num == null || numero4(m[1]) === numero4(num);
}

// ---------- Ficha ----------
export function comprobarFicha(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('La ficha no es un JSON válido.');
  if (obj.programa !== PROGRAMA)
    throw new Error(`Este JSON no es una ficha del «${PROGRAMA}». No se toca.`);
  if (!obj.valores || typeof obj.valores !== 'object')
    throw new Error('La ficha no tiene el apartado «valores». No se toca.');
  return obj;
}

export const limpiaTexto = (t) => nfc(t).replace(/\r\n?/g, '\n').trim();

// Dos entradas son «la misma» si coinciden fecha, hora y texto.
// Las notas de voz se distinguen por su audio (aunque se graben dos en el mismo minuto,
// y aunque el PC ya la haya transcrito o dividido en varias entradas con el mismo AUDIO).
// Las entradas sin texto (solo fotos) se distinguen además por sus fotos, para que dos
// de solo foto en el mismo minuto no se confundan.
export function claveEntrada(e) {
  const audio = rutaRelativaLimpia(limpiaTexto(e?.AUDIO)).toLowerCase();
  if (audio) return 'AUDIO\u0001' + audio;
  const texto = limpiaTexto(e?.TEXTO);
  const k = [limpiaTexto(e?.FECHA), limpiaTexto(e?.HORA), texto];
  if (!texto) k.push([...(e?.FOTOS || []), ...(e?.VIDEOS || [])].map((f) => rutaRelativaLimpia(limpiaTexto(f?.ruta)).toLowerCase()).filter(Boolean).sort().join('|'));
  const km = limpiarKM(e?.KM).km;
  if (km) k.push('KM' + km); // dos «Se inicia servicio.» en el mismo minuto con distintos km son distintas
  return k.join('\u0001');
}

// ---------- Kilómetros del coche (KM): texto, solo cifras ----------
// Acepta «84120», «84.120», «84 120 km», «84120,5» (se queda la parte entera).
// Devuelve { km: '84120' }, { km: '' } si está vacío, o { error } si no es un número válido.
export function limpiarKM(valor) {
  let s = limpiaTexto(valor).toLowerCase().replace(/km\.?/g, '').trim();
  if (!s) return { km: '' };
  s = s.split(',')[0];               // decimales con coma: fuera
  s = s.replace(/[.\s\u00a0']/g, '');   // separadores de miles: fuera
  if (!/^\d{1,7}$/.test(s)) return { error: 'Los km deben ser solo cifras (por ejemplo 84120).' };
  return { km: String(Number(s)) };
}
/** «84120» → «84.120» (para enseñarlo) */
export const formatoKM = (km) => String(km ?? '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');

// ---------- Coordenadas GPS: "42.240612, -8.720700" (6 decimales, punto decimal) ----------
export const formatoGPS = (lat, lon) => `${Number(lat).toFixed(6)}, ${Number(lon).toFixed(6)}`;
export const esGPS = (s) => /^-?\d{1,2}\.\d{6}, -?\d{1,3}\.\d{6}$/.test(s || '');

// Devuelve una entrada con el formato exacto del programa de Windows.
// GPS solo se escribe si hay coordenadas válidas (las entradas sin GPS quedan como siempre).
export function normalizarEntrada(e) {
  const out = {
    FECHA: limpiaTexto(e.FECHA),
    HORA: limpiaTexto(e.HORA),
    LUGAR: limpiaTexto(e.LUGAR),
  };
  if (esGPS(limpiaTexto(e.GPS))) out.GPS = limpiaTexto(e.GPS);
  out.TEXTO = limpiaTexto(e.TEXTO);
  out.FOTOS = (e.FOTOS || []).map((f) => ({ ruta: f.ruta, pie: f.pie || '', ...(esSha256(f.sha256) ? { sha256: f.sha256 } : {}), ...(f.marca === true ? { marca: true } : {}) }));
  if (Array.isArray(e.VIDEOS) && e.VIDEOS.length)
    out.VIDEOS = e.VIDEOS.map((f) => ({ ruta: f.ruta, pie: f.pie || '', ...(esSha256(f.sha256) ? { sha256: f.sha256 } : {}), ...(f.marca === true ? { marca: true } : {}) }));
  // Nota de voz: AUDIO, AUDIO_ESTADO ("pendiente"), AUDIO_DURACION (segundos, opcional), ordenador
  if (limpiaTexto(e.AUDIO)) {
    out.AUDIO = rutaRelativaLimpia(limpiaTexto(e.AUDIO));
    out.AUDIO_ESTADO = 'pendiente';
    const d = Number(e.AUDIO_DURACION);
    if (Number.isFinite(d) && d > 0) out.AUDIO_DURACION = Math.round(d * 10) / 10;
    if (esSha256(e.AUDIO_SHA256)) out.AUDIO_SHA256 = e.AUDIO_SHA256;
  }
  // Km del coche: solo si se anotaron, como texto y solo cifras
  const km = limpiarKM(e.KM);
  if (km.km) out.KM = km.km;
  // Trayecto despacho ↔ servicio (solo para facturar: el PC no lo imprime)
  const tr = tipoTrayecto(e) || tipoPausa(e);
  if (tr && limpiaTexto(e.TRAYECTO)) out.TRAYECTO = tr;
  // Vehículo identificado en campo: el PC lo puede pasar a «Vehículos» de la ficha
  const veh = datosVehiculo(e.VEHICULO);
  if (veh) out.VEHICULO = veh;
  // Anulación de otra entrada (no se borra nada: el PC decide quitarla)
  if (e.ANULA && typeof e.ANULA === 'object' && limpiaTexto(e.ANULA.CLAVE)) {
    out.ANULA = { CLAVE: limpiaTexto(e.ANULA.CLAVE), FECHA: limpiaTexto(e.ANULA.FECHA), HORA: limpiaTexto(e.ANULA.HORA), TEXTO: limpiaTexto(e.ANULA.TEXTO), ...(limpiaTexto(e.ANULA.MOTIVO) ? { MOTIVO: limpiaTexto(e.ANULA.MOTIVO) } : {}) };
  }
  if (out.AUDIO || out.KM || out.TRAYECTO || out.VEHICULO || out.ANULA) out.ordenador = 'Móvil';
  return out;
}

// ---------- Vehículos identificados en campo ----------
/** «1234bcd», «1234-BCD» → «1234 BCD». Otras matrículas: en mayúsculas y con un solo espacio. */
export function normalizarMatricula(m) {
  const t = limpiaTexto(m).toUpperCase().replace(/\s+/g, ' ').trim();
  const es = t.match(/^(\d{4})\s*-?\s*([A-Z]{3})$/);
  return es ? `${es[1]} ${es[2]}` : t;
}
export const claveMatricula = (m) => limpiaTexto(m).toUpperCase().replace(/[\s-]/g, '');
/** VEHICULO de una entrada: { MATRICULA, MARCA, MODELO, COLOR, ORIGEN: 'nuevo' | 'ficha' } sin campos vacíos, o null. */
export function datosVehiculo(v) {
  if (!v || typeof v !== 'object') return null;
  const out = {};
  // Si es de la ficha se respeta como está escrita allí; si es nueva, «1234 BCD»
  // (salvo que en la ficha no tuviera matrícula: entonces es una nueva y se escribe «1234 BCD»)
  const mat = v.ORIGEN === 'ficha' && v.FICHA_DESC && claveMatricula(v.FICHA_DESC).startsWith(claveMatricula(v.MATRICULA)) && limpiaTexto(v.MATRICULA).trim()
    ? limpiaTexto(v.MATRICULA).trim().toUpperCase() : v.ORIGEN === 'ficha' && !v.FICHA_DESC ? limpiaTexto(v.MATRICULA).trim().toUpperCase() : normalizarMatricula(v.MATRICULA);
  if (mat) out.MATRICULA = mat;
  for (const k of ['MARCA', 'MODELO', 'COLOR']) { const x = limpiaTexto(v[k]).replace(/\s+/g, ' ').trim(); if (x) out[k] = x; }
  if (!Object.keys(out).length) return null;
  out.ORIGEN = v.ORIGEN === 'ficha' ? 'ficha' : 'nuevo';
  // De la ficha: en qué posición de «Vehículos» estaba y cómo era (sirve sobre todo si no tenía matrícula)
  if (out.ORIGEN === 'ficha' && Number.isInteger(Number(v.FICHA_POS)) && Number(v.FICHA_POS) > 0) out.FICHA_POS = Number(v.FICHA_POS);
  if (out.ORIGEN === 'ficha' && limpiaTexto(v.FICHA_DESC).trim()) out.FICHA_DESC = limpiaTexto(v.FICHA_DESC).trim();
  // Corrección: la matrícula anterior estaba mal escrita y la buena es MATRICULA
  const corr = limpiaTexto(v.CORRIGE).trim().toUpperCase();
  if (corr && out.MATRICULA && claveMatricula(corr) !== claveMatricula(out.MATRICULA)) out.CORRIGE = corr;
  return out;
}
/** Texto legible de la entrada (para que el informe del PC lo muestre aunque no conozca VEHICULO). */
export function textoVehiculo(v, nota = '') {
  const d = datosVehiculo(v);
  if (!d) return limpiaTexto(nota);
  const partes = [d.MATRICULA, [d.MARCA, d.MODELO].filter(Boolean).join(' '), d.COLOR].filter(Boolean).join(' · ');
  // ¿Era uno de la ficha que allí no tenía matrícula? (FICHA_DESC no empieza por su matrícula)
  const sinMatEnFicha = d.ORIGEN === 'ficha' && d.FICHA_DESC && !(d.MATRICULA && claveMatricula(d.FICHA_DESC).startsWith(claveMatricula(d.MATRICULA)));
  const base = d.ORIGEN !== 'ficha' ? `Vehículo identificado: ${partes}.`
    : !sinMatEnFicha ? `Vehículo de la ficha visto: ${partes}.`
    : d.MATRICULA ? `Vehículo de la ficha visto (${d.FICHA_DESC}, sin matrícula en la ficha): ${partes}.`
    : `Vehículo de la ficha visto (sin matrícula): ${partes}.`;
  return [base, d.CORRIGE ? `Corrige la matrícula ${d.CORRIGE} (estaba mal).` : '', limpiaTexto(nota)].filter(Boolean).join(' ');
}

/**
 * Junta lo visto en campo por vehículo, teniendo en cuenta las correcciones de matrícula (CORRIGE)
 * y las matrículas descubiertas para vehículos de la ficha (ORIGEN «ficha» + FICHA_POS).
 * Devuelve { porPos: Map(posición en la ficha → grupo), nuevos: [grupo] }.
 * Grupo: { entradas: [{ veh, entrada }], matricula, marca, modelo, color, corregidas: [matrícula] }.
 */
export function vehiculosDeCampo(valores) {
  const fichaVehs = Array.isArray(valores?.DETALLE_VEHICULOS) ? valores.DETALLE_VEHICULOS : [];
  const xs = vehiculosDelHistorial(valores?.HISTORIAL);
  const corr = new Map(), texto = new Map();
  for (const { veh } of xs) {
    if (veh.MATRICULA) texto.set(claveMatricula(veh.MATRICULA), veh.MATRICULA);
    if (veh.CORRIGE && veh.MATRICULA) { corr.set(claveMatricula(veh.CORRIGE), claveMatricula(veh.MATRICULA)); texto.set(claveMatricula(veh.CORRIGE), veh.CORRIGE); }
  }
  const canon = (k) => { const vistos = new Set(); while (corr.has(k) && !vistos.has(k)) { vistos.add(k); k = corr.get(k); } return k; };
  const placaPos = new Map();
  fichaVehs.forEach((v, i) => { const m = limpiaTexto(v?.MATRICULA).trim(); if (m) placaPos.set(canon(claveMatricula(m)), i + 1); });
  for (const { veh } of xs) if (veh.ORIGEN === 'ficha' && veh.FICHA_POS && veh.MATRICULA) placaPos.set(canon(claveMatricula(veh.MATRICULA)), veh.FICHA_POS);
  const nuevoGrupo = () => ({ entradas: [], matricula: '', marca: '', modelo: '', color: '', corregidas: new Set() });
  const porPos = new Map(), nuevos = new Map();
  let sin = 0;
  for (const x of xs) {
    const k = x.veh.MATRICULA ? canon(claveMatricula(x.veh.MATRICULA)) : null;
    let pos = x.veh.ORIGEN === 'ficha' && x.veh.FICHA_POS ? x.veh.FICHA_POS : null;
    if (!pos && k && placaPos.has(k)) pos = placaPos.get(k);
    const mapa = pos ? porPos : nuevos, clave = pos || k || 'sin-' + sin++;
    if (!mapa.has(clave)) mapa.set(clave, nuevoGrupo());
    const g = mapa.get(clave);
    g.entradas.push(x);
    if (k) g.matricula = texto.get(k) || x.veh.MATRICULA;
    for (const c of ['MARCA', 'MODELO', 'COLOR']) if (x.veh[c]) g[c.toLowerCase()] = x.veh[c];
    if (x.veh.CORRIGE) g.corregidas.add(x.veh.CORRIGE);
    if (x.veh.MATRICULA && claveMatricula(x.veh.MATRICULA) !== k) g.corregidas.add(x.veh.MATRICULA);
  }
  const fin = (g) => ({ ...g, corregidas: [...g.corregidas].filter((m) => claveMatricula(m) !== claveMatricula(g.matricula)) });
  return { porPos: new Map([...porPos].map(([p, g]) => [p, fin(g)])), nuevos: [...nuevos.values()].map(fin) };
}
/** Entradas del historial con vehículo identificado: [{ veh, entrada }], de la más antigua a la más nueva. */
export function vehiculosDelHistorial(historial) {
  return (Array.isArray(historial) ? historial : []).map((e) => ({ veh: datosVehiculo(e?.VEHICULO), entrada: e })).filter((x) => x.veh);
}

// ---------- Lo que el PC manda: entradas ya presentes y entradas descartadas ----------
const normEsp = (t) => limpiaTexto(t).replace(/\s+/g, ' ').trim();
const primeros60 = (t) => Array.from(normEsp(t)).slice(0, 60).join(''); // 60 caracteres, como Python

/** Clave con la que el PC apunta en valores._DESCARTADAS lo que corrigió o quitó:
 *  ["h", FECHA, HORA, primeros 60 caracteres del TEXTO con espacios normalizados] (+ ruta del AUDIO). */
export function claveDescartada(e) {
  const k = ['h', limpiaTexto(e?.FECHA), limpiaTexto(e?.HORA), primeros60(e?.TEXTO)];
  const audio = rutaRelativaLimpia(limpiaTexto(e?.AUDIO));
  if (audio) k.push(audio);
  return k;
}

/**
 * ¿El PC ha descartado (corregido o quitado) esta entrada?
 * `descartadas` es valores._DESCARTADAS tal como lo guarde el PC:
 *  - una lista de claves (formato del encargo), o
 *  - un apartado por campo, { "HISTORIAL": [...], "GALERIA_INVESTIGADO": [...] } (formato real del programa 7.x).
 * Cada clave puede venir como lista o como texto JSON, y el texto puede estar en MAYÚSCULAS y SIN ESPACIOS,
 * así que se compara «en limpio» (sin espacios, sin acentos, en mayúsculas).
 */
const canon = (t) => limpiaTexto(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, '');
export function estaDescartada(e, descartadas) {
  const lista = Array.isArray(descartadas) ? descartadas
    : descartadas && typeof descartadas === 'object' ? (Array.isArray(descartadas.HISTORIAL) ? descartadas.HISTORIAL : []) : [];
  if (!lista.length) return false;
  const f = canon(e?.FECHA), hh = canon(e?.HORA), txt = canon(e?.TEXTO);
  const audio = canon(rutaRelativaLimpia(limpiaTexto(e?.AUDIO)));
  return lista.some((d) => {
    let l = d;
    for (let i = 0; i < 2 && typeof l === 'string'; i++) { try { l = JSON.parse(l); } catch { return false; } }
    if (!Array.isArray(l) || l.length < 4 || canon(l[0]) !== 'H') return false;
    if (canon(l[1]) !== f || canon(l[2]) !== hh) return false;
    const t = canon(l[3]);   // el PC guarda solo el principio del texto (60 caracteres)
    if (!(t === txt || (t.length >= 20 && txt.startsWith(t)))) return false;
    if (l.length >= 5) return !!audio && canon(rutaRelativaLimpia(String(l[4] ?? ''))) === audio; // era una nota de voz: tiene que ser esa
    return true;
  });
}

/** ¿Ya está esta entrada en el historial? Misma fecha, hora y texto (o mismo audio),
 *  o alguna de sus fotos ya está en otra entrada (entonces se subió antes y el PC la ha corregido). */
export function yaEsta(e, historial) {
  const lista = Array.isArray(historial) ? historial : [];
  const k = claveEntrada(e);
  const n = (r) => rutaRelativaLimpia(limpiaTexto(r)).toLowerCase();
  const fotos = new Set([...(e?.FOTOS || []), ...(e?.VIDEOS || [])].map((f) => n(f?.ruta)).filter(Boolean));
  const deX = (x) => [...(Array.isArray(x.FOTOS) ? x.FOTOS : []), ...(Array.isArray(x.VIDEOS) ? x.VIDEOS : [])];
  return lista.some((x) => x && (claveEntrada(x) === k || (fotos.size && deX(x).some((f) => fotos.has(n(f?.ruta))))));
}

// ---------- Copias en conflicto de OneDrive ----------
// Cuando OneDrive no sabe qué versión vale, guarda las dos y a una le añade el nombre del PC:
// «Información 0439-DESKTOP-0851N1F.json», «Registro de actividad 0439-DESKTOP-0851N1F.txt».
export function copiasEnConflicto(nombres) {
  return (nombres || []).filter((x) => {
    const n = nfc(x).toLowerCase();
    return /^informaci[oó]n\s+\d+\s*-\s*\S.*\.json$/.test(n) || /^registro de actividad\s+\d+\s*-\s*\S.*\.txt$/.test(n);
  });
}

// ---------- Trayecto despacho ↔ servicio ----------
/** 'salida' | 'llegada' | null. Por la clave TRAYECTO (el PC acepta también «regreso» y «vuelta») o por el texto. */
export function tipoTrayecto(e) {
  const t = limpiaTexto(e?.TRAYECTO).toLowerCase();
  if (t === 'salida') return 'salida';
  if (['llegada', 'regreso', 'vuelta'].includes(t)) return 'llegada';
  const x = limpiaTexto(e?.TEXTO).replace(/\s+/g, ' ');
  if (/^salida del despacho/i.test(x)) return 'salida';
  if (/^(llegada|regreso|vuelta) al despacho/i.test(x)) return 'llegada';
  return null;
}
// ---------- Pausa de km (tiempo muerto: esos km no se facturan) ----------
// «⏸ Pausar km» (TRAYECTO "pausa") y «▶ Reanudar km» (TRAYECTO "reanuda"), cada una con los km del coche.
// Lo recorrido entre la pausa y la reanudación se resta de los km facturables.
export function tipoPausa(e) {
  const t = limpiaTexto(e?.TRAYECTO).toLowerCase();
  if (t === 'pausa') return 'pausa';
  if (t === 'reanuda') return 'reanuda';
  const x = limpiaTexto(e?.TEXTO).replace(/\s+/g, ' ');
  if (/^pausa de km/i.test(x)) return 'pausa';
  if (/^se reanudan los km/i.test(x)) return 'reanuda';
  return null;
}
/** Si la última pausa/reanudación es una PAUSA (de los últimos 30 días), la devuelve. */
export function pausaAbierta(entradas, ahora = new Date()) {
  let ultima = null;
  for (const e of entradas || []) if (e && tipoPausa(e) && (!ultima || ordenEntrada(e) >= ordenEntrada(ultima))) ultima = e;
  if (!ultima || tipoPausa(ultima) !== 'pausa') return null;
  const [d, m, a] = limpiaTexto(ultima.FECHA).split('/').map(Number);
  if (!a) return null;
  const dias = Math.round((new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate()) - new Date(a, m - 1, d)) / 86400000);
  return dias >= 0 && dias <= 30 ? ultima : null;
}
/** Km en pausa dentro de una lista ya ordenada (pausa → reanuda; una pausa sin reanudar termina en `kmFinal`). */
function kmEnPausa(ordenadas, kmFinal = null) {
  const kmDe = (e) => Number(limpiarKM(e?.KM).km) || null;
  let desde = null, total = 0;
  for (const e of ordenadas) {
    const t = tipoPausa(e);
    if (t === 'pausa' && desde == null && kmDe(e)) desde = kmDe(e);
    else if (t === 'reanuda' && desde != null && kmDe(e)) { total += Math.max(0, kmDe(e) - desde); desde = null; }
  }
  if (desde != null && kmFinal) total += Math.max(0, kmFinal - desde);
  return total;
}

/** Si la última entrada de trayecto es una SALIDA (de los últimos 30 días: viajes de varios días), la devuelve: falta la llegada. */
export function trayectoAbierto(entradas, ahora = new Date()) {
  let ultima = null;
  for (const e of entradas || []) if (e && tipoTrayecto(e) && (!ultima || ordenEntrada(e) >= ordenEntrada(ultima))) ultima = e;
  if (!ultima || tipoTrayecto(ultima) !== 'salida') return null;
  const [d, m, a] = limpiaTexto(ultima.FECHA).split('/').map(Number);
  if (!a) return null;
  const dias = Math.round((new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate()) - new Date(a, m - 1, d)) / 86400000);
  return dias >= 0 && dias <= 30 ? ultima : null;
}

/**
 * Viajes: cada «Salida del despacho» con la «Llegada al despacho» siguiente, aunque haya días entre medias.
 * Devuelve [{ salida, llegada (o null si sigue de viaje), desde, hasta, km (llegada − salida, o null), variosDias }].
 */
export function viajes(entradas) {
  const ord = (entradas || []).map((e, i) => [e, i]).filter(([e]) => e && (tipoTrayecto(e) || tipoPausa(e)) && esFechaES(limpiaTexto(e.FECHA)))
    .sort(([a, ia], [b, ib]) => ordenEntrada(a).localeCompare(ordenEntrada(b)) || ia - ib).map(([e]) => e);
  const kmDe = (e) => Number(limpiarKM(e?.KM).km) || null;
  const out = [];
  let abierto = null, enViaje = [];
  const cerrar = (llegada) => {
    const ks = kmDe(abierto), kl = kmDe(llegada);
    const hasta = llegada ? limpiaTexto(llegada.FECHA) : null;
    const kmPausas = kmEnPausa(enViaje, kl);
    out.push({ salida: abierto, llegada, desde: limpiaTexto(abierto.FECHA), hasta, kmPausas,
      km: ks && kl && kl >= ks ? Math.max(0, kl - ks - kmPausas) : null, variosDias: !llegada || hasta !== limpiaTexto(abierto.FECHA) });
    abierto = null; enViaje = [];
  };
  for (const e of ord) {
    if (tipoPausa(e)) { if (abierto) enViaje.push(e); continue; }
    if (tipoTrayecto(e) === 'salida') { if (!abierto) abierto = e; } // una segunda salida sin llegada: cuenta desde la primera
    else if (abierto) cerrar(e);
  }
  if (abierto) cerrar(null);
  return out;
}
const numFecha = (f) => { const [d, m, a] = String(f).split('/').map(Number); return a * 10000 + m * 100 + d; };

// ---------- Servicio abierto (inicio sin fin) ----------
export const esInicioServicio = (t) => /^se inicia servicio/i.test(limpiaTexto(t).replace(/\s+/g, ' '));
export const esFinServicio = (t) => /^finaliza servicio/i.test(limpiaTexto(t).replace(/\s+/g, ' '));
/**
 * Si la última entrada de inicio/fin de servicio es un INICIO de hoy o de ayer (servicios de noche),
 * devuelve esa entrada; si no, null. `entradas` en orden de creación (las pendientes al final).
 */
export function servicioAbierto(entradas, ahora = new Date()) {
  let ultima = null;
  for (const e of entradas || []) {
    if (!e || !(esInicioServicio(e.TEXTO) || esFinServicio(e.TEXTO))) continue;
    if (!ultima || ordenEntrada(e) >= ordenEntrada(ultima)) ultima = e; // a igual hora, la añadida después
  }
  if (!ultima || !esInicioServicio(ultima.TEXTO)) return null;
  const [d, m, a] = limpiaTexto(ultima.FECHA).split('/').map(Number);
  if (!a) return null;
  const dias = Math.round((new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate()) - new Date(a, m - 1, d)) / 86400000);
  return dias >= 0 && dias <= 1 ? ultima : null;
}

/**
 * Servicio olvidado: el último inicio/fin es un INICIO de hace más de «horas» (y como mucho de hace 30 días).
 * Devuelve { entrada, horas } o null. `entradas` en orden de creación (las pendientes al final).
 */
export function servicioSinCerrar(entradas, ahora = new Date(), horas = 10) {
  let ultima = null;
  for (const e of entradas || []) {
    if (!e || !(esInicioServicio(e.TEXTO) || esFinServicio(e.TEXTO))) continue;
    if (!ultima || ordenEntrada(e) >= ordenEntrada(ultima)) ultima = e;
  }
  if (!ultima || !esInicioServicio(ultima.TEXTO)) return null;
  const [d, m, a] = limpiaTexto(ultima.FECHA).split('/').map(Number);
  const [hh, mm] = limpiaTexto(ultima.HORA).split(':').map(Number);
  if (!a) return null;
  const h = (ahora - new Date(a, m - 1, d, hh || 0, mm || 0)) / 3600000;
  return h >= horas && h <= 30 * 24 ? { entrada: ultima, horas: Math.floor(h) } : null;
}

// ---------- Buscar en el historial ----------
// Texto de una entrada para buscar: sin acentos, en minúsculas y sin espacios ni guiones en las matrículas
const normalBusqueda = (t) => limpiaTexto(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function textoBusqueda(e) {
  const partes = [e?.FECHA, e?.HORA, e?.LUGAR, e?.TEXTO, e?.KM, e?.GPS,
    ...(Array.isArray(e?.FOTOS) ? e.FOTOS.map((f) => f?.pie) : []), ...(Array.isArray(e?.VIDEOS) ? e.VIDEOS.map((f) => f?.pie) : [])];
  const t = normalBusqueda(partes.filter(Boolean).join(' '));
  return t + ' ' + t.replace(/[\s-]+/g, ''); // «1234 ABC», «1234-ABC» y «1234ABC» se encuentran igual
}
export function coincideBusqueda(e, consulta) {
  const q = normalBusqueda(consulta).split(/\s+/).filter(Boolean);
  if (!q.length) return true;
  const t = textoBusqueda(e);
  return q.every((p) => t.includes(p) || t.includes(p.replace(/-/g, '')));
}

// ---------- Matrículas de la ficha ----------
/**
 * Matrículas para escribir con un toque: las de los vehículos de la ficha y las de los familiares
 * (campo «Vehículo / matrícula»). [{ matricula, detalle, de? }], sin repetir.
 */
const RE_MATRICULA = /\b(\d{4}\s?-?[B-DF-HJ-NP-TV-Z]{3}|[A-Z]{1,2}\s?-?\d{4}\s?-?[A-Z]{1,2})\b/i;
export function matriculasDeFicha(valores) {
  const vistas = new Set();
  const nueva = (m) => { const k = m.replace(/[\s-]/g, '').toUpperCase(); if (!k || vistas.has(k)) return false; vistas.add(k); return true; };
  const propias = (Array.isArray(valores?.DETALLE_VEHICULOS) ? valores.DETALLE_VEHICULOS : []).flatMap((v) => {
    const mat = limpiaTexto(v?.MATRICULA).toUpperCase();
    if (!mat || !nueva(mat)) return [];
    const det = [[v.MARCA, v.MODELO].map(limpiaTexto).filter(Boolean).join(' '), limpiaTexto(v.COLOR)].filter(Boolean).join(' · ');
    return [{ matricula: mat, detalle: det, marca: limpiaTexto(v.MARCA), modelo: limpiaTexto(v.MODELO), color: limpiaTexto(v.COLOR) }];
  });
  const ajenas = (Array.isArray(valores?.OTROS_FAMILIARES) ? valores.OTROS_FAMILIARES : []).flatMap((p) => {
    const txt = limpiaTexto(p?.VEHICULO);
    if (!txt) return [];
    const m = txt.match(RE_MATRICULA);
    const mat = (m ? m[1] : txt).toUpperCase();
    if (!nueva(mat)) return [];
    const quien = [limpiaTexto(p.RELACION), [p.NOMBRE, p.APELLIDOS].map(limpiaTexto).filter(Boolean).join(' ')].filter(Boolean).join(' · ');
    const resto = m ? limpiaTexto(txt.replace(m[1], ' ')).replace(/\s+/g, ' ').replace(/^[\s,·-]+|[\s,·-]+$/g, '') : '';
    return [{ matricula: mat, detalle: resto, de: quien || 'familiar' }];
  });
  // Lo identificado en campo (desde el móvil): matrículas descubiertas o corregidas de vehículos de la ficha
  // y vehículos nuevos que aún no están en «Vehículos». Las matrículas corregidas (mal escritas) no salen.
  const vc = vehiculosDeCampo(valores);
  const detalleDe = (g) => [[g.marca, g.modelo].filter(Boolean).join(' '), g.color].filter(Boolean).join(' · ');
  const deFicha = [...vc.porPos.values()].filter((g) => g.matricula && nueva(g.matricula))
    .map((g) => ({ matricula: g.matricula, detalle: detalleDe(g), de: 'vista en campo', marca: g.marca, modelo: g.modelo, color: g.color }));
  const campo = [...vc.nuevos].reverse().filter((g) => g.matricula && nueva(g.matricula))
    .map((g) => ({ matricula: g.matricula, detalle: detalleDe(g), de: 'identificado en campo', marca: g.marca, modelo: g.modelo, color: g.color }));
  return [...propias, ...deFicha, ...campo, ...ajenas];
}

/** Inserta `trozo` en `texto` en la posición `pos`, con un espacio delante y detrás si hace falta. */
export function insertarEnTexto(texto, pos, trozo) {
  const antes = texto.slice(0, pos), despues = texto.slice(pos);
  const pre = antes && !/\s$/.test(antes) ? ' ' : '';
  const post = despues && !/^[\s.,;:)]/.test(despues) ? ' ' : (despues ? '' : ' ');
  return { texto: antes + pre + trozo + post + despues, pos: (antes + pre + trozo + post).length };
}

// ---------- Hora (y lugar) de una foto ----------
/**
 * Lee del JPEG la fecha en que se hizo la foto (EXIF DateTimeOriginal, o DateTime) y,
 * si la tiene, su posición GPS. Todo en el móvil: la foto no sale de aquí.
 * Devuelve { fecha: Date | null, gps: { lat, lon } | null }.
 */
export function leerExif(buffer) {
  const sin = { fecha: null, gps: null };
  try {
    const v = new DataView(buffer);
    if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return sin;
    let o = 2;
    while (o + 4 <= v.byteLength) {
      if (v.getUint8(o) !== 0xff) return sin;
      const marca = v.getUint8(o + 1), largo = v.getUint16(o + 2);
      if (marca === 0xda || marca === 0xd9) return sin;            // empiezan los datos de imagen: no hay EXIF
      if (marca === 0xe1 && v.getUint32(o + 4) === 0x45786966) {    // "Exif"
        const t = o + 10;                                           // cabecera TIFF
        const le = v.getUint16(t) === 0x4949;
        const u16 = (p) => v.getUint16(p, le), u32 = (p) => v.getUint32(p, le);
        const ascii = (p, n) => { let r = ''; for (let i = 0; i < n; i++) { const c = v.getUint8(p + i); if (!c) break; r += String.fromCharCode(c); } return r; };
        const leerIFD = (p) => {
          const out = {}; const n = u16(t + p);
          for (let i = 0; i < n; i++) {
            const e = t + p + 2 + i * 12, tag = u16(e), tipo = u16(e + 2), cuenta = u32(e + 4);
            const tam = ({ 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 })[tipo] || 1;
            const pos = cuenta * tam > 4 ? t + u32(e + 8) : e + 8;
            if (tipo === 2) out[tag] = ascii(pos, cuenta);
            else if (tipo === 3) out[tag] = u16(pos);
            else if (tipo === 4) out[tag] = u32(pos);
            else if (tipo === 5) out[tag] = Array.from({ length: cuenta }, (_, k) => u32(pos + k * 8) / (u32(pos + k * 8 + 4) || 1));
          }
          return out;
        };
        const ifd0 = leerIFD(u32(t + 4));
        const exif = ifd0[0x8769] ? leerIFD(ifd0[0x8769]) : {};
        const gpsI = ifd0[0x8825] ? leerIFD(ifd0[0x8825]) : {};
        const m = String(exif[0x9003] || exif[0x9004] || ifd0[0x0132] || '').match(/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/);
        const fecha = m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
        let gps = null;
        if (Array.isArray(gpsI[2]) && Array.isArray(gpsI[4])) {
          const g = (x) => x[0] + (x[1] || 0) / 60 + (x[2] || 0) / 3600;
          const lat = g(gpsI[2]) * (/s/i.test(gpsI[1] || '') ? -1 : 1), lon = g(gpsI[4]) * (/w/i.test(gpsI[3] || '') ? -1 : 1);
          if (Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) gps = { lat, lon };
        }
        return { fecha: fecha && !isNaN(fecha) && fecha.getFullYear() > 2000 ? fecha : null, gps };
      }
      o += 2 + largo;
    }
  } catch { /* foto sin EXIF legible */ }
  return sin;
}

/**
 * Fecha de grabación de un vídeo MP4/MOV (caja «mvhd»: segundos desde 1904, en UTC).
 * `trozos`: los bytes del principio y/o del final del archivo (la cámara a veces la pone al final).
 */
export function leerFechaMp4(...trozos) {
  for (const buf of trozos) {
    if (!buf) continue;
    const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    for (let i = 4; i + 16 <= b.length; i++) {
      if (b[i] !== 0x6d || b[i + 1] !== 0x76 || b[i + 2] !== 0x68 || b[i + 3] !== 0x64) continue; // "mvhd"
      const ver = b[i + 4];
      const seg = ver === 1 ? Number(v.getBigUint64(i + 8)) : v.getUint32(i + 8);
      const ms = (seg - 2082844800) * 1000;
      const f = new Date(ms);
      if (seg > 2082844800 && f.getFullYear() > 2000 && f.getFullYear() < 2100) return f;
    }
  }
  return null;
}

/** Fecha y hora en el nombre del archivo: «20261120_091205.jpg», «IMG_20261120-091205», «2026-11-20 09-12-05»… */
export function fechaDeNombre(nombre) {
  const m = String(nombre || '').match(/(20\d\d)[-_.]?(\d\d)[-_.]?(\d\d)[ _T-]?(\d\d)[-_.:h]?(\d\d)(?:[-_.:m]?(\d\d))?/);
  if (!m) return null;
  const [a, mes, d, h, mi, se] = m.slice(1).map((x) => Number(x || 0));
  if (mes < 1 || mes > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) return null;
  const f = new Date(a, mes - 1, d, h, mi, se);
  return isNaN(f) ? null : f;
}

// ---------- Resumen del día ----------
/**
 * Resumen de un día con las entradas de la ficha y las pendientes (en orden de creación):
 * tramos de servicio (inicio → fin), km (mayor − menor, como el PC), nº de entradas y de fotos.
 */
export function resumenDia(entradas, fecha) {
  const delDia = (entradas || []).map((e, i) => [e, i]).filter(([e]) => e && limpiaTexto(e.FECHA) === fecha)
    .sort(([a, ia], [b, ib]) => ordenEntrada(a).localeCompare(ordenEntrada(b)) || ia - ib).map(([e]) => e);
  if (!delDia.length) return null;
  const min = (h) => { const [a, b] = limpiaTexto(h).split(':').map(Number); return a * 60 + (b || 0); };
  const tramos = [];
  let abierto = null;
  for (const e of delDia) {
    if (esInicioServicio(e.TEXTO)) { if (!abierto) abierto = e.HORA; }
    else if (esFinServicio(e.TEXTO) && abierto) { tramos.push([abierto, e.HORA]); abierto = null; }
  }
  const minutos = tramos.reduce((s, [a, b]) => s + Math.max(0, min(b) - min(a)), 0);
  const kms = delDia.map((e) => Number(limpiarKM(e.KM).km)).filter((n) => n > 0);
  const km = (e) => Number(limpiarKM(e?.KM).km) || null;
  const primero = (f) => delDia.find((e) => f(e) && km(e));
  const ultimo = (f) => [...delDia].reverse().find((e) => f(e) && km(e));
  // Durante el servicio (informativo: lo que se movió el investigado)
  const ini = primero((e) => esInicioServicio(e.TEXTO)), fin = ultimo((e) => esFinServicio(e.TEXTO));
  const kmServicio = ini && fin && km(fin) >= km(ini) ? km(fin) - km(ini) : null;
  // ¿Es un día de un viaje de varios días? Entonces los km facturables son los del viaje entero
  // (llegada − salida), y se cuentan el día de la llegada; los días de en medio no suman (no se cuenta dos veces).
  const viaje = viajes(entradas).find((v) => v.variosDias && numFecha(v.desde) <= numFecha(fecha) && (!v.hasta || numFecha(fecha) <= numFecha(v.hasta)));
  if (viaje) {
    const esLlegada = viaje.hasta === fecha;
    return {
      entradas: delDia.filter((e) => !tipoTrayecto(e) && !tipoPausa(e)).length,
      fotos: delDia.reduce((s, e) => s + (Array.isArray(e.FOTOS) ? e.FOTOS.length : 0), 0),
      tramos, abiertoDesde: abierto, minutos,
      kmDesde: kms.length >= 2 ? Math.min(...kms) : null, kmHasta: kms.length >= 2 ? Math.max(...kms) : null,
      kmDia: kms.length >= 2 ? Math.max(...kms) - Math.min(...kms) : null,
      kmFacturables: esLlegada ? viaje.km : null, kmServicio, kmTrayecto: null, conTrayecto: esLlegada && viaje.km != null,
      kmPausas: esLlegada ? viaje.kmPausas : null,
      viaje: { desde: viaje.desde, hasta: viaje.hasta, km: viaje.km, kmPausas: viaje.kmPausas, enCurso: !viaje.llegada },
    };
  }
  // Facturables: de la salida del despacho a la llegada (menos las pausas); si no hay, la mayor lectura menos la menor (menos las pausas)
  const sal = primero((e) => tipoTrayecto(e) === 'salida'), lle = ultimo((e) => tipoTrayecto(e) === 'llegada');
  const delDiaViajes = viajes(entradas).filter((v) => !v.variosDias && v.desde === fecha && v.km != null);
  let kmFacturables, kmPausas;
  if (delDiaViajes.length) {
    kmFacturables = delDiaViajes.reduce((t, v) => t + v.km, 0);
    kmPausas = delDiaViajes.reduce((t, v) => t + v.kmPausas, 0);
  } else if (kms.length >= 2) {
    kmPausas = kmEnPausa(delDia, Math.max(...kms));
    kmFacturables = Math.max(0, Math.max(...kms) - Math.min(...kms) - kmPausas);
  } else { kmFacturables = null; kmPausas = 0; }
  return {
    kmPausas,
    entradas: delDia.filter((e) => !tipoTrayecto(e) && !tipoPausa(e)).length,
    fotos: delDia.reduce((s, e) => s + (Array.isArray(e.FOTOS) ? e.FOTOS.length : 0), 0),
    tramos, abiertoDesde: abierto, minutos,
    kmDesde: kms.length >= 2 ? Math.min(...kms) : null, kmHasta: kms.length >= 2 ? Math.max(...kms) : null,
    kmFacturables, kmServicio,
    kmTrayecto: kmFacturables != null && kmServicio != null && sal && lle ? kmFacturables - kmServicio : null,
    conTrayecto: !!(sal && lle),
  };
}
export const duracionHM = (min) => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;

// ---------- Huella digital (SHA-256) de fotos, audios y vídeos ----------
// Se calcula en el móvil, al guardar la entrada y antes de subir nada: así se puede demostrar
// después que el archivo entregado es exactamente el que se hizo sobre el terreno.
const K256 = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
/** SHA-256 por trozos (para archivos grandes que no caben de golpe en memoria). */
export function crearSha256() {
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const W = new Uint32Array(64), buf = new Uint8Array(64);
  let lleno = 0, total = 0;
  const bloque = (b, o) => {
    for (let i = 0; i < 16; i++) W[i] = (b[o + i * 4] << 24) | (b[o + i * 4 + 1] << 16) | (b[o + i * 4 + 2] << 8) | b[o + i * 4 + 3];
    for (let i = 16; i < 64; i++) {
      const x = W[i - 15], y = W[i - 2];
      W[i] = (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) + W[i - 7] + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10)) + W[i - 16];
    }
    let [a, bb, c, d, e, f, g, hh] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K256[i] + W[i]) | 0;
      const t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & bb) ^ (a & c) ^ (bb & c))) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
    }
    H[0] += a; H[1] += bb; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += hh;
  };
  return {
    añadir(datos) {
      const d = datos instanceof Uint8Array ? datos : new Uint8Array(datos);
      total += d.length;
      let i = 0;
      if (lleno) { const n = Math.min(64 - lleno, d.length); buf.set(d.subarray(0, n), lleno); lleno += n; i = n; if (lleno === 64) { bloque(buf, 0); lleno = 0; } }
      for (; i + 64 <= d.length; i += 64) bloque(d, i);
      if (i < d.length) { buf.set(d.subarray(i), 0); lleno = d.length - i; }
    },
    fin() {
      const bits = total * 8, relleno = new Uint8Array(((lleno < 56 ? 56 : 120) - lleno) + 8);
      relleno[0] = 0x80;
      const v = new DataView(relleno.buffer), L = relleno.length;
      v.setUint32(L - 8, Math.floor(bits / 0x100000000)); v.setUint32(L - 4, bits >>> 0);
      this.añadir(relleno);
      return Array.from(H, (x) => x.toString(16).padStart(8, '0')).join('');
    },
  };
}
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
/** Huella SHA-256 (hex) de un Blob/File. Los grandes, por trozos de 8 MB; `progreso(0..1)` opcional. */
export async function huellaSha256(blob, progreso) {
  if (blob.size <= 64 * 1024 * 1024 && globalThis.crypto?.subtle)
    return hex(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  const h = crearSha256(), T = 8 * 1024 * 1024;
  for (let o = 0; o < blob.size; o += T) { h.añadir(new Uint8Array(await blob.slice(o, o + T).arrayBuffer())); progreso?.(Math.min(1, (o + T) / blob.size)); }
  return h.fin();
}
export const esSha256 = (x) => /^[0-9a-f]{64}$/.test(String(x || ''));

// ---------- Notas de voz ----------
export const CARPETA_AUDIOS = 'Audios';
export const CARPETA_VIDEOS = 'Videos';
/** "Nota 2026-11-03 10-42-15.m4a" (fecha y hora de inicio, con segundos) */
export function nombreNotaVoz(d, ext = 'm4a') {
  return `Nota ${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${dos(d.getHours())}-${dos(d.getMinutes())}-${dos(d.getSeconds())}.${ext}`;
}
/** Nombre alternativo si ya existe: "Nota … (2).m4a", "(3)"… */
export const nombreAlternativoAudio = (nombre, n) => nombre.replace(/(\.\w+)$/, ` (${n})$1`);
/** Formato de grabación: M4A (AAC) si el móvil graba AAC de verdad; si no, WebM/Opus.
 *  (No se usa «audio/mp4» a secas: algunos navegadores meten Opus dentro de un .m4a.) */
export function elegirFormatoAudio(soporta) {
  for (const [tipo, ext] of [['audio/mp4;codecs=mp4a.40.2', 'm4a'], ['audio/webm;codecs=opus', 'webm'], ['audio/webm', 'webm'], ['audio/ogg;codecs=opus', 'ogg']])
    if (soporta(tipo)) return { tipo, ext };
  return { tipo: '', ext: 'webm' };
}
/** Extensión según lo que el móvil ha grabado de verdad. */
export const extensionAudio = (mime, porDefecto = 'webm') =>
  /mp4a|aac/i.test(mime) ? 'm4a' : /webm/i.test(mime) ? 'webm' : /ogg/i.test(mime) ? 'ogg' : /mp4/i.test(mime) ? 'mp4' : porDefecto;

/**
 * Añade al historial de `ficha` (la copia RECIÉN LEÍDA de OneDrive) solo las
 * entradas de `nuevas` que no estén ya. No toca nada más de la ficha.
 * Devuelve { ficha, añadidas } — ficha es un objeto nuevo; la original no se modifica.
 */
export function fusionarHistorial(ficha, nuevas) {
  comprobarFicha(ficha);
  const copia = JSON.parse(JSON.stringify(ficha));
  const v = copia.valores;
  if (v.HISTORIAL == null || v.HISTORIAL === '') v.HISTORIAL = [];
  if (!Array.isArray(v.HISTORIAL))
    throw new Error('El historial de la ficha tiene un formato inesperado. No se toca.');
  const existentes = new Set(v.HISTORIAL.map(claveEntrada));
  let añadidas = 0;
  for (const e of nuevas) {
    const k = claveEntrada(e);
    if (existentes.has(k)) continue;
    v.HISTORIAL.push(normalizarEntrada(e));
    existentes.add(k);
    añadidas++;
  }
  return { ficha: copia, añadidas };
}

// ---------- Leer y escribir el JSON igual que lo hace Python ----------
const quitaBOM = (t) => (t.charCodeAt(0) === 0xfeff ? t.slice(1) : t);

/** Lee los bytes de la ficha y averigua su «estilo» para escribirla igual. */
export function leerFichaBytes(bytes) {
  const tieneBOM = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const limpio = quitaBOM(texto);
  const obj = JSON.parse(limpio);
  const m = limpio.match(/\n( +|\t+)"/);
  const estilo = {
    bom: tieneBOM,
    sangria: m ? m[1] : null,
    ascii: !/[^\x00-\x7f]/.test(limpio),
    crlf: limpio.includes('\r\n'),
    finalNL: /\n$/.test(limpio),
  };
  return { obj, estilo, texto: limpio };
}

function cadenaPy(s, ascii) {
  let o = '"';
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (ch === '"') o += '\\"';
    else if (ch === '\\') o += '\\\\';
    else if (ch === '\n') o += '\\n';
    else if (ch === '\r') o += '\\r';
    else if (ch === '\t') o += '\\t';
    else if (ch === '\b') o += '\\b';
    else if (ch === '\f') o += '\\f';
    else if (c < 0x20 || (ascii && c > 0x7e)) {
      if (c > 0xffff) {
        const v = c - 0x10000;
        o += '\\u' + (0xd800 + (v >> 10)).toString(16).padStart(4, '0') + '\\u' + (0xdc00 + (v & 0x3ff)).toString(16).padStart(4, '0');
      } else o += '\\u' + c.toString(16).padStart(4, '0');
    } else o += ch;
  }
  return o + '"';
}

/** Equivalente a json.dumps(obj, indent=?, ensure_ascii=?) de Python. */
export function jsonComoPython(v, { sangria = null, ascii = true } = {}, nivel = 0) {
  const sep = sangria == null ? ', ' : ',';
  const nl = (n) => (sangria == null ? '' : '\n' + sangria.repeat(n));
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null';
  if (typeof v === 'string') return cadenaPy(v, ascii);
  if (Array.isArray(v)) {
    if (!v.length) return '[]';
    return '[' + v.map((x) => nl(nivel + 1) + jsonComoPython(x, { sangria, ascii }, nivel + 1)).join(sep) + nl(nivel) + ']';
  }
  const ks = Object.keys(v);
  if (!ks.length) return '{}';
  return '{' + ks.map((k) => nl(nivel + 1) + cadenaPy(k, ascii) + ': ' + jsonComoPython(v[k], { sangria, ascii }, nivel + 1)).join(sep) + nl(nivel) + '}';
}

/** Convierte la ficha en bytes con el mismo estilo que tenía el archivo original. */
export function escribirFichaBytes(obj, estilo) {
  let t = jsonComoPython(obj, { sangria: estilo.sangria, ascii: estilo.ascii });
  if (estilo.finalNL) t += '\n';
  if (estilo.crlf) t = t.replace(/\n/g, '\r\n');
  const cuerpo = new TextEncoder().encode(t);
  if (!estilo.bom) return cuerpo;
  const out = new Uint8Array(cuerpo.length + 3);
  out.set([0xef, 0xbb, 0xbf]);
  out.set(cuerpo, 3);
  return out;
}

// ---------- Añadir al historial SIN reescribir el archivo ----------
// La ficha NO se vuelve a escribir entera: se copia el texto original carácter a
// carácter y solo se INSERTAN las entradas nuevas al final de valores.HISTORIAL.
// Así se conserva todo lo que haya escrito el PC (datos que la app no conoce,
// «giro», «tapar», «VIA», «ordenador», formato de los números, orden...).

const ESP = ' \t\r\n';
const saltaEsp = (t, i) => { while (i < t.length && ESP.includes(t[i])) i++; return i; };
const malFormado = () => new Error('La ficha tiene un formato JSON inesperado. No se toca.');

function finCadena(t, i) {
  if (t[i] !== '"') throw malFormado();
  for (let j = i + 1; j < t.length; j++) {
    if (t[j] === '\\') j++;
    else if (t[j] === '"') return j + 1;
  }
  throw malFormado();
}

/** Recorre un valor JSON que empieza en i. Devuelve dónde acaba y, si es objeto o lista, sus partes. */
function escanear(t, i) {
  const c = t[i];
  if (c === '"') return { ini: i, fin: finCadena(t, i) };
  if (c === '{' || c === '[') {
    const esObj = c === '{', cierre = esObj ? '}' : ']';
    const partes = [];
    let j = saltaEsp(t, i + 1);
    if (t[j] === cierre) return { ini: i, fin: j + 1, partes };
    for (;;) {
      let clave = null, iClave = null;
      if (esObj) {
        iClave = j;
        const fc = finCadena(t, j);
        clave = JSON.parse(t.slice(j, fc));
        j = saltaEsp(t, fc);
        if (t[j] !== ':') throw malFormado();
        j = saltaEsp(t, j + 1);
      }
      const v = escanear(t, j);
      partes.push({ clave, iClave, valor: v });
      j = saltaEsp(t, v.fin);
      if (t[j] === ',') { j = saltaEsp(t, j + 1); continue; }
      if (t[j] === cierre) return { ini: i, fin: j + 1, partes };
      throw malFormado();
    }
  }
  let j = i;
  while (j < t.length && /[-+0-9.eEa-zA-Z]/.test(t[j])) j++;
  if (j === i) throw malFormado();
  return { ini: i, fin: j };
}

/** Sangría (espacios o tabuladores) de la línea en la que está la posición i. */
const sangriaDeLinea = (t, i) => { const a = t.lastIndexOf('\n', i - 1) + 1; return t.slice(a, i).match(/^[ \t]*/)[0]; };
const nivelDe = (sang, estilo) => (estilo.sangria ? Math.round(sang.length / estilo.sangria.length) : 0);

function deepIgual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepIgual(a[k], b[k]));
}

/**
 * Añade al historial las entradas de `nuevas` que no estén ya (por fecha, hora y texto).
 * `bytes` es el archivo RECIÉN LEÍDO de OneDrive. Devuelve { bytes, añadidas }.
 * Todo lo que ya había queda idéntico byte a byte; solo se insertan las entradas nuevas.
 */
export function añadirAlHistorialBytes(bytes, nuevas) {
  const { obj, estilo, texto: t } = leerFichaBytes(bytes);
  comprobarFicha(obj);
  const h0 = obj.valores.HISTORIAL;
  if (!(h0 == null || h0 === '' || Array.isArray(h0)))
    throw new Error('El historial de la ficha tiene un formato inesperado. No se toca.');

  // Qué entradas son nuevas de verdad: no están ya (aunque el PC las haya corregido)
  // y el PC no las ha descartado (valores._DESCARTADAS, que se conserva tal cual)
  const existentes = [...(Array.isArray(h0) ? h0 : [])];
  const añadir = [];
  let descartadas = 0;
  for (const e of nuevas) {
    if (yaEsta(e, existentes)) continue;
    if (estaDescartada(e, obj.valores._DESCARTADAS)) { descartadas++; continue; }
    const n = normalizarEntrada(e);
    existentes.push(n);
    añadir.push(n);
  }
  if (!añadir.length) return { bytes, añadidas: 0, descartadas };

  const conv = (s) => (estilo.crlf ? s.replace(/\r?\n/g, '\r\n') : s);
  const ser = (v, nivel) => conv(jsonComoPython(v, { sangria: estilo.sangria, ascii: estilo.ascii }, nivel));

  // Localizar valores y valores.HISTORIAL en el texto original
  const raiz = escanear(t, saltaEsp(t, 0));
  const pValores = raiz.partes?.find((p) => p.clave === 'valores');
  if (!pValores || !pValores.valor.partes) throw malFormado();
  const valores = pValores.valor;
  const pHist = [...valores.partes].reverse().find((p) => p.clave === 'HISTORIAL'); // JSON usa la última si se repite

  let nuevo;
  if (pHist && pHist.valor.partes && pHist.valor.partes.length) {
    // Caso normal: lista con entradas → se insertan después de la última
    const arr = pHist.valor, els = arr.partes, ultimo = els[els.length - 1].valor;
    const sep = els.length >= 2
      ? t.slice(els[0].valor.fin, els[1].valor.ini)
      : (() => { const ws = t.slice(arr.ini + 1, els[0].valor.ini); return ws.includes('\n') ? ',' + ws : (estilo.sangria == null ? ', ' : ',' + ws); })();
    const nivel = nivelDe(sangriaDeLinea(t, els[0].valor.ini), estilo);
    nuevo = t.slice(0, ultimo.fin) + añadir.map((e) => sep + ser(e, nivel)).join('') + t.slice(ultimo.fin);
  } else if (pHist) {
    // Lista vacía, null o "" → se sustituye solo ese valor
    const nivel = nivelDe(sangriaDeLinea(t, pHist.iClave), estilo);
    nuevo = t.slice(0, pHist.valor.ini) + ser(añadir, nivel) + t.slice(pHist.valor.fin);
  } else if (valores.partes.length) {
    // No existe HISTORIAL → se añade como primer dato de «valores»
    const p0 = valores.partes[0];
    const ws = t.slice(valores.ini + 1, p0.iClave);
    const nivel = nivelDe(sangriaDeLinea(t, p0.iClave), estilo);
    nuevo = t.slice(0, p0.iClave) + cadenaPy('HISTORIAL', estilo.ascii) + ': ' + ser(añadir, nivel) + ',' + (ws || (estilo.sangria == null ? ' ' : '')) + t.slice(p0.iClave);
  } else {
    const nivel = nivelDe(sangriaDeLinea(t, valores.ini), estilo);
    nuevo = t.slice(0, valores.ini) + ser({ HISTORIAL: añadir }, nivel) + t.slice(valores.fin);
  }

  // Comprobación de seguridad: el resultado debe ser exactamente la ficha leída + las entradas nuevas
  const esperado = JSON.parse(JSON.stringify(obj));
  esperado.valores.HISTORIAL = [...(Array.isArray(h0) ? h0 : []), ...añadir];
  let leido;
  try { leido = JSON.parse(nuevo); } catch { throw new Error('Error interno al preparar la ficha. No se ha guardado nada.'); }
  if (!deepIgual(leido, esperado)) throw new Error('Error interno al preparar la ficha. No se ha guardado nada.');

  const cuerpo = new TextEncoder().encode(nuevo);
  if (!estilo.bom) return { bytes: cuerpo, añadidas: añadir.length, descartadas };
  const out = new Uint8Array(cuerpo.length + 3);
  out.set([0xef, 0xbb, 0xbf]);
  out.set(cuerpo, 3);
  return { bytes: out, añadidas: añadir.length, descartadas };
}

// ---------- Fechas ----------
export const fechaES = (d = new Date()) => `${dos(d.getDate())}/${dos(d.getMonth() + 1)}/${d.getFullYear()}`;
export const horaES = (d = new Date()) => `${dos(d.getHours())}:${dos(d.getMinutes())}`;
export const horaSegES = (d = new Date()) => `${horaES(d)}:${dos(d.getSeconds())}`;
export const esFechaES = (s) => /^\d{2}\/\d{2}\/\d{4}$/.test(s);
export const esHoraES = (s) => /^\d{2}:\d{2}$/.test(s);

// Para ordenar: "03/11/2026" + "10:15" -> "2026-11-03 10:15"
export const ordenEntrada = (e) => {
  const [d, m, a] = (e.FECHA || '').split('/');
  return `${a || ''}-${m || ''}-${d || ''} ${e.HORA || ''}`;
};

export function nombreFotoMovil(d = new Date(), extra = '') {
  const t = `${d.getFullYear()}${dos(d.getMonth() + 1)}${dos(d.getDate())}_${dos(d.getHours())}${dos(d.getMinutes())}${dos(d.getSeconds())}`;
  const r = extra || Math.random().toString(36).slice(2, 6);
  return `MOVIL_${t}_${r}.jpg`;
}

// ---------- Registro de actividad ----------
export const CABECERA_REGISTRO = ['Fecha', 'Hora', 'Ordenador', 'Usuario', 'Acción', 'Detalle'];
const limpiaCelda = (s) => nfc(s).replace(/[\t\r\n]+/g, ' ').trim();

export function lineaRegistro({ fecha, hora, ordenador, usuario, accion, detalle }) {
  return [fecha, hora, ordenador, usuario, accion, detalle].map(limpiaCelda).join('\t') + '\r\n';
}

/**
 * Devuelve el contenido completo del registro con las líneas nuevas AL FINAL.
 * (Si el archivo ya existe con BOM o sin él, se respeta tal cual.)
 * `existente` son los bytes actuales del archivo (o null si no existe).
 * Nunca cambia ni quita un solo byte de lo que ya había.
 */
export function anexarRegistro(existente, lineas) {
  const enc = new TextEncoder();
  const partes = [];
  if (!existente || existente.length === 0) {
    // Igual que lo crea el PC: sin BOM, con línea de cabecera y fin de línea CRLF
    partes.push(enc.encode(CABECERA_REGISTRO.join('\t') + '\r\n'));
  } else {
    partes.push(existente);
    const fin = existente[existente.length - 1];
    if (fin !== 0x0a) partes.push(enc.encode('\r\n'));
  }
  for (const l of lineas) partes.push(enc.encode(l));
  const total = partes.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of partes) { out.set(p, o); o += p.length; }
  return out;
}

// ---------- Fotos y rutas ----------
export const esRutaWindows = (r) => /^[a-zA-Z]:[\\/]/.test(r || '') || /^\\\\/.test(r || '');
export const rutaRelativaLimpia = (r) =>
  (r || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');

const EXT_IMG = /\.(jpe?g|png|gif|bmp|webp|heic|tiff?)$/i;

/** Recorre la ficha y devuelve todas las fotos [{ruta, pie, origen}] sin repetir.
 *  `claves` (opcional): solo mira esos campos; `nombres`: etiqueta legible de cada campo. */
export function recogerFotos(valores, claves = null, nombres = {}) {
  const vistas = new Set();
  const out = [];
  const add = (ruta, pie, origen) => {
    if (!ruta || typeof ruta !== 'string' || !EXT_IMG.test(ruta)) return;
    const k = rutaRelativaLimpia(ruta).toLowerCase();
    if (vistas.has(k)) return;
    vistas.add(k);
    out.push({ ruta, pie: pie || '', origen });
  };
  const walk = (x, origen) => {
    if (Array.isArray(x)) x.forEach((y) => walk(y, origen));
    else if (x && typeof x === 'object') {
      if (typeof x.ruta === 'string') add(x.ruta, x.pie, origen);
      for (const [k, y] of Object.entries(x)) if (k !== 'ruta') walk(y, origen === 'Ficha' ? etiquetaCampo(k) : origen);
    } else if (typeof x === 'string') add(x, '', origen);
  };
  for (const [k, x] of Object.entries(valores || {})) {
    if (claves && !claves.includes(k)) continue;
    walk(x, nombres[k] || (k === 'HISTORIAL' ? 'Historial' : k === 'DETALLE_VEHICULOS' ? 'Vehículos' : etiquetaCampo(k)));
  }
  return out;
}

// "FECHA_NACIMIENTO" -> "Fecha nacimiento"; "OTROS_FAMILIARES" -> "Otros familiares"; con tildes en las palabras habituales
const TILDES = { direccion: 'dirección', relacion: 'relación', telefono: 'teléfono', vehiculo: 'vehículo', vehiculos: 'vehículos',
  anio: 'año', poblacion: 'población', informacion: 'información', patologias: 'patologías', ubicacion: 'ubicación',
  matricula: 'matrícula', titulo: 'título', numero: 'número', codigo: 'código', situacion: 'situación', descripcion: 'descripción' };
export function etiquetaCampo(k) {
  const s = String(k).replace(/_/g, ' ').toLowerCase().trim().split(/\s+/).map((p) => TILDES[p] || p).join(' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function enlaceMaps(direccion) {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(direccion);
}
/**
 * Enlace de Google Maps pegado en el PC para una dirección del investigado (botón «Enlace…»):
 * DIRECCION_N__MAPA (la URL) y DIRECCION_N__MAPADIR (el texto de la dirección cuando se pegó).
 * Devuelve { url, coords, aviso } o null. aviso = la dirección cambió después de pegar el enlace.
 */
export function enlaceDeDireccion(valores, etiqueta) {
  const url = limpiaTexto(valores?.[etiqueta + '__MAPA']).trim();
  if (!/^https?:\/\/\S+$/i.test(url)) return null; // como el PC: solo http:// o https://
  const dir = limpiaTexto(valores?.[etiqueta + '__MAPADIR']);
  const aviso = (etiqueta + '__MAPADIR') in (valores || {}) && dir.trim() !== limpiaTexto(valores?.[etiqueta]).trim();
  return { url, coords: coordsDeEnlace(url), aviso };
}
/** Coordenadas dentro de un enlace largo de Google Maps (/place/42.26,-8.78 · @42.26,-8.78 · q=42.26,-8.78…), o null. */
export function coordsDeEnlace(url) {
  const u = String(url || '');
  const m = u.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/) // el punto exacto del sitio
    || u.match(/[/@=](-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/)
    || decodeURIComponent(u).match(/[/@=](-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/);
  if (!m) return null;
  const lat = Number(m[1]), lon = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? `${lat},${lon}` : null;
}
/** Ruta en coche desde donde estás hasta esa dirección (Google Maps calcula el origen). */
export function enlaceRuta(direccion) {
  return 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(direccion);
}

// ---------- Orientación del vídeo con marca ----------
// Gravedad (devicemotion, accelerationIncludingGravity) → giro del móvil en grados, como screen.orientation.angle:
// 0 de pie, 90 girado a la izquierda (horizontal normal), 180 boca abajo, 270 girado a la derecha.
export function orientacionPorGravedad(x, y) {
  if (Math.abs(y) >= Math.abs(x)) return y >= 0 ? 0 : 180;
  return x >= 0 ? 90 : 270;
}
// Grados que hay que girar la imagen de la cámara (que llega de pie respecto a la pantalla)
// para que quede de pie en la realidad. 0, 90, 180 o 270.
export const giroNecesario = (fisico, pantalla) => (((fisico - pantalla) % 360) + 360) % 360;

// ---------- Versiones de la app ----------
// «1.10.0» es mayor que «1.9.2». Devuelve >0, 0 o <0.
export function compararVersiones(a, b) {
  const pa = String(a || '').split('.').map((x) => parseInt(x, 10) || 0), pb = String(b || '').split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

// ---------- Protección de datos: fichas guardadas en el móvil ----------
// Fichas que llevan más de «dias» sin abrirse. Nunca la del último expediente ni las que tienen entradas pendientes.
export function fichasCaducadas(fichas, { ahora = Date.now(), dias = 30, conservar = [] } = {}) {
  const limite = ahora - dias * 86400000, guardar = new Set(conservar);
  return fichas.filter((f) => !guardar.has(f.carpetaId) && (f.abierta || f.cuando || 0) < limite).map((f) => f.carpetaId);
}

// ---------- Vehículos de la ficha editados desde el móvil (desde 1.25) ----------
// El móvil cambia directamente «Vehículos» (valores.DETALLE_VEHICULOS), sin pasar por el historial.
// Reglas: solo se tocan los campos que el detective ha cambiado; si el PC cambió ese mismo campo
// mientras tanto, gana el PC (no se pisa); las fotos solo se añaden (nunca se quitan); el resto
// de la ficha queda idéntico (se reescribe solo el valor de DETALLE_VEHICULOS).
export const CAMPOS_VEHICULO_MOVIL = ['MATRICULA', 'MARCA', 'MODELO', 'COLOR', 'OBSERVACIONES'];
const txtV = (v) => (v == null ? '' : String(v)).trim();

/** Busca en la lista el vehículo que el móvil vio como `base` (por matrícula o, si no tiene, por marca/modelo/color). */
export function buscarVehiculo(lista, base, pos = null, nuevaMat = '') {
  const L0 = Array.isArray(lista) ? lista : [];
  const k = claveMatricula(base?.MATRICULA || '');
  if (k) {
    let i = L0.findIndex((v) => claveMatricula(txtV(v?.MATRICULA)) === k);
    if (i < 0 && nuevaMat) i = L0.findIndex((v) => claveMatricula(txtV(v?.MATRICULA)) === claveMatricula(nuevaMat)); // ya aplicado
    return i;
  }
  const igual = (v) => ['MARCA', 'MODELO', 'COLOR'].every((c) => txtV(v?.[c]) === txtV(base?.[c])) && !claveMatricula(txtV(v?.MATRICULA));
  const cand = L0.map((v, i) => (igual(v) ? i : -1)).filter((i) => i >= 0);
  if (pos && cand.includes(pos - 1)) return pos - 1;
  if (cand.length === 1) return cand[0];
  // ¿ya se le puso la matrícula nueva en un intento anterior?
  if (nuevaMat) return L0.findIndex((v) => claveMatricula(txtV(v?.MATRICULA)) === claveMatricula(nuevaMat));
  return -1;
}

/**
 * Aplica un cambio del móvil a la lista de vehículos (sin modificar la original).
 * op: { accion: 'nuevo' | 'editar', base, pos, cambios: { CAMPO: valor }, fotos: [{ ruta, pie, sha256 }] }
 * Devuelve { lista, resultado: 'aplicado' | 'ya-estaba' | 'no-encontrado' | 'descartado', indice, ignorados: [campos del PC] }.
 */
export function aplicarVehiculo(listaOriginal, op, descartadas, plantilla = []) {
  const lista = JSON.parse(JSON.stringify(Array.isArray(listaOriginal) ? listaOriginal : []));
  const cambios = Object.fromEntries(Object.entries(op.cambios || {}).filter(([c]) => CAMPOS_VEHICULO_MOVIL.includes(c)).map(([c, v]) => [c, txtV(v)]));
  if (cambios.MATRICULA) cambios.MATRICULA = normalizarMatricula(cambios.MATRICULA);
  const fotos = (op.fotos || []).filter((f) => f?.ruta);
  const ponFotos = (v) => {
    let n = 0;
    if (!Array.isArray(v.FOTOS)) v.FOTOS = v.FOTOS ? [v.FOTOS].flat() : [];
    for (const f of fotos) {
      if (v.FOTOS.some((x) => (typeof x === 'string' ? x : x?.ruta) === f.ruta)) continue;
      v.FOTOS.push({ ruta: f.ruta, pie: txtV(f.pie), ...(esSha256(f.sha256) ? { sha256: f.sha256 } : {}) });
      n++;
    }
    return n;
  };
  // ¿Alguna foto ya está en un vehículo? → es este mismo cambio, ya aplicado antes (reintento)
  const conFoto = fotos.length ? lista.findIndex((v) => (Array.isArray(v?.FOTOS) ? v.FOTOS : []).some((x) => fotos.some((f) => f.ruta === (typeof x === 'string' ? x : x?.ruta)))) : -1;

  let i = -1, esNuevo = false;
  if (op.accion === 'editar') {
    i = buscarVehiculo(lista, op.base, op.pos, cambios.MATRICULA);
    if (i < 0 && conFoto >= 0) i = conFoto;
    if (i < 0) return { lista: listaOriginal, resultado: 'no-encontrado', indice: -1, ignorados: [] };
  } else {
    const k = claveMatricula(cambios.MATRICULA || '');
    i = k ? lista.findIndex((v) => claveMatricula(txtV(v?.MATRICULA)) === k) : -1;
    // Reintento de este mismo alta (sus fotos ya están en un vehículo sin otra matrícula)
    if (i < 0 && conFoto >= 0 && (!k || !claveMatricula(txtV(lista[conFoto]?.MATRICULA)) || claveMatricula(txtV(lista[conFoto].MATRICULA)) === k)) i = conFoto;
    if (i < 0) {
      // El PC lo borró de «Vehículos» (y lo apuntó en _DESCARTADAS): no se vuelve a añadir
      if (vehiculoDescartado(descartadas?.DETALLE_VEHICULOS, cambios)) return { lista: listaOriginal, resultado: 'descartado', indice: -1, ignorados: [] };
      const claves = lista.length && lista[0] && typeof lista[0] === 'object' ? Object.keys(lista[0]) : ['FOTOS', ...plantilla.filter((c) => c !== 'FOTOS')];
      const v = {};
      for (const c of claves) v[c] = c === 'FOTOS' ? [] : '';
      for (const c of CAMPOS_VEHICULO_MOVIL) if (!(c in v)) v[c] = '';
      if (!('FOTOS' in v)) v.FOTOS = [];
      lista.push(v); i = lista.length - 1; esNuevo = true;
    }
  }
  const v = lista[i];
  let cambiados = 0;
  const ignorados = [];
  for (const [c, nuevo] of Object.entries(cambios)) {
    const actual = txtV(v[c]);
    if (actual === nuevo || (c === 'MATRICULA' && actual && claveMatricula(actual) === claveMatricula(nuevo))) continue; // misma matrícula escrita de otra forma: se deja la del PC
    // En «nuevo» que coincide con uno existente: solo se rellenan los campos vacíos
    const base = op.accion === 'editar' ? txtV(op.base?.[c]) : '';
    if (esNuevo || actual === base) { v[c] = nuevo; cambiados++; }
    else ignorados.push(c); // el PC lo cambió mientras tanto: manda el PC
  }
  cambiados += ponFotos(v);
  if (!cambiados) return { lista: listaOriginal, resultado: 'ya-estaba', indice: i, ignorados };
  return { lista, resultado: 'aplicado', indice: i, ignorados, nuevo: esNuevo };
}

/**
 * ¿El PC borró este vehículo? Formato del PC (7.x / 8.x):
 *   "_DESCARTADAS": { "DETALLE_VEHICULOS": ["[\"MATRICULA\", \"1234ABC\"]", ...] }
 * Cada elemento es un texto con un par JSON [campo, valor]. Se compara el valor del mismo campo
 * (la matrícula sin espacios ni guiones; el resto en mayúsculas, sin acentos ni espacios).
 * Si el vehículo tiene matrícula, solo cuenta la matrícula.
 */
export function vehiculoDescartado(desc, datos) {
  if (!Array.isArray(desc) || !desc.length) return false;
  const canon = (c, v) => (c === 'MATRICULA' ? claveMatricula(txtV(v)) : txtV(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ''));
  for (const x of desc) {
    let par = x;
    if (typeof x === 'string') { try { par = JSON.parse(x); } catch { par = null; } }
    if (!Array.isArray(par) || par.length < 2) continue;
    const [campo, valor] = par;
    if (typeof campo !== 'string' || !txtV(datos?.[campo]) || !txtV(valor)) continue;
    // Un vehículo con matrícula se identifica solo por ella (que haya otro «Citroën» descartado no lo bloquea)
    if (campo !== 'MATRICULA' && txtV(datos?.MATRICULA)) continue;
    if (canon(campo, datos[campo]) === canon(campo, valor)) return true;
  }
  return false;
}

/** Reescribe en el texto de la ficha SOLO el valor de valores[clave] (el resto queda byte a byte). */
function reemplazarEnValoresTexto(t, obj, estilo, clave, valorNuevo) {
  const conv = (s) => (estilo.crlf ? s.replace(/\r?\n/g, '\r\n') : s);
  const ser = (v, nivel) => conv(jsonComoPython(v, { sangria: estilo.sangria, ascii: estilo.ascii }, nivel));
  const raiz = escanear(t, saltaEsp(t, 0));
  const pValores = raiz.partes?.find((p) => p.clave === 'valores');
  if (!pValores || !pValores.valor.partes) throw malFormado();
  const valores = pValores.valor;
  const p = [...valores.partes].reverse().find((x) => x.clave === clave);
  let nuevo;
  if (p) {
    const nivel = nivelDe(sangriaDeLinea(t, p.iClave), estilo);
    nuevo = t.slice(0, p.valor.ini) + ser(valorNuevo, nivel) + t.slice(p.valor.fin);
  } else if (valores.partes.length) {
    const p0 = valores.partes[0];
    const ws = t.slice(valores.ini + 1, p0.iClave);
    const nivel = nivelDe(sangriaDeLinea(t, p0.iClave), estilo);
    nuevo = t.slice(0, p0.iClave) + cadenaPy(clave, estilo.ascii) + ': ' + ser(valorNuevo, nivel) + ',' + (ws || (estilo.sangria == null ? ' ' : '')) + t.slice(p0.iClave);
  } else {
    const nivel = nivelDe(sangriaDeLinea(t, valores.ini), estilo);
    nuevo = t.slice(0, valores.ini) + ser({ [clave]: valorNuevo }, nivel) + t.slice(valores.fin);
  }
  const esperado = JSON.parse(JSON.stringify(obj));
  esperado.valores[clave] = valorNuevo;
  let leido;
  try { leido = JSON.parse(nuevo); } catch { throw new Error('Error interno al preparar la ficha. No se ha guardado nada.'); }
  if (!deepIgual(leido, esperado)) throw new Error('Error interno al preparar la ficha. No se ha guardado nada.');
  return nuevo;
}

/** Aplica un cambio de vehículo a los bytes de la ficha. Devuelve { bytes, ...resultado de aplicarVehiculo }. */
export function cambiarVehiculosBytes(bytes, op, plantilla = []) {
  const { obj, estilo, texto: t } = leerFichaBytes(bytes);
  comprobarFicha(obj);
  const l0 = obj.valores.DETALLE_VEHICULOS;
  if (!(l0 == null || l0 === '' || Array.isArray(l0)))
    throw new Error('Los vehículos de la ficha tienen un formato inesperado. No se tocan.');
  const r = aplicarVehiculo(Array.isArray(l0) ? l0 : [], op, obj.valores._DESCARTADAS, plantilla);
  if (r.resultado !== 'aplicado') return { bytes, ...r };
  let nuevo = reemplazarEnValoresTexto(t, obj, estilo, 'DETALLE_VEHICULOS', r.lista);
  if (estilo.bom) nuevo = '﻿' + nuevo;
  return { bytes: new TextEncoder().encode(nuevo), ...r };
}


// ---------- Anular una entrada (desde 1.30) ----------
// No se borra nada: se añade una entrada nueva con ANULA = { CLAVE, FECHA, HORA, TEXTO, MOTIVO } que identifica
// la anulada. La app la enseña tachada y no la cuenta (km, servicio, resúmenes); el PC puede quitarla.
export function datosAnulacion(e, motivo = '') {
  const t = limpiaTexto(e?.TEXTO).replace(/\s+/g, ' ');
  return { CLAVE: claveEntrada(e), FECHA: limpiaTexto(e?.FECHA), HORA: limpiaTexto(e?.HORA), TEXTO: t.length > 80 ? t.slice(0, 79) + '…' : t, ...(limpiaTexto(motivo) ? { MOTIVO: limpiaTexto(motivo) } : {}) };
}
export function textoAnulacion(a) {
  const que = a.TEXTO ? ` («${a.TEXTO}»)` : '';
  return `Anula la entrada del ${a.FECHA} a las ${a.HORA}${que}.` + (a.MOTIVO ? ` Motivo: ${a.MOTIVO}.` : '');
}
/** Mapa CLAVE → entrada que la anula. */
export function anulaciones(entradas) {
  const m = new Map();
  for (const e of entradas || []) if (e?.ANULA && limpiaTexto(e.ANULA.CLAVE)) m.set(limpiaTexto(e.ANULA.CLAVE), e);
  return m;
}
/** Sin las entradas anuladas ni las propias anulaciones (para contar km, servicios y resúmenes). */
export function sinAnuladas(entradas) {
  const m = anulaciones(entradas);
  return (entradas || []).filter((e) => e && !e.ANULA && !m.has(claveEntrada(e)));
}

// ---------- Resumen de un mes (desde 1.30) ----------
/** mes = 'MM/AAAA'. Devuelve { dias: [{ fecha, rd }], diasTrabajados, minutos, km, conKm, entradas, fotos } (ya sin anuladas). */
export function resumenMes(entradas, mes) {
  const limpias = sinAnuladas(entradas);
  const fechas = [...new Set(limpias.map((e) => limpiaTexto(e.FECHA)).filter((f) => esFechaES(f) && f.slice(3) === mes))]
    .sort((a, b) => numFecha(a) - numFecha(b));
  const dias = fechas.map((fecha) => ({ fecha, rd: resumenDia(limpias, fecha) })).filter((d) => d.rd);
  const t = { dias, diasTrabajados: dias.length, minutos: 0, km: 0, conKm: false, entradas: 0, fotos: 0 };
  for (const { rd } of dias) {
    t.minutos += rd.minutos || 0; t.entradas += rd.entradas || 0; t.fotos += rd.fotos || 0;
    if (rd.kmFacturables != null) { t.km += rd.kmFacturables; t.conKm = true; }
  }
  return t;
}
/** Meses ('MM/AAAA') con entradas, del más reciente al más antiguo. */
export function mesesConEntradas(entradas) {
  const ms = new Set((entradas || []).map((e) => limpiaTexto(e?.FECHA)).filter(esFechaES).map((f) => f.slice(3)));
  return [...ms].sort((a, b) => numFecha('01/' + b) - numFecha('01/' + a));
}

/** La entrada a la que apunta una anulación, para compararla con _DESCARTADAS (FECHA, HORA, principio del TEXTO y AUDIO). */
export function objetivoDeAnulacion(a) {
  const clave = limpiaTexto(a?.CLAVE);
  return { FECHA: limpiaTexto(a?.FECHA), HORA: limpiaTexto(a?.HORA), TEXTO: limpiaTexto(a?.TEXTO).replace(/…$/, ''),
    AUDIO: clave.startsWith('AUDIO\u0001') ? clave.slice(6) : '' };
}

// ---------- Copiar el resumen de un día en texto (desde 1.32) ----------
// El detective elige qué se incluye; por defecto, sin salidas/llegadas al despacho, sin pausas, sin GPS ni nombre.
export const OPCIONES_COPIA = [
  ['cabecera', 'Expediente y fecha', true],
  ['nombre', 'Nombre del investigado', false],
  ['servicio', 'Horas de servicio', true],
  ['km', 'Km facturables', true],
  ['entradas', 'Lista de entradas (hora y texto)', true],
  ['lugar', 'Lugar de cada entrada', true],
  ['gps', 'Coordenadas GPS', false],
  ['inicioFin', 'Inicio y fin de servicio en la lista', false],
  ['despacho', 'Salidas y llegadas al despacho', false],
  ['pausas', 'Pausas de km', false],
  ['fotos', 'Número de fotos y sus pies', false],
  ['notas', 'Indicar las notas de voz', true],
  ['ruta', 'Enlace de la ruta en Google Maps', false],
];
export const opcionesCopiaPorDefecto = () => Object.fromEntries(OPCIONES_COPIA.map(([k, , v]) => [k, v]));

/** Texto del día `fecha` para pegar en un correo o un mensaje. `exp` = { numero, investigado }. */
export function textoResumenDia(entradas, fecha, opciones = {}, exp = {}) {
  const o = { ...opcionesCopiaPorDefecto(), ...opciones };
  const limpias = sinAnuladas(entradas);
  const rd = resumenDia(limpias, fecha);
  const delDia = limpias.filter((e) => limpiaTexto(e?.FECHA) === fecha).sort((a, b) => ordenEntrada(a).localeCompare(ordenEntrada(b)));
  const lin = [];
  if (o.cabecera) {
    const [d, m, a] = fecha.split('/').map(Number);
    const dia = esFechaES(fecha) ? new Date(a, m - 1, d).toLocaleDateString('es-ES', { weekday: 'long' }) : '';
    lin.push([exp.numero ? `Exp. ${exp.numero}` : '', o.nombre && exp.investigado ? exp.investigado : '', `${fecha}${dia ? ' (' + dia + ')' : ''}`].filter(Boolean).join(' · '));
  }
  if (rd && o.servicio && rd.tramos.length) lin.push(`Servicio: ${rd.tramos.map(([x, y]) => `${x}–${y}`).join(', ')} (${duracionHM(rd.minutos)})` + (rd.abiertoDesde ? ` · en curso desde las ${rd.abiertoDesde}` : ''));
  else if (rd && o.servicio && rd.abiertoDesde) lin.push(`Servicio: en curso desde las ${rd.abiertoDesde}`);
  if (rd && o.km && rd.kmFacturables != null) lin.push(`Km facturables: ${formatoKM(rd.kmFacturables)}` + (o.pausas && rd.kmPausas ? ` (descontados ${formatoKM(rd.kmPausas)} km en pausa)` : '') + (rd.viaje ? ` (viaje desde el ${rd.viaje.desde})` : ''));
  if (o.entradas) {
    const filas = [];
    for (const e of delDia) {
      const tr = tipoTrayecto(e), pa = tipoPausa(e);
      if (tr && !o.despacho) continue;
      if (pa && !o.pausas) continue;
      if (!tr && !pa && (esInicioServicio(e.TEXTO) || esFinServicio(e.TEXTO)) && !o.inicioFin) continue;
      let t = limpiaTexto(e.TEXTO).replace(/\s+/g, ' ').trim();
      if (!t && e.AUDIO) t = o.notas ? '(nota de voz)' : '';
      else if (t && e.AUDIO && o.notas) t += ' (nota de voz)';
      const extra = [];
      if (o.lugar && limpiaTexto(e.LUGAR).trim()) extra.push(limpiaTexto(e.LUGAR).trim());
      if (o.gps && limpiaTexto(e.GPS).trim()) extra.push('GPS ' + limpiaTexto(e.GPS).trim());
      if (o.km && (tr || pa || esInicioServicio(e.TEXTO) || esFinServicio(e.TEXTO)) && limpiaTexto(e.KM)) extra.push(formatoKM(e.KM) + ' km');
      const fotos = Array.isArray(e.FOTOS) ? e.FOTOS : [];
      if (o.fotos && fotos.length) {
        const pies = fotos.map((f) => limpiaTexto(f?.pie).trim()).filter(Boolean);
        extra.push(`${fotos.length} ${fotos.length === 1 ? 'foto' : 'fotos'}` + (pies.length ? ': ' + pies.join('; ') : ''));
      }
      if (!t && !extra.length) continue;
      filas.push(`${limpiaTexto(e.HORA)} · ${t || '—'}` + (extra.length ? ` — ${extra.join(' · ')}` : ''));
    }
    if (filas.length) { if (lin.length) lin.push(''); lin.push(...filas); }
  }
  if (o.ruta) {
    const r = enlaceRutaDia(limpias, fecha);
    if (r) { lin.push('', `Ruta (${r.puntos} ${r.puntos === 1 ? 'punto' : 'puntos'}${r.total > r.puntos ? ' de ' + r.total : ''}): ${r.url}`); }
  }
  return lin.join('\n');
}

/**
 * Enlace de Google Maps con el recorrido de un día: los puntos con GPS, en orden de hora, unidos como una ruta.
 * Google admite pocas paradas en un enlace: si hay más de MAX, se cogen el primero, el último y repartidos entre medias.
 * Devuelve { url, puntos, total } o null (menos de 2 puntos distintos).
 */
export function enlaceRutaDia(entradas, fecha, { despacho = false, max = 10 } = {}) {
  const pts = [];
  const gps = (e) => { const m = limpiaTexto(e?.GPS).match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/); return m ? [Number(m[1]), Number(m[2])] : null; };
  const cerca = (u, p, m = 1) => Math.abs(u[0] - p[0]) < 0.00045 * m && Math.abs(u[1] - p[1]) < 0.0006 * m;
  // sitios del despacho: los GPS de las salidas y llegadas (de este día o de cualquier otro)
  const despachos = despacho ? [] : sinAnuladas(entradas).filter((e) => tipoTrayecto(e)).map(gps).filter(Boolean);
  const delDia = sinAnuladas(entradas).filter((e) => limpiaTexto(e?.FECHA) === fecha).sort((a, b) => ordenEntrada(a).localeCompare(ordenEntrada(b)));
  for (const e of delDia) {
    if (!despacho && tipoTrayecto(e)) continue;
    const p = gps(e);
    if (!p) continue;
    // sin despacho: tampoco otras entradas hechas en el despacho (~150 m), p. ej. «Se inicia servicio» antes de salir
    if (despachos.some((d) => cerca(d, p, 3))) continue;
    const u = pts[pts.length - 1];
    // el mismo sitio que el punto anterior (menos de ~50 m): no se repite
    if (u && cerca(u, p)) continue;
    pts.push(p);
  }
  if (pts.length < 2) return null;
  let elegidos = pts;
  if (pts.length > max) {
    elegidos = [];
    for (let i = 0; i < max; i++) elegidos.push(pts[Math.round(i * (pts.length - 1) / (max - 1))]);
  }
  const t = ([a, b]) => `${a},${b}`;
  const medio = elegidos.slice(1, -1).map(t).join('|');
  const url = 'https://www.google.com/maps/dir/?api=1&travelmode=driving'
    + `&origin=${encodeURIComponent(t(elegidos[0]))}&destination=${encodeURIComponent(t(elegidos[elegidos.length - 1]))}`
    + (medio ? `&waypoints=${encodeURIComponent(medio)}` : '');
  return { url, puntos: elegidos.length, total: pts.length };
}
