# Rahmen, Dach, Scheiben, Seitenfenster, Haube
from wagen1 import *
from scipy.interpolate import RectBivariateSpline, splev, splprep
from scipy.ndimage import gaussian_filter
from scipy.sparse import csr_matrix
from scipy.sparse.linalg import spsolve
from scipy.spatial import cKDTree


def dach_flaeche(x, y):
    return np.stack([x, y, D.T(x, y)], -1)


def zylinderoffset(f, d, ha=2.0, hb=2.0):
    """Flaeche um d entlang der Normalen versetzen (d>0 nach aussen)"""

    def g(a, b):
        N = normale(f, a, b, ha, hb)
        return f(a, b) + N * d

    return g


HINTER = -2712.0  # ab hier nach hinten gehoert die Schulter zur Seitenwand


def weich(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def lotpunkt(f, gr, P, p):
    """Parameter der Flaechenpunkte, die p am naechsten liegen: Start im Raster gr/P, dann Gauss-Newton"""
    q = gr[cKDTree(P).query(p)[1]].copy()
    for _ in range(25):
        a, b = q[:, 0], q[:, 1]
        e = p - f(a, b)
        A = (f(a + 1e-3, b) - f(a - 1e-3, b)) / 2e-3
        B = (f(a, b + 1e-2) - f(a, b - 1e-2)) / 2e-2
        aa, ab, bb = (A * A).sum(1), (A * B).sum(1), (B * B).sum(1)
        ea, eb = (A * e).sum(1), (B * e).sum(1)
        d = aa * bb - ab**2
        q = np.clip(q + 0.7 * np.c_[(bb * ea - ab * eb) / d, (aa * eb - ab * ea) / d], [0, -0.3], [1, 1])
    return q


def ringlinie(P, n=220, glatt=0.0):
    """geschlossene glatte Kurve durch die Punkte, gleichmaessig nach Laenge geteilt"""
    P = np.asarray(P, float)
    P = np.r_[P, P[:1]]
    f, _ = splprep(P.T, s=glatt * len(P), per=True)
    Q = np.array(splev(np.linspace(0, 1, 4001), f)).T
    w = np.r_[0, np.cumsum(np.linalg.norm(np.diff(Q, axis=0), axis=1))]
    t = np.linspace(0, w[-1], n + 1)[:-1]
    return np.stack([np.interp(t, w, Q[:, i]) for i in range(2)], 1)


class Wagen2(Wagen):
    def rahmen(s):
        R = s.ra
        Q, tw = s.dlo()
        s.dlo3 = Q
        T = s.teil('lack', 'rahmen')
        # Grenze unten: Schulterlinie der Seite; vorn: Tuer/Kotfluegel-Oberkante
        A = np.linspace(0, 1, 190)
        B = np.r_[np.linspace(-0.3, 0, 7)[:-1], np.linspace(0, 1, 17)]
        x = np.linspace(-620, -3595, 140)
        u = ux(x)
        zo = s.se.zo(u)
        W = R
        f = R.P
        t = np.linspace(0, 1, 260)
        gr = np.stack(np.meshgrid(np.linspace(0, 1, 260), np.linspace(-0.3, 1, 60), indexing='ij'), -1).reshape(-1, 2)
        P = f(gr[:, 0], gr[:, 1])
        inv = LinearNDInterpolator(P[:, [0, 2]], gr)
        s.twinv = inv
        so = inv(np.c_[x, zo + 0.5])
        so = so[~np.isnan(so[:, 0]) & (x > HINTER)]
        so = so[(so[:, 1] > -0.29)]
        t0 = float(R.tt[np.argmin(np.abs(R.I[:, 0] + 3535))])
        s.t_ende = t0
        # Hinter dem Seitenfenster ist es ein Blech: Unterkante des Bandes ist die Oberkante der Seitenwand
        xs = np.linspace(HINTER - 0.5, -3600, 160)
        us = ux(xs)
        zs = s.se.zo(us)
        Sk = s.fseite(us, zs)
        nS = np.cross(s.fseite(us + 2, zs - 1) - s.fseite(us - 2, zs - 1), s.fseite(us, zs) - s.fseite(us, zs - 2))
        nS /= np.linalg.norm(nS, axis=1, keepdims=True)
        sh = lotpunkt(f, gr, P, Sk)
        k = sh[:, 0] < 0.9999
        xs, Sk, nS, sh = xs[k], Sk[k], nS[k], sh[k]
        so = np.r_[so, sh]
        s.w_ende = float(np.interp(t0, sh[:, 0], sh[:, 1]))
        baum = cKDTree(Sk)
        luft = Sk - f(sh[:, 0], sh[:, 1])
        s.stoss = np.linalg.norm(luft, axis=1)

        def band(a, b):
            """Band, dessen Unterkante hinten genau auf der Oberkante der Seitenwand liegt"""
            a, b = np.broadcast_arrays(np.asarray(a, float), np.asarray(b, float))
            e = np.stack([np.interp(a, sh[:, 0], luft[:, i]) for i in range(3)], -1)
            q = (b - np.interp(a, sh[:, 0], sh[:, 1])) * np.interp(a, R.tt, R.W)
            return f(a, b) + e * (weich(1 - q / 70) * weich((a - sh[0, 0]) / 0.01 + 0.5))[..., None]

        s.band = band

        def nband(a, b):
            """Normale des Bandes, zur Schulter hin in die der Seitenwand uebergehend"""
            n = normale(band, a, b, 0.002, 0.01, (0, 1), (-0.3, 1))
            p = band(a, b)
            d, i = baum.query(p)
            w = weich(1 - d / 60) * weich((HINTER - p[:, 0]) / 90)
            m = nS[i] * np.sign((nS[i] * n).sum(1, keepdims=True))
            n = n * (1 - w)[:, None] + m * w[:, None]
            return n / np.linalg.norm(n, axis=1, keepdims=True)

        s.nband = nband
        ende = cKDTree(band(np.full(200, t0), np.linspace(s.w_ende, 1, 200)))
        ohne = lambda p: (baum.query(p)[0] < 6.0) & (p[:, 0] < HINTER + 1) | (ende.query(p)[0] < 1.5)
        au = Polygon([(0, -0.3), (t0, -0.3), (t0, 1), (0, 1)])
        unter = Polygon(np.r_[so, [(so[-1, 0], -1), (so[0, 0], -1)]]).buffer(0)
        tw = inv(Q[:, [0, 2]])
        d = tw[~np.isnan(tw[:, 0])]
        dl = np.r_[d, [(d[-1, 0], -0.6), (d[0, 0], -0.6)]]
        fenster = Polygon(dl).buffer(0)
        geb = au.difference(unary_union([unter, fenster]))
        geb = max(_r(geb), key=lambda g: g.area)
        s.band_geb = geb
        blech(T, band, A, B, geb, saum=True, r=RUND, tief=9, nf=nband, um=True, ohne=ohne)
        return geb

    def dach(s):
        R = s.ra
        I = R.I_
        m = (I[:, 0] < -1262) & (I[:, 0] > -2508)
        L = I[m]
        o = D.auf_T('front', n_(lad('linien8')[('ws_o', 'front')], 40))
        o = o[np.argsort(o[:, 1])]
        o = o[(o[:, 1] <= 0) & (o[:, 1] > -520)]
        o = np.r_[o, [[np.interp(0, o[:, 1], o[:, 0]) if False else o[-1, 0], 0, 0]]]
        # Hinterkante des Dachs: Bogen durch die Heckscheibenecke
        ho = np.array([(-2503, -513), (-2517, -430), (-2536, -300), (-2549, -150), (-2553, 0)], float)
        s.ho = ho
        g = 9.0
        ring = np.r_[o[:, :2] + [-6, 0], [(-2553 + 6, 0)], ho[::-1][:, :2] + [6, 0], np.c_[L[::-1][:, 0], L[::-1][:, 1] + g]]
        poly = Polygon(ring).buffer(0)
        poly = max(_r(poly), key=lambda q: q.area)
        # ganze Breite: spiegeln
        ganz = unary_union([poly, Polygon(np.array(poly.exterior.coords) * [1, -1]).buffer(0)]).buffer(0.5).buffer(-0.5)
        # Schiebedach
        sd = [(-1395, -388), (-1385, -380), (-1372, -200), (-1366, 0)]
        hinten = -1800
        sd = (
            Polygon(
                np.r_[
                    [(hinten, -392), (-1415, -392)],
                    np.array([(-1397, -376), (-1380, -200), (-1375, 0), (-1380, 200), (-1397, 376)]),
                    [(-1415, 392), (hinten, 392)],
                ]
            )
            .buffer(-22)
            .buffer(22)
        )
        s.sd = sd
        rand = sd.buffer(4).difference(sd.buffer(-4))
        T = s.teil('lack', 'dach')
        blech(
            T, dach_flaeche, np.arange(-2560, -1220, 22.0), np.linspace(-520, 520, 49), ganz.difference(rand), saum=True, r=1.4, tief=10, spieg=False
        )
        # Fuge des Schiebedachs dunkel hinterlegt
        G = s.teil('gummi', 'sd')
        blech(
            G,
            lambda x, y: dach_flaeche(x, y) - [0, 0, 4.5],
            np.arange(-1830, -1340, 22.0),
            np.linspace(-420, 420, 40),
            sd.buffer(9).difference(sd.buffer(-9)),
            spieg=False,
        )
        # Dachleisten in der Rinne
        K = s.teil('schwarz', 'dachleiste')
        L2 = L[::6]
        N = normale(dach_flaeche, L2[:, 0], L2[:, 1], 3, 3)
        N = N * np.sign(N[:, 2:])
        V, M, F = band(
            np.c_[L2[:, 0], L2[:, 1] + 3.5, D.T(L2[:, 0], L2[:, 1] + 3.5)],
            N,
            [(-7, -7), (-6, -1.2), (-3.5, 0.2), (0, 0.7), (3.5, 0.2), (6, -1.2), (7, -7)],
        )
        K.dazu(V, M, F)
        K.dazu(*spiegel(V, M, F))
        return ganz

    def scheiben(s):
        R = s.ra
        I = R.I_
        o = D.auf_T('front', n_(lad('linien8')[('ws_o', 'front')], 40))
        o = o[np.argsort(o[:, 1])]
        o = o[(o[:, 1] <= 0) & (o[:, 1] > -520)]
        # Scheibenfuss: knapp ueber der Kante, an der die Scheibe auf den Windlauf trifft
        yb = np.linspace(-716, 0, 30)
        lo, hi = np.full(30, -760.0), np.full(30, -440.0)
        flach = D.T(hi, yb) + 9
        for _ in range(40):
            m = (lo + hi) / 2
            h = D.T(m, yb) > flach
            lo, hi = np.where(h, m, lo), np.where(h, hi, m)
        # Die Messung der Scheibe endet hier; sie laeuft gerade weiter, bis sie hinter der Haubenkante verschwindet
        k = np.c_[gaussian_filter1d(lo, 1.5, mode='nearest'), yb]
        kz = D.T(k[:, 0], yb)
        st = (D.T(k[:, 0] - 20, yb) - D.T(k[:, 0] - 90, yb)) / 70
        h = s.haubenrand
        zu = np.interp(yb, h[:, 1], h[:, 2]) - 18
        s.xb = np.c_[gaussian_filter1d(k[:, 0] + (zu - kz) / st, 1.5, mode='nearest'), yb]
        # seitlich woelbt sie sich bis auf die Kante der A-Saeule herunter
        J = R.I[R.I[:, 0] > -1236]
        J = J[np.argsort(J[:, 0])]

        def gerade(x, y):
            q = -np.abs(y)
            xk, zk, sk = (np.interp(q, yb, v) for v in (k[:, 0], kz, st))
            return np.where(x < xk, D.T(x, y), zk + sk * (x - xk))

        e = (gerade(J[:, 0], J[:, 1]) - J[:, 2]) * weich((J[:, 0] + 900) / 160)

        def scheibe(x, y):
            x, y = np.broadcast_arrays(np.asarray(x, float), np.asarray(y, float))
            d = np.abs(np.interp(x, J[:, 0], J[:, 1])) - np.abs(y)
            return gerade(x, y) - np.interp(x, J[:, 0], e) * np.clip(1 - d / 110, 0, 1) ** 2

        s.scheibe = scheibe
        flaeche = lambda x, y: np.stack([x, y, scheibe(x, y)], -1)
        A = R.I[(R.I[:, 0] >= -1236) & (R.I[:, 0] < SAEULE_V[0] - 2)]
        ring = np.r_[A[:, :2] + [0, 5], o[:, :2] + [5, 0], [(o[-1, 0] + 5, 0)], s.xb[::-1]]
        poly = Polygon(ring).buffer(0)
        poly = max(_r(poly), key=lambda q: q.area)
        ganz = unary_union([poly, Polygon(np.array(poly.exterior.coords) * [1, -1]).buffer(0)]).buffer(0.5).buffer(-0.5)
        s.ws = ganz
        f = lambda x, y: flaeche(x, y) - [0, 0, 2.0]
        X = np.arange(-1275, -320, 22.0)
        Y = np.linspace(-740, 740, 67)
        inn = ganz.buffer(-28).buffer(-75).buffer(75)
        T = s.teil('glas', 'frontscheibe')
        blech(T, f, X, Y, inn, spieg=False)
        K = s.teil('schwarzglas', 'frontscheibe')
        blech(K, f, X, Y, ganz.buffer(3).difference(inn), spieg=False, saum=False)
        # Gummi aussen herum
        G = s.teil('gummi', 'scheiben')

        def dichtung(p, ff, b=7, h=1.5):
            c = dichter(np.array(p.exterior.coords), X, Y)[:-1]
            P = ff(c[:, 0], c[:, 1])
            N = normale(ff, c[:, 0], c[:, 1], 3, 3)
            N *= np.sign(N[:, 2:])
            G.dazu(*band(P, N, [(-b, -3), (-b * 0.7, h * 0.7), (0, h), (b * 0.7, h * 0.7), (b, -3)], True))

        dichtung(ganz, flaeche)
        # Heckscheibe
        f = lambda x, y: dach_flaeche(x, y) - [0, 0, 2.0]
        H = I[(I[:, 0] < -2508) & (I[:, 0] > -3088)]
        hu = np.array([(-3135, -560), (-3180, -450), (-3225, -300), (-3255, -150), (-3265, 0)], float)
        ring = np.r_[s.ho[::-1] + [-5, 0], H[:, :2] + [0, 6], hu]
        poly = Polygon(ring).buffer(0)
        poly = max(_r(poly), key=lambda q: q.area)
        ganz = unary_union([poly, Polygon(np.array(poly.exterior.coords) * [1, -1]).buffer(0)]).buffer(0.5).buffer(-0.5).buffer(-18).buffer(18)
        s.hs = ganz
        X2 = np.arange(-3290, -2480, 22.0)
        inn = ganz.buffer(-24)
        T = s.teil('glas', 'heckscheibe')
        blech(T, f, X2, Y, inn, spieg=False)
        K = s.teil('schwarzglas', 'heckscheibe')
        blech(K, f, X2, Y, ganz.buffer(3).difference(inn), spieg=False)
        X = X2
        dichtung(ganz, dach_flaeche)

    def fenster(s):
        """Seitenfenster: Glas auf der Fensterflaeche, schwarzer Rahmen, B-Saeule"""
        Q = s.dlo3
        Q = Q[np.isfinite(Q[:, 1])]
        u = ux(np.linspace(-700, -2690, 60))
        x = np.linspace(-700, -2690, 60)
        be = np.c_[x, s.se.zo(u) - 3.0]
        oben = Q[:, [0, 2]]
        po = Polygon(np.r_[oben, be[(be[:, 0] < oben[-1, 0]) & (be[:, 0] > oben[0, 0])]]).buffer(0)
        po = max(_r(po), key=lambda q: q.area)
        s.fpoly = po
        # Glasflaeche: ringsum buendig am Ausschnitt, dazwischen nach aussen gewoelbt wie echtes Seitenglas.
        # Die Dachmessung kennt nur den Rand; dazwischen waere ihre Flaeche leicht hohl und spiegelte zu hoch
        ix, iz = np.arange(-2800, -670, 10.0), np.arange(810, 1310, 10.0)
        gx, gz = np.meshgrid(ix, iz, indexing='ij')
        L = np.r_[oben, be]
        o = gaussian_filter1d(np.clip(Q[:, 1] + D.G(Q[:, 0], Q[:, 2]), -2, 14), 2, mode='nearest')
        o = np.where(Q[:, 2] < s.se.zo(ux(Q[:, 0])) + 12, 0, o)
        o = np.r_[gaussian_filter1d(o, 2, mode='nearest'), np.zeros(len(be))]
        fest = o[cKDTree(L).query(np.stack([gx, gz], -1))[1]]
        innen = contains_xy(po.buffer(-6), gx, gz)
        roh = -D.G(gx, gz)
        rand = roh + fest
        v = fest.copy()
        hoch, quer, rund = 1.0, 0.12, 10.0**2 / 2100  # Gewichte, Kruemmung je Zelle (Halbmesser 2,1 m)
        nr = np.full(innen.shape, -1)
        nr[innen] = np.arange(innen.sum())
        i, j = np.where(innen)
        r, c, w, b = [nr[i, j]], [nr[i, j]], [np.full(len(i), 2 * (hoch + quer))], np.full(len(i), -hoch * rund)
        for di, dj in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            q = nr[i + di, j + dj]
            m = q >= 0
            r.append(nr[i, j][m])
            c.append(q[m])
            g = quer if di else hoch
            w.append(np.full(m.sum(), -g))
            b += np.where(m, 0, g * rand[i + di, j + dj])
        v[innen] = spsolve(csr_matrix((np.concatenate(w), (np.concatenate(r), np.concatenate(c)))), b) - roh[innen]
        S_ = RectBivariateSpline(ix, iz, gaussian_filter(v, 1.2, mode='nearest'))
        s.fensterflaeche = lambda x, z: -D.G(x, z) + S_.ev(x, z)
        ff = lambda d: (lambda x, z: np.stack([x, s.fensterflaeche(x, z) + d, z], -1))
        X = np.arange(-2780, -690, 22.0)
        Z = np.arange(830, 1300, 18.0)
        # Rahmenleiste rundum 19 mm, oben breiter; Scheibe 9 mm tiefer
        K = s.teil('schwarz', 'fensterrahmen')
        aus = po.buffer(2.5).exterior

        def leiste(x, z):
            # aussen unter das Blech getaucht, damit der Rahmen nicht durch den Lack sticht
            t = distance(aus, shp_points(np.stack([x, z], -1)))
            return np.stack([x, s.fensterflaeche(x, z) + 1.5 + 4 * np.clip(1 - t / 6, 0, 1), z], -1)

        fx, fz = np.arange(-2780, -690, 12.0), np.arange(830, 1300, 12.0)
        # An der Bruestung gibt es keinen Rahmen: dort laeuft das Glas bis unter die Schachtleiste
        tiefer = unary_union([po, *(Polygon(np.array(po.exterior.coords) - [0, d]).buffer(0) for d in (20, 40, 60))]).buffer(0)
        innen_ = lambda d: tiefer.buffer(-d).intersection(po.buffer(-2))
        blech(K, leiste, fx, fz, po.buffer(2.5).difference(po.buffer(-3.5)), nf=lambda x, z: normale(ff(1.5), x, z))
        blech(K, ff(1.5), fx, fz, po.buffer(-3.5).difference(innen_(19)), saum=True, r=1.5, tief=9, ohne=lambda p: distance(aus, shp_points(p[:, [0, 2]])) < 10)
        # B-Saeule aus Seiten- und Dreiviertelfoto: Dichtung zwischen Tuer- und Seitenscheibe, dahinter
        # das schwarze Feld am vorderen Rand der Seitenscheibe. Beides lehnt sich nach hinten
        dv = lambda z: np.interp(z, [840, 888, 1070, 1247, 1300], [-1886, -1897, -1947, -1982, -1992])
        dh = lambda z: np.interp(z, [840, 888, 1070, 1247, 1300], [-1912, -1923, -1973, -2009, -2019])
        fh = lambda z: np.interp(z, [840, 895, 1065, 1230, 1300], [-2016, -2024, -2062, -2092, -2104])
        zz = np.linspace(840, 1300, 24)
        zug = lambda a, b: Polygon(np.r_[np.c_[a(zz), zz], np.c_[b(zz), zz][::-1]])
        gl = innen_(17)
        fug = zug(dv, dh)
        feld = zug(lambda z: dh(z) + 8, fh)
        T = s.teil('glas', 'seite')
        blech(T, ff(9.0), X, Z, gl.difference(fug.buffer(-1.5)))
        K = s.teil('schwarz', 'bsaeule')
        blech(K, ff(12.5), X, Z, gl.intersection(feld))
        G = s.teil('gummi', 'fensterfuge')
        wg = lambda x, z: 9.0 - 7.5 * np.sqrt(np.clip(1 - ((x - (dv(z) + dh(z)) / 2) / 13.0) ** 2, 0, 1))
        blech(G, lambda x, z: np.stack([x, s.fensterflaeche(x, z) + wg(x, z), z], -1), np.arange(-2060, -1860, 4.0), Z, gl.intersection(fug))
        # Schachtleiste an der Bruestung, hinten bis in die Ecke
        x = np.linspace(-700, oben[0, 0] + 4, 64)
        u = ux(x)
        hz = s.se.basis_h(u, s.se.zo(u) - 0.5)
        Pk = ort(u, hz, s.se.zo(u))
        m = (x < oben[-1, 0] + 18) & (x > oben[0, 0] - 4)
        K = s.teil('schwarz', 'schacht')
        a = Pk[m]
        h = 9 - 3 * np.clip(1 - (x[m] - oben[0, 0]) / 40, 0, 1) ** 2
        b = np.c_[x[m], s.fensterflaeche(x[m], a[:, 2] + h) + 4, a[:, 2] + h]
        c = (a + b) / 2 + [0, -2, 3]
        Sx = np.stack([a + [0, 1, -4], a + [0, 0, 1.5], c, b, b + [0, 9, -2]], 1)
        V, M, F = loft(Sx)
        M = np.where((M[:, 1:2] > 0), -M, M)
        K.dazu(V, M, F)
        K.dazu(V, M, F[:, ::-1])
        W = spiegel(V, M, F)
        K.dazu(*W)
        K.dazu(W[0], W[1], W[2][:, ::-1])

    def rund(s, stoff, name, V, M, F):
        """Teil rechts und links ablegen, Umlaufsinn nach den Normalen"""
        T = s.teil(stoff, name)
        fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
        F = np.where(((fn * M[F].mean(1)).sum(1) < 0)[:, None], F[:, ::-1], F)
        T.dazu(V, M, F)
        T.dazu(*spiegel(V, M, F))

    def nierenrand(s, N, name='niere', glatt=0.5):
        """Umriss in Haubenkoordinaten (Winkel * hk, y)"""
        L = lad('linien13')[(name, 'front')]
        if name == 'plakette':
            a = np.degrees(np.arctan2(*N.auf('front', L[None, :2])[0][[2, 0]] - [0, NM.XA])) * 17.0
            w = np.linspace(0, 2 * np.pi, 73)[:-1]
            f = s.N.P(a / 17.0 + np.array([0, 1.0]), np.zeros(2))
            return np.c_[a + 39.0 * np.sin(w) * 17.0 / np.linalg.norm(f[1] - f[0]), 39.0 * np.cos(w)]
        X = N.auf('front', ringlinie(L, 120))
        return ringlinie(np.c_[np.degrees(np.arctan2(X[:, 2], X[:, 0] - NM.XA)) * 17.0, X[:, 1]], 240, glatt)

    def haube(s):
        N = s.N
        F3 = lad('front3d')
        ph = lambda X: np.degrees(np.arctan2(X[:, 2], X[:, 0] - NM.XA))

        def py(X):
            return np.c_[ph(np.asarray(X, float)), np.asarray(X, float)[:, 1]]

        s.py = py
        H = F3['haube']
        LR = lad('lampe3d')
        eck = LR['rand'][LR['haube']]
        H = np.r_[[HAUBENECK], H[(H[:, 0] > -560) & (H[:, 0] < eck[0] - 6)], [eck]]
        H = glattlinie(H, 120, 3)
        # Die Haubenflaeche trifft die gemessene Seitenfuge bis auf die hintere Ecke: Rest am Rand ausgleichen
        a = ph(H)
        rad = lambda X: np.hypot(X[..., 0] - NM.XA, X[..., 2])
        m = a > 60
        e = (rad(H) - rad(N.P(a, H[:, 1])))[m]
        i = np.argsort(a[m])
        ya = np.abs(H[:, 1])[m][i]

        def f(w, y):
            X = N.P(w, y)
            d = np.interp(w, a[m][i], e[i], left=0) * np.clip(1 - (np.interp(w, a[m][i], ya) - np.abs(y)) / 170, 0, 1.1) ** 2
            return X + (d / rad(X))[..., None] * (X - [NM.XA, 0, 0]) * [1, 0, 1]

        # Oberkante des Scheinwerfers, von der Haubenecke zur Niere
        lo = np.r_[LR['rand'][LR['innen'] :], LR['rand'][:1]][::-1]
        fc = lad('haubenfuge')['fuge']
        hh = N.auf('front', n_(lad('linien9')[('haube_h', 'front')], 40))
        hh = hh[np.argsort(hh[:, 1])]
        hh = hh[hh[:, 1] <= 0]
        # Hinterkante: im Frontfoto streifend gesehen und daher nach hinten unsicher, an der Ecke gemessen
        k = np.clip((-640 - hh[:, 1]) / 60, 0, 1)
        hh[:, 0] = np.maximum(hh[:, 0], HAUBENECK[0] + 6 * (1 - k))
        hh = np.r_[[H[0] + [0.5, 1, 0]], hh[hh[:, 1] > H[0, 1] + 20]]
        s.haubenrand = np.c_[hh[:, :2], f(ph(hh), hh[:, 1])[:, 2]]
        # innere Lampenkante bis zur Stossfaengerfuge: aus der Fotokante licht_o Ende -> Fuge
        c1 = py(H)
        c2 = py(lo)
        c3 = py(fc[fc[:, 1] <= 0])
        c3 = c3[np.argsort(c3[:, 1])]
        c4 = py(hh)
        s.c = (c1, c2, c3, c4)
        ecke = c3[0]
        s.haubenecke = f(ecke[:1], ecke[1:])[0]
        r = np.r_[c1, c2[(c2[:, 1] > c1[-1, 1] + 3)], [ecke], c3[1:], [(c3[-1, 0], 0)], [(c4[-1, 0], 0)], c4[::-1]]
        s.hring = r
        po = Polygon(r).buffer(0)
        po = max(_r(po), key=lambda q: q.area)
        # in fast laengentreue Koordinaten: Winkel*17 -> mm
        k = 17.0
        q = lambda p, sg=1: Polygon(np.array(p.exterior.coords) * [k, sg]).buffer(0)
        ganz = unary_union([q(po), q(po, -1)]).buffer(0.6).buffer(-0.6).buffer(-1.1)
        s.hpoly = ganz
        s.hk = k
        g = lambda a, y: f(a / k, y)
        A = np.arange(24 * k, 122 * k, 20.0)
        yf = [(m, 40, 9) for m in (-540, -470, -400, -350, 350, 400, 470, 540)]
        Y = schritte(-762, 762, 24, yf)
        # Nieren ausschneiden
        po_n = Polygon(s.nierenrand(N)).buffer(0).buffer(0.8)
        # Unter der Plakette ein Loch: sonst zieht sich ihr Schatten als Zacken in die Haube
        q0 = s.nierenrand(N, 'plakette')
        loch = unary_union([po_n, Polygon(np.array(po_n.exterior.coords) * [1, -1]).buffer(0), Polygon(q0)])
        T = s.teil('lack', 'haube')
        blech(T, g, A, Y, ganz.difference(loch), saum=True, r=RUND, tief=13, spieg=False, ha=3.0, hb=3.0, um=True)
        s.fh = g


def _r(p):
    return [g for g in (getattr(p, 'geoms', None) or [p]) if g.geom_type == 'Polygon']


if __name__ == '__main__':
    from ausgabe import schreibe
    import time

    t = time.time()
    w = Wagen2()
    for k in ('seite', 'rahmen', 'dach', 'haube', 'scheiben', 'fenster'):
        getattr(w, k)()
        print(k, round(time.time() - t, 1))
    schreibe(w.T, (sys.argv + [S + '/roh.bin'])[1])
