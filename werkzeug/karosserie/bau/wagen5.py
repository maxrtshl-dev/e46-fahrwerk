# Anbauteile, Radhaeuser, Innenraum, Unterboden
from wagen4 import *
import spiegelfit as SF


def dreh(ax, ay, az):
    a, b, c = np.radians([ax, ay, az])
    X = np.array([[1, 0, 0], [0, np.cos(a), -np.sin(a)], [0, np.sin(a), np.cos(a)]])
    Y = np.array([[np.cos(b), 0, np.sin(b)], [0, 1, 0], [-np.sin(b), 0, np.cos(b)]])
    Z = np.array([[np.cos(c), -np.sin(c), 0], [np.sin(c), np.cos(c), 0], [0, 0, 1]])
    return Z @ Y @ X


def kissen(c, g, R=None, e=0.35, n=14, m=22, nurn=None):
    """gerundeter Quader (Superellipsoid): c Mitte, g Kantenlaengen, e Rundung (1 = Kugel)"""
    a = np.linspace(-np.pi / 2, np.pi / 2, n)
    b = np.linspace(0, 2 * np.pi, m + 1)
    p = lambda x, q: np.sign(x) * np.abs(x) ** q
    A, B = np.meshgrid(a, b, indexing='ij')
    X = np.stack([p(np.cos(A), e) * p(np.cos(B), e), p(np.cos(A), e) * p(np.sin(B), e), p(np.sin(A), e)], -1)
    N = np.stack([p(np.cos(A), 2 - e) * p(np.cos(B), 2 - e), p(np.cos(A), 2 - e) * p(np.sin(B), 2 - e), p(np.sin(A), 2 - e)], -1)
    g = np.asarray(g, float) / 2
    V = (X * g).reshape(-1, 3)
    M = (N / g).reshape(-1, 3)
    F = []
    for i in range(n - 1):
        for j in range(m):
            q = i * (m + 1) + j
            F += [(q, q + 1, q + m + 2), (q, q + m + 2, q + m + 1)]
    R = np.eye(3) if R is None else R
    V = V @ R.T + np.asarray(c, float)
    M = M @ R.T
    F = np.array(F)
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    sg = (fn * M[F].mean(1)).sum(1)
    return V, M, np.where((sg < 0)[:, None], F[:, ::-1], F)


def _weich(P):
    """Stuetzreihen leicht glaetten, Raender bleiben"""
    Q = P.copy()
    Q[2:-2] = 0.25 * P[1:-3] + 0.5 * P[2:-2] + 0.25 * P[3:-1]
    return Q


