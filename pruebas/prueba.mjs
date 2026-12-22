import { readFileSync } from 'node:fs';
// Pruebas con DATOS INVENTADOS. Ejecutar:  node pruebas/prueba.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as L from '../js/logica.js';
import { crearOperaciones } from '../js/operaciones.js';

let ok = 0;
const prueba = async (nombre, fn) => { await fn(); ok++; console.log('  ✔', nombre); };

// ---------- Ficha inventada ----------
const fichaBase = () => ({
  programa: 'Generador de Fichas', version: '5.6', guardado: '2026-11-03T19:08:00',
  valores: {
    EXP_NUMERO: '0440', NOMBRE: 'Ana', APELLIDOS: 'Ejemplo Ficticia',
    DOMICILIO: 'Rúa Inventada 12, 36201 Vigo',
    HISTORIAL: [
      { FECHA: '03/11/2026', HORA: '10:15', LUGAR: 'C/ Inventada 12, Vigo', TEXTO: 'Sale del domicilio.', FOTOS: [] },
    ],
    DETALLE_VEHICULOS: [{ MARCA: 'Marca X', MODELO: 'Modelo Y', MATRICULA: '0000XXX', FOTOS: [{ ruta: 'Imagenes/coche.jpg', pie: '' }] }],
    FOTO_PRINCIPAL: 'C:\\Fotos\\otra.jpg',
    NOTA: 'Emoji 🚗 y comillas "dobles"\ny salto',
  },
});

console.log('Lógica:');
await prueba('lee el nombre de carpeta', () => {
  assert.deepEqual(L.leerNombreCarpeta('0440 - EDP0150 - Ana Ejemplo'), { numero: '0440', edp: 'EDP0150', investigado: 'Ana Ejemplo' });
  assert.equal(L.leerNombreCarpeta('Plantillas'), null);
  for (const n of ['0446 – EDP0163 - Ana Ejemplo', '0446 - EDP 0163 - Ana Ejemplo', '0446-EDP-0163 Ana Ejemplo', '0446 EDP0163 Ana Ejemplo', '0446_EDP0163_Ana Ejemplo'])
    assert.deepEqual(L.leerNombreCarpeta(n), { numero: '0446', edp: 'EDP0163', investigado: n.endsWith('_Ana Ejemplo') ? 'Ana Ejemplo' : 'Ana Ejemplo' }, n);
  assert.equal(L.leerNombreCarpeta('\u200b 0446 - EDP0163 - Ana Ejemplo').numero, '0446');
  assert.deepEqual(L.leerNombreCarpeta('0446 - Ana Ejemplo'), { numero: '0446', edp: '', investigado: 'Ana Ejemplo' });
});
await prueba('reconoce el nombre de la ficha (ó compuesta o no)', () => {
  assert.ok(L.esNombreFicha('Información 0440.json', '440'));
  assert.ok(L.esNombreFicha('Informacio\u0301n 0440.json', '0440'));
  assert.ok(!L.esNombreFicha('Información 0441.json', '0440'));
});
await prueba('fusión: añade solo lo nuevo y no toca el resto', () => {
  const f = fichaBase();
  const nueva = { FECHA: '04/11/2026', HORA: '09:00', LUGAR: 'Praza Ficticia', TEXTO: 'Llega al trabajo.', FOTOS: [] };
  const repetida = { ...f.valores.HISTORIAL[0] };
  const { ficha, añadidas } = L.fusionarHistorial(f, [repetida, nueva, nueva]);
  assert.equal(añadidas, 1);
  assert.equal(ficha.valores.HISTORIAL.length, 2);
  assert.deepEqual({ ...ficha, valores: { ...ficha.valores, HISTORIAL: null } }, { ...f, valores: { ...f.valores, HISTORIAL: null } });
  assert.equal(f.valores.HISTORIAL.length, 1, 'el original no se modifica');
});
await prueba('GPS: formato «42.240612, -8.720700», aparte del lugar', () => {
  assert.equal(L.formatoGPS(42.2406123, -8.7207), '42.240612, -8.720700');
  assert.ok(L.esGPS('42.240612, -8.720700') && !L.esGPS('42.24061, -8.72070') && !L.esGPS('GPS 42.240612, -8.720700'));
  const con = L.normalizarEntrada({ FECHA: '07/11/2026', HORA: '17:00', LUGAR: 'Rúa Ficticia 7, Vigo', GPS: '42.240612, -8.720700', TEXTO: 'x' });
  assert.deepEqual(Object.keys(con), ['FECHA', 'HORA', 'LUGAR', 'GPS', 'TEXTO', 'FOTOS']);
  assert.equal(con.LUGAR, 'Rúa Ficticia 7, Vigo');
  const sin = L.normalizarEntrada({ FECHA: '07/11/2026', HORA: '17:00', LUGAR: '', TEXTO: 'x' });
  assert.deepEqual(Object.keys(sin), ['FECHA', 'HORA', 'LUGAR', 'TEXTO', 'FOTOS'], 'sin GPS no se añade el dato');
  assert.ok(!('GPS' in L.normalizarEntrada({ FECHA: 'a', HORA: 'b', GPS: 'basura', TEXTO: 'x' })));
});
await prueba('rechaza JSON que no son fichas del programa', () => {
  assert.throws(() => L.fusionarHistorial({ programa: 'Otro', valores: {} }, []));
});
await prueba('recoge fotos de toda la ficha', () => {
  const fotos = L.recogerFotos(fichaBase().valores).map((x) => x.ruta);
  assert.deepEqual(fotos.sort(), ['C:\\Fotos\\otra.jpg', 'Imagenes/coche.jpg'].sort());
});

// Comparación con Python real
for (const [indent, ascii] of [[2, true], [4, false], [null, true], [null, false]]) {
  await prueba(`JSON idéntico al de Python (indent=${indent}, ensure_ascii=${ascii})`, () => {
    const py = execFileSync('python3', ['-c',
      `import json,sys; d=json.loads(sys.stdin.read()); sys.stdout.write(json.dumps(d, indent=${indent ?? 'None'}, ensure_ascii=${ascii ? 'True' : 'False'}))`],
    { input: JSON.stringify(fichaBase()) }).toString('utf8');
    assert.equal(L.jsonComoPython(fichaBase(), { sangria: indent ? ' '.repeat(indent) : null, ascii }), py);
  });
}
await prueba('leer + escribir sin cambios = mismos bytes', () => {
  for (const est of [{ bom: true, sangria: '  ', ascii: false, crlf: true, finalNL: true }, { bom: false, sangria: '    ', ascii: true, crlf: false, finalNL: false }]) {
    const b = L.escribirFichaBytes(fichaBase(), est);
    const { obj, estilo } = L.leerFichaBytes(b);
    assert.deepEqual(Buffer.from(L.escribirFichaBytes(obj, estilo)), Buffer.from(b));
  }
});
await prueba('nombre del registro como el PC (0440, 99999)', () => {
  assert.equal(L.nombreRegistro('0440'), 'Registro de actividad 0440.txt');
  assert.equal(L.nombreRegistro('99999'), 'Registro de actividad 99999.txt');
  assert.equal(L.nombreRegistro('440'), 'Registro de actividad 0440.txt');
});
await prueba('registro: igual que el del PC al crearlo; solo añade al final', () => {
  const l1 = L.lineaRegistro({ fecha: '04/11/2026', hora: '09:00:00', ordenador: 'Móvil', usuario: 'Usuario Prueba', accion: 'Prueba', detalle: 'con\ttab' });
  const a = L.anexarRegistro(null, [l1]);
  assert.equal(new TextDecoder().decode(a), 'Fecha\tHora\tOrdenador\tUsuario\tAcción\tDetalle\r\n04/11/2026\t09:00:00\tMóvil\tUsuario Prueba\tPrueba\tcon tab\r\n');
  assert.notEqual(a[0], 0xef, 'sin BOM, como el archivo real del PC');
  const sinFin = new TextEncoder().encode('\ufeffFecha\tHora\r\nlinea vieja');
  const b = L.anexarRegistro(sinFin, [l1]);
  assert.deepEqual(Buffer.from(b.slice(0, sinFin.length)), Buffer.from(sinFin));
  const t = new TextDecoder().decode(b);
  assert.ok(t.endsWith('linea vieja\r\n04/11/2026\t09:00:00\tMóvil\tUsuario Prueba\tPrueba\tcon tab\r\n'));
});

// ---------- OneDrive simulado ----------
function oneDriveFalso() {
  const archivos = new Map(); // ruta -> {id, bytes, eTag, size}
  let n = 0, borrados = 0;
  const carpeta = '0440 - EDP0150 - Ana Ejemplo';
  const poner = (ruta, bytes) => {
    const prev = archivos.get(ruta);
    const it = { id: prev?.id || 'id' + ++n, name: ruta.split('/').pop(), bytes, size: bytes.length, eTag: 'e' + ++n, file: {} };
    archivos.set(ruta, it); return it;
  };
  const porId = (id) => [...archivos.entries()].find(([, v]) => v.id === id);
  const g = {
    antesDeGuardar: null, // para simular que el PC guarda entre medias
    hijos: async () => [...archivos.entries()].filter(([r]) => !r.includes('/')).map(([, v]) => v),
    item: async (_d, id) => ({ ...porId(id)[1] }),
    itemPorRuta: async (_d, _c, rel) => (archivos.has(rel) ? { ...archivos.get(rel) } : null),
    bytes: async (it) => porId(it.id)[1].bytes,
    reemplazarSiNoCambio: async (_d, id, eTag, contenido) => {
      if (g.antesDeGuardar) { const f = g.antesDeGuardar; g.antesDeGuardar = null; await f(); }
      const [ruta, it] = porId(id);
      if (it.eTag !== eTag) { const e = new Error('412'); e.estado = 412; throw e; }
      return poner(ruta, contenido instanceof Uint8Array ? contenido : new Uint8Array(await contenido.arrayBuffer()));
    },
    crearNuevo: async (_d, _c, rel, contenido) => {
      if (archivos.has(rel)) { const e = new Error('409'); e.estado = 409; throw e; }
      return poner(rel, contenido instanceof Uint8Array ? contenido : new Uint8Array(await contenido.arrayBuffer()));
    },
  };
  return { g, archivos, poner, carpeta, borrados: () => borrados };
}

// ---------- Ficha del PC 6.6 con datos que la app no conoce ----------
console.log('Datos del PC que la app no conoce:');
const fichaPC = (historial) => {
  const v = { EXP_NUMERO: '99999', NOMBRE: 'Persona', APELLIDOS: 'Inventada Ñúñez', DATO_FUTURO: { a: [1, 2.5, true, null] } };
  if (historial !== undefined) v.HISTORIAL = historial;
  return { programa: 'Generador de Fichas', version: '6.6', guardado: '2026-11-08T04:00:00', valores: v, OTRO_BLOQUE: 'x' };
};
const entradaPC = (n) => ({ FECHA: '07/11/2026', HORA: `1${n}:00`, LUGAR: 'Rúa Inventada 1, Vigo', GPS: '42.240612, -8.720700', VIA: 'a pie', ordenador: 'PC-PRUEBA',
  TEXTO: `Entrada ${n} del PC «con comillas» y salto\nde línea 🚗`, CAMPO_NUEVO: [1, 2],
  FOTOS: [{ ruta: `Imagenes/Aportaciones/pc${n}.jpg`, pie: 'Pie ñ', giro: 90, tapar: [[0.0, 0.25, 1.0, 0.5], [0.1, 1e-05, 0.3333333333333333, 0.9]], OTRO: 'x' }] });
