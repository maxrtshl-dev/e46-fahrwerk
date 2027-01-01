# Flaechen aus Querschnittsreihen entlang der Leitkurve (Stossfaenger, Schweller)
from wagen2 import *


def kurve(x, y, s=0):
    f = PchipInterpolator(np.asarray(x, float), np.asarray(y, float))
    if not s:
        return f
    g = np.linspace(x[0], x[-1], 600)
    v = gaussian_filter1d(f(g), s / (g[1] - g[0]), mode='nearest')
    return lambda t: np.interp(t, g, v)


class Profilflaeche:
    """Flaeche aus Reihen (h,z) ueber u mit gerundeten Kanten. r=Rundung je Reihe, bauch=Woelbung je Feld, zwischen=Zwischenreihen je Feld"""

    def __init__(s, U, reihen, r, bauch=None, spiegelmitte=True, auf=9, zwischen=()):
        s.U = np.asarray(U, float)
        Q = np.stack([np.stack([h(s.U), z(s.U)], 1) for h, z in reihen], 1)
        m = Q.shape[1]
        bauch = bauch or [0] * (m - 1)
        d = np.diff(Q, axis=1)
        l = np.linalg.norm(d, axis=2)
        t = d / np.maximum(l, 1e-6)[..., None]
        C = []
        D = []
        k = np.linspace(0, 1, auf)
        s.vr = []
        s.zwischen = []
        r = [np.broadcast_to(x(s.U) if callable(x) else x, len(s.U)) for x in r]
        dist = [np.minimum(r[i], 0.46 * np.minimum(l[:, i - 1], l[:, i])) if 0 < i < m - 1 else np.zeros(len(s.U)) for i in range(m)]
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
                nn = np.stack([-t[:, i, 1], t[:, i, 0]], 1) * -1
                w = bauch[i]
                ns = zwischen[i] if i < len(zwischen) else max(1, int(np.median(L) // 22))
                s.zwischen.append(ns)
                for q in np.linspace(0, 1, ns + 2)[1:-1]:
                    C.append(a + (b - a) * q + nn * (4 * w * q * (1 - q)))
                    D.append(t[:, i] + nn * ((4 * w * (1 - 2 * q)) / np.maximum(L, 1))[:, None])
        s.C = np.stack(C, 1)
        s.D = np.stack(D, 1)
        s.V = np.arange(s.C.shape[1])
        P = ort(s.U[:, None] * np.ones(len(s.V)), s.C[..., 0], s.C[..., 1])
        du = np.gradient(P, s.U, axis=0)
        if spiegelmitte and s.U[0] < 1e-6:
            du[0] = du[0] * [0, 1, 0]
        N0 = Nn(s.U)[:, None] * s.D[..., 0:1]
        dv = np.concatenate([N0, s.D[..., 1:2]], -1)
        N = np.cross(du, dv)
        N /= np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-9)
        s.P = P
        s.N = N

    def _bi(s, A, u, v):
        u, v = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float))
        a = np.interp(u, s.U, np.arange(len(s.U)))
        i = np.clip(a.astype(int), 0, len(s.U) - 2)
        f = (a - i)[..., None]
        j = np.clip(v.astype(int), 0, len(s.V) - 2)
        g = (np.clip(v, 0, len(s.V) - 1) - j)[..., None]
        return (A[i, j] * (1 - g) + A[i, j + 1] * g) * (1 - f) + (A[i + 1, j] * (1 - g) + A[i + 1, j + 1] * g) * f

    def f(s, u, v):
        return s._bi(s.P, u, v)

    def n(s, u, v):
        q = s._bi(s.N, u, v)
        return q / np.linalg.norm(q, axis=-1, keepdims=True)

    def uv(s, foto_, punkte, u0, u1, v0, v1, sp=1):
        """Bildpunkte -> (u,v) ueber die abgebildete Flaeche"""
        i = (s.U >= u0) & (s.U <= u1)
        U = np.repeat(s.U[i], v1 - v0 + 1)
        V = np.tile(np.arange(v0, v1 + 1), i.sum())
        q = proj(foto_, s.P[i][:, v0 : v1 + 1].reshape(-1, 3) * [1, sp, 1])
        ziel = np.asarray(punkte, float)
        a = LinearNDInterpolator(q, np.c_[U, V])(ziel)
        g = ~np.isnan(a[:, 0])
        # Nachfassen auf der Flaeche selbst: sonst zittert die Linie, wo viele Reihen dicht liegen
        bild = lambda a: proj(foto_, s.f(a[:, 0], a[:, 1]) * [1, sp, 1])
        for _ in range(4):
            b = a[g]
            p = bild(b)
            ju = (bild(b + [0.5, 0]) - bild(b - [0.5, 0])) / 1.0
            jv = (bild(b + [0, 0.1]) - bild(b - [0, 0.1])) / 0.2
            e = ziel[g] - p
            det = ju[:, 0] * jv[:, 1] - ju[:, 1] * jv[:, 0]
            det = np.where(np.abs(det) < 1e-4, np.inf, det)
            d = np.c_[(e[:, 0] * jv[:, 1] - e[:, 1] * jv[:, 0]) / det, (ju[:, 0] * e[:, 1] - ju[:, 1] * e[:, 0]) / det]
            a[g] = np.clip(b + np.clip(d, -3, 3), [u0, v0], [u1, v1])
        return a
