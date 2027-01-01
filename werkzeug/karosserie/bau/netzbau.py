# Netzwerkzeug: Flaechen P(a,b) auf Gittern mit Raendern/Loechern vernetzen, Kanten umboerdeln, Rohre, Koerper.
import numpy as np, triangle as tr
from scipy.spatial import cKDTree
from shapely.geometry import Polygon, MultiPolygon, LineString, Point
from shapely.ops import unary_union
from shapely import prepared, contains_xy, distance, points as shp_points


class Teil:
    def __init__(s, stoff, name=''):
        s.stoff = stoff
        s.name = name
        s.P = []
        s.N = []
        s.F = []
        s.UV = []
        s.n = 0

    def dazu(s, P, N, F, UV=None):
        P = np.asarray(P, float).reshape(-1, 3)
        N = np.asarray(N, float).reshape(-1, 3)
        F = np.asarray(F, int).reshape(-1, 3)
        s.P.append(P)
        s.N.append(N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9))
        s.F.append(F + s.n)
        s.UV.append(np.zeros((len(P), 2)) if UV is None else np.asarray(UV, float).reshape(-1, 2))
        s.n += len(P)
        return s

    def fertig(s):
        return (
            (np.concatenate(s.P), np.concatenate(s.N), np.concatenate(s.F), np.concatenate(s.UV))
            if s.P
            else (np.zeros((0, 3)), np.zeros((0, 3)), np.zeros((0, 3), int), np.zeros((0, 2)))
        )


def spiegel(P, N, F):
    return P * [1, -1, 1], N * [1, -1, 1], F[:, ::-1]


def normale(f, a, b, ha=1.0, hb=1.0, ra=None, rb=None):
    """Normale aus Differenzen; ra/rb = zulaessiger Bereich (min,max) je Punkt"""
    a0 = a - ha
    a1 = a + ha
    b0 = b - hb
    b1 = b + hb
    if ra is not None:
        a0 = np.maximum(a0, ra[0])
        a1 = np.minimum(a1, ra[1])
    if rb is not None:
        b0 = np.maximum(b0, rb[0])
        b1 = np.minimum(b1, rb[1])
    N = np.cross(f(a1, b) - f(a0, b), f(a, b1) - f(a, b0))
    return N / np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-12)


def _ringe(poly):
    G = [poly] if isinstance(poly, Polygon) else list(getattr(poly, 'geoms', []))
    return [g for g in G if isinstance(g, Polygon) and g.area > 1e-6]


def dicht(L, h, fest=False):
    """Linienzug auf Schrittweite h bringen, Ecken bleiben"""
    L = np.asarray(L, float)
    o = [L[:1]]
    for a, b in zip(L[:-1], L[1:]):
        n = max(1, int(np.ceil(np.linalg.norm(b - a) / h)))
        o.append(a + (b - a) * (np.arange(1, n + 1) / n)[:, None])
    return np.concatenate(o)


def saumpunkte(f, her, n, gi, R, weiten):
    """Zusaetzliche Punkte in festem Abstand (mm) von allen Raendern.
    An einer Fuge springt das Licht; ohne diese Punkte zieht sich ihr Schatten bis zum naechsten Gitterpunkt ins Blech"""
    ort = lambda q: f(*her(q).T)
    gr = np.array(n) - 1.0
    o = []
    for r in R:
        t = np.roll(r, -1, 0) - np.roll(r, 1, 0)
        d = []
        for e in ([0.04, 0.0], [0.0, 0.04]):
            a, b = np.clip(r - e, 0, gr), np.clip(r + e, 0, gr)
            d.append((ort(b) - ort(a)) / (b - a).sum(1)[:, None])
        pa, pb = d
        t3 = pa * t[:, :1] + pb * t[:, 1:]
        q = np.cross(np.cross(pa, pb), t3)
        q /= np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-9)
        aa, bb, ab = (pa * pa).sum(1), (pb * pb).sum(1), (pa * pb).sum(1)
        det = np.maximum(aa * bb - ab * ab, 1e-9)
        qa, qb = (q * pa).sum(1), (q * pb).sum(1)
        s = np.stack([(bb * qa - ab * qb) / det, (aa * qb - ab * qa) / det], 1)
        innen = [contains_xy(gi, *(r + v * s * weiten[0]).T) for v in (1, -1)]
        s = s if innen[0].sum() >= innen[1].sum() else -s
        for w in weiten:
            p = r + s * w
            k = contains_xy(gi, *p.T)
            # in Ecken und an engen Stellen kein Gedraenge
            k &= distance(gi.boundary, shp_points(p)) > 0.75 * np.linalg.norm(s * w, axis=1)
            o.append(p[k])
    return np.concatenate(o)


