# Achsschnitt: Umriss der Karosserie in der Ebene x = Radmitte, dazu Kotfluegel und Radhausschale als Linien.
import numpy as np
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union

HAUT = ('lack', 'glas', 'schwarzglas', 'schwarz', 'gummi', 'unten', 'radhaus')
OHNE = ('sitze', 'kabine', 'dach', 'wischer')


def strecken(T, x0, nur):
    """Schnittstrecken (y, z) aller Teile, fuer die nur(stoff, name) gilt"""
    o = []
    for (stoff, name), t in T.items():
        if not nur(stoff, name):
            continue
        P, _, F, _ = t.fertig()
        if not len(F):
            continue
        q = P[F]
        d = q[:, :, 0] - x0
        m = (d.min(1) < 0) & (d.max(1) >= 0)
        for a, e in zip(q[m], d[m]):
            r = []
            for i in range(3):
                j = (i + 1) % 3
                if (e[i] < 0) != (e[j] < 0):
                    r.append(a[i] + (a[j] - a[i]) * e[i] / (e[i] - e[j]))
            if len(r) == 2:
                o.append((r[0][1:], r[1][1:]))
    return o


def kette(L, start, weit=0.6):
    """Strecken der Reihe nach verbinden, beginnend beim Punkt start"""
    L = [(np.asarray(a), np.asarray(b)) for a, b in L if np.linalg.norm(np.subtract(a, b)) > 1e-4]
    o = [np.asarray(start, float)]
    while L:
        d = [min(np.linalg.norm(a - o[-1]), np.linalg.norm(b - o[-1])) for a, b in L]
        i = int(np.argmin(d))
        if d[i] > weit:
            break
        a, b = L.pop(i)
        a, b = (a, b) if np.linalg.norm(a - o[-1]) <= np.linalg.norm(b - o[-1]) else (b, a)
        o += [a, b] if np.linalg.norm(a - o[-1]) > 1e-3 else [b]
    return np.array(o)


def umriss(T, x0, dehnen=9.0):
    """Geschlossene Flaeche: Strecken aufdicken, vereinen, Hohlraeume fuellen, wieder abtragen"""
    L = strecken(T, x0, lambda s, n: (s in HAUT and n not in OHNE) or n == 'rumpf')
    U = unary_union([LineString(q).buffer(dehnen, quad_segs=4) for q in L if np.linalg.norm(q[0] - q[1]) > 1e-3])
    G = max(getattr(U, 'geoms', [U]), key=lambda g: g.area)
    return Polygon(G.exterior).buffer(-dehnen, join_style=2, mitre_limit=3).simplify(0.35)


def schnitt(T, x0, bogen):
    G = umriss(T, x0)
    G = max(getattr(G, 'geoms', [G]), key=lambda g: g.area)
    k = np.array(bogen['kante'])
    oben = k[np.argmin(abs(k[:, 0] - x0) + 1e3 * (k[:, 2] < bogen['mitte'][1]))]
    # Kotfluegel rechts: vom Ende der Boerdelkante um die Lippe herum nach oben
    S = [q for q in strecken(T, x0, lambda s, n: s == 'lack' and n == 'seite') if max(q[0][0], q[1][0]) < 0]
    E = np.array([p for q in S for p in q])
    E = E[E[:, 1] < oben[2] + 6]
    haut = kette(S, E[np.argmax(E[:, 0])])
    haut = np.array(LineString(haut).simplify(0.15).coords)
    R = [q for q in strecken(T, x0, lambda s, n: s == 'radhaus') if max(q[0][0], q[1][0]) < 0]
    E = np.array([p for q in R for p in q])
    schale = kette(R, E[np.argmin(E[:, 0])])
    schale = np.array(LineString(schale).simplify(0.15).coords)
    r = lambda A: np.round(np.asarray(A), 1).tolist()
    return dict(flaeche=r(np.array(G.exterior.coords)[:-1]), haut=r(haut), schale=r(schale))
