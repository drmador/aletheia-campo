// ============================================================
//  OPERACIONES SOBRE ONEDRIVE con las reglas de Aletheia:
//   - nunca borrar
//   - leer la ficha justo antes de guardar y AÑADIR solo lo nuevo
//   - si OneDrive cambió entre medias (eTag), volver a leer y fusionar
//   - registro de actividad: solo añadir líneas al final
// ============================================================
import {
  leerFichaBytes, añadirAlHistorialBytes, comprobarFicha, yaEsta, estaDescartada, limpiaTexto as L_limpia,
  anexarRegistro, lineaRegistro, nombreRegistro, esNombreFicha,
  CARPETA_FOTOS_MOVIL, CARPETA_AUDIOS, CARPETA_VIDEOS, nombreAlternativoAudio, fechaES, horaSegES, rutaRelativaLimpia,
  cambiarVehiculosBytes, buscarVehiculo, claveMatricula, objetivoDeAnulacion,
} from './logica.js';

const MAX_INTENTOS = 6;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

export function crearOperaciones(graph, { ordenador, usuario }, opciones = {}) {
  /** Localiza la ficha JSON dentro de la carpeta del expediente. */
  async function buscarFicha(driveId, carpetaId, numero) {
    const hijos = await graph.hijos(driveId, carpetaId);
    const exacta = hijos.find((h) => h.file && esNombreFicha(h.name, numero));
    return exacta || hijos.find((h) => h.file && esNombreFicha(h.name, null)) || null;
  }

  /** Lee la ficha recién bajada de OneDrive. */
  async function leerFicha(driveId, fichaId) {
    const item = await graph.item(driveId, fichaId);
    const { obj, estilo } = leerFichaBytes(await graph.bytes(item));
    comprobarFicha(obj);
    return { item, obj, estilo };
  }

  /**
   * Añade entradas al historial sin pisar nada: no reescribe la ficha, solo
   * inserta las entradas nuevas en el texto original (ver añadirAlHistorialBytes).
   * Devuelve { añadidas, expNumero }: cuántas entradas se añadieron de verdad
   * (0 si ya estaban) y el EXP_NUMERO que tiene la ficha.
   */
  async function añadirAlHistorial(driveId, fichaId, entradas) {
    for (let i = 0; i < MAX_INTENTOS; i++) {
      const item = await graph.item(driveId, fichaId);
      const original = await graph.bytes(item);
      const { obj } = leerFichaBytes(original);
      comprobarFicha(obj);
      const { bytes, añadidas, descartadas } = añadirAlHistorialBytes(original, entradas);
      const expNumero = String(obj.valores.EXP_NUMERO ?? '').trim();
      if (añadidas === 0) return { añadidas: 0, descartadas, expNumero };
      try {
        await graph.reemplazarSiNoCambio(driveId, item.id, item.eTag, bytes, 'application/json');
        // Confirmar: volver a leer la ficha de OneDrive y comprobar que la entrada está dentro
        const { obj: releida } = await leerFicha(driveId, fichaId);
        for (const e of entradas)
          if (!yaEsta(e, releida.valores.HISTORIAL) && !estaDescartada(e, releida.valores._DESCARTADAS))
            throw new Error('OneDrive no confirma la entrada en la ficha. Sigue pendiente y se reintentará.');
        return { añadidas, descartadas, expNumero };
      } catch (e) {
        // 412 = alguien (el PC) cambió la ficha entre la lectura y el guardado → repetir
        if (e.estado === 412 || e.estado === 409) { await espera(500 * (i + 1)); continue; }
        throw e;
      }
    }
    throw new Error('La ficha cambia continuamente en OneDrive. Se reintentará más tarde.');
  }

  /** Añade líneas al final del registro de actividad (lo crea si no existe). */
  async function anotar(driveId, carpetaId, numero, acciones) {
    const ahora = new Date();
    const lineas = acciones.map(([accion, detalle]) =>
      lineaRegistro({ fecha: fechaES(ahora), hora: horaSegES(ahora), ordenador, usuario, accion, detalle }));
    const nombre = nombreRegistro(numero);
    for (let i = 0; i < MAX_INTENTOS; i++) {
      const item = await graph.itemPorRuta(driveId, carpetaId, nombre);
      try {
        if (!item) {
          await graph.crearNuevo(driveId, carpetaId, nombre, anexarRegistro(null, lineas), 'text/plain');
        } else {
          const antes = await graph.bytes(item);
          await graph.reemplazarSiNoCambio(driveId, item.id, item.eTag, anexarRegistro(antes, lineas), 'text/plain');
        }
        return;
      } catch (e) {
        if (e.estado === 412 || e.estado === 409) { await espera(500 * (i + 1)); continue; }
        throw e;
      }
    }
    throw new Error('No se pudo escribir el registro de actividad.');
  }

  /**
   * Sube un archivo NUEVO a `carpeta` sin sobrescribir nunca. Si el nombre ya existe,
   * prueba con `alternativo(nombre, 2)`, `(…, 3)`… Devuelve su ruta relativa.
   */
  async function subirArchivo(driveId, carpetaId, carpeta, nombre, blob, tipo, alternativo, progreso) {
    let n = nombre;
    for (let i = 0; i < MAX_INTENTOS; i++) {
      const rel = `${carpeta}/${n}`;
      let creado;
      try {
        // Los grandes (vídeos), por trozos; el resto, de una vez
        creado = blob.size > 4 * 1024 * 1024 && graph.subirGrande
          ? await graph.subirGrande(driveId, carpetaId, rel, blob, progreso)
          : await graph.crearNuevo(driveId, carpetaId, rel, blob, tipo);
      } catch (e) {
        if (e.estado !== 409) throw e;
        // Ya existe: si es el mismo archivo (subido en un intento anterior que se cortó) vale; si no, otro nombre.
        const ya = await graph.itemPorRuta(driveId, carpetaId, rel);
        if (ya && ya.size === blob.size) return rel;
        n = alternativo(nombre, i + 2);
        continue;
      }
      // Comprobar que en OneDrive está entero (mismo tamaño) ANTES de soltar la copia del móvil
      const tam = typeof creado?.size === 'number' ? creado.size : (await graph.itemPorRuta(driveId, carpetaId, rel))?.size;
      if (tam !== blob.size)
        throw new Error(`${nombre}: en OneDrive no ha quedado completo (${tam ?? 0} de ${blob.size} bytes). La copia sigue en el móvil y se reintentará.`);
      return rel;
    }
    throw new Error('No se pudo subir ' + nombre);
  }

  /**
   * Localiza en OneDrive el audio de una nota de voz.
   * 1.º en la ruta exacta de AUDIO; 2.º en la carpeta Audios con el mismo nombre (sin
   * distinguir mayúsculas ni extensión); 3.º buscando el nombre en todo el expediente
   * (por si se movió o se renombró). Devuelve { item, ruta } o null si no está.
   */
  async function buscarAudio(driveId, carpetaId, ruta) {
    const rel = rutaRelativaLimpia(ruta);
    const nombre = rel.split('/').pop();
    const base = nombre.replace(/\.\w{2,5}$/, '');
    const norm = (s) => (s || '').normalize('NFC').toLowerCase();
    const esAudio = (it) => it?.file && /\.(m4a|mp4|aac|webm|ogg|opus|mp3|wav|flac|3gp|amr)$/i.test(it.name || '');
    const exacta = await graph.itemPorRuta(driveId, carpetaId, rel);
    if (exacta?.file) return { item: exacta, ruta: rel };
    const elegir = (lista) =>
      lista.find((it) => esAudio(it) && norm(it.name) === norm(nombre)) ||
      lista.find((it) => esAudio(it) && norm(it.name).replace(/\.\w{2,5}$/, '') === norm(base));
    const carpetaAudios = await graph.itemPorRuta(driveId, carpetaId, rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : CARPETA_AUDIOS);
    if (carpetaAudios?.folder) {
      const it = elegir(await graph.hijos(driveId, carpetaAudios.id));
      if (it) return { item: it, ruta: `${rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : CARPETA_AUDIOS}/${it.name}` };
    }
    try {
      const it = elegir(await graph.buscar(driveId, carpetaId, base));
      if (it) return { item: it, ruta: it.name };
    } catch { /* la búsqueda es solo una ayuda */ }
    return null;
  }

  /** Sube una foto a Imagenes/Aportaciones sin sobrescribir nunca. Devuelve su ruta relativa. */
  const subirFoto = (driveId, carpetaId, nombre, blob) =>
    subirArchivo(driveId, carpetaId, CARPETA_FOTOS_MOVIL, nombre, blob, blob.type || 'image/jpeg',
      (n, k) => n.replace(/(\.\w+)$/, `_${k}$1`));

  /** Sube un vídeo a Videos sin sobrescribir nunca. */
  const subirVideo = (driveId, carpetaId, nombre, blob, progreso) =>
    subirArchivo(driveId, carpetaId, CARPETA_VIDEOS, nombre, blob, (blob.type || 'video/mp4').split(';')[0],
      (n, k) => n.replace(/(\.\w+)$/, `_${k}$1`), progreso);

  /** Sube una nota de voz a Audios sin sobrescribir nunca ("Nota … (2).m4a"). */
  const subirAudio = (driveId, carpetaId, nombre, blob) =>
    subirArchivo(driveId, carpetaId, CARPETA_AUDIOS, nombre, blob, (blob.type || 'audio/mp4').split(';')[0], nombreAlternativoAudio);

  /**
   * Procesa una entrada pendiente por fases. Tras cada fase guarda el progreso
   * con `guardarProgreso`, para que un corte de conexión no repita ni pierda nada.
   */
  async function procesarPendiente(p, guardarProgreso) {
    if (!p.fichaId) {
      const f = await buscarFicha(p.driveId, p.carpetaId, p.numero);
      if (!f) throw new Error('No se encuentra la ficha JSON en la carpeta del expediente.');
      p.fichaId = f.id;
      await guardarProgreso(p);
    }
    // 0.º leer la ficha de OneDrive: si la entrada ya está (aunque el PC la haya corregido) o el PC la
    //     descartó, no se sube nada más (lo del PC manda).
    //     (Una nota cuyo audio no ha subido, o una entrada sin texto cuyas fotos no han subido, no puede estar ya.)
    const archivos = [...p.fotos, ...(p.videos || [])];
    const sinIdentificar = (p.audio && !p.audio.ruta) || (!L_limpia(p.entrada.TEXTO) && archivos.length && !archivos.some((f) => f.ruta));
    if (p.fase !== 'registro' && !sinIdentificar) {
      const { obj } = await leerFicha(p.driveId, p.fichaId);
      const borrador = { ...p.entrada, FOTOS: p.fotos.filter((f) => f.ruta).map((f) => ({ ruta: f.ruta })), VIDEOS: (p.videos || []).filter((v) => v.ruta).map((v) => ({ ruta: v.ruta })), ...(p.audio?.ruta ? { AUDIO: p.audio.ruta } : {}) };
      // Descartada en el PC; o es una anulación de una entrada que el PC ya quitó (no hace falta subirla)
      if (estaDescartada(borrador, obj.valores._DESCARTADAS) || (borrador.ANULA && estaDescartada(objetivoDeAnulacion(borrador.ANULA), obj.valores._DESCARTADAS))) { p.descartada = true; p.añadida = 0; p.fase = 'registro'; await guardarProgreso(p); }
      else if (yaEsta(borrador, obj.valores.HISTORIAL)) { p.añadida = 0; p.fase = 'registro'; await guardarProgreso(p); }
      if (obj.valores.EXP_NUMERO) p.expNumero = String(obj.valores.EXP_NUMERO).trim();
    }
    // 1.º el audio (para que el PC encuentre el archivo cuando vea la entrada)
    if (p.fase !== 'registro' && p.audio && !p.audio.ruta) {
      p.audio.ruta = await subirAudio(p.driveId, p.carpetaId, p.audio.nombre, p.audio.blob);
      p.audio.blob = null; // ya está en OneDrive: se quita del móvil
      await guardarProgreso(p);
    }
    // 2.º las fotos
    for (const foto of p.fotos) {
      if (foto.ruta || p.fase === 'registro') continue;
      foto.ruta = await subirFoto(p.driveId, p.carpetaId, foto.nombre, foto.blob);
      foto.blob = null; // ya está en OneDrive: se quita del móvil
      await guardarProgreso(p);
    }
    // 2.º bis los vídeos (por trozos)
    for (const v of p.videos || []) {
      if (v.ruta || p.fase === 'registro') continue;
      v.ruta = await subirVideo(p.driveId, p.carpetaId, v.nombre, v.blob, (x) => opciones.progreso?.(p, v, x));
      v.blob = null;
      await guardarProgreso(p);
    }
    if (p.fase !== 'registro') {
      // 3.º la entrada en la ficha
      const entrada = { ...p.entrada, FOTOS: p.fotos.map((f) => ({ ruta: f.ruta, pie: f.pie || '', sha256: f.sha256, ...(f.marca === true ? { marca: true } : {}) })) };
      if ((p.videos || []).length) entrada.VIDEOS = p.videos.map((v) => ({ ruta: v.ruta, pie: v.pie || '', sha256: v.sha256, marca: v.marca === true }));
      if (p.audio) Object.assign(entrada, { AUDIO: p.audio.ruta, AUDIO_DURACION: p.audio.duracion, AUDIO_SHA256: p.audio.sha256 });
      const r = await añadirAlHistorial(p.driveId, p.fichaId, [entrada]);
      p.añadida = r.añadidas;
      if (!r.añadidas && r.descartadas) p.descartada = true;
      if (r.expNumero) p.expNumero = r.expNumero;
      p.fase = 'registro';
      await guardarProgreso(p);
    }
    const resumen = `${p.entrada.FECHA} ${p.entrada.HORA} · ${p.entrada.LUGAR || (p.entrada.GPS ? 'GPS ' + p.entrada.GPS : 'sin lugar')} · ${p.fotos.length} foto(s)${p.entrada.KM ? ' · ' + p.entrada.KM + ' km' : ''}`;
    const acciones = [];
    const conHuella = (x) => x.ruta + (x.sha256 ? ' · SHA-256 ' + x.sha256 : '');
    for (const f of p.fotos) if (f.ruta) acciones.push(['Foto añadida', conHuella(f)]);
    for (const v of p.videos || []) if (v.ruta) acciones.push(['Vídeo añadido', conHuella(v)]);
    if (p.descartada) {
      acciones.length = 0;
      acciones.push(['Historial: entrada no subida (descartada en el PC)', resumen]);
    } else if (p.audio) {
      const archivo = p.audio.ruta.split('/').pop();
      acciones.push(p.añadida ? ['Nota de voz grabada', archivo + (p.audio.sha256 ? ' · SHA-256 ' + p.audio.sha256 : '')] : ['Nota de voz ya existente (no se duplica)', archivo]);
    } else {
      acciones.push(p.añadida ? ['Historial: entrada añadida', resumen] : ['Historial: entrada ya existente (no se duplica)', resumen]);
    }
    await anotar(p.driveId, p.carpetaId, p.expNumero || p.numero, acciones);
  }

  /**
   * Cambio de un vehículo hecho en el móvil (pestaña Vehículos): sube las fotos nuevas y cambia
   * «Vehículos» de la ficha (no el historial). Lee la ficha justo antes, solo toca los campos que
   * cambió el detective (si el PC cambió el mismo campo, manda el PC) y confirma releyendo.
   * p: { tipo: 'vehiculo', accion, base, pos, cambios, fotos: [{ nombre, blob, pie, sha256, ruta? }], plantilla }
   */
  async function procesarVehiculo(p, guardarProgreso) {
    if (!p.fichaId) {
      const f = await buscarFicha(p.driveId, p.carpetaId, p.numero);
      if (!f) throw new Error('No se encuentra la ficha JSON en la carpeta del expediente.');
      p.fichaId = f.id;
      await guardarProgreso(p);
    }
    if (p.fase !== 'registro') {
      for (const foto of p.fotos || []) {
        if (foto.ruta) continue;
        foto.ruta = await subirFoto(p.driveId, p.carpetaId, foto.nombre, foto.blob);
        foto.blob = null;
        await guardarProgreso(p);
      }
      const op = { accion: p.accion, base: p.base, pos: p.pos, cambios: p.cambios, fotos: (p.fotos || []).map((f) => ({ ruta: f.ruta, pie: f.pie, sha256: f.sha256 })) };
      let r = null;
      for (let i = 0; i < MAX_INTENTOS && !r; i++) {
        const item = await graph.item(p.driveId, p.fichaId);
        const original = await graph.bytes(item);
        const res = cambiarVehiculosBytes(original, op, p.plantilla || []);
        if (res.resultado !== 'aplicado') { r = res; break; }
        try {
          await graph.reemplazarSiNoCambio(p.driveId, item.id, item.eTag, res.bytes, 'application/json');
          // Confirmar releyendo: el vehículo tiene los cambios y las fotos
          const { obj } = await leerFicha(p.driveId, p.fichaId);
          const lista = Array.isArray(obj.valores.DETALLE_VEHICULOS) ? obj.valores.DETALLE_VEHICULOS : [];
          const v = lista[res.indice];
          const ok = v && Object.entries(p.cambios || {}).every(([c, val]) => res.ignorados.includes(c) || String(v[c] ?? '').trim() === (c === 'MATRICULA' ? res.lista[res.indice].MATRICULA : String(val).trim()))
            && op.fotos.every((f) => (Array.isArray(v.FOTOS) ? v.FOTOS : []).some((x) => (x?.ruta ?? x) === f.ruta));
          if (!ok) throw new Error('OneDrive no confirma el cambio del vehículo. Sigue pendiente y se reintentará.');
          r = res;
        } catch (e) {
          if (e.estado === 412 || e.estado === 409) { await espera(500 * (i + 1)); continue; }
          throw e;
        }
      }
      if (!r) throw new Error('La ficha cambia continuamente en OneDrive. Se reintentará más tarde.');
      if (r.resultado === 'no-encontrado') {
        // El vehículo ya no está como lo vio el móvil (el PC lo cambió o lo quitó): no se toca nada
        p.conflicto = true;
        p.error = 'Este vehículo ha cambiado o ya no está en la ficha (lo cambió el PC). No se ha tocado nada: revisa el cambio en la pestaña Vehículos.';
        await guardarProgreso(p);
        const e = new Error(p.error); e.conflicto = true; throw e;
      }
      p.resultado = r.resultado; p.ignorados = r.ignorados; p.nuevo = !!r.nuevo;
      p.matriculaFinal = r.lista?.[r.indice]?.MATRICULA || p.cambios?.MATRICULA || p.base?.MATRICULA || '';
      p.fase = 'registro';
      await guardarProgreso(p);
    }
    const quien = [p.matriculaFinal || 'sin matrícula', [p.cambios?.MARCA || p.base?.MARCA, p.cambios?.MODELO || p.base?.MODELO].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
    const cambiosTxt = Object.entries(p.cambios || {}).filter(([c, v]) => !(p.ignorados || []).includes(c) && String(v).trim() !== String(p.base?.[c] ?? '').trim())
      .map(([c, v]) => `${c}: «${String(p.base?.[c] ?? '').trim()}» → «${String(v).trim()}»`).join('; ');
    const acciones = [];
    const conHuella = (x) => x.ruta + (x.sha256 ? ' · SHA-256 ' + x.sha256 : '');
    for (const f of p.fotos || []) if (f.ruta) acciones.push(['Foto añadida', conHuella(f)]);
    if (p.resultado === 'descartado') acciones.splice(0, acciones.length, ['Vehículo no añadido (descartado en el PC)', quien]);
    else if (p.resultado === 'ya-estaba') acciones.push(['Vehículo sin cambios (ya estaba)', quien]);
    else acciones.push([p.nuevo ? 'Vehículo añadido' : 'Vehículo modificado', quien + (cambiosTxt ? ' · ' + cambiosTxt : '') + ((p.fotos || []).length ? ` · ${(p.fotos || []).length} foto(s)` : '')]);
    if ((p.ignorados || []).length) acciones.push(['Vehículo: cambios no aplicados (manda el PC)', quien + ' · ' + p.ignorados.join(', ')]);
    await anotar(p.driveId, p.carpetaId, p.expNumero || p.numero, acciones);
  }

  return { buscarFicha, leerFicha, añadirAlHistorial, anotar, subirFoto, subirAudio, subirVideo, buscarAudio, procesarPendiente, procesarVehiculo };
}