// Python escribe el original (así 0.0 y 1.0 salen como decimales, igual que en el PC)
const pyFicha = (obj, indent, ascii) => execFileSync('python3', ['-c', `import json,sys
d=json.loads(sys.stdin.read())
def fl(o):
    if isinstance(o, dict): return {k: (fl(v) if k!='tapar' else [[float(x) for x in z] for z in v]) for k,v in o.items()}
    if isinstance(o, list): return [fl(x) for x in o]
    return o
sys.stdout.write(json.dumps(fl(d), indent=${indent ?? 'None'}, ensure_ascii=${ascii ? 'True' : 'False'}))`], { input: JSON.stringify(obj) }).toString('utf8');
const nuevaMovil = [{ FECHA: '08/11/2026', HORA: '05:00', LUGAR: 'Praza Ficticia', GPS: '42.111111, -8.222222', TEXTO: 'Entrada del móvil', FOTOS: [{ ruta: 'Imagenes/Aportaciones/MOVIL_x.jpg', pie: '' }] }];
const comprobarPy = (original, resultado, indent, ascii, nuevas, comparar_formato = true) =>
  assert.equal(execFileSync('python3', ['pruebas/comprobar_python.py'], { input: JSON.stringify({ original, resultado, indent, ascii, nuevas, comparar_formato }) }).toString().trim(), 'ok');

for (const [indent, ascii] of [[4, false], [2, true], [null, true], ['\t', false]]) {
  for (const [nombre, hist] of [['2 entradas', [entradaPC(1), entradaPC(2)]], ['1 entrada', [entradaPC(1)]], ['vacío', []], ['null', null], ['sin HISTORIAL', undefined]]) {
    await prueba(`no toca nada del PC · historial ${nombre} · indent=${JSON.stringify(indent)} ascii=${ascii}`, () => {
      const orig = pyFicha(fichaPC(hist), indent === '\t' ? "'\\t'" : indent, ascii);
      const r = L.añadirAlHistorialBytes(new TextEncoder().encode(orig), nuevaMovil);
      assert.equal(r.añadidas, 1);
      comprobarPy(orig, new TextDecoder().decode(r.bytes), indent, ascii, 1);
      // Repetir no duplica ni cambia un byte
      const r2 = L.añadirAlHistorialBytes(r.bytes, nuevaMovil);
      assert.equal(r2.añadidas, 0);
      assert.deepEqual(Buffer.from(r2.bytes), Buffer.from(r.bytes));
    });
  }
}
await prueba('no toca nada del PC · con BOM, CRLF y salto final', () => {
  const orig = '\ufeff' + pyFicha(fichaPC([entradaPC(1)]), 4, false).replace(/\n/g, '\r\n') + '\r\n';
  const ob = new TextEncoder().encode(orig);
  const r = L.añadirAlHistorialBytes(ob, nuevaMovil);
  const t = new TextDecoder('utf-8', { ignoreBOM: true }).decode(r.bytes);
  assert.ok(t.startsWith('\ufeff') && t.endsWith('}\r\n') && !/[^\r]\n/.test(t), 'mantiene BOM y CRLF');
  // Todo lo anterior a la inserción es idéntico byte a byte, y todo lo posterior también
  const ia = orig.lastIndexOf('}\r\n        ]'); // fin de la última entrada del PC
  assert.ok(ia > 0);
  assert.equal(t.slice(0, ia + 1), orig.slice(0, ia + 1));
  assert.equal(t.slice(t.length - (orig.length - ia - 1)), orig.slice(ia + 1));
  const limpio = (x) => x.slice(1).replace(/\r\n/g, '\n').replace(/\n$/, '');
  comprobarPy(limpio(orig), limpio(t), 4, false, 1);
});
await prueba('JSON escrito a mano (formato raro): solo se inserta, nada más cambia', () => {
  const orig = '{"valores":{"HISTORIAL":[ {"FECHA":"01/11/2026","HORA":"09:00","TEXTO":"a","FOTOS":[{"ruta":"x.jpg","giro":270,"tapar":[[0.0,0.0,1.0,1.0]]}]} ],"EXP_NUMERO":"99999"},"programa":"Generador de Fichas"}';
  const r = L.añadirAlHistorialBytes(new TextEncoder().encode(orig), nuevaMovil);
  const t = new TextDecoder().decode(r.bytes);
  const corte = orig.indexOf('} ]') + 1;
  assert.equal(t.slice(0, corte), orig.slice(0, corte));
  assert.equal(t.slice(-(orig.length - corte)), orig.slice(corte));
  comprobarPy(orig, t, null, true, 1, false);
});
await prueba('se niega a tocar fichas con historial raro o que no son del programa', () => {
  assert.throws(() => L.añadirAlHistorialBytes(new TextEncoder().encode('{"programa":"Generador de Fichas","valores":{"HISTORIAL":"texto"}}'), nuevaMovil));
  assert.throws(() => L.añadirAlHistorialBytes(new TextEncoder().encode('{"programa":"Otro","valores":{}}'), nuevaMovil));
});

console.log('OneDrive simulado:');
const estiloPC = { bom: false, sangria: '    ', ascii: false, crlf: false, finalNL: false };

await prueba('el PC guarda mientras el móvil fusiona → se reintenta y no se pierde nada', async () => {
  const od = oneDriveFalso();
  const fichaIt = od.poner('Información 0440.json', L.escribirFichaBytes(fichaBase(), estiloPC));
  const op = crearOperaciones(od.g, { ordenador: 'Móvil', usuario: 'Usuario Prueba' });
  od.g.antesDeGuardar = async () => {
    const f = fichaBase();
    f.valores.TELEFONO = '600000000';
    f.valores.HISTORIAL[0].FOTOS = [{ ruta: 'Imagenes/x.jpg', pie: '', giro: 180, tapar: [[0.5, 0.5, 0.75, 0.75]] }];
    f.valores.HISTORIAL.push({ FECHA: '04/11/2026', HORA: '08:00', LUGAR: '', TEXTO: 'Entrada del PC', FOTOS: [] });
    od.poner('Información 0440.json', L.escribirFichaBytes(f, estiloPC));
  };
  const r = await op.añadirAlHistorial('d', fichaIt.id, [{ FECHA: '04/11/2026', HORA: '09:30', LUGAR: 'Lugar inventado', TEXTO: 'Entrada del móvil', FOTOS: [] }]);
  assert.deepEqual(r, { añadidas: 1, descartadas: 0, expNumero: '0440' });
  const { obj, estilo } = L.leerFichaBytes(od.archivos.get('Información 0440.json').bytes);
  assert.equal(obj.valores.TELEFONO, '600000000', 'se conserva el cambio del PC');
  assert.deepEqual(obj.valores.HISTORIAL[0].FOTOS[0], { ruta: 'Imagenes/x.jpg', pie: '', giro: 180, tapar: [[0.5, 0.5, 0.75, 0.75]] });
  assert.deepEqual(obj.valores.HISTORIAL.map((e) => e.TEXTO), ['Sale del domicilio.', 'Entrada del PC', 'Entrada del móvil']);
  assert.equal(estilo.sangria, '    ');
});

await prueba('pendiente completo: foto + entrada + registro, y repetir no duplica', async () => {
  const od = oneDriveFalso();
  od.poner('Información 0440.json', L.escribirFichaBytes(fichaBase(), estiloPC));
  const op = crearOperaciones(od.g, { ordenador: 'Móvil', usuario: 'Usuario Prueba' });
  const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' });
  const p = { id: 'p1', driveId: 'd', carpetaId: 'c', numero: '0440', fichaId: null, fase: 'fotos',
    entrada: { FECHA: '04/11/2026', HORA: '11:45', LUGAR: 'Calle Ficticia 3, Vigo', TEXTO: 'Vehículo aparcado.' },
    fotos: [{ nombre: 'MOVIL_20261104_114500_abcd.jpg', blob, pie: 'Coche' }] };
  await op.procesarPendiente(p, async () => {});
  // Simula un corte justo antes de borrar de la cola: se vuelve a procesar
  const p2 = { ...p, id: 'p1', fichaId: null, fase: 'fotos', fotos: [{ nombre: 'MOVIL_20261104_114500_abcd.jpg', blob, pie: 'Coche' }] };
  await op.procesarPendiente(p2, async () => {});
  const { obj } = L.leerFichaBytes(od.archivos.get('Información 0440.json').bytes);
  assert.equal(obj.valores.HISTORIAL.length, 2, 'no se duplica');
  assert.deepEqual(obj.valores.HISTORIAL[1].FOTOS, [{ ruta: 'Imagenes/Aportaciones/MOVIL_20261104_114500_abcd.jpg', pie: 'Coche' }]);
  assert.ok(od.archivos.has('Imagenes/Aportaciones/MOVIL_20261104_114500_abcd.jpg'));
  assert.equal([...od.archivos.keys()].filter((k) => k.includes('MOVIL')).length, 1, 'la foto no se sube dos veces');
  const reg = new TextDecoder('utf-8', { ignoreBOM: true }).decode(od.archivos.get('Registro de actividad 0440.txt').bytes);
  assert.ok(reg.startsWith('Fecha\tHora\tOrdenador\tUsuario\tAcción\tDetalle\r\n'));
  assert.equal(reg.split('\r\n').filter((l) => l.includes('\tMóvil\t')).length, 3, 'foto + entrada; en el reintento solo «ya existente» (la foto ni se intenta)');
  assert.ok(reg.includes('ya existente (no se duplica)'));
});