def netz(f, A, B, gebiet=None, rand=0.75, abst=0.42, um=False, nf=None, ha=1.0, hb=1.0, uv=None, ringe=None, punkte=None):
    """f(a,b)->Punkte; A,B Gitterlinien; gebiet shapely in (a,b); punkte = weitere Netzpunkte (a,b), etwa laengs einer Knicklinie.
    Rueckgabe Liste (P,N,F,Rand[(idx)])"""
    A = np.asarray(A, float)
    B = np.asarray(B, float)
    ia = np.arange(len(A))
    ib = np.arange(len(B))
    hin = lambda q: np.stack([np.interp(q[:, 0], A, ia), np.interp(q[:, 1], B, ib)], 1)
    her = lambda q: np.stack([np.interp(q[:, 0], ia, A), np.interp(q[:, 1], ib, B)], 1)
    if gebiet is None:
        gebiet = Polygon([(A[0], B[0]), (A[-1], B[0]), (A[-1], B[-1]), (A[0], B[-1])])
    out = []
    gx, gy = [q.ravel() for q in np.meshgrid(ia, ib, indexing='ij')]
    for g in _ringe(gebiet.intersection(Polygon([(A[0], B[0]), (A[-1], B[0]), (A[-1], B[-1]), (A[0], B[-1])]))):
        R = []
        for r in [g.exterior, *g.interiors]:
            c = np.array(r.coords)[:-1]
            c = np.r_[c, c[:1]]
            q = dicht(hin(dicht(c, 1e9)) if False else hin(dichter(c, A, B)), rand)[:-1]
            k = np.r_[True, np.linalg.norm(np.diff(q, axis=0), axis=1) > 0.02]
            q = q[k]
            if np.linalg.norm(q[0] - q[-1]) < 0.02:
                q = q[:-1]
            R.append(q)
        gi = Polygon(R[0], [r for r in R[1:] if len(r) > 2])
        if not gi.is_valid:
            gi = gi.buffer(0)
        m = contains_xy(gi, gx, gy)
        inn = np.stack([gx[m], gy[m]], 1).astype(float)
        d = distance(gi.boundary, shp_points(inn))
        inn = inn[d > abst]
        if ringe or punkte is not None:
            sp = saumpunkte(f, her, (len(A), len(B)), gi, R, ringe) if ringe else np.zeros((0, 2))
            if punkte is not None:
                w = hin(np.asarray(punkte, float))
                w = w[contains_xy(gi, *w.T)]
                w = w[distance(gi.boundary, shp_points(w)) > 0.12]
                if len(sp) and len(w):
                    sp = sp[cKDTree(w).query(sp)[0] > 0.12]
                sp = np.r_[sp, w]
            if len(sp):
                # Gitterpunkte, die einem Saumpunkt zu nahe kommen, und doppelte Saumpunkte entfallen
                sp = sp[np.unique(np.round(sp / 0.12), axis=0, return_index=True)[1]]
                if len(inn):
                    inn = inn[cKDTree(sp).query(inn)[0] > 0.3]
                inn = np.r_[inn, sp]
        V = []
        S = []
        n = 0
        H = []
        for r in R:
            V.append(r)
            i = np.arange(len(r)) + n
            S.append(np.stack([i, np.roll(i, -1)], 1))
            n += len(r)
        for r in R[1:]:
            H.append(np.array(Polygon(r).representative_point().coords[0]))
        D = dict(vertices=np.r_[np.concatenate(V), inn], segments=np.concatenate(S))
        if H:
            D['holes'] = np.array(H)
        T = tr.triangulate(D, 'p')
        q = her(T['vertices'])
        F = T['triangles']
        a, b = q[:, 0], q[:, 1]
        P = f(a, b)
        N = nf(a, b) if nf else normale(f, a, b, ha, hb, (A[0], A[-1]), (B[0], B[-1]))
        # Drehsinn an die Normalen angleichen
        fn = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
        dr = (fn * N[F].mean(1)).sum(1)
        if um:
            N = -N
            dr = -dr
        F = np.where((dr < 0)[:, None], F[:, ::-1], F)
        fl = np.linalg.norm(fn, axis=1)
        F = F[fl > 1e-7]
        ri = []
        n = 0
        for r in R:
            ri.append(np.arange(len(r)) + n)
            n += len(r)
        out.append((P, N, F, ri, q))
    return out


