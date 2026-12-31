# Messpunkte der Seite sammeln: (u, z, h, sigma)

from k3frei import *
from ring import *

lad = lambda n: lade(n)
P3 = {k: np.array(v) for k, v in json.load(open(ORT + '/punkte3d.json'))['punkte'].items()}
from linien1 import G as G1


def tuer():
    R = {(n, k): spur(n, L, 'tal' if (n, k) != ('dreiviertel', 'tuer_h2') else 'grat')[0] for n, D in G1.items() for k, L in D.items()}
    out = {}
    for k, q in (
        ('tuer_v1', (('seite', 'dreiviertel', None), ('seite', 'nah', None))),
        ('tuer_v2', (('seite', 'dreiviertel', None), ('seite', 'nah', None))),
        ('tuer_h1', (('seite', 'dreiviertel', None),)),
        ('tuer_h1b', (('seite', 'dreiviertel', 'tuer_h1'),)),
        ('tuer_h2', (('seite', 'dreiviertel', None),)),
    ):
        L = []
        for a, b, ka in q:
            X = tri_kurve(R[(a, ka or k)], R[(b, k)], a, b)
            X = X[~np.isnan(X[:, 0])][:, :3]
            L.append(X)
        out[k] = L
    return out


if __name__ == '__main__':
    D = tuer()
    sichere('tuer3d', D)
    print({k: [len(x) for x in v] for k, v in D.items()})