await prueba('nota de voz: primero el audio, luego la entrada; nombre repetido → (2); registro «Nota de voz grabada»', async () => {
  const od = oneDriveFalso();
  od.poner('Información 0440.json', L.escribirFichaBytes(fichaBase(), estiloPC));
  od.poner('Audios/Nota 2026-11-03 10-42-15.webm', new Uint8Array([9])); // ya existe otro audio con ese nombre
  const orden = [];
  const crear = od.g.crearNuevo, reemplazar = od.g.reemplazarSiNoCambio;
  od.g.crearNuevo = async (...a) => { orden.push(a[2]); return crear(...a); };
  od.g.reemplazarSiNoCambio = async (...a) => { orden.push('ficha/registro'); return reemplazar(...a); };
  const op = crearOperaciones(od.g, { ordenador: 'Móvil', usuario: 'Usuario Prueba' });
  const audio = new Blob([new Uint8Array(500)], { type: 'audio/webm;codecs=opus' });
  const p = { id: 'v1', driveId: 'd', carpetaId: 'c', numero: '0440', fichaId: null, fase: 'fotos',
    entrada: { FECHA: '03/11/2026', HORA: '10:42', LUGAR: 'C/ Inventada 12, Vigo', GPS: '42.240630, -8.720710', TEXTO: '' },
    audio: { nombre: 'Nota 2026-11-03 10-42-15.webm', blob: audio, duracion: 23.4 },
    fotos: [{ nombre: 'MOVIL_x.jpg', blob: new Blob([new Uint8Array([1])], { type: 'image/jpeg' }), pie: '' }] };
  await op.procesarPendiente(p, async () => {});
  assert.deepEqual(orden.slice(0, 2), ['Audios/Nota 2026-11-03 10-42-15.webm', 'Audios/Nota 2026-11-03 10-42-15 (2).webm'], 'lo primero es el audio (el nombre existe → (2))');
  assert.ok(orden.indexOf('Imagenes/Aportaciones/MOVIL_x.jpg') > 1 && orden.indexOf('ficha/registro') > orden.indexOf('Imagenes/Aportaciones/MOVIL_x.jpg'), 'después la foto y al final la ficha: ' + orden);
  assert.deepEqual([...od.archivos.get('Audios/Nota 2026-11-03 10-42-15.webm').bytes], [9], 'el otro audio no se toca');
  const { obj } = L.leerFichaBytes(od.archivos.get('Información 0440.json').bytes);
  const e = obj.valores.HISTORIAL.at(-1);
  assert.deepEqual(e, { FECHA: '03/11/2026', HORA: '10:42', LUGAR: 'C/ Inventada 12, Vigo', GPS: '42.240630, -8.720710', TEXTO: '',
    FOTOS: [{ ruta: 'Imagenes/Aportaciones/MOVIL_x.jpg', pie: '' }], AUDIO: 'Audios/Nota 2026-11-03 10-42-15 (2).webm', AUDIO_ESTADO: 'pendiente', AUDIO_DURACION: 23.4, ordenador: 'Móvil' });
  assert.equal(p.audio.blob, null, 'la copia del móvil se suelta tras subir');
  const reg = new TextDecoder().decode(od.archivos.get('Registro de actividad 0440.txt').bytes);
  assert.ok(reg.includes('\tMóvil\tUsuario Prueba\tNota de voz grabada\tNota 2026-11-03 10-42-15 (2).webm\r\n'), reg);
  // Reintento completo (como si se hubiera cortado antes de quitarla de la cola): no duplica nada
  p.fase = 'fotos';
  await op.procesarPendiente(p, async () => {});
  const { obj: o2 } = L.leerFichaBytes(od.archivos.get('Información 0440.json').bytes);
  assert.equal(o2.valores.HISTORIAL.length, obj.valores.HISTORIAL.length);
  assert.equal([...od.archivos.keys()].filter((k) => k.startsWith('Audios/')).length, 2);
});

await prueba('subida incompleta: no se suelta la copia del móvil ni se añade la entrada', async () => {
  const od = oneDriveFalso();
  od.poner('Información 0440.json', L.escribirFichaBytes(fichaBase(), estiloPC));
  const crear = od.g.crearNuevo;
  od.g.crearNuevo = async (d, c, rel, contenido, t) => crear(d, c, rel, new Uint8Array((await contenido.arrayBuffer()).slice(0, 10)), t); // llega a medias
  const op = crearOperaciones(od.g, { ordenador: 'Móvil', usuario: 'U' });
  const audio = new Blob([new Uint8Array(500)], { type: 'audio/webm' });
  const p = { id: 'v2', driveId: 'd', carpetaId: 'c', numero: '0440', fichaId: null, fase: 'fotos',
    entrada: { FECHA: '12/11/2026', HORA: '10:45', LUGAR: '', TEXTO: '' }, audio: { nombre: 'Nota 2026-11-12 10-45-16.webm', blob: audio, duracion: 5 }, fotos: [] };
  await assert.rejects(op.procesarPendiente(p, async () => {}), /no ha quedado completo/);
  assert.equal(p.audio.blob, audio, 'la copia sigue en el móvil');
  assert.ok(!p.audio.ruta);
  const { obj } = L.leerFichaBytes(od.archivos.get('Información 0440.json').bytes);
  assert.equal(obj.valores.HISTORIAL.length, 1, 'no se añade la entrada sin audio');
  // Al reintentar con buena conexión: la subida a medias se queda (nunca se borra) y el audio va como (2)
  od.g.crearNuevo = crear;
  await op.procesarPendiente(p, async () => {});
  assert.equal(p.audio.ruta, 'Audios/Nota 2026-11-12 10-45-16 (2).webm');
  assert.equal(od.archivos.get('Audios/Nota 2026-11-12 10-45-16 (2).webm').bytes.length, 500);
  assert.ok(od.archivos.has('Audios/Nota 2026-11-12 10-45-16.webm'));
});

await prueba('solo deja de estar pendiente si al releer OneDrive la entrada está dentro', async () => {
  const od = oneDriveFalso();
  od.poner('Información 0440.json', L.escribirFichaBytes(fichaBase(), estiloPC));
  const reemplazar = od.g.reemplazarSiNoCambio;
  od.g.reemplazarSiNoCambio = async (d, id, eTag, contenido) => ({ id, eTag }); // OneDrive dice «vale» pero no guarda nada
  const op = crearOperaciones(od.g, { ordenador: 'Móvil', usuario: 'U' });
  const p = { id: 'c1', driveId: 'd', carpetaId: 'c', numero: '0440', fichaId: null, fase: 'fotos', entrada: { FECHA: '12/11/2026', HORA: '11:36', LUGAR: 'x', TEXTO: 'Finaliza servicio.' }, fotos: [] };
  await assert.rejects(op.procesarPendiente(p, async () => {}), /no confirma/);
  assert.notEqual(p.fase, 'registro', 'sigue pendiente');
  od.g.reemplazarSiNoCambio = reemplazar;
  await op.procesarPendiente(p, async () => {});
  const { obj } = L.leerFichaBytes(od.archivos.get('Información 0440.json').bytes);
  assert.equal(obj.valores.HISTORIAL.filter((e) => e.TEXTO === 'Finaliza servicio.').length, 1);
});
await prueba('entrada descartada en el PC: no se sube ni la foto ni la entrada, y se anota', async () => {
  const od = oneDriveFalso();
  const f = fichaBase(); f.valores._DESCARTADAS = [['h', '12/11/2026', '11:36', 'Finaliza servicio.']];
  od.poner('Información 0440.json', L.escribirFichaBytes(f, estiloPC));
  const antes = Buffer.from(od.archivos.get('Información 0440.json').bytes);
  const op = crearOperaciones(od.g, { ordenador: 'Móvil', usuario: 'U' });
  const p = { id: 'c2', driveId: 'd', carpetaId: 'c', numero: '0440', fichaId: null, fase: 'fotos', entrada: { FECHA: '12/11/2026', HORA: '11:36', LUGAR: 'x', TEXTO: 'Finaliza servicio.' },
    fotos: [{ nombre: 'MOVIL_z.jpg', blob: new Blob([new Uint8Array([1])], { type: 'image/jpeg' }), pie: '' }] };
  await op.procesarPendiente(p, async () => {});
  assert.deepEqual(Buffer.from(od.archivos.get('Información 0440.json').bytes), antes, 'la ficha no se toca');
  assert.ok(!od.archivos.has('Imagenes/Aportaciones/MOVIL_z.jpg'), 'la foto no se sube');
  assert.ok(new TextDecoder().decode(od.archivos.get('Registro de actividad 0440.txt').bytes).includes('entrada no subida (descartada en el PC)'));
});

await prueba('entrada solo con foto: se sube aunque ya haya otra sin texto en ese minuto', async () => {
  const od = oneDriveFalso();
  const f = fichaBase(); f.valores.HISTORIAL.push({ FECHA: '20/11/2026', HORA: '07:05', LUGAR: '', TEXTO: '', FOTOS: [{ ruta: 'Imagenes/Aportaciones/MOVIL_otra.jpg', pie: '' }] });
  od.poner('Información 0440.json', L.escribirFichaBytes(f, estiloPC));
  const op = crearOperaciones(od.g, { ordenador: 'Móvil', usuario: 'U' });
  const p = { id: 'f1', driveId: 'd', carpetaId: 'c', numero: '0440', fichaId: null, fase: 'fotos', entrada: { FECHA: '20/11/2026', HORA: '07:05', LUGAR: '', TEXTO: '' },
    fotos: [{ nombre: 'MOVIL_nueva.jpg', blob: new Blob([new Uint8Array([1, 2])], { type: 'image/jpeg' }), pie: '' }] };
  await op.procesarPendiente(p, async () => {});
  const { obj } = L.leerFichaBytes(od.archivos.get('Información 0440.json').bytes);
  assert.deepEqual(obj.valores.HISTORIAL.at(-1).FOTOS, [{ ruta: 'Imagenes/Aportaciones/MOVIL_nueva.jpg', pie: '' }]);
  assert.equal(obj.valores.HISTORIAL.length, 3);
});

await prueba('vídeo y fotos con su huella: se suben a Videos/ e Imagenes/, y la huella queda en la ficha y en el registro', async () => {
  const od = oneDriveFalso();
  od.poner('Información 0440.json', L.escribirFichaBytes(fichaBase(), estiloPC));
  const op = crearOperaciones(od.g, { ordenador: 'Móvil', usuario: 'U' });
  const vid = new Blob([new Uint8Array(5000)], { type: 'video/mp4' }), fot = new Blob([new Uint8Array([7, 7])], { type: 'image/jpeg' });
  const hv = await L.huellaSha256(vid), hf = await L.huellaSha256(fot);
  const p = { id: 'vv', driveId: 'd', carpetaId: 'c', numero: '0440', fichaId: null, fase: 'fotos', entrada: { FECHA: '27/11/2026', HORA: '10:00', LUGAR: '', TEXTO: '' },
    fotos: [{ nombre: 'MOVIL_f.jpg', blob: fot, pie: '', sha256: hf }], videos: [{ nombre: 'MOVIL_v.mp4', blob: vid, pie: 'Sale', sha256: hv }] };
  await op.procesarPendiente(p, async () => {});
  const { obj } = L.leerFichaBytes(od.archivos.get('Información 0440.json').bytes);
  const e = obj.valores.HISTORIAL.at(-1);
  assert.deepEqual(e.FOTOS, [{ ruta: 'Imagenes/Aportaciones/MOVIL_f.jpg', pie: '', sha256: hf }]);
  assert.deepEqual(e.VIDEOS, [{ ruta: 'Videos/MOVIL_v.mp4', pie: 'Sale', sha256: hv }]);
  assert.equal(od.archivos.get('Videos/MOVIL_v.mp4').bytes.length, 5000);
  const reg = new TextDecoder().decode(od.archivos.get('Registro de actividad 0440.txt').bytes);
  assert.ok(reg.includes('Vídeo añadido\tVideos/MOVIL_v.mp4 · SHA-256 ' + hv) && reg.includes('Foto añadida\tImagenes/Aportaciones/MOVIL_f.jpg · SHA-256 ' + hf), reg);
});

await prueba('una foto distinta con el mismo nombre no se sobrescribe', async () => {
  const od = oneDriveFalso();
  od.poner('Imagenes/Aportaciones/X.jpg', new Uint8Array([9]));
  const op = crearOperaciones(od.g, { ordenador: 'Móvil', usuario: 'U' });
  const r = await op.subirFoto('d', 'c', 'X.jpg', new Blob([new Uint8Array([1, 2])]));
  assert.equal(r, 'Imagenes/Aportaciones/X_2.jpg');
  assert.deepEqual([...od.archivos.get('Imagenes/Aportaciones/X.jpg').bytes], [9]);
});