def dichter(c, A, B):
    # Zwischenpunkte, damit nichtlineare Achsenteilung mitgenommen wird
    ha = np.median(np.diff(A))
    hb = np.median(np.diff(B))
    o = [c[:1]]
    for a, b in zip(c[:-1], c[1:]):
        n = max(1, int(np.ceil(max(abs(b[0] - a[0]) / ha, abs(b[1] - a[1]) / hb) * 1.5)))
        o.append(a + (b - a) * (np.arange(1, n + 1) / n)[:, None])
    return np.concatenate(o)


def bordel(P, N, ring, r=1.6, tief=11.0, stufen=3, zu=True, flip=1, flansch=None, ohne=None, reihen=(1.0,), glatt=0):
    """Kante umlegen: Rundung nach aussen in die Fuge, dann Flansch nach innen. ring = Randfolge (Material links)
    r und tief duerfen Funktionen von p sein
    flansch(p) -> (Maske, Richtung): wo der Flansch nicht senkrecht zur Flaeche steht
    ohne(p) -> Maske: Randstuecke, an denen das Blech in Wirklichkeit durchlaeuft; dort keine Kante
    glatt: Richtungen laengs der Kante ueber so viele Punkte mitteln, wo die Flaeche unter der Kante knickt
    reihen: Punktreihen im Flansch als Anteil der Tiefe; am Ende liegt oft ein dunkler Streifen, der sonst nach vorn auslaeuft"""
    p = P[ring]
    n = N[ring]
    k = len(ring)
    t = (np.roll(p, -1, 0) - np.roll(p, 1, 0)) if zu else np.gradient(p, axis=0)
    weg = ohne(p) if ohne is not None else np.zeros(k, bool)
    # Ende der Kante: Richtung nur aus dem Stueck, das sie fortsetzt
    vor, nach = np.roll(weg, 1), np.roll(weg, -1)
    for i in np.where(weg & (vor != nach))[0]:
        t[i] = p[(i + 1) % k] - p[i] if vor[i] else p[i] - p[i - 1]
    t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-9)
    q = np.cross(t, n) * flip
    q /= np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-9)
    V = []
    M = []
    n0 = n
    if glatt:
        f = np.exp(-(np.arange(-3 * glatt, 3 * glatt + 1) ** 2) / (2.0 * glatt**2))
        m_ = lambda a: sum(w * np.roll(a, j, 0) for w, j in zip(f, range(-3 * glatt, 3 * glatt + 1)))
        w_ = weg[:, None]
        q = np.where(w_, q, m_(np.where(w_, 0, q)))
        n = np.where(w_, n, m_(np.where(w_, 0, n)))
        n = n - (n * q).sum(1)[:, None] * q / np.maximum((q * q).sum(1), 1e-9)[:, None]
        n, q = (a / np.maximum(np.linalg.norm(a, axis=1, keepdims=True), 1e-9) for a in (n, q))
    r = r(p)[:, None] if callable(r) else r
    tief = tief(p)[:, None] if callable(tief) else tief
    d = -n
    bis = np.full((k, 1), np.pi / 2)
    if flansch is not None:
        w, e = flansch(p)
        d = np.where(w[:, None], e, d)
        # nur so weit drehen, bis die Rundung in den Flansch einlaeuft
        z = np.arctan2(-(n * e).sum(1), (q * e).sum(1))[:, None]
        bis = np.where(w[:, None], np.clip(z, 0.15, np.pi / 2), bis)
    for j in range(stufen + 1):
        a = bis * j / stufen
        V.append(p + r * (np.sin(a) * q + (np.cos(a) - 1) * n))
        M.append(np.sin(a) * q + np.cos(a) * n if j else n0)
    if flansch is not None:
        q = np.where(w[:, None], M[-1] - (M[-1] * e).sum(1)[:, None] * e, q)
        q /= np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-9)
    k_ = V[-1]
    for a in reihen:
        V.append(k_ + a * tief * d)
        M.append(q)
    m = len(V)
    F = []
    if weg.all():
        return np.zeros((0, 3)), np.zeros((0, 3)), np.zeros((0, 3), int)
    for j in range(m - 1):
        for i in range(k if zu else k - 1):
            if weg[i] and weg[(i + 1) % k]:
                continue
            a, b = j * k + i, j * k + (i + 1) % k
            c, d = a + k, b + k
            F += [(a, b, d), (a, d, c)]
    V = np.concatenate(V)
    M = np.concatenate(M)
    F = np.array(F)
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    s = (fn * M[F].mean(1)).sum(1)
    F = np.where((s < 0)[:, None], F[:, ::-1], F)
    return V, M, F