class Wagen5(Wagen4):
    def beid(s, stoff, name, T, doppelt=False):
        Q = s.teil(stoff, name)
        V, M, F = T
        Q.dazu(V, M, F)
        Q.dazu(*spiegel(V, M, F))
        if doppelt:
            Q.dazu(V, -M, F[:, ::-1])
            Q.dazu(*spiegel(V, -M, F[:, ::-1]))

    def heckecke(s):
        """Heckecke oben: Coons-Feld zwischen Bandende, Schulter und Klappenfuge"""
        R = s.ra
        t0 = s.t_ende
        w = np.linspace(0, 1, 15)
        we = s.w_ende + (1 - s.w_ende) * w
        E = s.band(np.full(15, t0), we)
        nE = s.nband(np.full(15, t0), we)
        uO = float(uh(E[:1])[0][0])
        n = 16
        a = np.linspace(0, 1, n)
        ub = uO + (s.u_k - SP * 0.5 - uO) * a
        zb = s.se.zo(ub)
        B = s.fseite(ub, zb)
        B[0] = E[0]
        z = B[-1]
        # Innenkante im Fugenabstand zur Klappe: Deck, um das Ende der Lippe herum, dann hinunter zur Leuchte
        k = np.array([E[-1], (-3550, -621.2, 921.5), (-3559, -614, 916), (-3567.5, -605, 911.3), (-3576, -595.6, 906.3), (-3584.5, -583.5, 898.5), z], float)
        bl = np.r_[0, np.cumsum(np.linalg.norm(np.diff(k, axis=0), axis=1))]
        C = CubicSpline(bl / bl[-1], k)(a)
        A, W = a[:, None, None], w[None, :, None]
        P = (
            (1 - W) * B[:, None]
            + W * C[:, None]
            + (1 - A) * E[None]
            + A * z
            - ((1 - A) * (1 - W) * B[0] + A * (1 - W) * B[-1] + (1 - A) * W * C[0] + A * W * C[-1])
        )
        V, N, F = loft(P)
        N = np.where(N[:, 2:] < 0, -N, N)
        fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
        ok = np.linalg.norm(fn, axis=1) > 1e-3
        F = F[ok]
        fn = fn[ok]
        sg = (fn * N[F].mean(1)).sum(1)
        F = np.where((sg < 0)[:, None], F[:, ::-1], F)
        N[-15:] = N[-30:-15]
        # An den Stoessen zu Band und Seitenwand deren Normalen uebernehmen
        nB = np.cross(s.fseite(ub + 2, zb - 2) - s.fseite(ub - 2, zb - 2), s.fseite(ub, zb - 1) - s.fseite(ub, zb - 3))
        nE *= np.sign(nE[:, 2:])
        nB *= -np.sign(nB[:, 1:2]) / np.linalg.norm(nB, axis=1, keepdims=True)
        N = N.reshape(n, 15, 3)
        ka = weich(1 - a / 0.5)[:, None, None]
        kw = (weich(1 - w / 0.45))[None, :, None]
        N = N * (1 - kw) + nB[:, None] * kw
        N = N * (1 - ka) + nE[None] * ka
        N = (N / np.linalg.norm(N, axis=2, keepdims=True)).reshape(-1, 3)
        fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
        sg = (fn * N[F].mean(1)).sum(1)
        F = np.where((sg < 0)[:, None], F[:, ::-1], F)
        s.beid('lack', 'heckecke', (V, N, F))
        # Saum an der Klappenfuge
        L = C
        Nn_ = np.stack([N.reshape(n, 15, 3)[i, -1] for i in range(n)])
        # am Deck nach unten, an der Ecke nach vorn: dort wuerde der Falz sonst unter dem Blech hervorsehen
        q = weich((a - 0.45) / 0.4)[:, None]
        V, M, F = loft(np.stack([L, L + [0, 2.0, -1.2], L + np.array([0, 2.4, -14]) * (1 - q) + np.array([11, 3, -2]) * q]))
        M = np.where((M[:, 1:2] < 0), -M, M)
        s.beid('lack', 'heckecke', (V, M, F), True)

    def griff(s):
        L = s.griffloch()
        f = s.fseite
        c = np.array([ux(-1804.0), 787.0])
        r = np.array([1.0, 0.97, 0.93, 0.86, 0.74, 0.58, 0.4, 0.2, 0.02])
        d = np.array([0, 0.6, 2.5, 8, 15, 20, 22.5, 23.5, 24])
        S_ = []
        for a, b in zip(r, d):
            q = c + (L[:-1] - c) * a
            P = f(q[:, 0], q[:, 1])
            n = Nn(q[:, 0])
            P[:, :2] -= n * b
            S_.append(P)
        V, M, F = loft(np.stack(S_), zu=True)
        m = V.mean(0) + [0, -300, 0]
        M = np.where(((m - V) * M).sum(1)[:, None] < 0, -M, M)
        fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
        sg = (fn * M[F].mean(1)).sum(1)
        F = np.where((sg < 0)[:, None], F[:, ::-1], F)
        s.beid('lack', 'griffmulde', (V, M, F))
        # Buegel
        x = np.array([-1925, -1922, -1914, -1900, -1882, -1868, -1850, -1820, -1790, -1760, -1730, -1712, -1702, -1698], float)
        h = np.array([4, 26, 41, 48, 46, 40, 36, 33, 30, 25, 18.5, 14, 10, 4])
        dk = np.array([3, 15, 21, 24, 23.5, 21, 19, 18, 17.5, 16.5, 14.5, 12, 9, 3])
        zc = np.interp(x, [-1925, -1698], [789, 781])
        xx = np.linspace(-1925, -1698, 60)
        h = kurve(x, h)(xx)
        dk = kurve(x, dk)(xx)
        zc = np.interp(xx, [-1925, -1698], [789, 781.0])
        st = np.interp(xx, [-1925, -1885, -1860, -1750, -1715, -1698], [0, 0, 5, 6, 1, 0])
        a = np.linspace(0, 2 * np.pi, 25)
        u = ux(xx)
        y0 = h_voll(s.se, u, zc + 8)
        S_ = []
        for i in range(60):
            e = 0.72
            S_.append(
                ort(
                    np.full(25, u[i]),
                    y0[i] + st[i] + dk[i] * 0.5 + dk[i] * 0.5 * np.sign(np.cos(a)) * np.abs(np.cos(a)) ** e,
                    zc[i] + h[i] / 2 * np.sign(np.sin(a)) * np.abs(np.sin(a)) ** e,
                )
            )
        V, M, F = loft(np.stack(S_))
        s.beid('lack', 'griff', s.aussen_(V, M, F, np.repeat(ort(u, y0 + st + dk * 0.5, zc), 25, 0)))
        q = np.array([-1887.5])
        G = s.teil('gummi', 'griff')
        i = np.argmin(np.abs(xx + 1886))
        P = S_[i]
        K = P + (P - P.mean(0)) * 0.012
        V, M, F = loft(np.stack([K + [-0.6, 0, 0], K + [0.6, 0, 0]]))
        s.beid('gummi', 'griff', s.aussen_(V, M, F, np.repeat(K.mean(0)[None], 50, 0)))

    def aussen_(s, V, M, F, mitte):
        M = np.where(((V - mitte) * M).sum(1)[:, None] < 0, -M, M)
        fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
        sg = (fn * M[F].mean(1)).sum(1)
        return V, M, np.where((sg < 0)[:, None], F[:, ::-1], F)

    def leiste(s):
        x = np.linspace(-318, -2500, 170)
        u = ux(x)
        ein = s.leiste_h(x) / 15.5
        H = lambda d, z: ort(u, h_voll(s.se, u, z) + d, z)
        zm = s.leiste_zm(x)
        PF = s.lst = Reihen(
            -x,
            np.stack(
                [H(-1.5, zm + 15.5 * ein), H(1.2, zm + 14 * ein), H(1 + 8.5 * ein, zm - 3), H(1 + 7 * ein, zm - 9 * ein), H(-1.5, zm - 15.5 * ein)], 1
            ),
            [0, 1, 1.6, 3, 0],
            [0, 0.6, 0, 0],
            sinn=1,
            netz=12,
        )
        # an Tuerfugen und Radlauf getrennt
        xf = lambda L, z: -np.interp(z, L[np.argsort(L[:, 1])][:, 1], ort(L[np.argsort(L[:, 1])][:, 0], 0 * L[:, 0], 0)[:, 0])
        a1 = float(xf(s.fe.tv, 508.0))
        a2 = float(xf(s.fe.th, 540.0))
        b = s.se.bh
        zz = 557 - 14
        k = np.radians(np.linspace(-15, 90, 200))
        rr = b.r(np.degrees(k))
        q = np.argmin(np.abs(b.cz + rr * np.sin(k) - zz))
        xe = -(b.cx + rr[q] * np.cos(k[q]))
        T = s.teil('lack', 'leiste')
        for a, e in ((318, a1 - SP), (a1 + SP, a2 - SP), (a2 + SP, min(2499, xe - 1))):
            blech(T, PF.f, PF.U, PF.V, Polygon([(a, 0), (e, 0), (e, PF.V[-1]), (a, PF.V[-1])]), saum=True, r=1.0, tief=6, nf=PF.n, ohne=lambda p: p[:, 0] > -326)

    def blinker(s):
        p = s.blinkerform()
        L = np.array(p.exterior.coords)
        U = np.arange(L[:, 0].min() - 12, L[:, 0].max() + 12, 8.0)
        Z = np.arange(L[:, 1].min() - 12, L[:, 1].max() + 12, 6.0)
        g = lambda u, z: ort(u, s.hf(u, z) + 1.6, z)
        blech(s.teil('schwarzglas', 'blinker'), g, U, Z, p, saum=True, r=1.4, tief=5, um=True)
        K = s.teil('gummi', 'blinker')
        blech(K, lambda u, z: ort(u, s.hf(u, z) + 0.35, z), U, Z, p.buffer(2.2), um=True)

    def spiegel_(s):
        p = SF.form_lade()
        th = np.linspace(0, 2 * np.pi, 49)
        rh = np.r_[1.0, 0.985, 0.95, 0.9, 0.83, 0.75, 0.66, 0.56, 0.45, 0.34, 0.22, 0.1, 0.02]
        P = SF.form(p, th, rh)
        V, M, F = loft(P)
        m = np.array([p[0] + 30, p[1] + 10, p[2]])
        s.beid('lack', 'spiegel', s.aussen_(V, M, F, np.repeat(m[None], len(V), 0)))
        R0 = P[0]
        c = R0[:-1].mean(0)
        ring = [R0, R0 + (c - R0) * 0.02 + [-3, 0, 0], R0 + (c - R0) * 0.075 + [-3.5, 0, 0], R0 + (c - R0) * 0.09 + [4, 0, 0]]
        V, M, F = loft(np.stack(ring))
        s.beid('schwarz', 'spiegelrand', (V, M, F), True)
        G = R0 + (c - R0) * 0.085 + [3, 0, 0]
        V = np.r_[G, c[None] + [3, 0, 0]]
        n = np.cross(G[12] - c, G[0] - c)
        n *= -np.sign(n[0])
        n /= np.linalg.norm(n)
        F = np.array([(i, i + 1, 49) for i in range(48)])
        fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
        F = np.where(((fn * n).sum(1) < 0)[:, None], F[:, ::-1], F)
        s.beid('spiegelglas', 'spiegel', (V, np.tile(n, (50, 1)), F))
        # Dreieck im Fenster und Fuss
        g = lambda d: (lambda x, z: np.stack([x, s.fensterflaeche(x, z) - d, z], -1))
        px = lambda q: (lambda X: X[[0, 2]])(plane('seite', np.array([q], float), 1, -712.0)[0])
        A = px((888.5, 1576))
        B_ = px((944, 1616.5))
        C = px((903, 1616))
        po = Polygon([A, B_, C]).buffer(-4).buffer(4)
        blech(s.teil('lack', 'dreieck'), g(6.0), np.arange(-1000, -700, 16.0), np.arange(840, 1040, 12.0), po, saum=True, r=3.0, tief=10, um=True)
        K = s.teil('schwarz', 'dreieck')
        q = Polygon([px((897, 1613)), px((948, 1616.5)), px((950, 1624)), px((897, 1622))]).buffer(1)
        blech(K, g(3.0), np.arange(-1000, -700, 16.0), np.arange(820, 1040, 12.0), q, saum=True, r=2.0, tief=10, um=True)
        X = lambda f, d, k: tri({'front': f, 'dreiviertel': d})[0]
        a = np.linspace(0, 2 * np.pi, 29)
        st = [
            (np.array([-905, -835, 922.0]), 30, 15, 0),
            (np.array([-895, -812, 912.0]), 30, 15.5, 0),
            (np.array([-880, -782, 902.0]), 33, 17, 0),
            (np.array([-868, -757, 895.0]), 42, 20, 0),
            (np.array([-862, -738, 893.0]), 54, 24, 0),
            (np.array([-858, -722, 892.0]), 66, 28, 0),
        ]
        S_ = []
        for c, rx, rz, _ in st:
            e = 0.85
            S_.append(
                np.stack(
                    [
                        c[0] + rx * np.cos(a),
                        np.full(29, c[1]) + 0.0 * a,
                        c[2] + rz * np.sin(a) - 0.45 * rx * np.cos(a) * (c[1] > -800) * np.clip((c[1] + 800) / 70, 0, 1),
                    ],
                    1,
                )
            )
        S_ = np.stack(S_)
        i = np.linspace(0, 5, 21)
        from scipy.interpolate import CubicSpline as CS

        S_ = CS(np.arange(6), S_, axis=0)(i)
        V, M, F = loft(S_)
        s.beid('lack', 'spiegelfuss', s.aussen_(V, M, F, np.repeat(S_.mean(1), 29, 0)))

    def wasserkasten(s):
        """Schwarze Abdeckung zwischen Haube und Frontscheibe, Wischer"""
        y = np.linspace(-700, 700, 61)
        xb = np.interp(-np.abs(y), s.xb[:, 1], s.xb[:, 0])
        zb = D.T(xb, y)
        H = lad('front3d')['haube']
        hh = s.N.auf('front', n_(lad('linien9')[('haube_h', 'front')], 40))
        hh = hh[np.argsort(hh[:, 1])]
        xh = np.interp(-np.abs(y), hh[:, 1], hh[:, 0])
        zh = np.interp(-np.abs(y), hh[:, 1], hh[:, 2])
        b_ = np.maximum(xh + 25 - xb, 60)
        P = np.stack(
            [
                np.c_[xb - 6, y, zb + 2],
                np.c_[xb + 0.12 * b_, y, zb - 4],
                np.c_[xb + 0.3 * b_, y, zb - 14],
                np.c_[xb + 0.62 * b_, y, np.minimum(zb - 20, zh - 24)],
                np.c_[xb + b_, y, np.minimum(zb - 24, zh - 28)],
            ]
        )
        V, M, F = loft(P)
        M = np.where(M[:, 2:] < 0, -M, M)
        T = s.teil('schwarz', 'wasserkasten')
        T.dazu(*s.aussen_(V, M, F, V - [0, 0, 100]))
        # Wischer: Drehpunkte aus dem Frontfoto
        for px, ya, yb, l in (((545.0, 1319.0), -1, 1, 560), ((730.0, 1319.0), -1, 1, 520)):
            C, d = ray('front', np.array([px], float))
            t = (900 - C[2]) / d[0, 2]
            Q = C + t * d[0]
            y0 = Q[1]
            z = lambda x, y: D.T(x, y)
            b = lambda y: float(np.interp(-abs(y), s.xb[:, 1], s.xb[:, 0]))
            p0 = np.array([b(y0) + 34, y0, D.T(b(y0), y0) + 8.0])
            ye = y0 + 430
            k = np.linspace(0, 1, 14)
            Ya = y0 + (ye - y0) * k
            Xa = np.array([b(q) for q in Ya]) - 6 - 26 * np.sin(np.pi * k * 0.5) * k
            A = np.c_[Xa, Ya, D.T(Xa, Ya) + 20 - 5 * k]
            A[0] = p0 + [-4, 0, 14]
            T = s.teil('schwarz', 'wischer')
            N = np.tile([0.42, 0, 0.9], (14, 1))
            T.dazu(*band(A, N, [(-8, -3), (-8, 2), (-5, 4.5), (5, 4.5), (8, 2), (8, -3)]))
            T.dazu(*drehkoerper([(21, -26), (21, 8), (17, 14), (0.1, 16)], 22, (0.35, 0, 0.93), p0))
            Yb = np.linspace(max(ye - l * 0.62, -680), min(ye + l * 0.38, 655), 26)
            Xb = np.array([b(q) for q in Yb]) - 30
            Bl = np.c_[Xb, Yb, D.T(Xb, Yb)]
            nb = normale(dach_flaeche, Xb, Yb, 3, 3)
            nb *= np.sign(nb[:, 2:])
            T.dazu(*band(Bl + nb * 3, nb, [(-3, -3), (-3, 3), (-6, 5), (-5, 10), (0, 12), (5, 10), (6, 5), (3, 3), (3, -3)]))
        # Schlitze und Duesen in der Haube
        K = s.teil('schwarz', 'schlitze')
        zs = []
        for i in range(35):
            q = (592 + i * (800 - 592) / 34.0, 1340.6)
            X = s.N.auf('front', np.array([q]), 1 if q[0] < 702 else -1) if 0 else None
            C, d = ray('front', np.array([q]))
            y = -0.0
            t = np.linspace(4800, 5600, 1600)
            W = C + t[:, None] * d[0]
            W2 = W * [1, 1 if W[800, 1] < 0 else -1, 1]
            e = s.N.f(W2)
            j = np.where(e[:-1] * e[1:] <= 0)[0]
            if not len(j):
                continue
            c = W[j[0]]
            zs.append(c)
            a = s.py(c[None] * [1, -1 if c[1] > 0 else 1, 1])[0]
            sg = 1 if c[1] > 0 else -1
            if i in (4, 30):
                n = normale(s.fh, np.array([a[0] * s.hk]), np.array([c[1]]), 3, 3)[0]
                n *= np.sign(n[2])
                K.dazu(*drehkoerper([(6.5, -1), (6, 2), (3, 3.4), (0.1, 3.6)], 16, n, c))
                continue
            A_ = np.array([a[0] * s.hk - 6.5, a[0] * s.hk + 6.5])
            blech(
                K,
                lambda p, y: s.fh(p, y) + (lambda n: n * np.sign(n[..., 2:]))(normale(s.fh, p, y, 3, 3)) * 0.35,
                np.linspace(A_[0], A_[1], 3),
                np.linspace(c[1] - 4.6, c[1] + 4.6, 3),
                None,
                spieg=False,
                um=True,
            )
        s.schlitz = np.array(zs)

    def radhaus(s):
        """Innenkotfluegel: Rohr um die Radmitte, innen geschlossen; Radlaufkante als umgelegte Lippe"""
        for b, cx, y1, a0, a1 in ((s.se.bv, 0, -520, -14, 192), (s.se.bh, -2725, -520, -12, 196)):
            a = np.linspace(a0, a1, 64)
            r = b.r(np.clip(a, b.a0, b.a1)) + 10
            e = ort(ux(cx + (r - 10) * np.cos(np.radians(a))), b.h(np.clip(a, b.a0, b.a1)), 0)[:, 1]
            c, q = np.cos(np.radians(a)), np.sin(np.radians(a))
            R = lambda k, y: np.stack([cx + (r + k) * c, np.broadcast_to(y, a.shape), b.cz + (r + k) * q], 1)
            # ueber dem Rad steigt die Schale nach innen an, sonst haette der Reifen beim Einfedern keinen Platz
            g = lambda q: q * q * (3 - 2 * q)
            k = g(np.clip((a - 28) / 34, 0, 1)) * g(np.clip((166 - a) / 34, 0, 1))
            P = np.stack(
                [
                    R(-1, e + 13),
                    R(4 + 3 * k, e + 20),
                    R(9 + 6 * k, e + 34),
                    R(9 + 25 * k, e + 64),
                    R(9 + 47 * k, e + 95),
                    R(9 + 52 * k, -640),
                    R(2 + 42 * k, -575),
                    R(-40 + 40 * k, y1),
                    R(-210, y1),
                    R(-r + 30, y1),
                ]
            )
            # zwischen den Stuetzreihen rund: Schale aus Kunststoff hat keine Knicke
            d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=2).mean(1))]
            P = np.concatenate([P[:1], PchipInterpolator(d, _weich(P), axis=0)(np.linspace(d[1], d[-1], 26))])
            V, M, F = loft(P)
            m = np.array([cx, -690, b.cz])
            M = np.where(((m - V) * M).sum(1)[:, None] < 0, -M, M)
            fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
            sg = (fn * M[F].mean(1)).sum(1)
            s.beid('radhaus', 'innen', (V, M, np.where((sg < 0)[:, None], F[:, ::-1], F)))

    def radlauf(s):
        """Radlaufkanten rechts als Linienzug, für Maße und Hervorhebung in der App"""
        L = {}
        for k, b in (('front', s.se.bv), ('rear', s.se.bh)):
            a = np.linspace(b.a0, b.a1, 73)
            x = b.cx + b.r(a) * np.cos(np.radians(a))
            z = b.cz + b.r(a) * np.sin(np.radians(a))
            y = ort(ux(x), b.h(a), 0)[:, 1]
            L[k] = dict(mitte=[b.cx, b.cz], kante=np.c_[x, y, z].round(1).tolist())
        return L

    def radhausmass(s):
        """Fuer die Freigangsrechnung: Innenseite der Ausstellung als Feld ueber Winkel und Abstand von der Kante, je Achse"""
        from schnitt import schnitt

        rho = np.array([0, 5, 10, 15, 20, 26, 33, 41, 50, 60, 72])
        o = {}
        for k, b in (('front', s.se.bv), ('rear', s.se.bh)):
            a = np.arange(np.ceil(b.a0 / 5) * 5, b.a1, 5.0)
            r = b.r(a)
            Y = []
            for q in rho:
                x = b.cx + (r + q) * np.cos(np.radians(a))
                z = b.cz + (r + q) * np.sin(np.radians(a))
                Y.append(-s.fseite(ux(x), z)[:, 1])
            Y[0] = -ort(ux(b.cx + r * np.cos(np.radians(a))), b.h(a), 0)[:, 1]
            o[k] = dict(
                mitte=[b.cx, b.cz],
                winkel=a.tolist(),
                radius=r.round(1).tolist(),
                rho=rho.tolist(),
                aussen=np.array(Y).T.round(1).tolist(),
                schnitt=schnitt(s.T, b.cx, dict(mitte=[b.cx, b.cz], kante=s.radlauf()[k]['kante'])),
            )
        return o

    def rumpf(s):
        """dunkler Koerper im Inneren, damit durch Fugen nichts durchscheint, und Unterboden"""
        K = s.teil('innen', 'rumpf')
        L = s.deckel

        def kiste(x0, x1, yb, z0, oben, n=14):
            x = np.linspace(x0, x1, n)
            y = np.array([-1, -1, -0.96, -0.5, 0, 0.5, 0.96, 1, 1])
            S_ = []
            for q in x:
                h = oben(q)
                b = yb(q)
                S_.append(np.c_[np.full(9, q), y * b, [z0, h - 60, h - 14, h, h, h, h - 14, h - 60, z0]])
            S_ = np.stack(S_)
            V, M, F = loft(S_)
            c = np.array([(x0 + x1) / 2, 0, (z0 + oben(x[n // 2])) / 2])
            K.dazu(*s.aussen_(V, M, F, np.c_[V[:, 0], np.zeros(len(V)), np.full(len(V), c[2])]))
            for q, sg in ((S_[0], 1 if x0 > x1 else -1), (S_[-1], -1 if x0 > x1 else 1)):
                m = q.mean(0)
                V = np.r_[q, m[None]]
                F = np.array([(i, (i + 1) % 9, 9) for i in range(9)])
                K.dazu(V, np.tile([sg, 0, 0.0], (10, 1)), F)
                K.dazu(V, np.tile([sg, 0, 0.0], (10, 1)), F[:, ::-1])

        hz = lambda x: float(
            s.N.P(np.degrees(np.arctan2(1.0, 0)) * 0 + float(np.interp(x, [-560, -356, 0, 300, 520, 640], [118, 102, 79, 59, 40, 30])), 0.0)[2]
        )
        kiste(520, 350, lambda x: np.interp(x, [350, 520], [600, 470]), 200, lambda x: np.interp(x, [350, 440, 520], [660, 560, 470]))
        kiste(350, -395, lambda x: 515, 190, lambda x: np.interp(x, [-395, -200, 0, 350], [835, 825, 800, 700]))
        kiste(-395, -700, lambda x: 760, 175, lambda x: np.interp(x, [-700, -395], [800, 800]))
        kiste(-2395, -3060, lambda x: 515, 190, lambda x: np.interp(x, [-3060, -2395], [900, 860]))
        kiste(-3060, -3560, lambda x: np.interp(x, [-3560, -3300, -3060], [560, 650, 690]), 215, lambda x: np.interp(x, [-3560, -3060], [880, 925]))
        U = s.teil('unten', 'boden')
        x = np.array([560, 350, 349, -349, -350, -2390, -2391, -3059, -3060, -3560.0])
        b = np.array([600, 690, 515, 515, 790, 800, 515, 515, 680, 560.0])
        z = np.array([176, 176, 176, 176, 168, 176, 178, 190, 196, 215.0])
        V = np.r_[np.c_[x, -b, z], np.c_[x, b, z]]
        n = len(x)
        F = np.array([q for i in range(n - 1) for q in ((i, i + 1, i + n + 1), (i, i + n + 1, i + n))])
        M = np.tile([0, 0, -1.0], (2 * n, 1))
        U.dazu(V, M, F)
        U.dazu(V, M, F[:, ::-1])
        U.dazu(*rohr([(-500, 60, 185), (-1500, 70, 182), (-2300, 60, 190), (-2700, 200, 215), (-3000, 300, 225)], 30, 14))
        U.dazu(*kissen((-3270, 330, 245), (480, 520, 170), None, 0.45))

    def innenraum(s):
        I = s.teil('innen', 'kabine')
        L = s.teil('leder', 'sitze')
        # Wanne
        for sg in (-1, 1):
            x = np.linspace(-640, -2500, 20)
            zt = np.array([float(s.se.zo(ux(q))) for q in x]) - 6
            y = np.array([-D.G(q, z) + 34 for q, z in zip(x, zt)])
            P = np.stack(
                [
                    np.c_[x, y, zt],
                    np.c_[x, y + 26, zt - 12],
                    np.c_[x, y + 30, np.full(20, 560.0)],
                    np.c_[x, y + 60, np.full(20, 300.0)],
                    np.c_[x, np.zeros(20) - 20, np.full(20, 290.0)],
                ]
            )
            V, M, F = loft(P)
            m = np.array([-1500, 0, 900.0])
            M = np.where(((m - V) * M).sum(1)[:, None] < 0, -M, M)
            T = s.aussen_(V, M, F, V - M)
            I.dazu(*T) if sg < 0 else I.dazu(*spiegel(*T))
        # Armaturentafel, Hutablage, Mitteltunnel
        x = np.array([-560, -640, -760, -880, -960, -985, -960, -900])
        z = np.array([905, 930, 938, 930, 905, 860, 760, 520])
        y = np.linspace(-652, 652, 41)

        def tafel(y_):
            # Vorderkante folgt dem Scheibenfuss, die Flaeche bleibt unter der Scheibe
            vorn = float(np.interp(-abs(y_), s.xb[:, 1], s.xb[:, 0])) - 34
            x_ = np.interp(x, [-985, -560], [-985, vorn])
            x_ = np.minimum(x_, vorn)
            z_ = z + 22 * np.exp(-(((y_ - 370) / 190) ** 2)) * np.interp(x, [-985, -880, -700, -560], [0, 1, 0.6, 0])
            dach_ = D.T(x_[:4], np.full(4, y_)) - 30
            z_[:4] = np.minimum(z_[:4], np.where(np.isfinite(dach_), dach_, z_[:4]))
            return np.c_[x_, np.full(8, y_), z_]

        P = np.stack([tafel(y_) for y_ in y])
        V, M, F = loft(P)
        I.dazu(*s.aussen_(V, M, F, np.c_[np.full(len(V), -760), V[:, 1], np.full(len(V), 700)]))
        V, M, F = quader((-2830, 0, 955), (560, 1040, 14))
        I.dazu(V, M, F)
        I.dazu(*kissen((-1500, 0, 400), (1300, 190, 230), None, 0.3))
        # Dachhimmel
        X = np.arange(-2500, -1240, 60.0)
        Y = np.linspace(-500, 500, 17)
        blech(s.teil('himmel', 'dach'), lambda x, y: dach_flaeche(x, y) - [0, 0, 26], X, Y, None, spieg=False, um=False)
        T = s.T[('himmel', 'dach')]
        T.N = [-n if n[:, 2].mean() > 0 else n for n in T.N]
        T.F = [f if (np.cross(T.P[0][f[:, 1]] - T.P[0][f[:, 0]], T.P[0][f[:, 2]] - T.P[0][f[:, 0]])[:, 2].mean() < 0) else f[:, ::-1] for f in T.F]
        for y in (-365, 365):
            L.dazu(*kissen((-1560, y, 520), (540, 520, 170), dreh(0, -8, 0), 0.38))
            L.dazu(*kissen((-1890, y, 800), (150, 500, 650), dreh(0, -22, 0), 0.36))
            L.dazu(*kissen((-2005, y, 1130), (90, 280, 180), dreh(0, -14, 0), 0.5))
            for q in (-1, 1):
                L.dazu(*kissen((-1560, y + q * 215, 570), (520, 90, 140), dreh(0, -8, 0), 0.5))
                L.dazu(*kissen((-1862, y + q * 205, 790), (150, 100, 520), dreh(0, -22, 0), 0.5))
        L.dazu(*kissen((-2420, 0, 560), (480, 1180, 170), dreh(0, -10, 0), 0.3))
        L.dazu(*kissen((-2690, 0, 800), (150, 1180, 560), dreh(0, -28, 0), 0.3))
        for y in (-330, 330):
            L.dazu(*kissen((-2830, y, 1040), (80, 260, 130), dreh(0, -14, 0), 0.5))
        # Lenkrad links
        a = np.linspace(0, 2 * np.pi, 45)
        R = dreh(0, -28, 0)
        c = np.array([-1130, 370, 880.0])
        q = np.c_[np.zeros(45), 188 * np.cos(a), 188 * np.sin(a)] @ R.T + c
        I.dazu(*rohr(q, 15, 10))
        I.dazu(*kissen(c + [12, 0, 0], (60, 200, 130), R, 0.6))
        for w in (0, 180, 270):
            p = (
                np.array([[0, 60 * np.cos(np.radians(w)), 60 * np.sin(np.radians(w))], [0, 185 * np.cos(np.radians(w)), 185 * np.sin(np.radians(w))]])
                @ R.T
                + c
            )
            I.dazu(*rohr(p, 13, 8))
        # Innenspiegel
        I.dazu(*kissen((-1180, 0, 1195), (28, 240, 70), dreh(0, 12, 0), 0.5))


if __name__ == '__main__':
    import sys
    from ausgabe import schreibe
    import time

    t = time.time()
    w = Wagen5()
    for k in (
        'seite',
        'rahmen',
        'dach',
        'scheiben',
        'fenster',
        'haube',
        'schuerze',
        'nieren',
        'scheinwerfer',
        'heckschuerze',
        'klappe',
        'leuchten',
        'schweller',
        'heckecke',
        'griff',
        'leiste',
        'blinker',
        'spiegel_',
        'wasserkasten',
        'radhaus',
        'rumpf',
        'innenraum',
    ):
        getattr(w, k)()
        print(k, round(time.time() - t, 1), end=' ', flush=True)
    schreibe(w.T, (sys.argv + [S + '/roh.bin'])[1], dict(radlauf=w.radlauf()))
    if len(sys.argv) > 2:
        import json

        M = w.radhausmass()
        with open(sys.argv[2], 'w') as f:
            f.write('{\n' + ',\n'.join(f'"{k}": ' + json.dumps(v, separators=(',', ':')) for k, v in M.items()) + '\n}\n')
        print('masse', sys.argv[2], round(time.time() - t, 1))
    for k, n in sorted(((sum(len(f) for f in v.F), k) for k, v in w.T.items()), reverse=True)[:14]:
        print(k, n)