// ---------- Notas de voz ----------
console.log('Notas de voz:');
await prueba('entrada de nota de voz con el formato pedido', () => {
  const e = L.normalizarEntrada({ FECHA: '03/11/2026', HORA: '10:42', LUGAR: 'C/ Inventada 12, Vigo', GPS: '42.240630, -8.720710', TEXTO: '',
    AUDIO: 'Audios/Nota 2026-11-03 10-42-15.m4a', AUDIO_DURACION: 23.4321, FOTOS: [] });
  assert.deepEqual(e, { FECHA: '03/11/2026', HORA: '10:42', LUGAR: 'C/ Inventada 12, Vigo', GPS: '42.240630, -8.720710', TEXTO: '', FOTOS: [],
    AUDIO: 'Audios/Nota 2026-11-03 10-42-15.m4a', AUDIO_ESTADO: 'pendiente', AUDIO_DURACION: 23.4, ordenador: 'Móvil' });
  assert.ok(!('ordenador' in L.normalizarEntrada({ FECHA: 'a', HORA: 'b', TEXTO: 'x' })), 'las entradas normales siguen igual');
  assert.equal(L.nombreNotaVoz(new Date(2026, 10, 3, 10, 42, 15), 'm4a'), 'Nota 2026-11-03 10-42-15.m4a');
  assert.equal(L.nombreAlternativoAudio('Nota 2026-11-03 10-42-15.webm', 3), 'Nota 2026-11-03 10-42-15 (3).webm');
  assert.deepEqual(L.elegirFormatoAudio((t) => t.startsWith('audio/webm')), { tipo: 'audio/webm;codecs=opus', ext: 'webm' });
  assert.deepEqual(L.elegirFormatoAudio(() => true), { tipo: 'audio/mp4;codecs=mp4a.40.2', ext: 'm4a' });
  assert.equal(L.elegirFormatoAudio((t) => t === 'audio/mp4' || t.startsWith('audio/webm')).ext, 'webm', 'sin AAC → WebM/Opus');
  assert.equal(L.extensionAudio('audio/mp4;codecs=mp4a.40.2'), 'm4a');
  assert.equal(L.extensionAudio('audio/webm;codecs=opus'), 'webm');
});
await prueba('dos notas en el mismo minuto se añaden las dos; repetir no duplica', () => {
  const n1 = { FECHA: '03/11/2026', HORA: '10:42', LUGAR: '', TEXTO: '', AUDIO: 'Audios/Nota 2026-11-03 10-42-15.m4a' };
  const n2 = { ...n1, AUDIO: 'Audios/Nota 2026-11-03 10-42-50.m4a' };
  const orig = new TextEncoder().encode(JSON.stringify(fichaPC([entradaPC(1)]), null, 4));
  const r = L.añadirAlHistorialBytes(orig, [n1, n2]);
  assert.equal(r.añadidas, 2);
  assert.equal(L.añadirAlHistorialBytes(r.bytes, [n1, n2]).añadidas, 0);
});
await prueba('si el PC ya transcribió y dividió la nota, un reintento del móvil no la vuelve a añadir', () => {
  const ruta = 'Audios/Nota 2026-11-03 10-42-15.m4a';
  const transcritas = [
    { FECHA: '03/11/2026', HORA: '10:42', LUGAR: 'X', TEXTO: 'Sale del portal.', FOTOS: [], AUDIO: ruta, AUDIO_ESTADO: 'transcrito', ordenador: 'PC' },
    { FECHA: '03/11/2026', HORA: '10:55', LUGAR: 'X', TEXTO: 'Entra en 4821 KLM.', FOTOS: [], AUDIO: ruta, AUDIO_ESTADO: 'transcrito', ordenador: 'PC' }];
  const orig = new TextEncoder().encode(JSON.stringify(fichaPC(transcritas), null, 4));
  const r = L.añadirAlHistorialBytes(orig, [{ FECHA: '03/11/2026', HORA: '10:42', LUGAR: '', TEXTO: '', AUDIO: ruta }]);
  assert.equal(r.añadidas, 0);
  assert.deepEqual(Buffer.from(r.bytes), Buffer.from(orig), 'no se toca nada');
});

console.log('Lo del PC manda (_DESCARTADAS):');
await prueba('clave de _DESCARTADAS como la del PC (60 caracteres, espacios normalizados, + audio)', () => {
  const largo = 'El  investigado\n sale ' + 'x'.repeat(80) + ' 🚗';
  assert.deepEqual(L.claveDescartada({ FECHA: '12/11/2026', HORA: '11:36', TEXTO: largo }), ['h', '12/11/2026', '11:36', ('El investigado sale ' + 'x'.repeat(80)).slice(0, 60)]);
  assert.deepEqual(L.claveDescartada({ FECHA: '12/11/2026', HORA: '10:45', TEXTO: '', AUDIO: 'Audios\\Nota 2026-11-12 10-45-16.m4a' }), ['h', '12/11/2026', '10:45', '', 'Audios/Nota 2026-11-12 10-45-16.m4a']);
  const e = { FECHA: '12/11/2026', HORA: '11:36', TEXTO: 'Finaliza  servicio de vigilancia y seguimiento.' };
  assert.ok(L.estaDescartada(e, [['h', '12/11/2026', '11:36', 'Finaliza servicio de vigilancia y seguimiento.']]));
  assert.ok(L.estaDescartada(e, ['["h", "12/11/2026", "11:36", "Finaliza servicio de vigilancia y seguimiento."]']), 'también si viene como texto');
  assert.ok(!L.estaDescartada(e, [['h', '12/11/2026', '11:37', 'Finaliza servicio de vigilancia y seguimiento.']]));
  assert.ok(!L.estaDescartada({ ...e, TEXTO: '' }, [['h', '12/11/2026', '11:36', '', 'Audios/otra.m4a']]), 'la descartada era otra nota de voz');
  assert.ok(!L.estaDescartada(e, undefined) && !L.estaDescartada(e, []));
  // Formato real del programa 7.x: un apartado por campo, claves como texto JSON, en MAYÚSCULAS y sin espacios
  const real = { GALERIA_INVESTIGADO: ['["ruta", "IMAGENES/APORTACIONES/FOTOINVENTADA.JPG"]'],
    HISTORIAL: ['["h", "12/11/2026", "11:36", "FINALIZASERVICIODEVIGILANCIAYSEGUIMIENTO."]'] };
  assert.ok(L.estaDescartada(e, real), 'reconoce el formato real');
  const entradaLarga = { FECHA: '12/11/2026', HORA: '09:12', TEXTO: 'El investigado se hace a un lado justo antes de llegar a la rotonda, se detiene con el vehículo en marcha y espera.' };
  const clave60 = ('["h", "12/11/2026", "09:12", "' + Array.from(entradaLarga.TEXTO).slice(0, 60).join('').toUpperCase().replace(/\s+/g, '') + '"]');
  assert.ok(L.estaDescartada(entradaLarga, { HISTORIAL: [clave60] }), 'texto largo recortado a 60 caracteres');
  assert.ok(!L.estaDescartada({ ...entradaLarga, HORA: '09:13' }, { HISTORIAL: [clave60] }));
  assert.ok(!L.estaDescartada(e, { GALERIA_INVESTIGADO: real.GALERIA_INVESTIGADO }), 'lo de otros campos no cuenta');
});
await prueba('no se sube lo descartado en el PC; _DESCARTADAS se conserva tal cual', () => {
  const desc = [['h', '12/11/2026', '11:36', 'Finaliza servicio de vigilancia y seguimiento.'], ['h', '01/01/2026', '00:00', 'otra', 'Audios/x.m4a']];
  const f = fichaPC([entradaPC(1)]); f.valores._DESCARTADAS = desc;
  const orig = pyFicha(f, 4, false);
  const r = L.añadirAlHistorialBytes(new TextEncoder().encode(orig), [{ FECHA: '12/11/2026', HORA: '11:36', LUGAR: 'x', TEXTO: 'Finaliza servicio de vigilancia y seguimiento.' }]);
  assert.equal(r.añadidas, 0); assert.equal(r.descartadas, 1);
  assert.equal(new TextDecoder().decode(r.bytes), orig, 'no se toca nada');
  const r2 = L.añadirAlHistorialBytes(new TextEncoder().encode(orig), nuevaMovil);
  comprobarPy(orig, new TextDecoder().decode(r2.bytes), 4, false, 1);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(r2.bytes)).valores._DESCARTADAS, desc);
});
await prueba('si el PC corrigió el texto de una entrada del móvil, no se vuelve a subir la versión vieja', () => {
  const corregida = { FECHA: '12/11/2026', HORA: '11:30', LUGAR: 'Corregido', TEXTO: 'Texto corregido en el PC', FOTOS: [{ ruta: 'Imagenes/Aportaciones/MOVIL_20261112_112800_ab12.jpg', pie: '' }] };
  const orig = new TextEncoder().encode(JSON.stringify(fichaPC([corregida]), null, 4));
  const vieja = { FECHA: '12/11/2026', HORA: '11:28', LUGAR: 'x', TEXTO: 'Texto original del móvil', FOTOS: [{ ruta: 'Imagenes/Aportaciones/MOVIL_20261112_112800_ab12.jpg', pie: '' }] };
  assert.equal(L.añadirAlHistorialBytes(orig, [vieja]).añadidas, 0, 'la reconoce por su foto');
});

console.log('Km del coche y entradas solo con foto:');
await prueba('km: solo cifras, como texto; si no se anota, no se pone', () => {
  for (const [ent, sal] of [['84120', '84120'], ['84.120', '84120'], [' 84 120 km', '84120'], ['84120,5', '84120'], ['84.120 Km.', '84120'], ['', ''], ['   ', '']])
    assert.deepEqual(L.limpiarKM(ent), { km: sal }, ent);
  for (const malo of ['abc', '84-120', '12345678', '8.4e4']) assert.ok(L.limpiarKM(malo).error, malo);
  assert.equal(L.formatoKM('84120'), '84.120'); assert.equal(L.formatoKM('1234567'), '1.234.567'); assert.equal(L.formatoKM('950'), '950');
  const e = L.normalizarEntrada({ FECHA: '20/11/2026', HORA: '07:00', LUGAR: 'C/ Inventada 12, Vigo', GPS: '42.240630, -8.720710', TEXTO: 'Se inicia servicio.', FOTOS: [], KM: '84.120' });
  assert.deepEqual(e, { FECHA: '20/11/2026', HORA: '07:00', LUGAR: 'C/ Inventada 12, Vigo', GPS: '42.240630, -8.720710', TEXTO: 'Se inicia servicio.', FOTOS: [], KM: '84120', ordenador: 'Móvil' });
  assert.deepEqual(Object.keys(L.normalizarEntrada({ FECHA: 'a', HORA: 'b', TEXTO: 'Finaliza servicio.', KM: '' })), ['FECHA', 'HORA', 'LUGAR', 'TEXTO', 'FOTOS'], 'sin km: como siempre');
  const i1 = { FECHA: '21/11/2026', HORA: '07:00', TEXTO: 'Se inicia servicio.', KM: '84120' };
  assert.notEqual(L.claveEntrada(i1), L.claveEntrada({ ...i1, KM: '84125' }), 'distintos km → distintas');
  assert.equal(L.claveEntrada(i1), L.claveEntrada({ ...i1, KM: '84.120' }), 'mismos km escritos distinto → la misma');
});
await prueba('dos entradas solo con foto en el mismo minuto se añaden las dos (y no se duplican)', () => {
  const f1 = { FECHA: '20/11/2026', HORA: '07:05', LUGAR: '', TEXTO: '', FOTOS: [{ ruta: 'Imagenes/Aportaciones/MOVIL_1.jpg', pie: '' }] };
  const f2 = { ...f1, FOTOS: [{ ruta: 'Imagenes/Aportaciones/MOVIL_2.jpg', pie: '' }] };
  const orig = new TextEncoder().encode(JSON.stringify(fichaPC([entradaPC(1)]), null, 4));
  const r = L.añadirAlHistorialBytes(orig, [f1, f2]);
  assert.equal(r.añadidas, 2);
  assert.equal(L.añadirAlHistorialBytes(r.bytes, [f2, f1]).añadidas, 0);
  assert.equal(JSON.parse(new TextDecoder().decode(r.bytes)).valores.HISTORIAL.at(-1).TEXTO, '');
});