def ringrichtung(P, N, F, ring):
    """+1, wenn kreuz(t,n) vom Material weg zeigt"""
    p = P[ring]
    t = np.roll(p, -1, 0) - np.roll(p, 1, 0)
    q = np.cross(t, N[ring])
    q /= np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-9)
    s = set(ring.tolist())
    m = {}
    for f in F:
        for a in f:
            if a in s:
                m.setdefault(int(a), []).append(P[f].mean(0))
    v = 0
    for i, a in enumerate(ring):
        if int(a) in m:
            v += np.sign(((np.mean(m[int(a)], 0) - P[a]) * q[i]).sum())
    return -1 if v > 0 else 1


def blech(teil, f, A, B, gebiet=None, saum=None, r=1.6, tief=11.0, spieg=True, uv=None, flansch=None, ohne=None, rechts=True, **k):
    """Flaeche + umgelegte Kante in ein Teil, rechts und gespiegelt links"""
    if saum and teil.stoff == 'lack':
        k.setdefault('ringe', (2.5, 8.0))
    for P, N, F, ri, q in netz(f, A, B, gebiet, **k):
        if rechts:
            teil.dazu(P, N, F, q)
        if spieg:
            teil.dazu(*spiegel(P, N, F), q)
        if saum:
            for ring in ri:
                V, M, G = bordel(P, N, ring, r, tief, flip=ringrichtung(P, N, F, ring), flansch=flansch, ohne=ohne)
                if not len(G):
                    continue
                if rechts:
                    teil.dazu(V, M, G)
                if spieg:
                    teil.dazu(*spiegel(V, M, G))
    return teil


