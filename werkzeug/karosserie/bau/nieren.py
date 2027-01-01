# Nieren und Plakette: Umrisse aus dem Frontfoto (linien13), auf die Haubenflaeche gelegt
from wagen2 import *


class Nieren(Wagen2):
    def nieren(s):
        """Chromrahmen, Staebe, dunkler Schacht"""
        g = s.fh
        hoch = lambda p: -normale(g, p[:, 0], p[:, 1], 3, 3)
        ort_ = lambda p, h=0.0: g(p[:, 0], p[:, 1]) + hoch(p) * np.broadcast_to(h, len(p))[:, None]
        A = s.nierenrand(s.N)
        I = s.nierenrand(s.N, 'niere_innen')
        # aussen und innen nach dem Winkel um die Mitte zuordnen, auf die Ausdehnung bezogen: so treffen sich die Ecken
        wi = lambda p: np.unwrap(np.arctan2((p[:, 1] - np.ptp(p[:, 1]) / 2 - p[:, 1].min()) / np.ptp(p[:, 1]), (p[:, 0] - np.ptp(p[:, 0]) / 2 - p[:, 0].min()) / np.ptp(p[:, 0])))
        wa, wn = wi(A), wi(I)
        if wa[-1] < wa[0]:
            A, wa = A[::-1], wa[::-1]
        if wn[-1] < wn[0]:
            I, wn = I[::-1], wn[::-1]
        n = len(A)
        wn = wn + 2 * np.pi * np.round((wa[0] - wn[0]) / (2 * np.pi))
        d = np.r_[wn - 2 * np.pi, wn, wn + 2 * np.pi]
        I = np.stack([np.interp(wa, d, np.tile(I[:, i], 3)) for i in range(2)], 1)
        I = np.stack([gaussian_filter1d(I[:, i], 2, mode='wrap') for i in range(2)], 1)
        b = np.linalg.norm(I - A, axis=1)
        e = (I - A) / b[:, None]
        # Querschnitt: steigt aus der Fuge, flach gewoelbt, innen in den Schacht gezogen; der breite Teil aussen faellt etwas ab
        tief = np.interp(b, [12, 30], [1.0, 4.0])
        rei = []
        for weg, h in ((0.8, -9), (0.8, -0.8), (1.5, 1.2), (3.0, 2.6), (5.0, 3.3)):
            rei.append(ort_(A + e * np.minimum(weg, b * 0.4)[:, None], h))
        for q in (0.4, 0.55, 0.7):
            rei.append(ort_(A + e * np.maximum(b * q, 5.2)[:, None], 3.6 - tief * max(q - 0.4, 0) ** 1.3 * 2))
        for weg, h in ((3.2, 1.8), (1.6, 0.3), (0.5, -2.0), (0.0, -5.0), (0.0, -20.0)):
            rei.append(ort_(I - e * weg, h - tief))
        V, M, F = loft(np.stack(rei), zu=True)
        m = M.reshape(len(rei), n, 3)
        s.rund('chrom', 'niere', V, M * np.sign((m[6] * hoch(A)).sum()), F)
        # Schacht
        T = s.teil('schwarz', 'niere')
        V, M, F = loft(np.stack([ort_(I, -18), ort_(I, -40), ort_(I + e * 2, -62)]), zu=True)
        for sg in (1, -1):
            T.dazu(V, M * sg, F[:, ::sg])
            T.dazu(*spiegel(V, M * sg, F[:, ::sg]))
        innen = Polygon(I).buffer(0)
        x0, y0, x1, y1 = innen.bounds
        blech(T, lambda a, y: g(a, y) + normale(g, a, y, 3, 3) * 60, np.linspace(x0 - 10, x1 + 10, 9), np.linspace(y0 - 4, y1 + 4, 9), None, um=True)
        # Staebe: vorn eine Chromleiste, seitlich schwarz; oben weichen sie nach hinten in den Schacht zurueck
        St = lad('linien13')[('niere_stab', 'front')]
        zu = lambda p: (lambda X: np.c_[np.degrees(np.arctan2(X[:, 2], X[:, 0] - NM.XA)) * 17.0, X[:, 1]])(s.N.auf('front', p))
        oben, unten = zu(St[:, :2]), zu(St[:, 2:])
        for o, u in zip(oben, unten):
            r = (u - o) / np.linalg.norm(u - o)
            q = innen.buffer(3).intersection(LineString([o - r * 60, u + r * 60]))
            for l in _l(q):
                c = np.array(l.coords)
                c = c[np.argsort(-c[:, 0])]
                w = np.linalg.norm(c[-1] - c[0])
                t = np.r_[np.linspace(0, 28, 12), np.linspace(34, w, 16)]
                p = c[0] + (c[-1] - c[0]) * (t / w)[:, None]
                P = ort_(p, -7.5 - 15 * np.clip(1 - t / 28, 0, 1) ** 2.0)
                # Flaechennormale der gebogenen Leiste
                z = np.gradient(P, axis=0)
                N = np.cross(z, np.cross(hoch(p), z))
                N /= np.linalg.norm(N, axis=1, keepdims=True)
                V, M, F = band(P, N, [(-2.3, -2.2), (-2.1, -0.9), (-1.2, -0.15), (0, 0), (1.2, -0.15), (2.1, -0.9), (2.3, -2.2)])
                s.rund('chrom', 'stab', V, M, F)
                V, M, F = band(P, N, [(-3.0, -26), (-2.7, -2.0), (2.7, -2.0), (3.0, -26)], pn=np.array([(-1, 0), (-1, 0), (1, 0), (1, 0)], float))
                s.rund('schwarz', 'stab', V, M, F)

    def plakette(s):
        """Runde Marke auf der Haube; das Bild darauf kommt aus der App"""
        x, y, r = lad('linien13')[('plakette', 'front')]
        X = s.N.auf('front', np.array([[x, y]]))
        a = np.degrees(np.arctan2(X[:, 2], X[:, 0] - NM.XA)) * 17.0
        g = s.fh
        q = a + np.linspace(-38, 38, 9)
        # Ebene durch die Flaeche unter der Marke
        K = np.concatenate([g(q, 0 * q), g(a + 0 * q, np.linspace(-38, 38, 9))])
        m = K.mean(0)
        n = np.linalg.svd(K - m)[2][2]
        n *= np.sign(n[0])
        n[1] = 0
        n /= np.linalg.norm(n)
        P0 = g(a, 0 * a)[0]
        P0[1] = 0
        marke(s, 'plakette_v', P0 - n * ((P0 - m) @ n) * 0.5, n, 41.0)


def marke(s, stoff, mitte, n, r):
    """Chromring und leicht gewoelbte Scheibe"""
    V, M, F = drehkoerper([(r, -5), (r, 0.9), (r - 0.5, 1.9), (r - 1.4, 2.3), (r - 2.2, 1.9), (r - 2.3, 1.2)], 64, n, mitte)
    s.teil('chrom', 'plakette').dazu(V, M, F)
    k = r - 2.2
    V, M, F = drehkoerper([(k, 1.5), (k * 0.75, 2.5), (k * 0.5, 3.2), (k * 0.25, 3.6), (0.05, 3.75)], 64, n, mitte)
    s.teil(stoff, 'plakette').dazu(V, M, F)


def _l(q):
    return [g for g in (getattr(q, 'geoms', None) or [q]) if g.geom_type == 'LineString' and g.length > 1]
