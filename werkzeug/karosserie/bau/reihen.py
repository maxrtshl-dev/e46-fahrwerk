# Reihenflaeche: Querschnitte aus Eckpunkten mit Rundungen, ueber Stationen gezogen; wahlweise ueber die Mitte gespiegelt
from netzbau import *
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter1d


def kurve(x, y, s=0):
    f = PchipInterpolator(np.asarray(x, float), np.asarray(y, float))
    if not s:
        return f
    g = np.linspace(x[0], x[-1], 600)
    v = gaussian_filter1d(np.r_[2 * f(x[0]) - f(g)[:0:-1], f(g), 2 * f(x[-1]) - f(g)[-2::-1]], s / (g[1] - g[0]), mode='nearest')[599:1199]
    return lambda t: np.interp(t, g, v)


class Reihen:
    """Q (n Stationen, m Reihen, 3). r = Rundung je Reihe, bauch = Woelbung je Feld (nach aussen). sinn=+1: kreuz(d/da,d/dreihe) zeigt nach aussen"""

    def __init__(s, U, Q, r, bauch=None, sinn=1, mitte=False, auf=5, netz=22.0, gross=0.46):
        s.U = np.asarray(U, float)
        Q = np.asarray(Q, float)
        n, m = Q.shape[:2]
        s.sinn = sinn
        s.mitte = mitte
        bauch = bauch or [0] * (m - 1)
        d = np.diff(Q, axis=1)
        l = np.linalg.norm(d, axis=2)
        t = d / np.maximum(l, 1e-6)[..., None]
        C = []
        D = []
        k = np.linspace(0, 1, auf)
        s.vr = []
        r = [np.broadcast_to(x(s.U) if callable(x) else x, n) for x in r]
        dist = [np.minimum(r[i], gross * np.minimum(l[:, i - 1], l[:, i])) if 0 < i < m - 1 else np.zeros(n) for i in range(m)]

        def quer(i):  # Aussenrichtung je Feld
            du = np.gradient(Q[:, i] + Q[:, i + 1], s.U, axis=0)
            if mitte:
                du[0] = du[0] * [0, 1, 0]
            w = np.cross(du, t[:, i]) * sinn
            return w / np.maximum(np.linalg.norm(w, axis=1, keepdims=True), 1e-9)

        for i in range(m):
            if 0 < i < m - 1:
                a = Q[:, i] - t[:, i - 1] * dist[i][:, None]
                b = Q[:, i] + t[:, i] * dist[i][:, None]
                s.vr.append((len(C), len(C) + auf - 1))
                for q in k:
                    C.append((1 - q) ** 2 * a + 2 * q * (1 - q) * Q[:, i] + q * q * b)
                    D.append((1 - q) * t[:, i - 1] + q * t[:, i])
            else:
                s.vr.append((len(C), len(C)))
                C.append(Q[:, i])
                D.append(t[:, min(i, m - 2)])
            if i < m - 1:
                a = Q[:, i] + t[:, i] * dist[i][:, None]
                b = Q[:, i + 1] - t[:, i] * dist[i + 1][:, None]
                L = np.linalg.norm(b - a, axis=1)
                ns = max(1, int(np.median(L) // netz))
                w = np.broadcast_to(np.asarray(bauch[i], float), n)
                nn = quer(i)
                for q in np.linspace(0, 1, ns + 2)[1:-1]:
                    C.append(a + (b - a) * q + nn * (4 * w * q * (1 - q))[:, None])
                    D.append(t[:, i] + nn * ((4 * w * (1 - 2 * q)) / np.maximum(L, 1))[:, None])
        s.P = np.stack(C, 1)
        dv = np.stack(D, 1)
        s.V = np.arange(s.P.shape[1]).astype(float)
        du = np.gradient(s.P, s.U, axis=0)
        if mitte:
            du[0] = du[0] * [0, 1, 0]
        N = np.cross(du, dv) * sinn
        s.N = N / np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-9)

    def _bi(s, A, u, v):
        u, v = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float))
        w = np.abs(u) if s.mitte else u
        a = np.interp(w, s.U, np.arange(len(s.U)))
        i = np.clip(a.astype(int), 0, len(s.U) - 2)
        f = (a - i)[..., None]
        j = np.clip(v.astype(int), 0, len(s.V) - 2)
        g = (np.clip(v, 0, len(s.V) - 1) - j)[..., None]
        X = (A[i, j] * (1 - g) + A[i, j + 1] * g) * (1 - f) + (A[i + 1, j] * (1 - g) + A[i + 1, j + 1] * g) * f
        return X * np.where((u < 0)[..., None], [1.0, -1.0, 1.0], [1.0, 1.0, 1.0]) if s.mitte else X

    def f(s, u, v):
        return s._bi(s.P, u, v)

    def n(s, u, v):
        q = s._bi(s.N, u, v)
        return q / np.maximum(np.linalg.norm(q, axis=-1, keepdims=True), 1e-9)

    def gu(s):
        return np.r_[-s.U[:0:-1], s.U] if s.mitte else s.U

    def ganz(s, p):
        return spiegelfeld(p) if s.mitte else p

    def vz(s, u, z, v0=0, v1=None):
        """v zu gegebener Hoehe z an der Station u (monoton fallend zwischen v0 und v1)"""
        v1 = len(s.V) - 1 if v1 is None else v1
        u = np.atleast_1d(np.asarray(u, float))
        z = np.broadcast_to(np.asarray(z, float), u.shape)
        o = []
        for a, b in zip(u, z):
            zz = s.f(np.full(v1 - v0 + 1, a), np.arange(v0, v1 + 1.0))[:, 2]
            o.append(np.interp(-b, -zz, np.arange(v0, v1 + 1.0)))
        return np.array(o)


def spiegelfeld(p):
    q = []
    for g in _ringe(p):
        q += [g, Polygon(np.array(g.exterior.coords) * [-1, 1], [np.array(i.coords) * [-1, 1] for i in g.interiors])]
    return unary_union([x.buffer(0) for x in q]).buffer(0.02).buffer(-0.02)


from netzbau import _ringe
