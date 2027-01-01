# Scheinwerfer: Glas, Dichtung, Gehaeuse, Lampen, Blinker und lackierte Blende am gemeinsamen Rand (lampenrand.py)
from wagen2 import *
from wagen2 import _r
from scipy.interpolate import RBFInterpolator

# Blickrichtung quer auf die Leuchte; darin ist das Glas ein Hoehenfeld t(s, z): s nach aussen, z nach oben
VORN = np.array([0.878, -0.479, 0.0])
VORN /= np.linalg.norm(VORN)
QUER = np.array([VORN[1], -VORN[0], 0.0])
HOCH = np.array([0, 0, 1.0])
ACHSE = np.array([1.0, 0, 0])


def sz(X):
    X = np.asarray(X, float)
    return np.stack([X @ QUER, X[..., 2]], -1)


def hoehenfeld(X, versatz=0.0, glatt=0.0):
    """Duennste Flaeche durch Raumpunkte, als Funktion (s, z) -> Ort"""
    q = sz(X)
    f = RBFInterpolator(q / 100, X @ VORN + versatz, kernel='thin_plate_spline', smoothing=glatt)

    def g(a, b, tiefe=0.0):
        a, b = np.broadcast_arrays(np.asarray(a, float), np.asarray(b, float))
        t = f(np.stack([a.ravel(), b.ravel()], 1) / 100).reshape(a.shape) + tiefe
        return a[..., None] * QUER + b[..., None] * HOCH + t[..., None] * VORN

    return g


def deckglas(X, versatz=0.0, grad=3):
    """Glatte Flaeche niedrigen Grades durch den Rand: das Glas ist ruhig gewoelbt, auch wo der Rand Wellen hat"""
    q = sz(X)
    m = q.mean(0)
    P = [(i, j) for i in range(grad + 1) for j in range(grad + 1 - i)]
    B = lambda a, b: np.stack([a**i * b**j for i, j in P], -1)
    k = np.linalg.lstsq(B(*((q - m) / 100).T), X @ VORN + versatz, rcond=None)[0]

    def g(a, b, tiefe=0.0):
        a, b = np.broadcast_arrays(np.asarray(a, float), np.asarray(b, float))
        t = B((a - m[0]) / 100, (b - m[1]) / 100) @ k + tiefe
        return a[..., None] * QUER + b[..., None] * HOCH + t[..., None] * VORN

    return g


def nach_vorn(g, yz, x0=560.0):
    """Ort auf der Flaeche g mit gegebenem y und z"""
    yz = np.asarray(yz, float)
    X = np.c_[np.full(len(yz), x0), yz]
    for _ in range(30):
        q = sz(X)
        e = ((g(q[:, 0], q[:, 1]) - X) @ VORN) / VORN[0]
        X[:, 0] += 0.8 * e
    return X