def band(L, N, profil, zu=False, pn=None):
    """Profil (quer q, hoch n) entlang einer Raumkurve ziehen; L (m,3), N Flaechennormalen, profil (k,2)"""
    L = np.asarray(L, float)
    N = np.asarray(N, float)
    N = N / np.linalg.norm(N, axis=1, keepdims=True)
    t = (np.roll(L, -1, 0) - np.roll(L, 1, 0)) if zu else np.gradient(L, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    q = np.cross(N, t)
    q /= np.linalg.norm(q, axis=1, keepdims=True)
    pr = np.asarray(profil, float)
    k = len(pr)
    m = len(L)
    V = L[:, None] + pr[None, :, 0:1] * q[:, None] + pr[None, :, 1:2] * N[:, None]
    d = np.gradient(pr, axis=0) if pn is None else None
    if pn is None:
        pn = np.stack([-d[:, 1], d[:, 0]], 1)
        pn /= np.maximum(np.linalg.norm(pn, axis=1, keepdims=True), 1e-9)
    M = pn[None, :, 0:1] * q[:, None] + pn[None, :, 1:2] * N[:, None]
    F = []
    for i in range(m if zu else m - 1):
        for j in range(k - 1):
            a = i * k + j
            b = ((i + 1) % m) * k + j
            F += [(a, a + 1, b + 1), (a, b + 1, b)]
    V = V.reshape(-1, 3)
    M = np.broadcast_to(M, (m, k, 3)).reshape(-1, 3)
    F = np.array(F)
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    s = (fn * M[F].mean(1)).sum(1)
    return V, M, np.where((s < 0)[:, None], F[:, ::-1], F)


def rohr(L, r, k=8, zu=False):
    a = np.linspace(0, 2 * np.pi, k + 1)
    L = np.asarray(L, float)
    t = np.gradient(L, axis=0)
    h = np.array([0, 0, 1.0]) if abs(t[:, 2]).mean() < 0.8 * np.linalg.norm(t, axis=1).mean() else np.array([1.0, 0, 0])
    n = np.cross(t, np.cross(h, t))
    r = np.broadcast_to(r, len(L))
    V, M, F = band(L, n, np.stack([np.cos(a), np.sin(a)], 1), zu, np.stack([np.cos(a), np.sin(a)], 1))
    V = np.repeat(L, k + 1, 0) + (V - np.repeat(L, k + 1, 0)) * np.repeat(r, k + 1)[:, None]
    return V, M, F


def drehkoerper(prof, k=48, achse=(0, 1, 0), mitte=(0, 0, 0), bogen=(0, 2 * np.pi)):
    """prof (m,2): (Radius, entlang Achse)"""
    pr = np.asarray(prof, float)
    d = np.gradient(pr, axis=0)
    n = np.stack([d[:, 1], -d[:, 0]], 1)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    w = np.asarray(achse, float)
    w /= np.linalg.norm(w)
    e = np.cross(w, [0, 0, 1.0])
    e = e if np.linalg.norm(e) > 0.1 else np.cross(w, [1.0, 0, 0])
    e /= np.linalg.norm(e)
    g = np.cross(w, e)
    a = np.linspace(*bogen, k + 1)
    c = np.cos(a)[:, None] * e + np.sin(a)[:, None] * g
    m = len(pr)
    V = np.asarray(mitte, float) + c[:, None] * pr[None, :, 0:1] + w * pr[None, :, 1:2]
    M = c[:, None] * n[None, :, 0:1] + w * n[None, :, 1:2]
    F = []
    for i in range(k):
        for j in range(m - 1):
            p = i * m + j
            q = p + m
            F += [(p, q, q + 1), (p, q + 1, p + 1)]
    V = V.reshape(-1, 3)
    M = M.reshape(-1, 3)
    F = np.array(F)
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    s = (fn * M[F].mean(1)).sum(1)
    return V, M, np.where((s < 0)[:, None], F[:, ::-1], F)


def loft(S, zu=False, glatt=True):
    """S (m,k,3) Querschnitte -> Netz mit Normalen"""
    S = np.asarray(S, float)
    m, k = S.shape[:2]
    du = np.gradient(S, axis=0)
    dv = (np.roll(S, -1, 1) - np.roll(S, 1, 1)) if zu else np.gradient(S, axis=1)
    N = np.cross(du, dv)
    N /= np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-9)
    F = []
    for i in range(m - 1):
        for j in range(k if zu else k - 1):
            a = i * k + j
            b = i * k + (j + 1) % k
            F += [(a, a + k, b + k), (a, b + k, b)]
    return S.reshape(-1, 3), N.reshape(-1, 3), np.array(F)


def quader(c, g, r=0.0):
    c = np.asarray(c, float)
    g = np.asarray(g, float) / 2
    V = []
    N = []
    F = []
    for ax in range(3):
        for s in (-1, 1):
            o = [i for i in range(3) if i != ax]
            n = len(V)
            for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                p = np.zeros(3)
                p[ax] = s
                p[o[0]] = a
                p[o[1]] = b
                V.append(c + p * g)
                q = np.zeros(3)
                q[ax] = s
                N.append(q)
            f = np.cross(V[n + 1] - V[n], V[n + 2] - V[n])
            F += [(n, n + 1, n + 2), (n, n + 2, n + 3)] if f @ N[n] > 0 else [(n, n + 2, n + 1), (n, n + 3, n + 2)]
    return np.array(V), np.array(N), np.array(F)
