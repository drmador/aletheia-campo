# Prueba completa en navegador con OneDrive SIMULADO y datos INVENTADOS.
#   python3 pruebas/prueba_navegador.py
from datetime import datetime, timedelta
import base64, json, re, sys, time, threading, http.server, functools, os, io
from urllib.parse import urlparse, parse_qs, unquote
from playwright.sync_api import sync_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAPTURAS = sys.argv[1] if len(sys.argv) > 1 else os.path.join(RAIZ, 'pruebas', 'capturas')
os.makedirs(CAPTURAS, exist_ok=True)
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')

ficha = lambda num, nombre, apell, extra: {"programa": "Generador de Fichas", "version": "5.6", "guardado": "2026-11-03T19:08:00",
  "valores": {"EXP_NUMERO": num, "EXP_EDP": "EDP0150", "NOMBRE": nombre, "APELLIDOS": apell, "DNI_NIE": "00000000T", "FECHA_NAC": "01/01/1980", "EDAD": "46",
    "FOTO_INVESTIGADO": "Imagenes/Aportaciones/foto1.jpg",
    "DIRECCION_1": "Rúa Inventada 12, 3º", "POBLACION_1": "Vigo", "PROVINCIA_1": "Pontevedra",
    "TELEFONO_1": "600 000 000", "EMAIL": "ficticio@example.com", "TRABAJO_EMPRESA": "Empresa Imaginaria S.L.", "TRABAJO_DIRECCION": "Polígono Ficticio, nave 3, Vigo",
    "JUDICIALIZADO": "No", "CLIENTE_NOMBRE": "Cliente Secreto", "CLIENTE_DNI": "11111111H", "INFORME_PDF_CLAVE": "clave-inventada",
    "HISTORIAL": [{"FECHA": "03/11/2026", "HORA": "10:15", "LUGAR": "C/ Inventada 12, Vigo", "TEXTO": "Sale del domicilio a pie.", "COLABORADOR": "Colaboradora Inventada",
                   "FOTOS": [{"ruta": "Imagenes/Aportaciones/foto1.jpg", "pie": "Salida"}]}],
    "DETALLE_VEHICULOS": [{"MARCA": "Marca X", "MODELO": "Modelo Y", "MATRICULA": "0000XXX", "COLOR": "Gris", "TITULAR": "Persona Inventada", "ITV": "Vigente", "SEGURO": "Aseguradora Ficticia", "DOMICILIO": "Rúa Inventada 12, Vigo", "FOTOS": [{"ruta": "Imagenes/Aportaciones/coche.jpg", "pie": ""}],
        "PDF_DGT": "F:\\OneDrive\\Expedientes\\0440 - EDP0150 - Ana Ejemplo\\Documentos\\Informes DGT\\Informe DGT 0000XXX 2026-10-02.pdf"}],
    "PROPIEDADES": [{"SITUACION": "Vigente", "NATURALEZA": "Vivienda", "UBICACION": "Redondela (Pontevedra)", "CRU": "00000000000000", "FOTOS": []}],
    "PROPIEDADES_RESUMEN": "Una vivienda a su nombre (datos inventados).",
    # Datos nuevos del programa 7.x (estructura real, contenido inventado)
    "ESTATURA": "1,70", "COLOR_PELO": "Castaño", "MORFOLOGIA": "Media",
    "DIRECCION_1__MAPA": "", "DIRECCION_1_TIPO": "Domicilio habitual", "DIRECCION_1_NOTAS": "Portal con cámara",
    "OTROS_FAMILIARES": [{"FOTOS": [{"ruta": "Imagenes/Aportaciones/familiar1.jpg", "pie": "Familiar inventada"}, {"ruta": "Imagenes/Aportaciones/familiar2.jpg", "pie": ""}],
                          "RELACION": "Hermana", "NOMBRE": "Berta", "APELLIDOS": "Inventada Ficticia", "EDAD": "30", "DIRECCION": "Rúa Falsa 3, Vigo", "TELEFONO_1": "", "VEHICULO": "Seat Ibiza 1234 BCD gris", "OBSERVACIONES": ""}],
    "OTROS_TRABAJOS": [{"FOTOS": [], "EMPRESA": "Taller Imaginario S.L.", "CARGO": "Mecánico", "HORARIO": "08:00 - 17:00", "DIRECCION": "", "OBSERVACIONES": ""}],
    "OTROS_HIJOS": [{"FOTOS": [], "NOMBRE": "Carlos", "APELLIDOS": "Ejemplo", "EDAD": "12", "TRABAJO_ESCUELA": "Colegio Imaginario", "DIRECCION": ""}], "REDES_SOCIALES": [],
    "_DESCARTADAS": {"GALERIA_INVESTIGADO": ["[\"ruta\", \"IMAGENES/APORTACIONES/OTRA.JPG\"]"]},
    **extra}}

archivos = {}   # ruta -> bytes ;  carpetas: conjunto de rutas
carpetas = {''}
etags = {}
def pon(ruta, datos):
    archivos[ruta] = datos; etags[ruta] = etags.get(ruta, 0) + 1
    partes = ruta.split('/')
    for i in range(1, len(partes)): carpetas.add('/'.join(partes[:i]))
E = 'Expedientes'
pon(f'{E}/0440 - EDP0150 - Ana Ejemplo/Información 0440.json', json.dumps(ficha('0440', 'Ana', 'Ejemplo Ficticia', {}), indent=4, ensure_ascii=False).encode())
pon(f'{E}/0440 - EDP0150 - Ana Ejemplo/Imagenes/Aportaciones/foto1.jpg', PNG)
for _n in ('familiar1.jpg', 'familiar2.jpg', 'coche.jpg'): pon(f'{E}/0440 - EDP0150 - Ana Ejemplo/Imagenes/Aportaciones/{_n}', PNG)
pon(f'{E}/0440 - EDP0150 - Ana Ejemplo/Documentos/Informes DGT/Informe DGT 0000XXX 2026-10-02.pdf', b'%PDF-1.4 inventado')
pon(f'{E}/0440 - EDP0150 - Ana Ejemplo/Documentos/Informe inventado.pdf', b'%PDF-1.4')
pon(f'{E}/0441 - EDP0151 - Bruno Inventado/Información 0441.json', json.dumps(ficha('0441', 'Bruno', 'Inventado', {}), indent=4, ensure_ascii=False).encode())
carpetas.add('Plantillas'); carpetas.add(f'{E}/0442 - EDP0152 - Carla Supuesta')

padre = lambda r: r.rsplit('/', 1)[0] if '/' in r else ''
todos = lambda: [r for r in list(archivos) + list(carpetas) if r]
idde = lambda ruta: 'ROOT' if ruta == '' else 'i' + base64.urlsafe_b64encode(ruta.encode()).decode().rstrip('=')
def rutade(i):
    if i == 'ROOT': return ''
    s = i[1:]; return base64.urlsafe_b64decode(s + '=' * (-len(s) % 4)).decode()
def item(ruta):
    nombre = ruta.split('/')[-1] if ruta else 'root'
    d = {"id": idde(ruta), "name": nombre, "parentReference": {"driveId": "D1"}, "webUrl": "https://onedrive.example/" + idde(ruta),
         "lastModifiedDateTime": "2026-11-03T10:00:00Z"}
    if ruta in archivos:
        d.update(file={}, size=len(archivos[ruta]), eTag=f'"{idde(ruta)},{etags[ruta]}"')
        if ruta not in SIN_ENLACE: d["@microsoft.graph.downloadUrl"] = "https://descarga.example/" + idde(ruta)
    else:
        d.update(folder={"childCount": len({r for r in todos() if padre(r) == ruta})}, eTag='"f"')
    return d

def graph(route):
    req = route.request
    u = urlparse(req.url); p = unquote(u.path).replace('/v1.0', '', 1); q = parse_qs(u.query)
    ok = lambda obj, st=200: route.fulfill(status=st, content_type='application/json', body=json.dumps(obj), headers={'Access-Control-Allow-Origin': '*'})
    err = lambda st, msg: ok({"error": {"code": str(st), "message": msg}}, st)
    if p == '/me': return ok({"id": "ID-PRUEBA-123", "displayName": "Usuario Prueba", "userPrincipalName": "prueba@example.com"})
    ms = re.match(r'^/drives/D1/items/([^/:]+):/(.*):/createUploadSession$', p)
    if ms and req.method == 'POST':   # sesión de subida (archivos grandes)
        destino = rutade(ms.group(1)) + '/' + ms.group(2)
        if destino in archivos: return err(409, 'Ya existe')
        sid = 's' + str(len(SESIONES)); SESIONES[sid] = {'ruta': destino, 'datos': b''}
        return ok({"uploadUrl": "https://subida.example/" + sid})
    if p == '/me/drive/root': return ok(item(''))
    mb = re.match(r"^/drives/D1/items/([^/:]+)/search\(q='(.*)'\)$", p)
    if mb:  # búsqueda por nombre dentro de una carpeta (y subcarpetas)
        base_b, texto = rutade(mb.group(1)), mb.group(2).replace("''", "'").lower()
        return ok({"value": [item(r) for r in archivos if r.startswith(base_b + '/') and texto in r.split('/')[-1].lower()]})
    m = re.match(r'^/drives/D1/items/([^/:]+)(?::/(.*?))?(?::)?(/children|/content|/thumbnails)?$', p)
    if not m: return err(400, 'ruta no simulada ' + p)
    base, rel, sufijo = rutade(m.group(1)), m.group(2), m.group(3)
    ruta = (base + '/' + rel if base else rel) if rel else base
    ruta = ruta.rstrip('/')
    if req.method == 'GET':
        if sufijo == '/children':
            hijos = sorted({r for r in todos() if padre(r) == ruta})
            return ok({"value": [item(r) for r in hijos]})
        if sufijo == '/thumbnails': return ok({"value": [{"large": {"url": "https://miniatura.example/" + idde(ruta)}}]})
        if sufijo == '/content' and ruta in archivos: return route.fulfill(status=200, body=archivos[ruta], headers={'Access-Control-Allow-Origin': '*'})
        if ruta in archivos or ruta in carpetas: return ok(item(ruta))
        return err(404, 'No existe')
    if req.method == 'PUT' and sufijo == '/content':
        cuerpo = req.post_data_buffer
        if rel is None:  # reemplazo por id
            if req.headers.get('if-match') != item(ruta)['eTag']: return err(412, 'eTag no coincide')
            pon(ruta, cuerpo); return ok(item(ruta))
        if q.get('@microsoft.graph.conflictBehavior') == ['fail'] and ruta in archivos: return err(409, 'Ya existe')
        if any(c in ruta for c in CORTAR): cuerpo = cuerpo[:len(cuerpo) // 2]   # la subida se queda a medias
        pon(ruta, cuerpo); return ok(item(ruta), 201)
    if req.method == 'DELETE': BORRADOS.append(ruta); return err(405, 'no')
    return err(400, 'no simulado')
BORRADOS = []
SESIONES = {}
def subida(route):   # trozos de una sesión de subida
    req = route.request; sid = urlparse(req.url).path.strip('/')
    ses = SESIONES[sid]; rango = req.headers.get('content-range', '')
    m = re.match(r'bytes (\d+)-(\d+)/(\d+)', rango); ini, fin, total = int(m[1]), int(m[2]), int(m[3])
    assert ini == len(ses['datos']), ('trozo fuera de orden', ini, len(ses['datos']))
    ses['datos'] += req.post_data_buffer
    SUBIDAS_TROZOS.append((sid, ini, fin))
    if fin + 1 >= total:
        pon(ses['ruta'], ses['datos'])
        return route.fulfill(status=201, content_type='application/json', body=json.dumps(item(ses['ruta'])), headers={'Access-Control-Allow-Origin': '*'})
    return route.fulfill(status=202, content_type='application/json', body=json.dumps({"nextExpectedRanges": [f"{fin+1}-"]}), headers={'Access-Control-Allow-Origin': '*'})
SUBIDAS_TROZOS = []
CUENTA_PRUEBA = ''
SIN_ENLACE = set()   # archivos para los que OneDrive no da enlace de descarga
CORTAR = set()       # rutas cuya subida se queda a medias

class Silencioso(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8765), functools.partial(Silencioso, directory=RAIZ))
threading.Thread(target=srv.serve_forever, daemon=True).start()