console.log('Conflictos, servicio abierto y matrículas:');
await prueba('detecta las copias en conflicto de OneDrive (y no la ficha buena)', () => {
  assert.deepEqual(L.copiasEnConflicto(['Información 0439.json', 'Información 0439-DESKTOP-0851N1F.json', 'Registro de actividad 0439.txt',
    'Registro de actividad 0439-DESKTOP-0851N1F.txt', 'Informacio\u0301n 0439-PC-2.json', 'Imagenes', 'Contrato 0439.pdf']).length, 3);
  assert.deepEqual(L.copiasEnConflicto(['Información 0439.json', 'Registro de actividad 0439.txt']), []);
});
await prueba('servicio abierto: inicio sin fin (hoy o ayer); se cierra con el fin', () => {
  const hoy = new Date(2026, 10, 21, 9, 0);
  const ini = { FECHA: '21/11/2026', HORA: '07:00', TEXTO: 'Se inicia servicio.', KM: '84120' };
  const fin = { FECHA: '21/11/2026', HORA: '10:00', TEXTO: 'Finaliza servicio y seguimiento sin haber localizado al investigado.' };
  assert.equal(L.servicioAbierto([ini], hoy), ini);
  assert.equal(L.servicioAbierto([ini, fin], hoy), null);
  assert.equal(L.servicioAbierto([fin, ini], hoy), null, 'manda la hora, no el orden');
  assert.equal(L.servicioAbierto([{ ...ini, FECHA: '20/11/2026', HORA: '22:00' }], hoy)?.HORA, '22:00', 'servicio de noche: ayer');
  assert.equal(L.servicioAbierto([{ ...ini, FECHA: '18/11/2026' }], hoy), null, 'uno olvidado de hace días no molesta');
  const finMismoMinuto = { ...fin, HORA: '07:00' };
  assert.equal(L.servicioAbierto([ini, finMismoMinuto], hoy), null, 'a igual hora, vale el último añadido');
});
await prueba('matrículas de la ficha, sin repetir, y se insertan con espacios', () => {
  const base = (xs) => xs.map(({ matricula, detalle, de }) => (de ? { matricula, detalle, de } : { matricula, detalle }));
  const m = base(L.matriculasDeFicha({ DETALLE_VEHICULOS: [{ MARCA: 'Marca X', MODELO: 'Modelo Y', MATRICULA: '0000xxx', COLOR: 'Gris' }, { MATRICULA: '0000 XXX' }, { MARCA: 'Sin matrícula' }, { MATRICULA: '1111YYY' }] }));
  assert.deepEqual(m, [{ matricula: '0000XXX', detalle: 'Marca X Modelo Y · Gris' }, { matricula: '1111YYY', detalle: '' }]);
  assert.deepEqual(L.matriculasDeFicha({}), []);
  const conFam = base(L.matriculasDeFicha({ DETALLE_VEHICULOS: [{ MATRICULA: '0000XXX' }],
    OTROS_FAMILIARES: [{ RELACION: 'Hermana', NOMBRE: 'Berta', VEHICULO: 'Seat Ibiza 1234 BCD gris' }, { RELACION: 'Padre', VEHICULO: '0000 xxx' }, { NOMBRE: 'Sin coche', VEHICULO: '' }, { RELACION: 'Amigo/a', VEHICULO: 'Moto roja' }] }));
  assert.deepEqual(conFam, [{ matricula: '0000XXX', detalle: '' }, { matricula: '1234 BCD', detalle: 'Seat Ibiza gris', de: 'Hermana · Berta' }, { matricula: 'MOTO ROJA', detalle: '', de: 'Amigo/a' }]);
  assert.equal(L.insertarEnTexto('Sube al vehículo', 16, '0000XXX').texto, 'Sube al vehículo 0000XXX ');
  assert.equal(L.insertarEnTexto('Sube al  y se va', 8, '0000XXX').texto, 'Sube al 0000XXX y se va');
});