class Lampen(Wagen2):
    def schale(s, ringe, oben, n=112):
        """Rohr mit beliebigen Querschnitten, von aussen ueber die Vorderkante nach innen und hinten.
        ringe: (Mitte y, z, Halbmesser, x als Zahl oder Funktion von yz).
        Was ueber die Oberkante des Glases ragt, entfaellt: dort verschwindet die Lampe unter der Haube."""
        L = []
        for cy, cz, r, x in ringe:
            z = lambda w: cz + r * np.sin(w) - oben(cy + r * np.cos(w))
            a, b = np.pi / 2, np.pi / 2 + 2 * np.pi
            if z(np.pi / 2) > 0:
                w = np.linspace(-np.pi / 2, np.pi / 2, 721)
                a = w[np.argmax(z(w) > 0)]  # rechts hinauf bis zur Kante
                w = np.linspace(np.pi / 2, 3 * np.pi / 2, 721)
                b = w[np.argmax(z(w) < 0)]  # links wieder hinunter
                a += 2 * np.pi
            w = np.linspace(a, b, n + 1) if b > a else np.linspace(b, a, n + 1)
            yz = np.c_[cy + r * np.cos(w), cz + r * np.sin(w)]
            X = np.c_[np.full(len(w), x), yz] if np.isscalar(x) else x(yz)
            L.append(X)
        P, N, F = loft(np.stack(L))
        return P, -N, F

    def aus_front(s, g, A, Y):
        """Bildpunkt im Frontfoto -> (s, z) auf der Flaeche g"""
        q = np.stack(np.meshgrid(A, Y, indexing='ij'), -1).reshape(-1, 2)
        return LinearNDInterpolator(proj('front', g(q[:, 0], q[:, 1])), q)

    def scheinwerfer(s):
        LR = lad('lampe3d')
        L11 = lad('linien11')
        R = LR['rand']
        n_rand = len(R)
        iT, iU, iI = LR['haube'], LR['unten'], LR['innen']
        gr = hoehenfeld(R[::4], -3.0)  # am Rand entlang, fuer die Dichtung
        g = s.gl = deckglas(R, -4.0)
        p = s.licht = Polygon(sz(R)).buffer(0)
        rq = sz(R)
        # Dichtung: oben und aussen ein breites schwarzes Band, unten am Blinker kaum zu sehen
        weg = np.r_[0, np.cumsum(np.linalg.norm(np.diff(R, axis=0), axis=1))]
        w = np.interp(np.arange(n_rand), [0, 30, iU - 25, iU, (iU + iI) // 2 - 30, (iU + iI) // 2 + 10, iI, n_rand], [6.5, 6, 3, 2.2, 2.2, 5, 6, 6.5])
        nq = np.roll(rq, -1, 0) - np.roll(rq, 1, 0)
        nq = np.stack([-nq[:, 1], nq[:, 0]], 1) / np.linalg.norm(nq, axis=1, keepdims=True)
        if not p.buffer(-1).contains(Point(rq[0] + 2 * nq[0])):
            nq = -nq
        innen = Polygon(rq + nq * w[:, None]).buffer(0)
        innen = max(_r(innen.buffer(-3).buffer(3)), key=lambda q: q.area)
        A = np.arange(p.bounds[0] - 10, p.bounds[2] + 10, 10.0)
        Y = np.arange(p.bounds[1] - 10, p.bounds[3] + 10, 10.0)
        nach = lambda P: -normale(g, P[:, 0], P[:, 1], 3, 3)
        nach_r = lambda P: -normale(gr, P[:, 0], P[:, 1], 3, 3)
        blech(s.teil('klar', 'scheinwerfer'), g, A, Y, innen, saum=True, r=1.5, tief=8, um=True)
        # Band zwischen Blech und Glas, in der Mitte leicht gewoelbt
        rei = []
        for q, h in ((-3.5, -9), (-2.2, -2.5), (-0.5, -0.6), (0.5, -0.4), (1.0, -1.2), (1.02, -14)):
            P = rq + nq * np.broadcast_to(q if q < 0 else w * q, n_rand)[:, None]
            rei.append(gr(P[:, 0], P[:, 1]) + nach_r(P) * h)
        V, M, F = loft(np.stack(rei), zu=True)
        m = (M.reshape(6, -1, 3)[3] * nach_r(rq)).sum()
        s.rund('schwarz', 'lichtrand', V, M * np.sign(m), F)

        # Oberkante als z(y): was darueber liegt, verdeckt die Haube
        ob = np.r_[R[iI:], R[:60]]
        ob = ob[np.argsort(ob[:, 1])]
        oben = lambda y: np.interp(y, ob[:, 1], ob[:, 2]) - 4.0
        hinter = lambda d: lambda yz: nach_vorn(lambda a, b: g(a, b, -d), yz)
        mitte = lambda k, x: plane('front', L11[(k, 'front')][None, :2], 0, x)[0]
        # Abblendlicht: Chromring folgt dem Glas, dahinter der Trichter zur Linse
        r1 = 71.0
        m1 = mitte('abblend', 552.0)[1:]
        ml = np.array([-588.0, 571.0])
        xl = 468.0
        # Der Ring steht innen knapp am Glas und aussen rund 30 mm dahinter: schraeg von vorn deckt ihn dort der Steg ab
        schraeg = lambda d: lambda yz: nach_vorn(lambda a, b: g(a, b, -d), yz) - np.c_[26 * np.clip((-510 - yz[:, 0]) / 145, 0, 1.1), 0 * yz]
        ring = lambda Q, d: (*m1, Q, schraeg(d))
        s.rund(
            'chrom', 'lampenring', *s.schale([ring(*q) for q in ((71.5, 20), (71.6, 9), (71, 7), (69.6, 6), (68, 6.6), (67, 9), (66.7, 13))], oben)
        )
        s.rund('gehaeuse', 'lampenring', *s.schale([ring(*q) for q in ((66.7, 13), (65.6, 15.5), (64.2, 15))], oben))
        s.rund('chrom', 'lampenring', *s.schale([ring(*q) for q in ((64.2, 15), (63.4, 13.2), (62.2, 14), (61.6, 18))], oben))
        # Trichter: Querschnitte zwischen Ring (schraeg) und Linse (gerade)
        vorn = schraeg(18)
        tr = []
        for k in np.linspace(0, 1, 12):
            r = 61.6 + (39.0 - 61.6) * k**1.5
            c = m1 * (1 - k) + ml * k
            tr.append((c[0], c[1], r, lambda yz, k=k: vorn(yz) * (1 - k) + np.c_[np.full(len(yz), xl + 4.0), yz] * k))
        s.rund('trichter', 'abblend', *s.schale(tr, oben))
        fest = lambda prof, m: s.schale([(m[0], m[1], r, x) for r, x in prof], lambda y: np.full(np.shape(y), 1e4), 64)
        s.rund('chrom', 'linsenring', *fest([(39, xl + 4), (38.4, xl + 7), (36.8, xl + 7.6), (35.6, xl + 5), (35.4, xl)], ml))
        th = np.linspace(1.12, 0.02, 12)
        s.rund('linse', 'projektor', *fest([(35.4 * np.sin(t) / np.sin(1.12), xl + 1 + 26 * (np.cos(t) - np.cos(1.12))) for t in th], ml))
        s.rund('reflektor', 'linsenkern', *fest([(35.3 * k + 0.3, xl - 24 + 24 * k**2) for k in np.linspace(1, 0, 9)], ml))
        # Fernlicht: dunkler Kragen am Glas, dahinter die Schale mit Streifen
        m2 = mitte('fern', 590.0)[1:]
        r2 = 64.0
        kr = lambda Q, d: (*m2, Q, hinter(d))
        s.rund('chrom', 'fernring', *s.schale([kr(*q) for q in ((64.6, 14), (64.4, 8.6), (63.6, 7.6), (62.6, 8.6), (62.3, 12))], oben))
        x2 = 548.0
        v2 = hinter(12)
        s.rund(
            'gehaeuse',
            'fernkragen',
            *s.schale(
                [(*m2, 62.3 - 1.3 * k, lambda yz, k=k: v2(yz) * (1 - k) + np.c_[np.full(len(yz), x2), yz] * k) for k in np.linspace(0, 1, 6)], oben
            ),
        )
        s.rund('fernschale', 'fern', *s.schale([(*m2, 8 + 53 * k, x2 - 74 * (1 - k**1.9)) for k in np.linspace(1, 0, 16)], oben))
        s.rund('chrom', 'birne', *fest([(9, x2 - 74), (9, x2 - 42), (7.5, x2 - 37), (0.2, x2 - 36)], m2))
        # Trennung zum Blinker: aus dem Frontfoto auf das Glas gelegt
        inv = s.aus_front(lambda a, z: g(a, z, -4.0), A, Y)
        b = L11[('trennung', 'front')]
        b = np.r_[[b[0] + (b[0] - b[1]) * 1.6], b, [b[-1] + (b[-1] - b[-2]) * 1.6]]
        e = glattlinie(inv(b), 60, 2)
        s.bogen = e
        r_ = np.r_[e, [(e[-1, 0] + 200, e[-1, 1] - 60), (e[0, 0] + 200, e[0, 1] + 60)]]
        seite_ = Polygon(r_).buffer(0)
        s.bl = innen.intersection(seite_)
        # Steg: schwarz zur Lampe, als heller Strich zum Blinker
        N_ = nach(e)
        V, M, F = band(g(e[:, 0], e[:, 1], -3.5), N_, [(-2.6, -55), (-2.4, -0.6), (-1.6, 0), (2.0, 0), (2.8, -0.8), (3.0, -55)])
        s.rund('schwarz', 'trennung', V, M, F)
        ei = e + [3.9, 0]
        V, M, F = band(g(ei[:, 0], ei[:, 1], -5.0), N_, [(-1.0, -3), (-0.5, -0.2), (0.5, -0.2), (1.0, -3)])
        s.rund('silber', 'trennkante', V, M, F)
        # Gehaeuse hinter dem Glas, mit Loechern fuer die Lampen
        gh = lambda a, z: g(a, z, -11.0)
        loch = []
        for m, r in ((m1, 71.2), (m2, 64.2)):
            k = np.linspace(0, 2 * np.pi, 97)[:-1]
            loch.append(Polygon(sz(hinter(11)(np.c_[m[0] + r * np.cos(k), m[1] + r * np.sin(k)]))).buffer(0))
        rest = innen.buffer(2).difference(seite_.buffer(1)).difference(unary_union(loch))
        blech(s.teil('gehaeuse', 'scheinwerfer'), gh, A, Y, rest, um=True)
        # Blinker: Mulde hinter dem Glas; die Rippen zeichnet der Shader
        B = s.bl.buffer(1.5)
        c = np.array(B.centroid.coords[0])

        def mulde(a, z):
            d = distance(B.exterior, shp_points(np.c_[np.ravel(a), np.ravel(z)])).reshape(np.shape(a))
            return g(a, z, -8.0 - 7.0 * (1 - (1 - np.minimum(d, 30) / 30) ** 2))

        A2 = np.arange(B.bounds[0] - 5, B.bounds[2] + 5, 5.0)
        Y2 = np.arange(B.bounds[1] - 5, B.bounds[3] + 5, 5.0)
        blech(s.teil('blinkerglas', 'blinker'), mulde, A2, Y2, B, um=True, ha=4, hb=4)
        s.blende(R, iU, iI, L11)

    def blende(s, R, iU, iI, L11):
        """lackierte Blende zwischen Scheinwerfer und Stossfaenger samt Deckel der Waschduese"""
        aussen = s.fe.licht[-1, 0] - 2.0  # Fuge zum Kotfluegel
        u = np.linspace(560, aussen + 6, 26)
        J = np.stack([np.interp(u, s.sf.U, s.sf.P[:, 0, i]) for i in range(3)], 1)
        # Spalt zum Stossfaenger, nach aussen breiter
        spalt = np.interp(u, [560, 700, 860, 905], [1.8, 2.1, 2.8, 3.2])
        J = J + np.c_[0 * u, 0 * u, spalt]
        U = R[iU : iI + 1]
        g = hoehenfeld(np.r_[U[::4], J[::2]], 1.0)
        # innen grenzt die Blende an die Haube
        q = np.r_[sz(U), sz(s.haubenecke[None])]
        j = sz(J)
        j = j[np.argsort(j[:, 0])]
        p = Polygon(np.r_[q, j[(j[:, 0] > q[-1, 0] + 2)]]).buffer(0)
        # aussen endet sie an einer senkrechten Fuge unter der Leuchtenecke
        k = sz(
            ort(np.array([aussen, aussen + 2.0]) - 1.6, s.se.basis_h(np.array([aussen, aussen]), np.array([483.0, 515.0])), np.array([483.0, 515.0]))
        )
        d = (k[1] - k[0]) / np.linalg.norm(k[1] - k[0])
        k = np.r_[[k[0] - d * 60], [k[1] + d * 60]]
        p = p.difference(Polygon(np.r_[k, [k[1] + [200, 0]], [k[0] + [200, 0]]]))
        p = max(_r(p), key=lambda k: k.area)
        s.lb = p
        frei = p.buffer(-1.4)
        A = np.arange(p.bounds[0] - 8, p.bounds[2] + 8, 8.0)
        Y = np.arange(p.bounds[1] - 8, p.bounds[3] + 8, 8.0)
        duese = s.aus_front(g, A, Y)(L11[('duese', 'front')])
        duese = Polygon(duese[~np.isnan(duese[:, 0])]).buffer(-2).buffer(2)
        T = s.teil('lack', 'lampenblende')
        # Dunkler Grund hinter der Fuge, vom Radlauf bis zur Wagenmitte
        u = np.linspace(0, 1066, 130)
        i = np.searchsorted(s.sf.U, u)
        K = s.sf.P[np.clip(i, 0, len(s.sf.U) - 1), 0]
        n = Nn(u)
        W = np.stack([np.c_[K[:, :2] - n * 11, K[:, 2] + dz] for dz in (-70, -9, 4, 16)])
        V, M, F = loft(W)
        for sg in (1, -1):  # auch von innen zu sehen, wenn der Blick flach durch die Fuge geht
            s.rund('schwarz', 'fugengrund', V, sg * np.tile(np.c_[n, 0 * u], (4, 1)), F)
        blech(T, g, A, Y, frei.difference(duese.buffer(1.3).difference(duese.buffer(-1.3))), saum=True, r=1.8, tief=10, um=True, ha=3, hb=3)