errores = []
with sync_playwright() as pw:
    nav = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
    ctx = nav.new_context(viewport={'width': 400, 'height': 820}, device_scale_factor=2, geolocation={'latitude': 42.2406, 'longitude': -8.7207},
                          permissions=['geolocation', 'microphone', 'clipboard-read', 'clipboard-write'], locale='es-ES', service_workers='block', bypass_csp=True)
    pag = ctx.new_page()
    pag.on('pageerror', lambda e: errores.append(str(e)))
    sin_red = {'ahora': False}  # cuando la prueba corta la red a propósito, los «ERR_FAILED» son esperados
    pag.on('console', lambda m: m.type == 'error' and '404 (Not Found)' not in m.text and '409 (Conflict)' not in m.text and not (sin_red['ahora'] and 'ERR_FAILED' in m.text) and errores.append(m.text))
    def config_js(r):
        txt = open(os.path.join(RAIZ, 'js/config.js')).read().replace('PEGAR_AQUI_EL_ID_DE_CLIENTE', '00000000-0000-0000-0000-000000000000')
        r.fulfill(content_type='text/javascript', headers={'Cache-Control': 'no-store'}, body=re.sub(r"CUENTA_ID: '[^']*',", f"CUENTA_ID: '{CUENTA_PRUEBA}',", txt))
    ctx.route('**/js/config.js', config_js)
    ctx.route('https://subida.example/**', subida)
    # Red simulada: window.__tipoRed = 'wifi' | 'cellular'
    ctx.add_init_script("Object.defineProperty(navigator, 'connection', { configurable: true, get() { return { get type() { return window.__tipoRed || 'wifi'; }, addEventListener() {} }; } });")
    def autorizar(r):
        q = parse_qs(urlparse(r.request.url).query)
        r.fulfill(status=302, headers={'Location': f"{q['redirect_uri'][0]}?code=CODIGO&state={q['state'][0]}"})
    ctx.route('https://login.microsoftonline.com/**/authorize*', autorizar)
    ctx.route('https://login.microsoftonline.com/**/token', lambda r: r.fulfill(content_type='application/json', headers={'Access-Control-Allow-Origin': '*'},
              body=json.dumps({"access_token": "TOKEN", "refresh_token": "RT", "expires_in": 3600})))
    ctx.route('https://graph.microsoft.com/**', graph)
    ctx.route('https://descarga.example/**', lambda r: r.fulfill(body=archivos[rutade(urlparse(r.request.url).path[1:])], headers={'Access-Control-Allow-Origin': '*'}))
    ctx.route('https://onedrive.example/**', lambda r: r.fulfill(body='<html><body>OneDrive simulado</body></html>', content_type='text/html'))
    ctx.route('https://miniatura.example/**', lambda r: r.fulfill(body=PNG, content_type='image/png'))
    ctx.route('https://nominatim.openstreetmap.org/**', lambda r: r.fulfill(content_type='application/json', headers={'Access-Control-Allow-Origin': '*'},
              body=json.dumps({"address": {"road": "Rúa Ficticia", "house_number": "7", "city": "Vigo"}})))

    foto = lambda n: pag.screenshot(path=os.path.join(CAPTURAS, n))
    pag.goto('http://127.0.0.1:8765/')
    pag.get_by_text('Entrar con mi cuenta de Microsoft').click()
    pag.get_by_text('Elige un PIN').wait_for()
    foto('1-pin.png')
    for _ in range(2):
        for d in '1357': pag.locator('.teclado button', has_text=d).click()
        pag.locator('.teclado button', has_text='✓').click()
    pag.get_by_text('Mi OneDrive').wait_for()
    pag.wait_for_selector('.lista li'); assert 'null' not in pag.inner_text('main'), 'sin «null» al elegir carpeta'
    pag.get_by_text('Expedientes', exact=True).click()
    pag.get_by_text('Contiene 3 carpetas de expediente.').wait_for()
    pag.get_by_text('Usar esta carpeta').click()
    pag.locator('.lista li', has_text='Ana Ejemplo').wait_for()
    foto('2-directorio.png')
    pag.fill('input[type=search]', 'bruno')
    assert pag.locator('.lista li').count() == 1
    pag.fill('input[type=search]', '')
    pag.locator('.lista li', has_text='Ana Ejemplo').click()
    pag.get_by_text('Sale del domicilio a pie.').wait_for()
    assert pag.get_by_text('👤 Colaboradora Inventada').count() == 1
    pag.wait_for_selector('.mini img')
    foto('3-historial.png')
    pag.get_by_role('tab', name='Datos').click(); pag.get_by_text('Empresa Imaginaria S.L.').wait_for(); pag.wait_for_selector('.identificacion .mini img'); foto('4-datos.png')
    # Familiares, otros trabajos y vehículos en la ficha, con sus fotos
    pag.get_by_text('Berta Inventada Ficticia').wait_for()
    idt = pag.locator('section.identificacion')
    it_txt = idt.inner_text()
    for t in ('Ana Ejemplo Ficticia', '46 años', 'Estatura', 'Rúa Inventada 12, 3º', '0000XXX', 'Taller Imaginario S.L. · Mecánico · 08:00 - 17:00'):
        assert t in it_txt, (t, it_txt)
    assert pag.locator('section.tarjeta').first.get_attribute('class').find('identificacion') >= 0, 'la identificación va la primera'
    assert pag.locator('.foto-cabecera').count() == 0, 'la foto principal no se repite'
    assert 'Portal con cámara' in pag.locator('section.tarjeta').filter(has=pag.locator('h3', has_text='Direcciones')).inner_text()
    th = pag.locator('section.tarjeta').filter(has=pag.locator('h3', has_text='Hij@'))
    assert 'Carlos Ejemplo' in th.inner_text() and 'Colegio Imaginario' in th.inner_text()
    tf = pag.locator('section.tarjeta').filter(has=pag.locator('h3', has_text='Familia y entorno'))
    tf.locator('.mini img').nth(1).wait_for()
    assert 'Hermana' in tf.inner_text() and '30 años' in tf.inner_text() and tf.locator('a.mapa:not(.ruta)').count() == 1 and tf.locator('a.ruta').count() == 1
    assert 'Taller Imaginario S.L.' in pag.inner_text('main') and '08:00 - 17:00' in pag.inner_text('main')
    tv = pag.locator('section.tarjeta').filter(has=pag.locator('h3', has_text='Vehículos'))
    tv.locator('.mini img').first.wait_for()
    assert '0000XXX' in tv.inner_text()
    assert 'Persona Inventada' not in tv.inner_text(), 'en la ficha, el vehículo va abreviado'
    textoDatos = pag.inner_text('main')
    assert 'Mapa' not in textoDatos.split('Otros datos')[-1][:0] and ' mapa' not in textoDatos.lower().replace('📍 mapa', ''), 'campos internos (__MAPA) ocultos'
    assert 'Descartadas' not in textoDatos and 'DESCARTADAS' not in textoDatos
    td = pag.locator('section.tarjeta').filter(has=pag.locator('h3', has_text='Direcciones'))
    assert 'Domicilio habitual' in td.inner_text(), 'el tipo de domicilio va junto a su dirección'
    assert 'tipo' not in pag.inner_text('main').lower().split('otros datos')[-1] if 'Otros datos' in pag.inner_text('main') else True
    assert 'Dirección' in tf.inner_text() and 'Direccion' not in tf.inner_text() and '1234 BCD' in tf.inner_text()
    pag.screenshot(path=os.path.join(CAPTURAS, '23-ficha-familiares.png'), full_page=True)
    assert pag.get_by_text('Vigo (Pontevedra)').count() == 1, 'población y provincia junto a la dirección'
    assert 'Cliente Secreto' not in pag.inner_text('main') and 'clave-inventada' not in pag.inner_text('main')
    enlace = pag.locator('a.mapa').first.get_attribute('href'); assert 'Pontevedra' in enlace and 'Espa' in enlace, enlace
    guardado = pag.evaluate('''() => new Promise(ok => { const r = indexedDB.open('aletheia-campo'); r.onsuccess = () => { const g = r.result.transaction('cache').objectStore('cache').getAll(); g.onsuccess = () => ok(JSON.stringify(g.result)); }; })''')
    assert 'Cliente Secreto' not in guardado and 'clave-inventada' not in guardado and 'Rúa Inventada 12, 3º' in guardado, 'en el móvil solo lo necesario'
    assert pag.locator('a[href^="https://www.google.com/maps"]').count() >= 1
    pag.get_by_role('tab', name='Vehículos').click()
    assert not pag.get_by_text('Persona Inventada').is_visible(), 'datos de la DGT plegados'
    pag.get_by_text('Ver todos los datos').first.click()
    pag.get_by_text('Persona Inventada').wait_for()
    foto('24-vehiculo-abreviado.png')
    with pag.expect_popup() as pop:
        pag.get_by_text('📄 Abrir PDF').click()
    pop.value.wait_for_load_state()
    assert rutade(pop.value.url.rsplit('/', 1)[1]) == f'{E}/0440 - EDP0150 - Ana Ejemplo/Documentos/Informes DGT/Informe DGT 0000XXX 2026-10-02.pdf', pop.value.url
    pop.value.close(); pag.get_by_text('0000XXX').wait_for(); foto('5-vehiculos.png')
    pag.get_by_role('tab', name='Fotos').click()
    pag.get_by_text('Familiar inventada').wait_for()
    assert pag.locator('.rejilla .mini').count() == 4, pag.locator('.rejilla .mini').count()  # principal, 2 de la familiar y la del coche (sin repetir)
    # Ver en grande: con enlace de descarga y SIN él (como pasa en algunas cuentas de OneDrive)
    for sin_enlace in (False, True):
        if sin_enlace: SIN_ENLACE.update(k for k in list(archivos) if k.lower().endswith(('.jpg', '.jpeg', '.png')))
        pag.locator('.rejilla .mini').nth(1 if sin_enlace else 0).click()
        pag.wait_for_function("document.querySelector('.visor-zona img')?.src?.startsWith('blob:') && document.querySelector('.visor-zona img').naturalWidth > 0", timeout=10000)
        assert pag.locator('.visor-estado').inner_text() == ''
        if not sin_enlace:
            caja = pag.locator('.visor-zona').bounding_box()
            pag.mouse.dblclick(caja['x'] + caja['width'] / 2, caja['y'] + caja['height'] / 2)
            pag.wait_for_timeout(100)
            assert 'scale(2.5)' in pag.locator('.visor-zona img').get_attribute('style'), pag.locator('.visor-zona img').get_attribute('style')
            foto('5a-visor-foto.png')
        pag.go_back()  # el «atrás» del móvil cierra el visor y no sale del expediente
        pag.wait_for_selector('.visor', state='detached')
        pag.wait_for_function("document.querySelectorAll('.rejilla .mini').length === 4")
    SIN_ENLACE.clear()
    pag.get_by_role('tab', name='Propiedades').click(); pag.get_by_text('CRU / IDUFIR').wait_for(); foto('5b-propiedades.png')
    pag.get_by_role('tab', name='PDF').click(); pag.get_by_text('Informe inventado.pdf').wait_for()
    pag.get_by_role('tab', name='Historial').click()

    # --- Entrada SIN cobertura ---
    ctx.set_offline(True)
    pag.get_by_text('＋ Nueva entrada').click()
    pag.get_by_text('GPS: 42.240600, -8.720700').wait_for()
    assert pag.input_value('main input[placeholder^="Calle"]') == '', 'sin red, el lugar no se rellena con coordenadas'
    pag.fill('main input[placeholder^="Calle"]', 'Praza Inventada 3, Vigo')
    pag.fill('textarea', 'Entra en un bar (entrada de prueba sin cobertura).')
    pag.set_input_files('input[type=file][multiple]', files=[{'name': 'campo.jpg', 'mimeType': 'image/jpeg', 'buffer': PNG}])
    pag.fill('.rejilla input', 'Fachada del bar')
    foto('6-nueva-entrada.png')
    pag.get_by_text('Guardar entrada').click()
    pag.get_by_text('Pendiente de subir').wait_for()
    foto('7-pendiente.png')
    json_ruta = f'{E}/0440 - EDP0150 - Ana Ejemplo/Información 0440.json'
    assert len(json.loads(archivos[json_ruta])['valores']['HISTORIAL']) == 1, 'sin red no debe subir'

    # El PC guarda la ficha mientras tanto (añade un teléfono y una entrada suya)
    f = json.loads(archivos[json_ruta]); f['valores']['TELEFONO_2'] = '611 111 111'
    f['valores']['HISTORIAL'].append({"FECHA": "04/11/2026", "HORA": "12:00", "LUGAR": "", "GPS": "42.240612, -8.720700", "VIA": "coche", "ordenador": "PC-PRUEBA",
        "TEXTO": "Entrada escrita en el PC", "FOTOS": [{"ruta": "Imagenes/Aportaciones/foto1.jpg", "pie": "", "giro": 90, "tapar": [[0.0, 0.25, 1.0, 0.5]], "DATO_FUTURO": 1e-05}]})
    texto_pc = json.dumps(f, indent=4, ensure_ascii=False)
    pon(json_ruta, texto_pc.encode())

    # --- Vuelve la cobertura ---
    ctx.set_offline(False)
    pag.evaluate("window.dispatchEvent(new Event('online'))")
    pag.wait_for_function("!document.body.innerText.includes('Pendiente de subir')", timeout=15000)
    pag.get_by_text('Entrada escrita en el PC').wait_for()
    foto('8-subida.png')

    h = json.loads(archivos[json_ruta])
    # Lo que escribió el PC queda intacto, con sus tipos: quitando la entrada nueva sale el mismo texto exacto
    sin_nueva = json.loads(archivos[json_ruta]); sin_nueva['valores']['HISTORIAL'].pop()
    assert json.dumps(sin_nueva, indent=4, ensure_ascii=False) == texto_pc, 'cambió algo de lo que escribió el PC'
    assert archivos[json_ruta].decode() == json.dumps(h, indent=4, ensure_ascii=False), 'formato distinto del de Python'
    assert '"tapar": [\n' in archivos[json_ruta].decode() and '0.0,' in archivos[json_ruta].decode() and '1e-05' in archivos[json_ruta].decode()
    assert h['programa'] == 'Generador de Fichas'
    assert h['valores']['TELEFONO_2'] == '611 111 111', 'se conserva lo del PC'
    textos = [e['TEXTO'] for e in h['valores']['HISTORIAL']]
    assert textos == ['Sale del domicilio a pie.', 'Entrada escrita en el PC', 'Entra en un bar (entrada de prueba sin cobertura).'], textos
    nueva = h['valores']['HISTORIAL'][-1]
    assert nueva['GPS'] == '42.240600, -8.720700', nueva
    assert list(nueva) == ['FECHA', 'HORA', 'LUGAR', 'GPS', 'TEXTO', 'FOTOS'], list(nueva)
    assert 'GPS' not in h['valores']['HISTORIAL'][0], 'las entradas antiguas no se tocan'
    assert h['valores']['HISTORIAL'][1]['GPS'] == '42.240612, -8.720700' and h['valores']['HISTORIAL'][1]['FOTOS'][0]['giro'] == 90, 'la del PC queda con sus datos'
    assert pag.locator('a.mapa[href*="42.240600%2C-8.720700"]').count() == 1, 'el mapa de la entrada va a las coordenadas'
    assert nueva['LUGAR'] == 'Praza Inventada 3, Vigo' and re.fullmatch(r'\d\d/\d\d/\d{4}', nueva['FECHA']) and re.fullmatch(r'\d\d:\d\d', nueva['HORA'])
    assert nueva['FOTOS'][0]['pie'] == 'Fachada del bar' and nueva['FOTOS'][0]['ruta'].startswith('Imagenes/Aportaciones/MOVIL_')
    assert f"{E}/0440 - EDP0150 - Ana Ejemplo/{nueva['FOTOS'][0]['ruta']}" in archivos
    assert archivos[json_ruta].decode().startswith('{\n    "programa"'), 'mismo estilo que Python (indent=4)'
    reg = archivos[f'{E}/0440 - EDP0150 - Ana Ejemplo/Registro de actividad 0440.txt']
    assert reg.startswith(b'Fecha\tHora\tOrdenador\tUsuario\tAcci\xc3\xb3n\tDetalle\r\n')
    print(reg.decode('utf-8-sig'))

    # --- Nota de voz SIN cobertura ---
    num_hist = len(h['valores']['HISTORIAL'])
    ctx.set_offline(True)
    pag.get_by_role('button', name='🎙 Nota de voz', exact=True).click()
    pag.get_by_text('Grabando. Pulsa «Parar» al terminar.').wait_for()
    assert pag.locator('.grabando-indicador .punto').is_visible()
    pag.wait_for_function("document.querySelector('.grabando-indicador .tiempo').textContent >= '0:02'", timeout=8000)
    foto('10-grabando.png')
    pag.fill('main input[placeholder^="Calle"]', 'Rúa da Nota 5, Vigo')
    pag.get_by_text('■ Parar y guardar').click()
    pag.get_by_text('Nota guardada').wait_for()
    assert not pag.get_by_text('■ Parar y guardar').is_visible(), 'el botón de parar desaparece al guardar'
    # Descartar y volver a grabar (la nota solo está en el móvil)
    assert pag.evaluate("new Promise(ok => { const r = indexedDB.open('aletheia-campo'); r.onsuccess = () => { const g = r.result.transaction('pendientes').objectStore('pendientes').count(); g.onsuccess = () => ok(g.result); }; })") == 1
    pag.once('dialog', lambda d: d.accept())
    pag.get_by_text('🗑 Descartar y volver a grabar').click()
    pag.get_by_text('Grabando. Pulsa «Parar» al terminar.').wait_for()
    assert pag.evaluate("new Promise(ok => { const r = indexedDB.open('aletheia-campo'); r.onsuccess = () => { const g = r.result.transaction('pendientes').objectStore('pendientes').count(); g.onsuccess = () => ok(g.result); }; })") == 0, 'la descartada desaparece del móvil'
    pag.wait_for_timeout(2200)
    pag.fill('main input[placeholder^="Calle"]', 'Rúa da Nota 5, Vigo')
    pag.get_by_text('■ Parar y guardar').click()
    pag.get_by_text('Nota guardada').wait_for()
    pag.set_input_files('input[type=file][multiple]', files=[{'name': 'despues.jpg', 'mimeType': 'image/jpeg', 'buffer': PNG}])
    foto('11-nota-guardada.png'); pag.screenshot(path=os.path.join(CAPTURAS, '11b-nota-guardada-completa.png'), full_page=True)
    pag.get_by_text('Listo', exact=True).click()
    pag.get_by_text('🎙 Audio pendiente de subir').first.wait_for()
    assert pag.locator('article.pendiente audio').count() == 1, 'se puede escuchar en el móvil antes de subir'
    assert pag.locator('article.pendiente .estado-audio', has_text='Pendiente de subir').count() == 1
    foto('12-nota-pendiente.png')
    assert len(json.loads(archivos[json_ruta])['valores']['HISTORIAL']) == num_hist, 'sin red no sube'

    # --- Otra nota: la app pasa a segundo plano mientras graba → se para y se guarda sola ---
    pag.get_by_role('button', name='🎙 Nota de voz', exact=True).click()
    pag.get_by_text('Grabando. Pulsa «Parar» al terminar.').wait_for()
    pag.wait_for_timeout(1500)
    pag.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange'))")
    pag.get_by_text('pasó a segundo plano').wait_for()
    pag.get_by_text('Nota guardada').wait_for()
    pag.evaluate("delete document.hidden; Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })")
    assert pag.evaluate("document.querySelectorAll('audio').length") >= 1
    pag.get_by_label('Atrás').click()   # salir con «atrás» también la deja lista para subir
    pag.wait_for_function("document.querySelectorAll('article.pendiente').length === 2")

    # --- Vuelve la cobertura: se suben las dos ---
    ctx.set_offline(False)
    pag.evaluate("window.dispatchEvent(new Event('online'))")
    pag.wait_for_function("!document.body.innerText.includes('Pendiente de subir')", timeout=20000)
    pag.get_by_text('▶ Escuchar nota de voz').first.wait_for()
    foto('13-nota-subida.png')
    h2 = json.loads(archivos[json_ruta])
    notas = [e for e in h2['valores']['HISTORIAL'] if 'AUDIO' in e]
    assert len(notas) == 2, notas
    n1 = notas[0]
    assert list(n1) == ['FECHA', 'HORA', 'LUGAR', 'GPS', 'TEXTO', 'FOTOS', 'AUDIO', 'AUDIO_ESTADO', 'AUDIO_DURACION', 'AUDIO_SHA256', 'ordenador'], list(n1)
    import hashlib as _h
    assert n1['AUDIO_SHA256'] == _h.sha256(archivos[f'{E}/0440 - EDP0150 - Ana Ejemplo/' + n1['AUDIO']]).hexdigest(), 'huella del audio'
    assert n1['LUGAR'] == 'Rúa da Nota 5, Vigo' and n1['GPS'] == '42.240600, -8.720700' and n1['TEXTO'] == '' and n1['AUDIO_ESTADO'] == 'pendiente' and n1['ordenador'] == 'Móvil'
    assert n1['AUDIO_DURACION'] >= 2, n1
    assert re.fullmatch(r'Audios/Nota \d{4}-\d\d-\d\d \d\d-\d\d-\d\d( \(\d\))?\.(m4a|webm)', n1['AUDIO']), n1['AUDIO']
    # La HORA y la FECHA de cada nota coinciden al minuto con el nombre del audio (inicio de la grabación)
    for n in notas:
        mm = re.search(r'Nota (\d{4})-(\d\d)-(\d\d) (\d\d)-(\d\d)', n['AUDIO'])
        assert n['FECHA'] == f'{mm[3]}/{mm[2]}/{mm[1]}' and n['HORA'] == f'{mm[4]}:{mm[5]}', (n['FECHA'], n['HORA'], n['AUDIO'])
    assert n1['FOTOS'][0]['ruta'].startswith('Imagenes/Aportaciones/MOVIL_')
    assert notas[0]['AUDIO'] != notas[1]['AUDIO']
    for n in notas:
        datos = archivos[f'{E}/0440 - EDP0150 - Ana Ejemplo/' + n['AUDIO']]
        assert len(datos) > 1000, 'el audio tiene contenido'
        print('Audio subido:', n['AUDIO'], len(datos), 'bytes', n['AUDIO_DURACION'], 's')
        open(os.path.join(CAPTURAS, os.path.basename(n['AUDIO'])), 'wb').write(datos)
        cab = datos[:64]
        if n['AUDIO'].endswith('.webm'): assert datos[:4] == b'\x1a\x45\xdf\xa3', 'no es WebM'
        if n['AUDIO'].endswith('.m4a'): assert b'ftyp' in cab and b'Opus' not in datos[:4000], 'm4a sin AAC'
    # Lo que había (incluido lo del PC) sigue idéntico
    sin = json.loads(archivos[json_ruta]); sin['valores']['HISTORIAL'] = sin['valores']['HISTORIAL'][:num_hist]
    assert json.dumps(sin, indent=4, ensure_ascii=False) == json.dumps(h, indent=4, ensure_ascii=False)
    reg2 = archivos[f'{E}/0440 - EDP0150 - Ana Ejemplo/Registro de actividad 0440.txt'].decode()
    assert reg2.count('\tNota de voz grabada\tNota ') == 2, reg2

    # --- Escuchar notas cuyo audio ya no está en el móvil (encargo «No se encuentra el audio») ---
    carpeta_exp = f'{E}/0440 - EDP0150 - Ana Ejemplo'
    a1 = notas[0]['AUDIO']; a2 = notas[1]['AUDIO']
    # Caso 1: el audio se movió a otra carpeta.  Caso 2: OneDrive no da enlace de descarga.  Caso 3: no está.
    datos1 = archivos.pop(f'{carpeta_exp}/{a1}')
    pon(f'{carpeta_exp}/Audios/Transcritas/{a1.split("/")[-1]}', datos1)
    SIN_ENLACE.add(f'{carpeta_exp}/{a2}')
    f3 = json.loads(archivos[json_ruta])
    f3['valores']['HISTORIAL'].append({"FECHA": "12/11/2026", "HORA": "10:45", "LUGAR": "Caso sin audio", "TEXTO": "", "FOTOS": [],
        "AUDIO": "Audios/Nota 2026-11-12 10-45-16.m4a", "AUDIO_ESTADO": "pendiente", "ordenador": "Móvil"})
    pon(json_ruta, json.dumps(f3, indent=4, ensure_ascii=False).encode())
    pag.get_by_label('Atrás').click(); pag.locator('.lista li', has_text='Ana Ejemplo').click()
    pag.get_by_text('Caso sin audio').wait_for()
    assert pag.locator('.estado-audio', has_text='Subido').count() >= 3
    tarjeta_de = lambda ruta: pag.locator('article').filter(has=pag.locator('.lugar')).filter(has_text={'a1': 'Rúa da Nota 5', 'a3': 'Caso sin audio'}.get(ruta, '')) if ruta != 'a2' else pag.locator('article').filter(has_text='GPS 42.240600').filter(has_text='Nota de voz pendiente')
    for clave, esperado in [('a1', 'Encontrado en OneDrive como'), ('a2', None), ('a3', 'El audio no está en el móvil ni en OneDrive')]:
        t = tarjeta_de(clave).first
        t.get_by_text('▶ Escuchar nota de voz').click()
        if esperado: t.get_by_text(esperado).wait_for(timeout=8000)
        if clave != 'a3':
            t.locator('audio[src^="blob:"]').wait_for(timeout=8000)
            n = t.evaluate("a => fetch(a.querySelector('audio').src).then(r => r.arrayBuffer()).then(b => b.byteLength)")
            assert n > 1000, (clave, n)
    assert 'null' not in pag.inner_text('main'), 'no aparece «null»'
    assert tarjeta_de('a3').first.locator('.estado-audio', has_text='No está en OneDrive').count() == 1
    foto('14-escuchar-desde-onedrive.png')
    assert not BORRADOS

    # --- Subida incompleta: la copia del móvil NO se suelta hasta que OneDrive tiene el mismo tamaño ---
    CORTAR.add('Audios/')
    pag.get_by_role('button', name='🎙 Nota de voz', exact=True).click()
    pag.get_by_text('Grabando. Pulsa «Parar» al terminar.').wait_for(); pag.wait_for_timeout(1200)
    pag.get_by_text('■ Parar y guardar').click(); pag.get_by_text('Nota guardada').wait_for()
    pag.get_by_text('Listo', exact=True).click()
    pag.get_by_text('No se pudo subir').wait_for(timeout=15000)
    t = pag.locator('article.pendiente').first
    assert t.get_by_text('🎙 Audio pendiente de subir').is_visible() and t.locator('.estado-audio', has_text='Pendiente de subir').is_visible()
    assert t.locator('audio[src^="blob:"]').count() == 1, 'el audio sigue en el móvil'
    assert 'no ha quedado completo' in t.inner_text()
    foto('15-audio-pendiente.png')
    CORTAR.clear()
    pag.evaluate("window.dispatchEvent(new Event('online'))")
    pag.wait_for_function("!document.body.innerText.includes('Pendiente de subir')", timeout=20000)
    audios = sorted(r for r in archivos if r.startswith(carpeta_exp + '/Audios/') and '/Transcritas/' not in r)
    print('Audios en OneDrive tras el reintento:', [a.split('/Audios/')[1] + f' ({len(archivos[a])} B)' for a in audios])
    ult = [e for e in json.loads(archivos[json_ruta])['valores']['HISTORIAL'] if 'AUDIO' in e][-1]
    assert len(archivos[f'{carpeta_exp}/{ult["AUDIO"]}']) > 1000, 'la entrada apunta al audio completo'

    # --- Barra «⏳ N pendientes · Reintentar ahora» y entrada descartada en el PC ---
    ctx.set_offline(True)
    pag.get_by_text('＋ Nueva entrada').click()
    pag.fill('textarea', 'Entrada que el PC ya había descartado.')
    pag.get_by_text('Guardar entrada').click()
    pag.get_by_text('⏳ 1 pendiente').wait_for()
    pag.get_by_text('Reintentar ahora').click(); pag.get_by_text('Sin conexión: se subirá sola').wait_for()
    assert 'null' not in pag.inner_text('main')
    foto('16-barra-pendientes.png')
    nueva_txt = 'Entrada que el PC ya había descartado.'
    hh = json.loads(archivos[json_ruta]); fecha_hoy = time.strftime('%d/%m/%Y')
    pend_hora = pag.locator('article.pendiente .cab span').first.inner_text().split('·')[1].strip()
    hh['valores']['_DESCARTADAS'] = [["h", fecha_hoy, pend_hora, nueva_txt]]
    pon(json_ruta, json.dumps(hh, indent=4, ensure_ascii=False).encode())
    antes_desc = archivos[json_ruta]
    ctx.set_offline(False)
    try: pag.get_by_text('Reintentar ahora').click(timeout=1500)   # (si la app ya se ha puesto a subir sola, no hace falta)
    except Exception: pass
    pag.wait_for_function("!document.querySelector('.barra-pendientes') || document.querySelector('.barra-pendientes').hidden", timeout=20000)
    assert archivos[json_ruta] == antes_desc, 'lo descartado en el PC no se sube y la ficha no se toca'
    assert 'entrada no subida (descartada en el PC)' in archivos[f'{carpeta_exp}/Registro de actividad 0440.txt'].decode()

    # --- Km del coche: inicio y fin de servicio, y entradas solo con foto ---
    num0 = len(json.loads(archivos[json_ruta])['valores']['HISTORIAL'])
    pag.get_by_role('button', name='▶ Inicio de servicio').click()
    pag.wait_for_function("document.activeElement && document.activeElement.classList.contains('km')")  # teclado de números abierto
    assert pag.input_value('textarea') == 'Se inicia servicio.'
    pag.fill('input.km', 'abc'); pag.get_by_role('button', name='Guardar', exact=True).click()
    pag.get_by_text('Los km deben ser solo cifras').wait_for()
    pag.fill('input.km', '84.120')
    assert pag.locator('main > .estado.error').count() == 0, 'el aviso se quita al corregir'
    foto('17-inicio-servicio.png')
    pag.get_by_role('button', name='Guardar', exact=True).click()
    pag.get_by_text('🚗 84.120\u00a0km').first.wait_for()
    pag.get_by_role('button', name='■ Fin de servicio').click()
    pag.wait_for_function("document.activeElement && document.activeElement.classList.contains('km')")
    pag.fill('textarea', 'Finaliza servicio. Vuelta a la oficina.')
    pag.get_by_role('button', name='Saltar').click()
    # dos entradas solo con foto (sin texto, sin punto)
    for nombre in ('a.jpg', 'b.jpg'):
        pag.get_by_text('＋ Nueva entrada').click()
        pag.set_input_files('input[type=file][multiple]', files=[{'name': nombre, 'mimeType': 'image/jpeg', 'buffer': PNG}])
        pag.get_by_text('Guardar entrada').click()
        pag.get_by_text('＋ Nueva entrada').wait_for()
    # una entrada vacía no se guarda
    pag.get_by_text('＋ Nueva entrada').click(); pag.get_by_text('Guardar entrada').click()
    pag.get_by_text('Escribe una descripción o añade una foto.').wait_for()
    pag.get_by_label('Atrás').click()
    pag.wait_for_function("!document.body.innerText.includes('Pendiente de subir')", timeout=25000)
    primeras = pag.locator('article.entrada').all_inner_texts()[:4]
    assert any('Finaliza servicio' in t for t in primeras) and any('84.120\u00a0km' in t.replace(' km', '\u00a0km') for t in primeras), primeras
    foto('18-km-en-historial.png')
    hk = json.loads(archivos[json_ruta])['valores']['HISTORIAL'][num0:]
    ini = next(e for e in hk if e['TEXTO'] == 'Se inicia servicio.')
    fin = next(e for e in hk if e['TEXTO'].startswith('Finaliza servicio.'))
    solo_foto = [e for e in hk if e['TEXTO'] == '']
    assert ini['KM'] == '84120' and ini['ordenador'] == 'Móvil' and list(ini)[-2:] == ['KM', 'ordenador'], ini
    assert 'KM' not in fin and 'ordenador' not in fin, fin
    assert len(solo_foto) == 2 and solo_foto[0]['FOTOS'][0]['ruta'] != solo_foto[1]['FOTOS'][0]['ruta'], solo_foto
    print('Km:', ini['TEXTO'], ini['KM'], '|', fin['TEXTO'], '| solo foto:', len(solo_foto))

    # --- Copia en conflicto, servicio abierto y matrículas ---
    pon(f'{carpeta_exp}/Información 0440-DESKTOP-PRUEBA.json', b'{}')
    antes_conf = dict(archivos)
    pag.get_by_label('Actualizar').click()
    pag.get_by_text('Hay una copia en conflicto en este expediente').wait_for()
    assert 'Información 0440-DESKTOP-PRUEBA.json' in pag.inner_text('.aviso-conflicto')
    assert archivos == antes_conf, 'la app no toca nada'
    # (la entrada de inicio de antes ya tiene su fin: no hay servicio abierto)
    assert pag.locator('.servicio-abierto').count() == 0
    pag.get_by_role('button', name='▶ Inicio de servicio').click()
    pag.fill('input.km', '90.500'); pag.get_by_role('button', name='Guardar', exact=True).click()
    pag.get_by_text('Servicio iniciado a las').wait_for()
    assert '90.500\u00a0km' in pag.inner_text('.servicio-abierto').replace(' km', '\u00a0km')
    foto('19-servicio-abierto.png')
    # matrículas a mano
    pag.get_by_text('＋ Nueva entrada').click()
    pag.fill('textarea', 'El investigado sube al')
    pag.locator('.chip-mat', has_text='0000XXX').click()
    pag.keyboard.type('y se marcha.')
    assert pag.input_value('textarea') == 'El investigado sube al 0000XXX y se marcha.', pag.input_value('textarea')
    assert 'Marca X Modelo Y' in pag.inner_text('.matriculas')
    assert '1234 BCD' in pag.inner_text('.matriculas') and 'Hermana · Berta' in pag.inner_text('.matriculas')
    foto('20-matriculas.png')
    pag.get_by_text('Guardar entrada').click()
    pag.locator('.servicio-abierto').get_by_text('■ Finalizar servicio').click()
    pag.get_by_role('button', name='Saltar').click()
    pag.wait_for_function("!document.querySelector('.servicio-abierto')", timeout=10000)
    pag.wait_for_function("!document.body.innerText.includes('Pendiente de subir')", timeout=25000)
    hf = json.loads(archivos[json_ruta])['valores']['HISTORIAL']
    assert any(e['TEXTO'] == 'El investigado sube al 0000XXX y se marcha.' for e in hf)

    # --- Resumen del día ---
    assert 'Hoy:' in pag.inner_text('.resumen-dia') and 'entradas' in pag.inner_text('.resumen-dia'), pag.inner_text('main')[:300]
    # --- Hora y lugar de la foto (EXIF) ---
    pag.get_by_text('＋ Nueva entrada').click()
    pag.fill('textarea', 'Foto de la dash cam añadida más tarde.')
    pag.set_input_files('input[type=file][multiple]', os.path.join(RAIZ, 'pruebas', 'foto_exif_inventada.jpg'))
    pag.get_by_text('La foto se hizo el 20/11/2026 a las 09:12 y trae su posición GPS.').wait_for()
    foto('21-hora-de-la-foto.png')
    pag.get_by_text('Usar la hora y el lugar de la foto').click()
    pag.get_by_text('GPS de la foto: 42.240600, -8.720700').wait_for()
    assert pag.input_value('main input[placeholder="dd/mm/aaaa"]') == '20/11/2026' and pag.input_value('main input[placeholder="hh:mm"]') == '09:12'
    pag.wait_for_function("document.querySelector('main input[placeholder^=\"Calle\"]').value !== ''")
    pag.get_by_text('Guardar entrada').click()
    ef = None
    for _ in range(100):   # esperar a que llegue a OneDrive (simulado)
        ef = next((e for e in json.loads(archivos[json_ruta])['valores']['HISTORIAL'] if e['TEXTO'] == 'Foto de la dash cam añadida más tarde.'), None)
        if ef: break
        pag.wait_for_timeout(250)
    assert ef['FECHA'] == '20/11/2026' and ef['HORA'] == '09:12' and ef['GPS'] == '42.240600, -8.720700', ef
    # Una foto sin datos: no se ofrece nada
    pag.get_by_text('＋ Nueva entrada').click()
    pag.set_input_files('input[type=file][multiple]', os.path.join(RAIZ, 'pruebas', 'foto_sin_exif.jpg'))
    pag.wait_for_timeout(600)
    assert not pag.locator('.sugerencia-foto').is_visible()
    pag.once('dialog', lambda d: d.accept())   # «¿Salir sin guardar esta entrada?» → sí
    pag.get_by_label('Atrás').click()
    pag.get_by_text('＋ Nueva entrada').wait_for()
    # --- Modo noche discreto ---
    pag.get_by_label('Modo noche').click()
    assert pag.evaluate("document.documentElement.hasAttribute('data-noche') && localStorage.getItem('modoNoche') === '1'")
    fondo = pag.evaluate("getComputedStyle(document.body).backgroundColor")
    assert fondo in ('rgb(0, 0, 0)',), fondo
    foto('22-modo-noche.png')
    pag.get_by_label('Quitar modo noche').click()
    assert not pag.evaluate("document.documentElement.hasAttribute('data-noche')")

    # --- Trayecto despacho ↔ servicio ---
    pag.get_by_role('button', name='🏢 Salida del despacho').click()
    pag.wait_for_function("document.activeElement && document.activeElement.classList.contains('km')")
    pag.fill('input.km', '99.000'); pag.get_by_role('button', name='Guardar', exact=True).click()
    pag.get_by_text('Saliste del despacho a las').wait_for()
    foto('25-salida-despacho.png')
    pag.get_by_role('button', name='🏢 Llegada al despacho').first.click()
    pag.fill('input.km', '99.150'); pag.get_by_role('button', name='Guardar', exact=True).click()
    pag.wait_for_function("!document.body.innerText.includes('Saliste del despacho')", timeout=10000)
    pag.wait_for_function("document.querySelector('.resumen-dia') && document.querySelector('.resumen-dia').innerText.includes('facturables')", timeout=10000)
    assert '150' in pag.inner_text('.resumen-dia'), pag.inner_text('.resumen-dia')
    tr = None
    for _ in range(100):
        hh = json.loads(archivos[json_ruta])['valores']['HISTORIAL']
        tr = [e for e in hh if e.get('TRAYECTO')]
        if len(tr) == 2: break
        pag.wait_for_timeout(250)
    assert [(e['TRAYECTO'], e['TEXTO'], e['KM'], e['ordenador']) for e in tr] == [('salida', 'Salida del despacho.', '99000', 'Móvil'), ('llegada', 'Llegada al despacho.', '99150', 'Móvil')], tr
    assert pag.get_by_text('🏢 Trayecto (solo para facturar)').count() == 2

    # --- «Cómo llegar» ---
    pag.get_by_role('tab', name='Datos').click()
    ruta_href = pag.locator('section.identificacion a.ruta').first.get_attribute('href')
    assert ruta_href.startswith('https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=') and 'Vigo' in unquote(ruta_href), ruta_href
    pag.get_by_role('tab', name='Historial').click()

    # --- Enlace de Google Maps pegado en el PC (DIRECCION_N__MAPA): se usa en vez de buscar por el texto ---
    f = json.loads(archivos[json_ruta])
    f['valores']['DIRECCION_1__MAPA'] = 'https://maps.app.goo.gl/AbCdEfGh123456789'
    f['valores']['DIRECCION_1__MAPADIR'] = f['valores']['DIRECCION_1']
    archivos[json_ruta] = json.dumps(f, indent=4, ensure_ascii=False).encode()
    pag.get_by_label('Actualizar').click()
    pag.get_by_role('tab', name='Datos').click()
    pag.wait_for_function("document.querySelector('section.identificacion a.mapa')?.href === 'https://maps.app.goo.gl/AbCdEfGh123456789'", timeout=15000)
    assert pag.locator('section.identificacion a.ruta').first.get_attribute('href') == 'https://maps.app.goo.gl/AbCdEfGh123456789'
    assert pag.locator('.aviso-enlace').count() == 0
    # enlace largo con coordenadas y dirección cambiada después: «Cómo llegar» a las coordenadas y aviso
    f = json.loads(archivos[json_ruta])
    f['valores']['DIRECCION_1__MAPA'] = 'https://www.google.com/maps/place/42.2650,-8.7840'
    f['valores']['DIRECCION_1__MAPADIR'] = 'Otra dirección anterior (inventada)'
    archivos[json_ruta] = json.dumps(f, indent=4, ensure_ascii=False).encode()
    pag.get_by_label('Actualizar').click()
    pag.get_by_role('tab', name='Datos').click()
    pag.locator('section.identificacion .aviso-enlace').wait_for(timeout=15000)
    assert unquote(pag.locator('section.identificacion a.ruta').first.get_attribute('href')).endswith('destination=42.265,-8.784')
    assert pag.locator('.tarjeta', has_text='Dirección 1').locator('a.mapa').first.get_attribute('href') == 'https://www.google.com/maps/place/42.2650,-8.7840'
    foto('9b-enlace-mapa-pc.png')
    pag.get_by_role('tab', name='Historial').click()

    # --- Vídeo: con datos móviles espera al Wi-Fi; sube por trozos con su huella ---
    import hashlib
    video = os.urandom(6 * 1024 * 1024 + 12345)
    pag.evaluate("window.__tipoRed = 'cellular'")
    pag.get_by_text('＋ Nueva entrada').click()
    pag.fill('textarea', 'Vídeo de prueba (inventado).')
    pag.set_input_files('input[type=file][accept="video/*"]', files=[{'name': 'clip.mp4', 'mimeType': 'video/mp4', 'buffer': video}])
    pag.get_by_text('🎬 MOVIL_').wait_for()
    pag.get_by_text('Guardar entrada').click()
    pag.get_by_text('al Wi-Fi').wait_for(timeout=15000)
    assert not any('/Videos/' in r for r in archivos), 'con datos móviles no se sube'
    foto('26-video-espera-wifi.png')
    pag.once('dialog', lambda d: d.accept())
    pag.get_by_text('Subir ahora con datos').click()
    ev = None
    for _ in range(160):
        ev = next((e for e in json.loads(archivos[json_ruta])['valores']['HISTORIAL'] if e.get('TEXTO') == 'Vídeo de prueba (inventado).'), None)
        if ev: break
        pag.wait_for_timeout(250)
    assert ev and ev['VIDEOS'][0]['ruta'].startswith('Videos/MOVIL_') and ev['VIDEOS'][0]['sha256'] == hashlib.sha256(video).hexdigest(), ev
    assert archivos[f"{carpeta_exp}/{ev['VIDEOS'][0]['ruta']}"] == video, 'el vídeo llega entero'
    assert len([t for t in SUBIDAS_TROZOS]) >= 2, 'por trozos'
    assert 'Vídeo añadido' in archivos[f'{carpeta_exp}/Registro de actividad 0440.txt'].decode()
    pag.evaluate("window.__tipoRed = 'wifi'")
    pag.get_by_text('🎬 Ver vídeo').first.wait_for(timeout=10000)
    print('Vídeo subido por', len(SUBIDAS_TROZOS), 'trozos; huella', ev['VIDEOS'][0]['sha256'][:16], '…')
    # Fotos con huella
    fh = next(e for e in json.loads(archivos[json_ruta])['valores']['HISTORIAL'] if e.get('TEXTO') == 'Foto de la dash cam añadida más tarde.')
    assert fh['FOTOS'][0]['sha256'] == hashlib.sha256(open(os.path.join(RAIZ, 'pruebas', 'foto_exif_inventada.jpg'), 'rb').read()).hexdigest()

    # --- Vídeo con marca de tiempo (cámara simulada) ---
    pag.get_by_text('＋ Nueva entrada').click()
    pag.fill('textarea', 'Vídeo con marca (inventado).')
    # Simula un móvil con zoom y dos cámaras traseras (la cámara falsa de Chrome no tiene ni lo uno ni lo otro)
    pag.evaluate('''() => {
      window.__zooms = [];
      const gc = MediaStreamTrack.prototype.getCapabilities;
      MediaStreamTrack.prototype.getCapabilities = function () { const c = gc ? gc.call(this) : {}; return this.kind === 'video' ? { ...c, zoom: { min: 1, max: 10, step: 0.1 }, focusMode: ['continuous', 'single-shot', 'manual'] } : c; };
      const ac = MediaStreamTrack.prototype.applyConstraints;
      window.__focos = []; MediaStreamTrack.prototype.applyConstraints = function (c) { const a = c?.advanced?.[0]; if (a?.zoom) { window.__zooms.push(a.zoom); return Promise.resolve(); } if (a?.focusMode || a?.pointsOfInterest) { window.__focos.push(a); return Promise.resolve(); } return ac.call(this, c); };
      const ed = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);
      navigator.mediaDevices.enumerateDevices = async () => { const d = (await ed()).filter((x) => x.kind === 'videoinput');
        return [{ kind: 'videoinput', deviceId: d[0].deviceId, label: 'camera2 0, facing back' }, { kind: 'videoinput', deviceId: d[0].deviceId, label: 'camera2 2, facing back' }, { kind: 'videoinput', deviceId: 'x', label: 'camera2 1, facing front' }]; };
    }''')
    pag.get_by_text('🎥 Vídeo con marca').click()
    pag.get_by_text('La marca de tiempo queda grabada en la imagen.').wait_for()
    pag.wait_for_function("window.__focos.some((a) => a.focusMode === 'continuous' && !a.pointsOfInterest)")
    caja = pag.locator('.marco-lienzo').bounding_box()
    pag.mouse.click(caja['x'] + caja['width'] * 0.5, caja['y'] + caja['height'] * 0.5)
    pag.wait_for_function("window.__focos.some((a) => a.pointsOfInterest)")
    pt = pag.evaluate("window.__focos.find((a) => a.pointsOfInterest).pointsOfInterest[0]")
    assert abs(pt['x'] - 0.5) < 0.05 and abs(pt['y'] - 0.5) < 0.05, pt
    assert pag.locator('.foco-toque').count() == 1
    print('Enfoque al tocar:', pt)
    pag.locator('.zoom-camara').fill('4')
    pag.wait_for_timeout(200)
    assert pag.evaluate('window.__zooms').count(4) >= 1, pag.evaluate('window.__zooms')
    assert pag.locator('.zoom-valor').inner_text() == '4.0×'
    pag.get_by_role('button', name='🔄 Cámara 1/2').click()
    pag.get_by_role('button', name='🔄 Cámara 2/2').wait_for()
    pag.get_by_role('button', name='🔄 Cámara 2/2').click()
    pag.get_by_role('button', name='🔄 Cámara 1/2').wait_for()
    pag.get_by_role('button', name='🔄 Cámara 1/2').click()
    pag.get_by_role('button', name='🔄 Cámara 2/2').wait_for()
    print('Zoom y cambio de cámara: bien')
    # Móvil girado a la izquierda (horizontal): la imagen se gira y el lienzo cambia de forma
    dims = pag.evaluate('''() => { const v = document.querySelector('.video-fuente'), c = document.querySelector('.lienzo-marca');
      window.dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x: 9.8, y: 0.3, z: 0.5 } }));
      return new Promise((ok) => setTimeout(() => ok([v.videoWidth, v.videoHeight, c.width, c.height]), 300)); }''')
    assert dims[2] == dims[1] and dims[3] == dims[0], dims
    # Vuelta a vertical antes de grabar
    dims = pag.evaluate('''() => { const v = document.querySelector('.video-fuente'), c = document.querySelector('.lienzo-marca');
      window.dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x: 0.2, y: 9.8, z: 0.5 } }));
      return new Promise((ok) => setTimeout(() => ok([v.videoWidth, v.videoHeight, c.width, c.height]), 300)); }''')
    assert dims[2] == dims[0] and dims[3] == dims[1], dims
    # Y otra vez horizontal: así se graba; luego girar el móvil ya no cambia el vídeo
    pag.evaluate("window.dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x: 9.8, y: 0.3, z: 0.5 } }))")
    pag.wait_for_timeout(200)
    pag.get_by_role('button', name='● Grabar').click()
    pag.wait_for_timeout(500)
    pag.evaluate("window.dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x: 0, y: 9.8, z: 0.5 } }))")
    dims_grab = pag.evaluate("(() => { const v = document.querySelector('.video-fuente'), c = document.querySelector('.lienzo-marca'); return [v.videoWidth, v.videoHeight, c.width, c.height]; })()")
    assert dims_grab[2] == dims_grab[1] and dims_grab[3] == dims_grab[0], dims_grab
    print('Vídeo con marca girado:', dims_grab)
    pag.get_by_text('Grabando con marca de tiempo…').wait_for()
    pag.wait_for_timeout(2600)
    foto('28-grabando-con-marca.png')
    # Pantalla negra: tapa todo, sigue grabando y un toque la quita
    pag.get_by_role('button', name='🌑').click()
    pag.locator('.capa-negra').wait_for()
    pag.wait_for_timeout(1200)
    assert 'toca para volver' in pag.locator('.capa-negra').inner_text() and '●' in pag.locator('.capa-negra').inner_text()
    foto('31-pantalla-negra.png')
    pag.locator('.capa-negra').click()
    pag.wait_for_selector('.capa-negra', state='detached')
    pag.get_by_role('button', name='■ Parar y guardar').click()
    pag.get_by_text('con marca de tiempo', exact=False).first.wait_for(timeout=15000)
    pag.get_by_text('Guardar entrada').click()
    vm = None
    for _ in range(160):
        vm = next((e for e in json.loads(archivos[json_ruta])['valores']['HISTORIAL'] if e.get('TEXTO') == 'Vídeo con marca (inventado).'), None)
        if vm: break
        pag.wait_for_timeout(250)
    assert vm and vm['VIDEOS'][0].get('marca') is True and '_marca.' in vm['VIDEOS'][0]['ruta'], vm
    datos_vm = archivos[f"{carpeta_exp}/{vm['VIDEOS'][0]['ruta']}"]
    assert vm['VIDEOS'][0]['sha256'] == hashlib.sha256(datos_vm).hexdigest()
    ruta_vm = os.path.join(CAPTURAS, os.path.basename(vm['VIDEOS'][0]['ruta'])); open(ruta_vm, 'wb').write(datos_vm)
    print('Vídeo con marca:', vm['VIDEOS'][0]['ruta'], len(datos_vm), 'bytes')

    # --- Foto con marca de tiempo: dos fotos en la misma entrada, con "marca": true ---
    # --- HORA de una entrada de solo texto: la de «Guardar», no la de abrir la pantalla; la escrita a mano se respeta
    pag.get_by_text('＋ Nueva entrada').click()
    pag.get_by_text('Se pondrá la hora en que guardes', exact=False).wait_for()
    # Simula que la pantalla se abrió hace rato (sin tocar el campo a mano)
    pag.evaluate("[...document.querySelectorAll('input[placeholder=\"hh:mm\"]')].forEach((i) => { i.value = '00:01'; })")
    pag.get_by_placeholder('Qué ha pasado…').fill('Hora al guardar (inventada).')
    antes = datetime.now()
    pag.get_by_text('Guardar entrada').click()
    eh = None
    for _ in range(160):
        eh = next((e for e in json.loads(archivos[json_ruta])['valores']['HISTORIAL'] if e.get('TEXTO') == 'Hora al guardar (inventada).'), None)
        if eh: break
        pag.wait_for_timeout(250)
    assert eh and eh['HORA'] in (antes.strftime('%H:%M'), (antes + timedelta(minutes=1)).strftime('%H:%M')), (eh and eh['HORA'], antes)
    pag.get_by_text('＋ Nueva entrada').click()
    pag.get_by_placeholder('hh:mm').fill('07:15')
    pag.get_by_text('Hora puesta a mano', exact=False).wait_for()
    pag.get_by_placeholder('Qué ha pasado…').fill('Hora a mano (inventada).')
    pag.get_by_text('Guardar entrada').click()
    for _ in range(160):
        em = next((e for e in json.loads(archivos[json_ruta])['valores']['HISTORIAL'] if e.get('TEXTO') == 'Hora a mano (inventada).'), None)
        if em: break
        pag.wait_for_timeout(250)
    assert em and em['HORA'] == '07:15', em
    print('Hora de las entradas: al guardar', eh['HORA'], '· a mano', em['HORA'])

    pag.get_by_text('＋ Nueva entrada').click()
    pag.get_by_placeholder('Qué ha pasado…').fill('Foto con marca (inventada).')
    pag.get_by_text('📸 Foto con marca').click()
    pag.get_by_role('button', name='📸 Hacer foto').wait_for()
    pag.wait_for_function("!document.querySelector('.capa-grabadora .peligro').disabled")
    pag.get_by_role('button', name='📸 Hacer foto').click()
    pag.get_by_role('button', name='Listo (1)').wait_for()
    pag.get_by_role('button', name='📸 Hacer foto').click()
    pag.get_by_role('button', name='Listo (2)').wait_for()
    foto('32-foto-con-marca.png')
    pag.get_by_role('button', name='Listo (2)').click()
    pag.wait_for_selector('.capa-grabadora', state='detached')
    assert pag.locator('.rejilla.grande .mini').count() == 2
    pag.get_by_text('Guardar entrada').click()
    fm = None
    for _ in range(160):
        fm = next((e for e in json.loads(archivos[json_ruta])['valores']['HISTORIAL'] if e.get('TEXTO') == 'Foto con marca (inventada).'), None)
        if fm: break
        pag.wait_for_timeout(250)
    assert fm and len(fm['FOTOS']) == 2 and all(f.get('marca') is True and f['ruta'].endswith('_marca.jpg') for f in fm['FOTOS']), fm
    datos_fm = archivos[f"{carpeta_exp}/{fm['FOTOS'][0]['ruta']}"]
    assert datos_fm[:3] == b'\xff\xd8\xff' and fm['FOTOS'][0]['sha256'] == hashlib.sha256(datos_fm).hexdigest()
    open(os.path.join(CAPTURAS, '33-foto-con-marca.jpg'), 'wb').write(datos_fm)
    print('Foto con marca:', fm['FOTOS'][0]['ruta'], len(datos_fm), 'bytes')

    # --- Buscar en el historial ---
    pag.locator('.buscar-historial').wait_for()
    total_ent = pag.locator('article.entrada').count()
    pag.locator('.buscar-historial').fill('foto con MARCA')
    visibles = pag.locator('article.entrada:visible')
    assert visibles.count() == 1 and 'Foto con marca' in visibles.first.inner_text(), visibles.count()
    pag.get_by_text(f'1 de {total_ent} entradas').wait_for()
    foto('34-buscar-historial.png')
    pag.locator('.buscar-historial').fill('')
    assert pag.locator('article.entrada:visible').count() == total_ent

    # --- Ver un día concreto del historial (◀ ▶ y desplegable), combinable con el buscador ---
    opciones = pag.locator('.sel-dia option').all_inner_texts()
    assert opciones[0].startswith('Todos los días') and len(opciones) >= 3, opciones
    pag.get_by_label('Día anterior').click()  # el día más reciente
    dia1 = pag.locator('.sel-dia').input_value()
    assert pag.locator('article.entrada:visible').count() >= 1
    assert all(dia1 in t for t in pag.locator('article.entrada:visible').all_inner_texts()), dia1
    pag.get_by_label('Día anterior').click()  # el anterior con entradas
    dia2 = pag.locator('.sel-dia').input_value()
    assert dia2 and dia2 != dia1
    assert all(dia2 in t for t in pag.locator('article.entrada:visible').all_inner_texts())
    pag.locator('.resumen-dia', has_text=dia2 + ':').wait_for()
    foto('34b-historial-un-dia.png')
    pag.get_by_label('Día siguiente').click(); assert pag.locator('.sel-dia').input_value() == dia1
    pag.get_by_label('Día siguiente').click(); assert pag.locator('.sel-dia').input_value() == ''
    assert pag.locator('article.entrada:visible').count() == total_ent
    print('Historial por días:', dia1, dia2)

    # --- 📋 Copiar el resumen del día, eligiendo qué se incluye ---
    pag.get_by_label('Copiar resumen del día').click()
    pag.locator('.vista-copia').wait_for()
    t = pag.locator('.vista-copia').input_value()
    assert t.startswith('Exp. 0440 · ') and 'Salida del despacho' not in t and 'Ana Ejemplo' not in t, t
    pag.locator('.opciones-copia label', has_text='Salidas y llegadas al despacho').locator('input').check()
    pag.locator('.opciones-copia label', has_text='Nombre del investigado').locator('input').check()
    t2 = pag.locator('.vista-copia').input_value()
    assert 'Ana Ejemplo' in t2 and len(t2) >= len(t), t2
    foto('34g-copiar-resumen.png')
    pag.locator('.opciones-copia label', has_text='Nombre del investigado').locator('input').uncheck()
    pag.locator('.dialogo').get_by_role('button', name='Copiar').click()
    pag.wait_for_selector('.capa-dialogo', state='detached')
    assert 'Exp. 0440' in pag.evaluate('navigator.clipboard.readText()')
    # 🗺 ruta del día: en la prueba el GPS simulado es siempre el mismo sitio, así que avisa (la ruta se prueba en prueba.mjs)
    pag.get_by_label('Ver la ruta del día').click()
    pag.get_by_text('no tiene al menos dos sitios distintos con GPS', exact=False).wait_for()
    # recuerda las casillas
    pag.get_by_label('Copiar resumen del día').click()
    pag.locator('.opciones-copia label', has_text='Enlace de la ruta').locator('input').check()
    assert pag.locator('.opciones-copia label', has_text='Salidas y llegadas al despacho').locator('input').is_checked()
    pag.locator('.dialogo').get_by_role('button', name='Cerrar').click()

    # --- Pausa de km: «⏸ Pausar km» y «▶ Reanudar km» con los km; lo de en medio no se factura ---
    pag.get_by_text('🏢 Salida del despacho').click()
    pag.locator('input.km').fill('4990')
    pag.get_by_text('Guardar entrada').click()
    pag.get_by_text('▶ Inicio de servicio').first.click()
    pag.locator('input.km').fill('5000')
    pag.get_by_text('Guardar entrada').click()
    pag.get_by_role('button', name='⏸ Pausar km').wait_for(timeout=15000)
    pag.get_by_role('button', name='⏸ Pausar km').click()
    pag.locator('header h1', has_text='Pausar km').wait_for()
    pag.get_by_text('Guardar entrada').click()
    pag.get_by_text('Pon los km del coche', exact=False).wait_for()  # sin km no se puede descontar
    pag.locator('input.km').fill('5100')
    pag.get_by_text('Guardar entrada').click()
    pag.get_by_role('button', name='▶ Reanudar km').wait_for(timeout=15000)
    foto('34c-km-en-pausa.png')
    pag.get_by_role('button', name='▶ Reanudar km').click()
    pag.locator('input.km').fill('5130')
    pag.get_by_text('Guardar entrada').click()
    pag.get_by_role('button', name='⏸ Pausar km').wait_for(timeout=15000)
    pag.get_by_role('button', name='■ Finalizar servicio').click()
    pag.locator('input.km').fill('5200')
    pag.get_by_text('Guardar entrada').click()
    ps = []
    for _ in range(160):
        ps = [x for x in json.loads(archivos[json_ruta])['valores']['HISTORIAL'] if x.get('TRAYECTO') in ('pausa', 'reanuda')]
        if len(ps) == 2: break
        pag.wait_for_timeout(250)
    assert [(x['TRAYECTO'], x['KM'], x['TEXTO']) for x in ps] == [('pausa', '5100', 'Pausa de km (no facturable).'), ('reanuda', '5130', 'Se reanudan los km.')], ps
    pag.get_by_role('button', name='🏢 Llegada al despacho').first.click()
    pag.locator('input.km').fill('5210')
    pag.get_by_text('Guardar entrada').click()
    pag.locator('.resumen-dia', has_text='en pausa 30').wait_for(timeout=15000)
    print('Pausa de km:', pag.locator('.resumen-dia').first.inner_text())

    # --- Marca rápida: un toque guarda hora y GPS; no se sube hasta completarla ---
    def entrada_con(cond):
        for _ in range(160):
            x = next((y for y in json.loads(archivos[json_ruta])['valores']['HISTORIAL'] if cond(y)), None)
            if x: return x
            pag.wait_for_timeout(250)
        raise AssertionError('no llegó la entrada')
    antes_marca = datetime.now()
    pag.get_by_role('button', name='⏱ Marca rápida').click()
    pag.get_by_text('Marca guardada a las', exact=False).wait_for()
    pag.get_by_text('Marca rápida · sin completar', exact=False).wait_for()
    pag.wait_for_timeout(1500)
    n_hist = len(json.loads(archivos[json_ruta])['valores']['HISTORIAL'])
    pag.wait_for_timeout(1500)
    assert len(json.loads(archivos[json_ruta])['valores']['HISTORIAL']) == n_hist, 'la marca no se sube sin completar'
    foto('34d-marca-rapida.png')
    pag.get_by_role('button', name='✏ Completar').first.click()
    pag.locator('header h1', has_text='Completar marca').wait_for()
    pag.locator('textarea').fill('Sale del portal (inventado).')
    pag.get_by_role('button', name='Guardar y subir').click()
    mk = entrada_con(lambda y: y.get('TEXTO') == 'Sale del portal (inventado).')
    assert mk['HORA'] in (antes_marca.strftime('%H:%M'), (antes_marca + timedelta(minutes=1)).strftime('%H:%M')) and mk.get('GPS'), mk
    # «Subir así»
    pag.get_by_role('button', name='⏱ Marca rápida').click()
    pag.get_by_role('button', name='Subir así').first.click()
    entrada_con(lambda y: re.fullmatch(r'Marca rápida \(\d\d:\d\d:\d\d\)\.', y.get('TEXTO') or ''))

    # --- Anular una entrada (no se borra: se añade la anulación y se ve tachada) ---
    pag.get_by_label('Actualizar').click()
    tarj = pag.locator('article.entrada', has_text='Sale del portal (inventado).').first
    tarj.wait_for(timeout=15000)
    tarj.get_by_role('button', name='Anular esta entrada').click()
    pag.get_by_text('Puesta por error').click()
    pag.locator('.dialogo').get_by_role('button', name='Anular').click()
    an = entrada_con(lambda y: (y.get('ANULA') or {}).get('MOTIVO') == 'Puesta por error')
    assert an['ANULA']['FECHA'] == mk['FECHA'] and an['ANULA']['HORA'] == mk['HORA'] and an['ANULA']['TEXTO'] == 'Sale del portal (inventado).', an
    assert any(y.get('TEXTO') == 'Sale del portal (inventado).' for y in json.loads(archivos[json_ruta])['valores']['HISTORIAL']), 'la anulada sigue en la ficha'
    pag.get_by_label('Actualizar').click()
    pag.locator('article.entrada.anulada', has_text='Sale del portal (inventado).').wait_for(timeout=15000)
    foto('34e-entrada-anulada.png')

    # --- Resumen del mes ---
    pag.get_by_label('Resumen del mes').click()
    pag.locator('header h1', has_text='resumen del mes').wait_for()
    pag.get_by_text('de servicio', exact=False).first.wait_for()
    foto('34f-resumen-mes.png')
    pag.get_by_label('Atrás').click()
    pag.locator('header h1', has_text='0440').wait_for()

    # --- Servicio sin cerrar (0441: inicio de hace 2 días sin fin) ---
    hace2 = datetime.now() - timedelta(days=2)
    r41 = f'{E}/0441 - EDP0151 - Bruno Inventado/Información 0441.json'
    f41 = json.loads(archivos[r41])
    f41['valores'].setdefault('HISTORIAL', []).append({'FECHA': hace2.strftime('%d/%m/%Y'), 'HORA': '08:00', 'LUGAR': 'Calle Inventada 1', 'TEXTO': 'Se inicia servicio.', 'FOTOS': [], 'KM': '1000'})
    # y un viaje de varios días: salida hace 3 días y llegada hoy (km facturables = llegada − salida)
    hace3 = datetime.now() - timedelta(days=3)
    f41['valores']['HISTORIAL'] += [
        {'FECHA': hace3.strftime('%d/%m/%Y'), 'HORA': '16:00', 'LUGAR': '', 'TEXTO': 'Salida del despacho.', 'FOTOS': [], 'KM': '900', 'TRAYECTO': 'salida', 'ordenador': 'Móvil'},
        {'FECHA': datetime.now().strftime('%d/%m/%Y'), 'HORA': '00:05', 'LUGAR': '', 'TEXTO': 'Llegada al despacho.', 'FOTOS': [], 'KM': '1500', 'TRAYECTO': 'llegada', 'ordenador': 'Móvil'}]
    archivos[r41] = json.dumps(f41, indent=4, ensure_ascii=False).encode()
    pag.get_by_label('Atrás').click()
    pag.locator('.lista li', has_text='0441').click()
    pag.get_by_text('sigue abierto', exact=False).wait_for()
    foto('35-servicio-sin-cerrar.png')
    pag.get_by_role('button', name='■ Poner el fin de servicio').click()
    pag.get_by_text('Servicio sin cerrar: pon la fecha y la hora', exact=False).wait_for()
    pag.get_by_label('Atrás').click()
    pag.get_by_label('Atrás').click()
    pag.get_by_text('0441: servicio sin cerrar').wait_for()
    foto('36-aviso-directorio.png')

    # --- Expedientes activos (⭐ arriba) ---
    pag.locator('.lista li', has_text='0441').get_by_role('button', name='Marcar como activo').click()
    pag.get_by_text('⭐ Activos').wait_for()
    assert '0441' in pag.locator('.lista li').nth(1).inner_text(), pag.locator('.lista li').nth(1).inner_text()
    foto('36b-activos.png')
    # --- ⭐ listos sin cobertura: se guardan la ficha y las miniaturas de sus fotos ---
    pag.locator('.lista li', has_text='0440').get_by_role('button', name='Marcar como activo').click()
    pag.locator('.estado-preparado', has_text='2 de 2 ⭐ listos sin cobertura').wait_for(timeout=30000)
    minis = pag.evaluate('''() => new Promise((ok) => { const r = indexedDB.open('aletheia-campo'); r.onsuccess = () => { const q = r.result.transaction('cache').objectStore('cache').getAllKeys(); q.onsuccess = () => ok(q.result.filter((k) => String(k).startsWith('mini:'))); }; })''')
    assert len(minis) >= 3, minis
    foto('36c-listos-sin-cobertura.png')
    # sin red (y sin las miniaturas en memoria): las fotos del ⭐ salen de lo guardado en el móvil
    sin_red['ahora'] = True
    ctx.route('https://miniatura.example/**', lambda r: r.abort())
    pag.reload()
    for d in '1357': pag.locator('.capa-bloqueo .teclado button', has_text=d).click()
    pag.locator('.capa-bloqueo .teclado button', has_text='✓').click()
    ctx.route('**/v1.0/**', lambda r: r.abort())
    pag.locator('.lista li', has_text='0440').first.click()
    pag.get_by_role('tab', name='Datos').click()
    pag.wait_for_function("[...document.querySelectorAll('.mini img')].some((i) => i.src.startsWith('blob:') && i.naturalWidth > 0)", timeout=15000)
    ctx.unroute('**/v1.0/**'); ctx.unroute('https://miniatura.example/**')
    pag.wait_for_timeout(500); sin_red['ahora'] = False
    ctx.route('https://miniatura.example/**', lambda r: r.fulfill(body=PNG, content_type='image/png'))
    pag.get_by_label('Atrás').click()
    pag.get_by_text('↩ Último:').wait_for()
    # al quitar la ⭐ se borran sus miniaturas del móvil
    pag.locator('.lista li', has_text='0441').get_by_role('button', name='Quitar de activos').click()
    pag.locator('.estado-preparado', has_text='de 1 ⭐').wait_for(timeout=10000)

    # --- Mi día ---
    pag.get_by_label('Mi día').click()
    pag.locator('header h1', has_text='Mi día').wait_for()
    pag.locator('.fila-dia', has_text='0440').wait_for()
    pag.get_by_text('Total del día').wait_for()
    fila41 = pag.locator('.fila-dia', has_text='0441')
    assert 'viaje desde el ' + hace3.strftime('%d/%m/%Y') in fila41.inner_text() and '600\u00a0km facturables del viaje' in fila41.inner_text(), fila41.inner_text()
    foto('37-mi-dia.png')
    pag.get_by_label('Día anterior').click(); pag.get_by_label('Día anterior').click()
    pag.locator('.fila-dia', has_text='0441').wait_for()
    assert pag.locator('.fila-dia', has_text='0440').count() == 0
    pag.get_by_label('Atrás').click()
    pag.locator('header h1', has_text='Expedientes').wait_for()
    pag.locator('.lista li', has_text='0440').click()
    pag.locator('header h1', has_text='0440').wait_for()

    # --- Vehículos editados desde el móvil (1.25): van a «Vehículos» de la ficha, no al historial ---
    def foto_marca():
        pag.get_by_text('📸 Foto con marca').click()
        pag.wait_for_function("document.querySelector('.capa-grabadora .peligro') && !document.querySelector('.capa-grabadora .peligro').disabled")
        pag.get_by_role('button', name='📸 Hacer foto').click()
        pag.get_by_role('button', name='Listo (1)').click()
        pag.wait_for_selector('.capa-grabadora', state='detached')
    def ficha40(): return json.loads(archivos[json_ruta])
    def esperar(cond, que='el cambio'):
        for _ in range(200):
            f = ficha40()
            r = cond(f)
            if r: return r
            pag.wait_for_timeout(250)
        pend = pag.evaluate('''() => new Promise((ok) => { const r = indexedDB.open('aletheia-campo'); r.onsuccess = () => { const q = r.result.transaction('pendientes').objectStore('pendientes').getAll(); q.onsuccess = () => ok(q.result.map((p) => [p.tipo, p.accion, p.error, p.conflicto, JSON.stringify(p.base), JSON.stringify(p.cambios)])); }; })''')
        raise AssertionError('no llegó ' + que + ' · pendientes: ' + repr(pend))
    def vehs(f): return f['valores'].get('DETALLE_VEHICULOS') or []
    def por_mat(f, m): return next((v for v in vehs(f) if v.get('MATRICULA') == m), None)
    def reg40(): return archivos[f'{carpeta_exp}/Registro de actividad 0440.txt'].decode()
    hist_antes = ficha40()['valores']['HISTORIAL']

    # 1) Vehículo nuevo
    pag.get_by_role('tab', name='Vehículos').click()
    pag.get_by_role('button', name='＋ Añadir vehículo').click()
    pag.locator('header h1', has_text='Añadir vehículo').wait_for()
    pag.locator('.campo-matricula').fill('9876bcd')
    pag.locator('.fila2 input').first.fill('Renault')
    pag.locator('.fila2 input').nth(1).fill('Clio')
    pag.locator('label:text-is("Color") + input').fill('blanco')
    pag.locator('label:text-is("Observaciones") + textarea').fill('Aparcado frente al portal (inventado).')
    foto_marca()
    assert 'null' not in pag.locator('main').inner_text()
    foto('38-vehiculo-nuevo.png')
    pag.get_by_role('button', name='Guardar', exact=True).click()
    vn = esperar(lambda f: por_mat(f, '9876 BCD'), 'el vehículo nuevo')
    assert vn['MARCA'] == 'Renault' and vn['MODELO'] == 'Clio' and vn['COLOR'] == 'blanco' and vn['OBSERVACIONES'] == 'Aparcado frente al portal (inventado).', vn
    assert len(vn['FOTOS']) == 1 and vn['FOTOS'][0]['ruta'].endswith('_marca.jpg') and len(vn['FOTOS'][0]['sha256']) == 64, vn['FOTOS']
    primero = vehs(ficha40())[0]
    assert [k for k in vn if k in primero] == list(primero.keys()) and vn['TITULAR'] == '', list(vn.keys())  # mismo formato que los del PC
    assert ficha40()['valores']['HISTORIAL'] == hist_antes, 'el historial no se toca'
    esperar(lambda f: 'Vehículo añadido\t9876 BCD' in reg40() or 'Vehículo añadido' in reg40(), 'la línea del registro')

    # 2) Editar uno de la ficha (0000XXX): color y una foto; lo demás queda igual
    v0 = por_mat(ficha40(), '0000XXX')
    pag.get_by_label('Actualizar').click()
    pag.get_by_role('tab', name='Vehículos').click()
    pag.locator('section.tarjeta', has_text='0000XXX').get_by_role('button', name='✏ Editar o añadir fotos').click()
    pag.locator('header h1', has_text='Editar vehículo').wait_for()
    assert pag.locator('.campo-matricula').input_value() == '0000XXX'
    pag.get_by_text('Fotos que ya tiene').wait_for()
    assert 'null' not in pag.locator('main').inner_text() and 'object' not in pag.locator('main').inner_text()
    foto('40-editar-vehiculo.png')
    pag.locator('label:text-is("Color") + input').fill('Negro')
    foto_marca()
    pag.get_by_role('button', name='Guardar', exact=True).click()
    ve = esperar(lambda f: (lambda v: v if v and v['COLOR'] == 'Negro' else None)(por_mat(f, '0000XXX')), 'el color')
    assert len(ve['FOTOS']) == len(v0['FOTOS']) + 1 and ve['FOTOS'][:len(v0['FOTOS'])] == v0['FOTOS']
    assert {k: x for k, x in ve.items() if k not in ('COLOR', 'FOTOS')} == {k: x for k, x in v0.items() if k not in ('COLOR', 'FOTOS')}
    esperar(lambda f: 'COLOR: «Gris» → «Negro»' in reg40(), 'el registro del cambio')

    # 3) El PC cambia el mismo campo mientras tanto: manda el PC (y se apunta)
    pag.get_by_label('Actualizar').click()
    pag.get_by_role('tab', name='Vehículos').click()
    pag.locator('section.tarjeta', has_text='0000XXX').get_by_role('button', name='✏ Editar o añadir fotos').click()
    pag.locator('header h1', has_text='Editar vehículo').wait_for()
    f = ficha40(); por_mat(f, '0000XXX')['COLOR'] = 'Rojo (PC)'
    archivos[json_ruta] = json.dumps(f, indent=4, ensure_ascii=False).encode()
    pag.locator('label:text-is("Color") + input').fill('Azul')
    pag.locator('label:text-is("Observaciones") + textarea').fill('Visto en el taller (inventado).')
    pag.get_by_role('button', name='Guardar', exact=True).click()
    vc = esperar(lambda f: (lambda v: v if v and v.get('OBSERVACIONES') == 'Visto en el taller (inventado).' else None)(por_mat(f, '0000XXX')), 'las observaciones')
    assert vc['COLOR'] == 'Rojo (PC)', vc['COLOR']
    esperar(lambda f: 'cambios no aplicados (manda el PC)' in reg40() and 'COLOR' in reg40().split('cambios no aplicados (manda el PC)')[-1], 'el aviso de conflicto')

    # 4) Uno de la ficha SIN matrícula: se le pone la que se descubre
    f = ficha40(); f['valores']['DETALLE_VEHICULOS'].append({**{k: '' for k in v0}, 'FOTOS': [], 'MARCA': 'Citroën', 'MODELO': 'C4', 'COLOR': 'Gris'})
    archivos[json_ruta] = json.dumps(f, indent=4, ensure_ascii=False).encode()
    pag.get_by_label('Actualizar').click()
    pag.get_by_role('tab', name='Vehículos').click()
    pag.locator('section.tarjeta', has_text='Citroën C4').get_by_role('button', name='✏ Editar o añadir fotos').click()
    pag.locator('.campo-matricula').fill('4321cdf')
    pag.get_by_role('button', name='Guardar', exact=True).click()
    vs = esperar(lambda f: por_mat(f, '4321 CDF'), 'la matrícula descubierta')
    assert vs['MARCA'] == 'Citroën' and len(vehs(ficha40())) == len(vehs(f)), 'no se duplica'

    # 5) Lo anotado en el historial por versiones anteriores se pasa a «Vehículos» con un toque
    f = ficha40()
    ruta_vieja = fm['FOTOS'][1]['ruta']  # una foto que ya está en OneDrive y en ningún vehículo
    f['valores']['HISTORIAL'].append({'FECHA': '03/12/2026', 'HORA': '09:29', 'LUGAR': 'Calle Inventada 2', 'TEXTO': 'Vehículo identificado: 5555 FFF · Seat Ibiza · rojo.', 'FOTOS': [{'ruta': ruta_vieja, 'pie': ''}], 'VEHICULO': {'MATRICULA': '5555 FFF', 'MARCA': 'Seat', 'MODELO': 'Ibiza', 'COLOR': 'rojo', 'ORIGEN': 'nuevo'}, 'ordenador': 'Móvil'})
    archivos[json_ruta] = json.dumps(f, indent=4, ensure_ascii=False).encode()
    pag.get_by_label('Actualizar').click()
    pag.get_by_role('tab', name='Vehículos').click()
    pag.get_by_text('Anotados en el historial (versión anterior de la app)').wait_for(timeout=15000)
    foto('39-vehiculos-historial-viejo.png')
    pag.locator('.vehiculo-campo', has_text='5555 FFF').get_by_role('button', name='⤵ Pasar a Vehículos de la ficha').click()
    vp = esperar(lambda f: por_mat(f, '5555 FFF'), 'el vehículo pasado del historial')
    assert vp['MARCA'] == 'Seat' and vp['FOTOS'][0]['ruta'] == ruta_vieja, vp
    pag.get_by_label('Actualizar').click()
    pag.get_by_role('tab', name='Vehículos').click()
    pag.locator('section.tarjeta', has_text='5555 FFF').wait_for(timeout=15000)
    pag.wait_for_timeout(300)
    assert pag.get_by_text('Anotados en el historial (versión anterior de la app)').count() == 0

    # 6) El PC quitó el vehículo antes de que subiera el cambio: no se toca nada y se puede decidir
    pag.locator('section.tarjeta', has_text='4321 CDF').get_by_role('button', name='✏ Editar o añadir fotos').click()
    pag.locator('header h1', has_text='Editar vehículo').wait_for()
    f = ficha40(); f['valores']['DETALLE_VEHICULOS'] = [v for v in vehs(f) if v.get('MATRICULA') != '4321 CDF']
    archivos[json_ruta] = json.dumps(f, indent=4, ensure_ascii=False).encode()
    pag.locator('label:text-is("Color") + input').fill('Verde')
    pag.get_by_role('button', name='Guardar', exact=True).click()
    pag.get_by_role('tab', name='Vehículos').click()
    pag.get_by_text('⚠ No se pudo aplicar').wait_for(timeout=20000)
    foto('41-vehiculo-conflicto.png')
    assert por_mat(ficha40(), '4321 CDF') is None
    pag.once('dialog', lambda d: d.accept())
    pag.get_by_role('button', name='Descartar el cambio').click()
    pag.wait_for_selector('text=⚠ No se pudo aplicar', state='detached')
    assert ficha40()['valores']['HISTORIAL'][:len(hist_antes)] == hist_antes
    print('Vehículos desde el móvil: nuevo, editado, conflicto (manda el PC), matrícula descubierta, pasado del historial y vehículo quitado por el PC')
    pag.get_by_role('tab', name='Historial').click()

    # --- Atajo del icono: ?accion=entrada → directo a «Nueva entrada» del último expediente ---
    # Versión nueva publicada: se avisa en el expediente, pero no a mitad de una entrada
    ctx.route('**/version.json', lambda r: r.fulfill(status=200, body='{"version": "9.9.9"}', headers={'Content-Type': 'application/json'}))
    pag.goto('http://127.0.0.1:8765/?accion=entrada')
    for d in '1357': pag.locator('.capa-bloqueo .teclado button', has_text=d).click()
    pag.locator('.capa-bloqueo .teclado button', has_text='✓').click()
    pag.locator('header h1', has_text='Nueva entrada').wait_for()
    assert 'accion' not in pag.url
    pag.wait_for_timeout(500)
    assert pag.locator('.aviso-version').count() == 0, 'no se avisa a mitad de una entrada'
    pag.get_by_label('Atrás').click()
    pag.locator('header h1', has_text='0440').wait_for()
    pag.get_by_text('Hay una versión nueva (9.9.9).').wait_for()
    foto('30-aviso-version.png')
    pag.get_by_label('Atrás').click()
    pag.get_by_text('↩ Último:').wait_for()

    # --- Atajo del icono «⏱ Marca rápida» (y la marca sigue esperando aunque se vuelva a abrir la app) ---
    n_hist = len(json.loads(archivos[json_ruta])['valores']['HISTORIAL'])
    pag.goto('http://127.0.0.1:8765/?accion=marca')
    for d in '1357': pag.locator('.capa-bloqueo .teclado button', has_text=d).click()
    pag.locator('.capa-bloqueo .teclado button', has_text='✓').click()
    pag.locator('header h1', has_text='0440').wait_for(timeout=15000)
    pag.get_by_text('Marca rápida · sin completar', exact=False).first.wait_for()
    pag.goto('http://127.0.0.1:8765/')  # se vuelve a abrir la app: la marca no se suelta
    for d in '1357': pag.locator('.capa-bloqueo .teclado button', has_text=d).click()
    pag.locator('.capa-bloqueo .teclado button', has_text='✓').click()
    pag.get_by_text('↩ Último:').wait_for(timeout=15000)
    pag.wait_for_timeout(3000)
    assert len(json.loads(archivos[json_ruta])['valores']['HISTORIAL']) == n_hist, 'una marca sin completar no se sube'
    # --- Atajo «Servicio»: abre «Inicio» o, si ya hay uno abierto, «Fin» ---
    def atajo_servicio():
        pag.goto('http://127.0.0.1:8765/?accion=servicio')
        for d in '1357': pag.locator('.capa-bloqueo .teclado button', has_text=d).click()
        pag.locator('.capa-bloqueo .teclado button', has_text='✓').click()
        pag.locator('header h1', has_text='servicio').wait_for(timeout=15000)
        return pag.locator('header h1').inner_text()
    t1 = atajo_servicio()
    assert 'Inicio de servicio' in t1, t1
    pag.locator('input.km').fill('7000')
    pag.get_by_text('Guardar entrada').click()
    pag.locator('header h1', has_text='0440').wait_for()
    t2 = atajo_servicio()
    assert 'Fin de servicio' in t2, t2
    pag.locator('input.km').fill('7040')
    pag.get_by_text('Guardar entrada').click()
    pag.locator('header h1', has_text='0440').wait_for()
    print('Atajo Servicio:', t1, '→', t2)
    n_hist = len(json.loads(archivos[json_ruta])['valores']['HISTORIAL'])
    for _ in range(80):
        n_hist = len(json.loads(archivos[json_ruta])['valores']['HISTORIAL'])
        if not pag.evaluate('''() => new Promise((ok) => { const r = indexedDB.open('aletheia-campo'); r.onsuccess = () => { const q = r.result.transaction('pendientes').objectStore('pendientes').getAll(); q.onsuccess = () => ok(q.result.filter((p) => !p.marca).length); }; })'''): break
        pag.wait_for_timeout(250)
    n_hist = len(json.loads(archivos[json_ruta])['valores']['HISTORIAL'])

    # --- Aviso de entradas atascadas (más de 3 h sin subirse) ---
    pag.evaluate('''() => new Promise((ok) => { const r = indexedDB.open('aletheia-campo'); r.onsuccess = () => {
      const t = r.result.transaction('pendientes', 'readwrite'), st = t.objectStore('pendientes');
      st.getAll().onsuccess = (ev) => { for (const p of ev.target.result) if (p.marca) st.put({ ...p, creado: Date.now() - 5 * 3600000 }); };
      t.oncomplete = () => ok(); }; })''')
    pag.reload()
    for d in '1357': pag.locator('.capa-bloqueo .teclado button', has_text=d).click()
    pag.locator('.capa-bloqueo .teclado button', has_text='✓').click()
    pag.get_by_text('Una entrada lleva más de 3 h sin subirse').wait_for(timeout=15000)
    assert 'marca rápida sin completar' in pag.locator('.aviso-atascadas').inner_text()
    foto('30b-atascadas.png')
    pag.get_by_role('button', name='Ver la primera').click()
    pag.locator('header h1', has_text='0440').wait_for()
    pag.locator('.barra-pendientes .aviso-atascadas').wait_for(timeout=10000)
    pag.get_by_role('button', name='Subir así').first.click()
    for _ in range(80):
        if len(json.loads(archivos[json_ruta])['valores']['HISTORIAL']) == n_hist + 1: break
        pag.wait_for_timeout(250)
    hh = json.loads(archivos[json_ruta])['valores']['HISTORIAL']
    pend = pag.evaluate('''() => new Promise((ok) => { const r = indexedDB.open('aletheia-campo'); r.onsuccess = () => { const q = r.result.transaction('pendientes').objectStore('pendientes').getAll(); q.onsuccess = () => ok(q.result.map((p) => [p.marca, p.esperando, p.error, p.fase, JSON.stringify(p.entrada)])); }; })''')
    assert len(hh) == n_hist + 1, (len(hh), n_hist, [x.get('TEXTO') for x in hh[-3:]], pend)
    pag.get_by_label('Atrás').click()
    pag.get_by_text('↩ Último:').wait_for()

    # --- Ajustes (ya estamos en la lista de expedientes) ---
    pag.get_by_label('Ajustes').click(); pag.get_by_text('Cerrar sesión y borrar datos del móvil').wait_for(); foto('9-ajustes.png')
    pag.get_by_text('ficha(s) guardada(s) en el móvil', exact=False).wait_for()
    pag.get_by_text('Borrar fichas guardadas ahora').wait_for()
    # --- Uso privado: el código de la cuenta en Ajustes; con otra cuenta, «App de uso privado» sin perder nada ---
    pag.get_by_text('ID-PRUEBA-123').wait_for()
    pend_antes = pag.evaluate("new Promise(ok => { const r = indexedDB.open('aletheia-campo'); r.onsuccess = () => { const g = r.result.transaction('pendientes').objectStore('pendientes').count(); g.onsuccess = () => ok(g.result); }; })")
    CUENTA_PRUEBA = 'OTRA-CUENTA'
    pag.goto('http://127.0.0.1:8765/')
    for d in '1357': pag.locator('.capa-bloqueo .teclado button', has_text=d).click()
    pag.locator('.capa-bloqueo .teclado button', has_text='✓').click()
    pag.get_by_text('App de uso privado').wait_for()
    foto('27-uso-privado.png')
    pend_despues = pag.evaluate("new Promise(ok => { const r = indexedDB.open('aletheia-campo'); r.onsuccess = () => { const g = r.result.transaction('pendientes').objectStore('pendientes').count(); g.onsuccess = () => ok(g.result); }; })")
    assert pend_despues == pend_antes, 'no se pierde nada pendiente'
    sesion = pag.evaluate("new Promise(ok => { const r = indexedDB.open('aletheia-campo'); r.onsuccess = () => { const g = r.result.transaction('kv').objectStore('kv').get('sesion'); g.onsuccess = () => ok(!!g.result); }; })")
    assert not sesion, 'la sesión de la otra cuenta se descarta'
    nav.close()
srv.shutdown()

assert not BORRADOS, 'la app intentó borrar algo'
if errores: print('ERRORES EN CONSOLA:', *errores, sep='\n  '); sys.exit(1)
print('PRUEBA EN NAVEGADOR SUPERADA. Capturas en', CAPTURAS)