console.log('Hora de la foto y resumen del día:');
const leerBuf = (n) => { const b = readFileSync(new URL('./' + n, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
await prueba('lee la hora en que se hizo la foto y su GPS (EXIF), sin sacar la foto del móvil', () => {
  const r = L.leerExif(leerBuf('foto_exif_inventada.jpg'));
  assert.equal(L.fechaES(r.fecha) + ' ' + L.horaSegES(r.fecha), '20/11/2026 09:12:05', 'DateTimeOriginal (no la fecha de edición)');
  assert.equal(L.formatoGPS(r.gps.lat, r.gps.lon), '42.240600, -8.720700');
  assert.deepEqual(L.leerExif(leerBuf('foto_sin_exif.jpg')), { fecha: null, gps: null });
  assert.deepEqual(L.leerExif(new ArrayBuffer(10)), { fecha: null, gps: null }, 'no es JPEG');
  assert.equal(L.horaES(L.fechaDeNombre('20261120_091205.jpg')), '09:12');
  assert.equal(L.fechaES(L.fechaDeNombre('VID-2026-11-20 09-12-05.mp4.jpg')), '20/11/2026');
  assert.equal(L.fechaDeNombre('IMG_1234.jpg'), null);
});
await prueba('resumen del día: tramos de servicio, km (mayor − menor), entradas y fotos', () => {
  const d = '21/11/2026';
  const es = [
    { FECHA: d, HORA: '07:00', TEXTO: 'Se inicia servicio.', KM: '84120', FOTOS: [] },
    { FECHA: d, HORA: '08:15', TEXTO: 'Sale del domicilio.', FOTOS: [{ ruta: 'a' }, { ruta: 'b' }] },
    { FECHA: d, HORA: '10:00', TEXTO: 'Finaliza servicio.', KM: '84.310', FOTOS: [] },
    { FECHA: d, HORA: '17:30', TEXTO: 'Se inicia servicio.', FOTOS: [] },
    { FECHA: '20/11/2026', HORA: '09:00', TEXTO: 'Otro día', KM: '1', FOTOS: [{ ruta: 'c' }] },
  ];
  const r = L.resumenDia(es, d);
  assert.deepEqual(r, { entradas: 4, fotos: 2, tramos: [['07:00', '10:00']], abiertoDesde: '17:30', minutos: 180, kmDesde: 84120, kmHasta: 84310,
    kmFacturables: 190, kmServicio: 190, kmTrayecto: null, conTrayecto: false, kmPausas: 0 });
  assert.equal(L.duracionHM(r.minutos), '3 h 00 min');
  assert.equal(L.resumenDia(es, '01/01/2026'), null);
});
await prueba('trayecto despacho ↔ servicio: formato para el PC y km facturables', () => {
  const sal = L.normalizarEntrada({ FECHA: '24/11/2026', HORA: '07:40', LUGAR: 'Despacho', GPS: '42.240600, -8.720700', TEXTO: 'Salida del despacho.', FOTOS: [], KM: '84.080', TRAYECTO: 'salida' });
  assert.deepEqual(Object.keys(sal), ['FECHA', 'HORA', 'LUGAR', 'GPS', 'TEXTO', 'FOTOS', 'KM', 'TRAYECTO', 'ordenador']);
  assert.equal(sal.TRAYECTO, 'salida'); assert.equal(sal.KM, '84080'); assert.equal(sal.ordenador, 'Móvil');
  assert.equal(L.tipoTrayecto({ TRAYECTO: 'regreso' }), 'llegada'); assert.equal(L.tipoTrayecto({ TEXTO: 'Vuelta al despacho' }), 'llegada');
  assert.equal(L.tipoTrayecto({ TEXTO: 'Sale del domicilio.' }), null);
  const d = '24/11/2026';
  const dia = [
    { FECHA: d, HORA: '07:40', TEXTO: 'Salida del despacho.', KM: '84080', TRAYECTO: 'salida' },
    { FECHA: d, HORA: '08:15', TEXTO: 'Se inicia servicio.', KM: '84120' },
    { FECHA: d, HORA: '09:00', TEXTO: 'Sale del domicilio.', FOTOS: [{ ruta: 'a' }] },
    { FECHA: d, HORA: '11:00', TEXTO: 'Finaliza servicio.', KM: '84160' },
    { FECHA: d, HORA: '11:50', TEXTO: 'Llegada al despacho.', KM: '84205', TRAYECTO: 'llegada' },
  ];
  const r = L.resumenDia(dia, d);
  assert.equal(r.kmFacturables, 125, 'de la salida a la llegada');
  assert.equal(r.kmServicio, 40, 'lo que se movió el investigado');
  assert.equal(r.kmTrayecto, 85);
  assert.equal(r.entradas, 3, 'los trayectos no cuentan como entradas');
  assert.equal(L.trayectoAbierto(dia.slice(0, 4), new Date(2026, 10, 24, 12))?.HORA, '07:40', 'salida sin llegada');
  assert.equal(L.trayectoAbierto(dia, new Date(2026, 10, 24, 12)), null);
});

console.log('Huella digital, vídeos y «Cómo llegar»:');
await prueba('huella SHA-256 igual que la de Node (por trozos y de una vez)', async () => {
  const { createHash, randomBytes } = await import('node:crypto');
  for (const n of [0, 1, 55, 56, 63, 64, 65, 1000, 300001]) {
    const b = randomBytes(n), hsh = L.crearSha256();
    for (let i = 0; i < b.length; i += 777) hsh.añadir(b.subarray(i, i + 777));
    assert.equal(hsh.fin(), createHash('sha256').update(b).digest('hex'), 'n=' + n);
  }
  const grande = randomBytes(66 * 1024 * 1024);
  assert.equal(await L.huellaSha256(new Blob([grande])), createHash('sha256').update(grande).digest('hex'));
  assert.equal(await L.huellaSha256(new Blob(['abc'])), createHash('sha256').update('abc').digest('hex'));
});
await prueba('entradas con huellas y vídeos: formato', () => {
  const h1 = 'a'.repeat(64), h2 = 'b'.repeat(64), h3 = 'c'.repeat(64);
  const e = L.normalizarEntrada({ FECHA: '27/11/2026', HORA: '10:00', LUGAR: '', TEXTO: 'x', FOTOS: [{ ruta: 'Imagenes/Aportaciones/a.jpg', pie: '', sha256: h1 }, { ruta: 'b.jpg', sha256: 'malo' }],
    VIDEOS: [{ ruta: 'Videos/MOVIL_v.mp4', pie: 'Salida', sha256: h2 }], AUDIO: 'Audios/Nota.m4a', AUDIO_SHA256: h3 });
  assert.deepEqual(e.FOTOS, [{ ruta: 'Imagenes/Aportaciones/a.jpg', pie: '', sha256: h1 }, { ruta: 'b.jpg', pie: '' }]);
  assert.deepEqual(e.VIDEOS, [{ ruta: 'Videos/MOVIL_v.mp4', pie: 'Salida', sha256: h2 }]);
  assert.equal(e.AUDIO_SHA256, h3);
  assert.ok(!('VIDEOS' in L.normalizarEntrada({ FECHA: 'a', HORA: 'b', TEXTO: 'x' })));
  assert.equal(L.enlaceRuta('Rúa Inventada 1, Vigo'), 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=R%C3%BAa%20Inventada%201%2C%20Vigo');
});

await prueba('fecha interna de un vídeo MP4 (al principio o al final del archivo)', () => {
  for (const n of ['video_fecha_final.mp4', 'video_fecha_inicio.mp4']) {
    const b = leerBuf(n);
    const f = L.leerFechaMp4(b.slice(0, 1000), b.slice(Math.max(0, b.byteLength - 4000)));
    assert.equal(f?.toISOString(), '2026-11-20T08:12:05.000Z', n);
  }
  assert.equal(L.leerFechaMp4(new ArrayBuffer(100)), null);
});

await prueba('vídeo con marca: orientación del móvil', () => {
  assert.equal(L.orientacionPorGravedad(0.3, 9.7), 0);
  assert.equal(L.orientacionPorGravedad(9.7, 0.5), 90);
  assert.equal(L.orientacionPorGravedad(0.1, -9.7), 180);
  assert.equal(L.orientacionPorGravedad(-9.7, 1), 270);
  assert.equal(L.giroNecesario(90, 0), 90);
  assert.equal(L.giroNecesario(270, 0), 270);
  assert.equal(L.giroNecesario(90, 90), 0); // si la pantalla ya ha girado, no hay que girar nada
  assert.equal(L.giroNecesario(0, 90), 270);
});

await prueba('versiones y limpieza de fichas guardadas', async () => {
  assert.ok(L.compararVersiones('1.10.0', '1.9.2') > 0);
  assert.ok(L.compararVersiones('1.19.0', '1.19.0') === 0);
  assert.ok(L.compararVersiones('1.18.1', '1.19') < 0);
  const fs = await import('node:fs');
  const v = JSON.parse(fs.readFileSync(new URL('../version.json', import.meta.url), 'utf8')).version;
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.equal(app.match(/const VERSION_APP = '([^']+)'/)[1], v, 'version.json y VERSION_APP deben coincidir');
  const dia = 86400000, ahora = 100 * dia;
  const fichas = [{ carpetaId: 'a', cuando: 10 * dia }, { carpetaId: 'b', cuando: 10 * dia, abierta: 95 * dia }, { carpetaId: 'c', cuando: 1 }, { carpetaId: 'd', cuando: 99 * dia }];
  assert.deepEqual(L.fichasCaducadas(fichas, { ahora, dias: 30, conservar: ['c'] }), ['a']);
});

await prueba('servicio sin cerrar, buscar en el historial y fotos con marca', () => {
  const ini = (f, h) => ({ FECHA: f, HORA: h, TEXTO: 'Se inicia servicio.' }), fin = (f, h) => ({ FECHA: f, HORA: h, TEXTO: 'Finaliza servicio.' });
  const ahora = new Date(2026, 11, 2, 20, 0);
  assert.ok(L.servicioSinCerrar([ini('02/12/2026', '09:00')], ahora, 10));
  assert.equal(L.servicioSinCerrar([ini('02/12/2026', '12:00')], ahora), null); // 8 h → aún no
  assert.equal(L.servicioSinCerrar([ini('30/11/2026', '09:00'), fin('30/11/2026', '14:00')], ahora), null);
  assert.equal(L.servicioSinCerrar([ini('28/11/2026', '09:00')], ahora).horas, 107);
  assert.equal(L.servicioSinCerrar([ini('01/09/2026', '09:00')], ahora), null); // más de 30 días: no se avisa
  const e = { FECHA: '02/12/2026', HORA: '10:15', LUGAR: 'Rúa Ficticia 7, Vigo', TEXTO: 'Sale en el Seat gris 1234 BCD hacia el polígono.', KM: '84120', FOTOS: [{ pie: 'Portal del número 7' }] };
  for (const q of ['seat gris', 'RUA ficticia', '1234BCD', '1234-bcd', '1234 bcd', '84120', '02/12', 'portal', 'poligono']) assert.ok(L.coincideBusqueda(e, q), q);
  for (const q of ['renault', '9999 ZZZ']) assert.ok(!L.coincideBusqueda(e, q), q);
  assert.ok(L.coincideBusqueda(e, '  '));
  const n = L.normalizarEntrada({ FECHA: '02/12/2026', HORA: '10:15', TEXTO: 'x', FOTOS: [{ ruta: 'Imagenes/Aportaciones/a_marca.jpg', pie: '', marca: true }, { ruta: 'b.jpg', pie: '' }] });
  assert.deepEqual(n.FOTOS, [{ ruta: 'Imagenes/Aportaciones/a_marca.jpg', pie: '', marca: true }, { ruta: 'b.jpg', pie: '' }]);
});

await prueba('vehículos identificados en campo', () => {
  assert.equal(L.normalizarMatricula(' 1234-bcd '), '1234 BCD');
  assert.equal(L.normalizarMatricula('pO-1234-ab'), 'PO-1234-AB');
  assert.equal(L.datosVehiculo({ MARCA: '  ', MATRICULA: '' }), null);
  assert.deepEqual(L.datosVehiculo({ MATRICULA: '1234bcd', MARCA: ' Seat ', ORIGEN: 'raro' }), { MATRICULA: '1234 BCD', MARCA: 'Seat', ORIGEN: 'nuevo' });
  assert.equal(L.textoVehiculo({ MATRICULA: '1234 BCD', MARCA: 'Seat', MODELO: 'León', COLOR: 'gris', ORIGEN: 'ficha' }, 'En doble fila.'), 'Vehículo de la ficha visto: 1234 BCD · Seat León · gris. En doble fila.');
  const n = L.normalizarEntrada({ FECHA: '02/12/2026', HORA: '10:00', TEXTO: 't', VEHICULO: { MATRICULA: '9876bcd', MODELO: 'Clio' } });
  assert.deepEqual(Object.keys(n), ['FECHA', 'HORA', 'LUGAR', 'TEXTO', 'FOTOS', 'VEHICULO', 'ordenador']);
  const valores = { DETALLE_VEHICULOS: [{ MATRICULA: '1234 BCD', MARCA: 'Seat' }], HISTORIAL: [
    { FECHA: '01/12/2026', HORA: '10:00', TEXTO: 'a', VEHICULO: { MATRICULA: '1234BCD', ORIGEN: 'ficha' } },
    { FECHA: '02/12/2026', HORA: '10:00', TEXTO: 'b', VEHICULO: { MATRICULA: '9876 BCD', MARCA: 'Renault', MODELO: 'Clio', ORIGEN: 'nuevo' } }] };
  const m = L.matriculasDeFicha(valores);
  assert.deepEqual(m.map((x) => [x.matricula, x.de || '']), [['1234 BCD', ''], ['9876 BCD', 'identificado en campo']]);
  assert.equal(m[1].marca, 'Renault');
  assert.equal(L.vehiculosDelHistorial(valores.HISTORIAL).length, 2);
  const sinMat = { MATRICULA: '4321cdf', MARCA: 'Citroën', ORIGEN: 'ficha', FICHA_POS: 2, FICHA_DESC: 'Citroën C4 · Gris' };
  assert.deepEqual(L.datosVehiculo(sinMat), { MATRICULA: '4321 CDF', MARCA: 'Citroën', ORIGEN: 'ficha', FICHA_POS: 2, FICHA_DESC: 'Citroën C4 · Gris' });
  assert.equal(L.textoVehiculo({ ...sinMat, MATRICULA: '' }, 'Aparcado.'), 'Vehículo de la ficha visto (sin matrícula): Citroën. Aparcado.');
  assert.equal(L.datosVehiculo({ MATRICULA: '0000xxx', ORIGEN: 'ficha', FICHA_POS: 1, FICHA_DESC: '0000xxx · Marca X' }).MATRICULA, '0000XXX');
  assert.equal(L.datosVehiculo({ MATRICULA: 'x', ORIGEN: 'nuevo', FICHA_POS: 3 }).FICHA_POS, undefined);
});

await prueba('vehículos de campo: correcciones de matrícula y matrícula descubierta', () => {
  const e = (hora, VEHICULO) => ({ FECHA: '03/12/2026', HORA: hora, TEXTO: 'v', VEHICULO });
  const valores = { DETALLE_VEHICULOS: [{ MARCA: 'Citroën', MODELO: 'C4', COLOR: 'Gris' }, { MARCA: 'Moto', COLOR: 'Amarillo' }], HISTORIAL: [
    e('09:00', { MATRICULA: '8798 DSS', MARCA: 'Citroën', MODELO: 'C4', COLOR: 'Gris', ORIGEN: 'nuevo' }),
    e('09:10', { MATRICULA: '8798 DSD', MARCA: 'Citroën', MODELO: 'C4', COLOR: 'Gris', ORIGEN: 'nuevo' }),
    e('09:20', { MATRICULA: '8798 DSD', CORRIGE: '8798 DSS', ORIGEN: 'nuevo' }),
    e('09:30', { MATRICULA: '8798 DSD', MARCA: 'Citroën', ORIGEN: 'ficha', FICHA_POS: 1, FICHA_DESC: 'Citroën C4 · Gris' }),
    e('09:40', { MATRICULA: '1111 BBB', ORIGEN: 'nuevo' })] };
  const vc = L.vehiculosDeCampo(valores);
  const g1 = vc.porPos.get(1);
  assert.equal(g1.entradas.length, 4);
  assert.equal(g1.matricula, '8798 DSD');
  assert.deepEqual(g1.corregidas, ['8798 DSS']);
  assert.deepEqual(vc.nuevos.map((g) => g.matricula), ['1111 BBB']);
  const chips = L.matriculasDeFicha(valores).map((m) => [m.matricula, m.de]);
  assert.deepEqual(chips, [['8798 DSD', 'vista en campo'], ['1111 BBB', 'identificado en campo']]);
  assert.equal(L.datosVehiculo({ MATRICULA: '8798dsd', CORRIGE: '8798 dss' }).CORRIGE, '8798 DSS');
  assert.equal(L.datosVehiculo({ MATRICULA: '8798 DSD', CORRIGE: '8798-dsd' }).CORRIGE, undefined);
  assert.equal(L.textoVehiculo({ MATRICULA: '8798 DSD', CORRIGE: '8798 DSS' }), 'Vehículo identificado: 8798 DSD. Corrige la matrícula 8798 DSS (estaba mal).');
});

await prueba('fichas guardadas por Aletheia Gestión 8.x (o una versión desconocida) se aceptan y no se tocan', () => {
  for (const version of ['8.1', '7.25.1', '99.0-beta']) {
    const pc = { FECHA: '05/12/2026', HORA: '10:00', LUGAR: 'Calle Inventada 1', TEXTO: 'Del PC.', FOTOS: [], ordenador: 'PC' };
    const ficha = { programa: 'Generador de Fichas', version, valores: { EXP_NUMERO: '99999', HISTORIAL: [pc], _DESCARTADAS: { HISTORIAL: [] } } };
    assert.doesNotThrow(() => L.comprobarFicha(ficha));
    const bytes = new TextEncoder().encode(JSON.stringify(ficha, null, 4));
    const nueva = { FECHA: '06/12/2026', HORA: '13:20', LUGAR: '', TEXTO: 'Del móvil.', FOTOS: [] };
    const r = L.añadirAlHistorialBytes(bytes, [nueva]);
    const obj = JSON.parse(new TextDecoder().decode(r.bytes));
    assert.equal(obj.version, version);
    assert.equal(r.añadidas, 1);
    assert.deepEqual(obj.valores.HISTORIAL[0], pc); // lo del PC, intacto
    assert.equal(obj.valores.HISTORIAL.length, 2);
  }
});

await prueba('vehículos editados desde el móvil: solo lo cambiado, manda el PC, fotos solo se añaden, sin duplicar', () => {
  const lista = [
    { FOTOS: [{ ruta: 'Imagenes/Aportaciones/a.jpg', pie: '' }], MARCA: 'Citroën', MODELO: 'C4', MATRICULA: '', COLOR: 'Gris', TITULAR: 'Inventado' },
    { FOTOS: [], MARCA: 'Marca X', MODELO: 'Y', MATRICULA: '0000XXX', COLOR: 'Gris', TITULAR: '' }];
  const foto = { ruta: 'Imagenes/Aportaciones/MOVIL_1.jpg', pie: 'Aparcado', sha256: 'b'.repeat(64) };
  // matrícula descubierta para uno sin matrícula + foto
  let r = L.aplicarVehiculo(lista, { accion: 'editar', pos: 1, base: { MATRICULA: '', MARCA: 'Citroën', MODELO: 'C4', COLOR: 'Gris' }, cambios: { MATRICULA: '8798dsd' }, fotos: [foto] });
  assert.equal(r.resultado, 'aplicado');
  assert.equal(r.lista[0].MATRICULA, '8798 DSD');
  assert.deepEqual(r.lista[0].FOTOS, [lista[0].FOTOS[0], foto]);
  assert.equal(r.lista[0].TITULAR, 'Inventado');
  assert.equal(lista[0].MATRICULA, '', 'la lista original no cambia');
  // reintento: ya está
  assert.equal(L.aplicarVehiculo(r.lista, { accion: 'editar', pos: 1, base: { MATRICULA: '', MARCA: 'Citroën', MODELO: 'C4', COLOR: 'Gris' }, cambios: { MATRICULA: '8798dsd' }, fotos: [foto] }).resultado, 'ya-estaba');
  // el PC cambió el color mientras tanto → manda el PC; la marca sí se cambia
  const pc = JSON.parse(JSON.stringify(lista)); pc[1].COLOR = 'Rojo';
  r = L.aplicarVehiculo(pc, { accion: 'editar', base: { MATRICULA: '0000XXX', MARCA: 'Marca X', COLOR: 'Gris' }, cambios: { COLOR: 'Azul', MARCA: 'Marca Z' } });
  assert.deepEqual([r.lista[1].COLOR, r.lista[1].MARCA, r.ignorados], ['Rojo', 'Marca Z', ['COLOR']]);
  // misma matrícula escrita de otra forma: se deja la del PC
  assert.equal(L.aplicarVehiculo(lista, { accion: 'editar', base: { MATRICULA: '0000XXX' }, cambios: { MATRICULA: '0000 XXX' } }).resultado, 'ya-estaba');
  // ya no está (el PC lo quitó o le cambió la matrícula)
  assert.equal(L.aplicarVehiculo(lista, { accion: 'editar', base: { MATRICULA: '9999ZZZ' }, cambios: { COLOR: 'x' } }).resultado, 'no-encontrado');
  // nuevo: con las claves del PC; si la matrícula ya existe, se une (solo rellena vacíos)
  r = L.aplicarVehiculo(lista, { accion: 'nuevo', cambios: { MATRICULA: '1234bcd', MARCA: 'Seat' } });
  assert.deepEqual(r.lista[2], { FOTOS: [], MARCA: 'Seat', MODELO: '', MATRICULA: '1234 BCD', COLOR: '', TITULAR: '', OBSERVACIONES: '' });
  r = L.aplicarVehiculo(lista, { accion: 'nuevo', cambios: { MATRICULA: '0000 XXX', MARCA: 'Otra', TITULAR: 'no se toca' } });
  assert.equal(r.resultado, 'ya-estaba');
  // descartado en el PC: no se vuelve a añadir
  // formato real del PC: textos con un par JSON [campo, valor]
  const desc = { DETALLE_VEHICULOS: ['["MATRICULA", "5555FFF"]', '["MARCA", "Citroën"]', 'no es json'] };
  assert.equal(L.aplicarVehiculo(lista, { accion: 'nuevo', cambios: { MATRICULA: '5555 fff' } }, desc).resultado, 'descartado');
  assert.equal(L.aplicarVehiculo(lista, { accion: 'nuevo', cambios: { MATRICULA: '5555 FF' } }, desc).resultado, 'aplicado'); // otra matrícula (antes coincidía por trozo)
  assert.equal(L.aplicarVehiculo(lista, { accion: 'nuevo', cambios: { MARCA: 'citroen' } }, desc).resultado, 'descartado');
  assert.equal(L.aplicarVehiculo(lista, { accion: 'nuevo', cambios: { MATRICULA: '7777 GGG', MARCA: 'Seat' } }, desc).resultado, 'aplicado');
  assert.equal(L.aplicarVehiculo(lista, { accion: 'nuevo', cambios: { MATRICULA: '8888 HHH', MARCA: 'Citroën' } }, desc).resultado, 'aplicado');
  // en bytes: solo cambia DETALLE_VEHICULOS y el resto queda igual
  const ficha = { programa: 'Generador de Fichas', version: '8.1', valores: { EXP_NUMERO: '99999', DETALLE_VEHICULOS: lista, HISTORIAL: [{ FECHA: '01/12/2026', HORA: '10:00', TEXTO: 'x' }] } };
  const bytes = new TextEncoder().encode(JSON.stringify(ficha, null, 4));
  const rb = L.cambiarVehiculosBytes(bytes, { accion: 'editar', base: { MATRICULA: '0000XXX', COLOR: 'Gris' }, cambios: { COLOR: 'Negro' } });
  const t0 = new TextDecoder().decode(bytes), t1 = new TextDecoder().decode(rb.bytes);
  assert.equal(t1, t0.replace('"COLOR": "Gris",\n                "TITULAR": ""', '"COLOR": "Negro",\n                "TITULAR": ""'));
});

await prueba('viaje de varios días: km facturables de la salida a la llegada, contados el día de la llegada', () => {
  const e = (FECHA, HORA, TEXTO, KM, TRAYECTO) => ({ FECHA, HORA, LUGAR: '', TEXTO, FOTOS: [], ...(KM ? { KM } : {}), ...(TRAYECTO ? { TRAYECTO } : {}) });
  const viaje = [
    e('14/12/2026', '16:00', 'Salida del despacho.', '10000', 'salida'),
    e('15/12/2026', '08:00', 'Se inicia servicio.', '10450'),
    e('15/12/2026', '10:00', 'Sale hacia el polígono (inventado).'),
    e('15/12/2026', '19:00', 'Finaliza servicio.', '10520'),
    e('16/12/2026', '08:30', 'Se inicia servicio.', '10530'),
    e('16/12/2026', '18:00', 'Finaliza servicio.', '10600'),
    e('17/12/2026', '09:00', 'Llegada al despacho.', '11080', 'llegada'),
  ];
  assert.deepEqual(L.viajes(viaje).map((v) => [v.desde, v.hasta, v.km, v.variosDias]), [['14/12/2026', '17/12/2026', 1080, true]]);
  const d14 = L.resumenDia(viaje, '14/12/2026'), d15 = L.resumenDia(viaje, '15/12/2026'), d17 = L.resumenDia(viaje, '17/12/2026');
  assert.equal(d14.kmFacturables, null); assert.equal(d14.viaje.desde, '14/12/2026');
  assert.equal(d15.kmFacturables, null); assert.equal(d15.kmServicio, 70); assert.equal(d15.kmDia, 70); assert.equal(d15.viaje.enCurso, false);
  assert.equal(d17.kmFacturables, 1080); assert.ok(d17.conTrayecto);
  // la suma de todos los días da el viaje entero (sin contar dos veces)
  const total = ['14/12/2026', '15/12/2026', '16/12/2026', '17/12/2026'].reduce((t, d) => t + (L.resumenDia(viaje, d)?.kmFacturables || 0), 0);
  assert.equal(total, 1080);
  // aún de viaje: la barra «Saliste del despacho» sigue días después
  const enCurso = viaje.slice(0, 4);
  assert.equal(L.trayectoAbierto(enCurso, new Date(2026, 11, 16, 12))?.FECHA, '14/12/2026');
  assert.equal(L.resumenDia(enCurso, '15/12/2026').viaje.enCurso, true);
  // un día normal (salida y llegada el mismo día) sigue igual que antes
  const normal = [e('18/12/2026', '07:40', 'Salida del despacho.', '11080', 'salida'), e('18/12/2026', '09:00', 'Se inicia servicio.', '11100'), e('18/12/2026', '13:00', 'Finaliza servicio.', '11130'), e('18/12/2026', '14:00', 'Llegada al despacho.', '11160', 'llegada')];
  const dn = L.resumenDia([...viaje, ...normal], '18/12/2026');
  assert.equal(dn.viaje, undefined); assert.equal(dn.kmFacturables, 80); assert.equal(dn.kmTrayecto, 50);
});

await prueba('pausa de km: lo recorrido en pausa no se factura', () => {
  const e = (FECHA, HORA, TEXTO, KM, TRAYECTO) => ({ FECHA, HORA, LUGAR: '', TEXTO, FOTOS: [], ...(KM ? { KM } : {}), ...(TRAYECTO ? { TRAYECTO } : {}) });
  // en el día: salida 1000, pausa 1100, reanuda 1160, llegada 1300 → 300 − 60 = 240
  const dia = [e('11/12/2026', '07:00', 'Salida del despacho.', '1000', 'salida'), e('11/12/2026', '10:00', 'Pausa de km (no facturable).', '1100', 'pausa'),
    e('11/12/2026', '11:00', 'Se reanudan los km.', '1160', 'reanuda'), e('11/12/2026', '15:00', 'Llegada al despacho.', '1300', 'llegada')];
  let r = L.resumenDia(dia, '11/12/2026');
  assert.deepEqual([r.kmFacturables, r.kmPausas, r.entradas], [240, 60, 0]);
  assert.equal(L.normalizarEntrada(dia[1]).TRAYECTO, 'pausa');
  assert.equal(L.normalizarEntrada(dia[2]).TRAYECTO, 'reanuda');
  assert.equal(L.normalizarEntrada(dia[1]).ordenador, 'Móvil');
  // pausa sin reanudar hasta la llegada: se descuenta hasta la llegada
  r = L.resumenDia([dia[0], dia[1], dia[3]], '11/12/2026');
  assert.deepEqual([r.kmFacturables, r.kmPausas], [100, 200]);
  // viaje de varios días con una pausa de un día para otro
  const viaje = [e('14/12/2026', '16:00', 'Salida del despacho.', '10000', 'salida'), e('15/12/2026', '20:00', 'Pausa de km (no facturable).', '10500', 'pausa'),
    e('16/12/2026', '08:00', 'Se reanudan los km.', '10540', 'reanuda'), e('17/12/2026', '09:00', 'Llegada al despacho.', '11080', 'llegada')];
  assert.deepEqual(L.viajes(viaje).map((v) => [v.km, v.kmPausas]), [[1040, 40]]);
  assert.equal(L.resumenDia(viaje, '17/12/2026').kmFacturables, 1040);
  // sin salida ni llegada: mayor − menor, menos las pausas
  const servicio = [e('12/12/2026', '08:00', 'Se inicia servicio.', '2000'), e('12/12/2026', '12:00', 'Pausa de km (no facturable).', '2050', 'pausa'),
    e('12/12/2026', '13:00', 'Se reanudan los km.', '2080', 'reanuda'), e('12/12/2026', '18:00', 'Finaliza servicio.', '2120')];
  assert.equal(L.resumenDia(servicio, '12/12/2026').kmFacturables, 90);
  // ¿hay una pausa sin reanudar?
  assert.equal(L.pausaAbierta(dia.slice(0, 2), new Date(2026, 11, 11, 12))?.HORA, '10:00');
  assert.equal(L.pausaAbierta(dia, new Date(2026, 11, 11, 16)), null);
});

await prueba('enlace de Google Maps pegado en el PC para cada dirección (DIRECCION_N__MAPA)', () => {
  const v = {
    DIRECCION_1: 'Rúa Inventada 12, 3º B', DIRECCION_1__MAPA: 'https://maps.app.goo.gl/AbCdEfGh123456789', DIRECCION_1__MAPADIR: ' Rúa Inventada 12, 3º B ',
    DIRECCION_2: 'Camiño Ficticio 4', DIRECCION_2__MAPA: 'https://www.google.com/maps/place/42.2650,-8.7840', DIRECCION_2__MAPADIR: 'Camino Ficticio 4',
    DIRECCION_3: 'Avenida Imaginaria 7',
    DIRECCION_4: 'x', DIRECCION_4__MAPA: 'javascript:alert(1)',
  };
  assert.deepEqual(L.enlaceDeDireccion(v, 'DIRECCION_1'), { url: 'https://maps.app.goo.gl/AbCdEfGh123456789', coords: null, aviso: false });
  assert.deepEqual(L.enlaceDeDireccion(v, 'DIRECCION_2'), { url: 'https://www.google.com/maps/place/42.2650,-8.7840', coords: '42.265,-8.784', aviso: true });
  assert.equal(L.enlaceDeDireccion(v, 'DIRECCION_3'), null);
  assert.equal(L.enlaceDeDireccion(v, 'DIRECCION_4'), null, 'solo http(s)');
  assert.equal(L.coordsDeEnlace('https://www.google.com/maps/place/Rúa+Inventada/@42.2401,-8.7208,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d42.24123!4d-8.72099'), '42.24123,-8.72099');
  assert.equal(L.coordsDeEnlace('https://maps.google.com/?q=42.1,-8.5'), '42.1,-8.5');
});

await prueba('anular entradas (sin borrar) y resumen del mes', () => {
  const e = (FECHA, HORA, TEXTO, KM, extra = {}) => ({ FECHA, HORA, LUGAR: '', TEXTO, FOTOS: [], ...(KM ? { KM } : {}), ...extra });
  const ini = e('01/12/2026', '08:00', 'Se inicia servicio.', '1000');
  const dup = e('01/12/2026', '08:00', 'Se inicia servicio.', '1500'); // duplicada con km mal puestos
  const fin = e('01/12/2026', '14:00', 'Finaliza servicio.', '1100');
  const a = L.datosAnulacion(dup, 'Duplicada');
  assert.equal(a.CLAVE, L.claveEntrada(dup));
  const anula = e('02/12/2026', '09:00', L.textoAnulacion(a), '', { ANULA: a });
  assert.equal(anula.TEXTO, 'Anula la entrada del 01/12/2026 a las 08:00 («Se inicia servicio.»). Motivo: Duplicada.');
  const n = L.normalizarEntrada(anula);
  assert.deepEqual(n.ANULA, a); assert.equal(n.ordenador, 'Móvil');
  const todas = [ini, dup, fin, anula];
  assert.deepEqual(L.sinAnuladas(todas), [ini, fin]);
  assert.equal(L.resumenDia(L.sinAnuladas(todas), '01/12/2026').kmFacturables, 100); // sin anular saldría 500
  // resumen del mes
  const mes = [ini, fin, e('03/12/2026', '09:00', 'Se inicia servicio.', '1100'), e('03/12/2026', '12:30', 'Finaliza servicio.', '1160'), e('15/11/2026', '10:00', 'Otro mes.'), dup, anula];
  const r = L.resumenMes(mes, '12/2026');
  assert.deepEqual([r.diasTrabajados, r.minutos, r.km, r.entradas], [2, 6 * 60 + 3 * 60 + 30, 160, 4]);
  assert.deepEqual(L.mesesConEntradas(mes), ['12/2026', '11/2026']);
});

await prueba('anulaciones quitadas en el PC: _DESCARTADAS["HISTORIAL"] con la clave del PC', () => {
  const nota = { FECHA: '04/12/2026', HORA: '13:06', LUGAR: '', TEXTO: '', FOTOS: [], AUDIO: 'Audios/Nota 2026-12-04 13-06-45.m4a', AUDIO_ESTADO: 'pendiente' };
  const larga = { FECHA: '04/12/2026', HORA: '13:31', LUGAR: '', TEXTO: 'Sale del portal con una mochila negra y se dirige andando hacia la parada del autobús de la avenida (inventado).', FOTOS: [] };
  const aNota = L.datosAnulacion(nota, 'Duplicada'), aLarga = L.datosAnulacion(larga, 'Duplicada');
  const anulNota = { FECHA: '05/12/2026', HORA: '09:00', LUGAR: '', TEXTO: L.textoAnulacion(aNota), FOTOS: [], ANULA: aNota };
  const anulLarga = { FECHA: '05/12/2026', HORA: '09:01', LUGAR: '', TEXTO: L.textoAnulacion(aLarga), FOTOS: [], ANULA: aLarga };
  // Como las apunta el PC: JSON de ["h", fecha, hora, 60 primeros caracteres (espacios normalizados)] (+ audio)
  const pc = (e) => JSON.stringify(['h', e.FECHA, e.HORA, e.TEXTO.replace(/\s+/g, ' ').trim().slice(0, 60), ...(e.AUDIO ? [e.AUDIO] : [])]);
  const desc = { HISTORIAL: [pc(nota), pc(larga), pc(anulNota), pc(anulLarga)] };
  for (const e of [nota, larga, anulNota, anulLarga]) assert.ok(L.estaDescartada(e, desc), e.TEXTO || e.AUDIO);
  // y una anulación aún pendiente cuya entrada ya quitó el PC tampoco se sube
  assert.ok(L.estaDescartada(L.objetivoDeAnulacion(aNota), { HISTORIAL: [pc(nota)] }));
  assert.ok(L.estaDescartada(L.objetivoDeAnulacion(aLarga), { HISTORIAL: [pc(larga)] }));
  assert.ok(!L.estaDescartada(L.objetivoDeAnulacion(aLarga), { HISTORIAL: [pc(nota)] }));
});

await prueba('copiar el resumen del día: solo lo elegido', () => {
  const e = (H, T, K, x = {}) => ({ FECHA: '22/12/2026', HORA: H, LUGAR: 'Rúa Inventada 1, Vigo', TEXTO: T, FOTOS: [], ...(K ? { KM: K } : {}), ...x });
  const d = [e('07:40', 'Salida del despacho.', '1000', { TRAYECTO: 'salida' }), e('08:00', 'Se inicia servicio.', '1010'),
    e('09:15', 'Sale del portal (inventado).', '', { GPS: '42.1, -8.7', FOTOS: [{ ruta: 'a.jpg', pie: 'Portal' }] }), e('10:00', '', '', { AUDIO: 'Audios/n.m4a' }),
    e('13:00', 'Finaliza servicio.', '1060'), e('14:00', 'Llegada al despacho.', '1080', { TRAYECTO: 'llegada' })];
  const exp = { numero: '0440', investigado: 'Ana Ejemplo' };
  assert.equal(L.textoResumenDia(d, '22/12/2026', {}, exp),
    'Exp. 0440 · 22/12/2026 (martes)\nServicio: 08:00–13:00 (5 h 00 min)\nKm facturables: 80\n\n09:15 · Sale del portal (inventado). — Rúa Inventada 1, Vigo\n10:00 · (nota de voz) — Rúa Inventada 1, Vigo');
  const todo = L.textoResumenDia(d, '22/12/2026', { despacho: true, inicioFin: true, gps: true, fotos: true, nombre: true }, exp);
  assert.ok(todo.includes('Ana Ejemplo') && todo.includes('07:40 · Salida del despacho.') && todo.includes('GPS 42.1, -8.7') && todo.includes('1 foto: Portal'));
  const poco = L.textoResumenDia(d, '22/12/2026', { cabecera: false, km: false, lugar: false }, exp);
  assert.equal(poco, 'Servicio: 08:00–13:00 (5 h 00 min)\n\n09:15 · Sale del portal (inventado).\n10:00 · (nota de voz)');
});

await prueba('ruta del día en Google Maps (para verla o mandarla en el resumen)', () => {
  const e = (H, GPS, x = {}) => ({ FECHA: '22/12/2026', HORA: H, LUGAR: '', TEXTO: 't' + H, FOTOS: [], ...(GPS ? { GPS } : {}), ...x });
  const d = [e('07:40', '42.240000, -8.720000', { TRAYECTO: 'salida' }), e('08:00', '42.300000, -8.700000'), e('08:30', '42.300100, -8.700100'), e('09:00', '42.350000, -8.650000'), e('09:30', ''), e('14:00', '42.240000, -8.720000', { TRAYECTO: 'llegada' })];
  const r = L.enlaceRutaDia(d, '22/12/2026', { despacho: true });
  assert.equal(r.puntos, 4); // el de las 08:30 está a pocos metros del anterior y el de las 09:30 no tiene GPS
  assert.equal(decodeURIComponent(r.url), 'https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=42.24,-8.72&destination=42.24,-8.72&waypoints=42.3,-8.7|42.35,-8.65');
  assert.equal(L.enlaceRutaDia(d, '22/12/2026').puntos, 2); // por defecto, sin el despacho
  assert.ok(!decodeURIComponent(L.enlaceRutaDia(d, '22/12/2026').url).includes('42.24,-8.72'));
  // una entrada hecha en el despacho (sin ser salida/llegada) tampoco entra
  const d2 = [e('07:30', '42.240100, -8.720200', { TEXTO: 'Se inicia servicio.' }), ...d];
  assert.equal(L.enlaceRutaDia(d2, '22/12/2026').puntos, 2);
  const muchos = Array.from({ length: 25 }, (_, i) => e(`${String(8 + Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`, `${(42 + i * 0.01).toFixed(6)}, -8.700000`));
  const rm = L.enlaceRutaDia(muchos, '22/12/2026');
  assert.deepEqual([rm.puntos, rm.total], [10, 25]);
  assert.equal(L.enlaceRutaDia([e('08:00', '42.1, -8.7')], '22/12/2026'), null);
  const txt = L.textoResumenDia(d, '22/12/2026', { ruta: true, despacho: true }, { numero: '0440' });
  assert.ok(/\nRuta \(2 puntos\): https:\/\/www\.google\.com\/maps\/dir\//.test(txt), txt);
});

console.log(`\n${ok} pruebas superadas.`);
