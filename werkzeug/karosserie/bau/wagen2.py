# Rahmen, Dach, Scheiben, Seitenfenster, Haube
from wagen1 import *


def dach_flaeche(x, y):
    return np.stack([x, y, D.T(x, y)], -1)


def zylinderoffset(f, d, ha=2.0, hb=2.0):
    """Flaeche um d entlang der Normalen versetzen (d>0 nach aussen)"""

    def g(a, b):
        N = normale(f, a, b, ha, hb)
        return f(a, b) + N * d

    return g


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
        so = so[~np.isnan(so[:, 0])]
        so = so[(so[:, 1] > -0.29)]
        t0 = float(R.tt[np.argmin(np.abs(R.I[:, 0] + 3535))])
        s.t_ende = t0
        au = Polygon([(0, -0.3), (t0, -0.3), (t0, 1), (0, 1)])
        unter = Polygon(np.r_[so, [(so[-1, 0], -1), (so[0, 0], -1)]]).buffer(0)
        tw = inv(Q[:, [0, 2]])
        d = tw[~np.isnan(tw[:, 0])]
        dl = np.r_[d, [(d[-1, 0], -0.6), (d[0, 0], -0.6)]]
        fenster = Polygon(dl).buffer(0)
        geb = au.difference(unary_union([unter, fenster]))
        geb = max(_r(geb), key=lambda g: g.area)
        s.band_geb = geb
        blech(T, f, A, B, geb, saum=True, r=1.2, tief=9, ha=0.002, hb=0.01, um=True)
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
        I = s.ra.I_
        o = D.auf_T('front', n_(lad('linien8')[('ws_o', 'front')], 40))
        o = o[np.argsort(o[:, 1])]
        o = o[(o[:, 1] <= 0) & (o[:, 1] > -520)]
        A = I[(I[:, 0] >= -1236)]
        xb = np.array([(-650, -716), (-604, -640), (-556, -500), (-514, -320), (-494, -150), (-488, 0)], float)
        s.xb = xb
        ring = np.r_[A[:, :2] + [0, 5], o[:, :2] + [5, 0], [(o[-1, 0] + 5, 0)], xb[::-1]]
        poly = Polygon(ring).buffer(0)
        poly = max(_r(poly), key=lambda q: q.area)
        ganz = unary_union([poly, Polygon(np.array(poly.exterior.coords) * [1, -1]).buffer(0)]).buffer(0.5).buffer(-0.5)
        s.ws = ganz
        f = lambda x, y: dach_flaeche(x, y) - [0, 0, 2.0]
        X = np.arange(-1275, -320, 22.0)
        Y = np.linspace(-740, 740, 67)
        inn = ganz.buffer(-28).buffer(-14).buffer(14)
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

        dichtung(ganz, dach_flaeche)
        # Heckscheibe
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
        ff = lambda d: (lambda x, z: np.stack([x, -D.G(x, z) + d, z], -1))
        X = np.arange(-2780, -690, 22.0)
        Z = np.arange(830, 1300, 18.0)
        # Rahmenleiste rundum 19 mm, oben breiter; Scheibe 9 mm tiefer
        rand = po.buffer(2).difference(po.buffer(-19))
        K = s.teil('schwarz', 'fensterrahmen')
        blech(K, ff(1.5), X, Z, rand, saum=True, r=1.5, tief=9)
        bs = Polygon([(-1893, 1300), (-1958, 860), (-2042, 860), (-1990, 1300)])
        bs = Polygon([(-1846, 1290), (-1928, 860), (-2030, 860), (-1948, 1290)])
        s.bs = bs
        gl = po.buffer(-17)
        T = s.teil('glas', 'seite')
        fug = LineString([(-1838, 1300), (-1924, 850)]).buffer(5)
        blech(T, ff(9.0), X, Z, gl.difference(bs.buffer(0.2)).difference(fug))
        K = s.teil('schwarzglas', 'bsaeule')
        blech(K, ff(7.0), X, Z, gl.intersection(bs).difference(fug))
        G = s.teil('gummi', 'fensterfuge')
        blech(G, ff(11.0), X, Z, gl.intersection(fug.buffer(6)))
        # Schachtleiste an der Bruestung
        L = np.c_[x, -D.G(x, s.se.zo(u)) + 0, s.se.zo(u)]
        hz = s.se.basis_h(u, s.se.zo(u) - 0.5)
        Pk = ort(u, hz, s.se.zo(u))
        m = (x < oben[-1, 0] + 18) & (x > oben[0, 0] - 4)
        K = s.teil('schwarz', 'schacht')
        a = Pk[m]
        b = np.c_[x[m], -D.G(x[m], a[:, 2] + 16) + 4, a[:, 2] + 16]
        c = (a + b) / 2 + [0, -3, 5]
        Sx = np.stack([a + [0, 1, -4], a + [0, 0, 1.5], c, b, b + [0, 9, -2]], 1)
        V, M, F = loft(Sx)
        M = np.where((M[:, 1:2] > 0), -M, M)
        K.dazu(V, M, F)
        K.dazu(V, M, F[:, ::-1])
        W = spiegel(V, M, F)
        K.dazu(*W)
        K.dazu(W[0], W[1], W[2][:, ::-1])

    def haube(s):
        N = s.N
        f = N.P
        F3 = lad('front3d')
        ph = lambda X: np.degrees(np.arctan2(X[:, 2], X[:, 0] - NM.XA))

        def py(X):
            return np.c_[ph(np.asarray(X, float)), np.asarray(X, float)[:, 1]]

        s.py = py
        H = F3['haube']
        H = np.r_[[(-611, -731, 855)], H[H[:, 0] > -560]]
        H = glattlinie(H, 120, 3)
        lo = F3['licht_o']
        lo = lo[2:-14]
        fc = F3['fuge_c']
        hh = N.auf('front', n_(lad('linien9')[('haube_h', 'front')], 40))
        hh = hh[np.argsort(hh[:, 1])]
        hh = hh[hh[:, 1] <= 0]
        # innere Lampenkante bis zur Stossfaengerfuge: aus der Fotokante licht_o Ende -> Fuge
        c1 = py(H)
        c2 = py(lo)
        c3 = py(fc[fc[:, 1] <= 0])
        c3 = c3[np.argsort(c3[:, 1])]
        c4 = py(hh)
        s.c = (c1, c2, c3, c4)
        ecke = c3[0]
        r = np.r_[c1, c2[(c2[:, 1] > c1[-1, 1] + 3)], [ecke], c3[1:], [(c3[-1, 0], 0)], [(c4[-1, 0], 0)], c4[::-1]]
        s.hring = r
        po = Polygon(r).buffer(0)
        po = max(_r(po), key=lambda q: q.area)
        # in fast laengentreue Koordinaten: Winkel*17 -> mm
        k = 17.0
        q = lambda p, sg=1: Polygon(np.array(p.exterior.coords) * [k, sg]).buffer(0)
        ganz = unary_union([q(po), q(po, -1)]).buffer(0.6).buffer(-0.6).buffer(-2.2)
        s.hpoly = ganz
        s.hk = k
        g = lambda a, y: f(a / k, y)
        A = np.arange(24 * k, 122 * k, 20.0)
        yf = [(m, 40, 9) for m in (-540, -470, -400, -350, 350, 400, 470, 540)]
        Y = schritte(-762, 762, 24, yf)
        # Nieren ausschneiden
        R9 = lad('linien9')
        nr = N.auf('front', n_(R9[('niere_r', 'front')], 60))
        nl = N.auf('front', n_(R9[('niere_l', 'front')], 60), -1)
        s.nr = nr
        nn = np.array(nr)
        po_n = Polygon(py(nn) * [k, 1]).buffer(0).buffer(1.5)
        s.niere = po_n
        loch = unary_union([po_n, Polygon(np.array(po_n.exterior.coords) * [1, -1]).buffer(0)])
        T = s.teil('lack', 'haube')
        blech(T, g, A, Y, ganz.difference(loch), saum=True, r=1.7, tief=13, spieg=False, ha=3.0, hb=3.0, um=True)
        s.fh = g


def _r(p):
    return [g for g in (getattr(p, 'geoms', None) or [p]) if g.geom_type == 'Polygon']


if __name__ == '__main__':
    from ausgabe import schreibe
    import time

    t = time.time()
    w = Wagen2()
    for k in ('seite', 'rahmen', 'dach', 'scheiben', 'fenster', 'haube'):
        getattr(w, k)()
        print(k, round(time.time() - t, 1))
    schreibe(w.T, (sys.argv + [S + '/roh.bin'])[1])
