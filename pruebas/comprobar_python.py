# Lo usa prueba.mjs: compara con Python real lo que escribe la app.
import json, sys
d = json.loads(sys.stdin.read())
orig, res, indent, ascii_, n = d['original'], d['resultado'], d['indent'], d['ascii'], d['nuevas']
def dumps(o): return json.dumps(o, indent=indent, ensure_ascii=ascii_)
O, R = json.loads(orig), json.loads(res)
oh = O['valores'].get('HISTORIAL') or []
rh = R['valores']['HISTORIAL']
# 1) Lo que había queda igual, con sus tipos (1.0 sigue siendo decimal, no entero)
assert rh[:len(oh)] == oh, 'cambió el historial existente'
assert repr(rh[:len(oh)]) == repr(oh), 'cambió el tipo de algún número: ' + repr(oh)[:200]
sin = json.loads(res); sin['valores']['HISTORIAL'] = sin['valores']['HISTORIAL'][:len(oh)]
if 'HISTORIAL' not in O['valores']: del sin['valores']['HISTORIAL']
elif O['valores']['HISTORIAL'] in (None, ''): sin['valores']['HISTORIAL'] = O['valores']['HISTORIAL']
assert repr(sin) == repr(O), 'cambió algo fuera de las entradas nuevas'
assert len(rh) == len(oh) + n
# 2) Si el original lo escribió Python, el resultado es exactamente lo que escribiría Python
if d.get('comparar_formato'):
    assert dumps(R) == res, 'formato distinto del de Python'
print('ok')
