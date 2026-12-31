import json, numpy as np


def schreibe(teile, pfad):
    """Pruefformat: JSON-Kopf + Rohdaten"""
    kopf = []
    blob = b''
    for (stoff, name), t in teile.items():
        P, N, F, UV = t.fertig()
        if not len(F):
            continue
        o = len(blob)
        a = P.astype('<f4').tobytes() + N.astype('<f4').tobytes() + UV.astype('<f4').tobytes() + F.astype('<u4').tobytes()
        blob += a
        kopf.append(dict(stoff=stoff, name=name, ab=o, n=len(P), f=len(F)))
    h = json.dumps(kopf).encode()
    h += b' ' * (-len(h) % 4)
    open(pfad, 'wb').write(np.array([len(h)], '<u4').tobytes() + h + blob)
    print('geschrieben', pfad, round((len(blob) + len(h)) / 1e6, 2), 'MB', sum(k['f'] for k in kopf), 'Dreiecke')
