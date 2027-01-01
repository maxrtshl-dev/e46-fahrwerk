# Front: Schuerze, Scheinwerfer, Nieren, Nebellampen, Gitter
from wagen2 import *
from wagen2 import _r


def kurve(x, y, s=0):
    f = PchipInterpolator(np.asarray(x, float), np.asarray(y, float))
    if not s:
        return f
    g = np.linspace(x[0], x[-1], 600)
    v = gaussian_filter1d(f(g), s / (g[1] - g[0]), mode='nearest')
    return lambda t: np.interp(t, g, v)


class Profilflaeche:
    """Flaeche aus Reihen (h,z) ueber u mit gerundeten Kanten. r=Rundung je Reihe, bauch=Woelbung je Feld"""

    def __init__(s, U, reihen, r, bauch=None, spiegelmitte=True, auf=5):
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
                ns = max(1, int(np.median(L) // 22))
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
        return LinearNDInterpolator(q, np.c_[U, V])(np.asarray(punkte, float))


class Wagen3(Wagen2):
    def schuerze(s):
        se = s.se
        us = np.array([0, 100, 200, 300, 400, 500, 600, 700, 800, 880, 940, 1000, 1050, 1075], float)
        zf = np.array([473, 474, 471, 476, 478, 480, 480, 479, 479, 480, 480, 476, 470, 465], float)
        hS = lambda u, z: se.basis_h(np.asarray(u, float), np.asarray(z, float))
        hj = np.array([-52, -50, -56, -70, -80, -72, -76, -78, -66, 0, 0, 0, 0, 0], float)
        for i, u in enumerate(us):
            if u >= 880:
                hj[i] = hS(u, zf[i] + 4) - 0.5
        z = lambda v: kurve(us, v, 25)
        A0 = (kurve(us, hj, 18), z(zf - SP))
        A1 = (
            z([-4, -4, -4, -4, -4, -4, -4, -4, -4, -4.5, -7, -13, -18, -21]),
            z([449, 449, 448, 447, 446, 447, 450, 452, 451, 451, 453, 458.5, 464.5, 461]),
        )
        A2 = (z([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1.5, -4, -7, -9]), z([420, 420, 420, 420, 419, 420, 421, 423, 424, 423, 423, 425, 428, 430]))
        A3 = (
            z([-9, -9, -9, -9, -10, -11, -11, -10, -9, -8, -7, -7, -8, -9]),
            z([345, 345, 345, 345, 338, 332, 330, 328, 328, 328, 328, 330, 332, 334]),
        )
        zl = np.array([177, 172.5, 168, 167.5, 170, 178, 190, 217, 241, 245, 247, 249, 250, 250], float)
        A5 = (z([-18, -20, -26, -31, -33, -33, -31, -28, -13, -6, -3, -2, -2, -2]), z(zl))
        ue = np.array([28, 28, 28, 28, 28, 30, 30, 26, 18, 16, 16, 16, 16, 16], float)
        A4 = (z([-52, -52, -56, -60, -60, -60, -58, -46, -20, -9, -6, -5, -5, -5]), z(zl + ue))
        A6 = (
            z([-46, -48, -52, -56, -56, -52, -48, -44, -24, -14, -11, -10, -10, -10]),
            z([164, 161, 158, 157, 157, 158, 162, 172, 185, 192, 196, 198, 198, 198]),
        )
        A7 = (
            z([-84, -84, -88, -92, -86, -34, -28, -27, -17, -13, -13, -13, -13, -13]),
            z([153, 151, 148, 147, 146, 128, 127, 139, 149, 147, 144, 140, 138, 138]),
        )
        A8 = (
            z([-150] * 5 + [-60, -55, -52, -42, -38, -38, -38, -38, -38]),
            z([156, 154, 151, 150, 148, 120, 119, 130, 140, 138, 135, 131, 129, 129]),
        )
        A9 = (z([-230] * 5 + [-150] * 9), z([160, 158, 156, 155, 153, 132, 130, 136, 143, 141, 138, 135, 133, 133]))
        U = np.arange(0, 1081, 9.0)
        r8 = lambda a, b, c: kurve([0, 470, 760, 860, 1080], [a, a, b, c, c])
        PF = s.sf = Profilflaeche(
            U,
            [A0, A1, A2, A3, A4, A5, A6, A7, A8, A9],
            [0, 9, 3, 60, r8(13, 20, 40), r8(5, 9, 16), r8(9, 9, 30), r8(7, 7, 9), r8(8, 8, 8), 0],
            [0, 0.6, -2.0, -1.0, 0, 0, 0, 0, 0],
        )
        vr = PF.vr
        # Radlaufkante
        bog = np.array(
            [
                (958, 110),
                (976, 128),
                (978, 178),
                (981, 208),
                (984, 244),
                (988, 275),
                (994, 310),
                (1003, 345),
                (1018, 390),
                (1040, 432),
                (1064, 462),
                (1072, 470),
            ],
            float,
        )
        a = np.linspace(1078, 940, 60)
        # Randkurve in (u,v): je v-Linie die u-Lage der Radlaufkante zur Hoehe z
        i = np.array([np.argmin(np.abs(PF.U - 990))])
        zz = PF.C[i[0], :, 1]
        ub = np.interp(zz, bog[:, 1], bog[:, 0])
        for _ in range(3):
            zz = np.array([np.interp(ub[k], PF.U, PF.C[:, k, 1]) for k in range(len(ub))])
            ub = np.interp(zz, bog[:, 1], bog[:, 0])
        rand = np.c_[ub, PF.V]
        geb = Polygon(np.r_[[(0, 0)], rand, [(0, PF.V[-1])]]).buffer(0)
        R10 = lad('linien10')
        R4 = lad('linien4')
        v0, v1 = vr[2][1], vr[5][0]
        nb = PF.uv('front', n_(R10[('nebel', 'front')], 60)[:-1], 400, 830, v0, v1)
        nb = nb[~np.isnan(nb[:, 0])]
        go = n_(R4[('gitter_o', 'front')], 16)
        gs = n_(R4[('gitter_s', 'front')], 16)
        gu = np.array([(581, 1667.5), (600, 1669.5), (640, 1671.5), (690, 1672.5)])
        g = PF.uv('front', np.r_[go, gs, gu], 0, 470, v0, v1 + 2)
        g = g[~np.isnan(g[:, 0])]
        g = np.r_[[(0, g[0, 1])], g, [(0, g[-1, 1])]]
        s.o_nebel = Polygon(nb).buffer(0)
        s.o_gitter = Polygon(g).buffer(0)
        T = s.teil('lack', 'frontschuerze')
        for sg in (1,):
            pass
        loch = unary_union([s.o_nebel, s.o_gitter])
        blech(T, PF.f, PF.U, PF.V, geb.difference(loch), saum=True, r=RUND, tief=14, nf=PF.n)
        # Nut als schmale Rille
        G = s.teil('gummi', 'nut')
        u = np.arange(0, 948, 14.0)
        v = np.full(len(u), (vr[2][0] + vr[2][1]) / 2)
        P = PF.f(u, v)
        N = PF.n(u, v)
        V, M, F = band(P + N * 0.25, N, [(-1.5, 0), (0, 0.05), (1.5, 0)])
        G.dazu(V, M, F)
        G.dazu(*spiegel(V, M, F))
        # Oeffnungen: Tunnel nach hinten
        K = s.teil('schwarz', 'tunnel')
        for p, t in ((s.o_nebel, 70), (s.o_gitter, 60)):
            c = dichter(np.array(p.exterior.coords), PF.U, PF.V)[:-1]
            if p is s.o_gitter:
                c = np.r_[[q for q in c if q[0] > 1]]
            P = PF.f(c[:, 0], c[:, 1])
            if p is s.o_gitter:
                j = np.argmax(np.linalg.norm(np.diff(np.r_[P, P[:1]], axis=0), axis=1))
                P = np.roll(P, -(j + 1), 0)
            m = P.mean(0) if p is s.o_nebel else np.array([740, 0, 280.0])
            Q = P * [1, 1, 1] + [-t, 0, 0]
            Q = np.c_[Q[:, 0], m[1] + (Q[:, 1] - m[1]) * 0.97, m[2] + (Q[:, 2] - m[2]) * 0.94]
            V, M, F = loft(np.stack([P * 1.0, (P + Q) / 2, Q] + ([Q * 0.02 + Q.mean(0) * 0.98] if p is s.o_nebel else [])), zu=p is s.o_nebel)
            K.dazu(V, M, F)
            K.dazu(V, -M, F[:, ::-1])
            W = spiegel(V, M, F)
            K.dazu(*W)
            K.dazu(W[0], -W[1], W[2][:, ::-1])
        s.gitter_netz()
        s.nebellampe()

    def gitter_netz(s):
        """Rautengitter hinter der mittleren Oeffnung als duenne Stege"""
        PF = s.sf
        c = np.array(s.o_gitter.exterior.coords)
        P = PF.f(c[:, 0], c[:, 1])
        g = Polygon(np.r_[P[:, [1, 2]], (P[:, [1, 2]] * [-1, 1])[::-1]]).buffer(-1.5)
        T = s.teil('gitter', 'front')
        xs = lambda y: PF.f(np.interp(np.abs(y), -ort(PF.U, 0 * PF.U, 0)[:, 1], PF.U), np.full(np.shape(y), PF.vr[3][0]))[..., 0] - 34
        b = 1.3
        for sg in (1, -1):
            for c0 in np.arange(-700, 700, 21.0):
                L = LineString([(c0 - sg * 0, 150), (c0 + sg * 170, 400)])
                q = g.intersection(L)
                for l in getattr(q, 'geoms', None) or [q]:
                    if l.is_empty or l.length < 6:
                        continue
                    m = max(2, int(l.length // 45) + 1)
                    k = np.array([l.interpolate(t, normalized=True).coords[0] for t in np.linspace(0, 1, m)])
                    X = np.c_[xs(k[:, 0]), k]
                    T.dazu(*band(X, np.tile([1.0, 0, 0], (m, 1)), [(-b, -2.5), (-b * 0.6, 0), (b * 0.6, 0), (b, -2.5)]))
        # dunkle Rueckwand
        K = s.teil('schwarz', 'rueckwand')
        y = np.linspace(-430, 430, 24)
        X = np.stack([np.c_[xs(y) - 22, y, np.full(24, z)] for z in (150, 280, 380)])
        V, M, F = loft(X)
        M = np.tile([1.0, 0, 0], (len(V), 1))
        K.dazu(V, M, F)
        K.dazu(V, M, F[:, ::-1])

    def nebellampe(s):
        m = np.array([571.0, -632, 268])
        a = np.array([0.86, -0.51, -0.02])
        a /= np.linalg.norm(a)
        m = m - a * 14
        pr = [(47, -34), (47, -3), (45.5, 0.5), (43, 0.5), (41.5, -2.5), (41, -8)]
        T = s.teil('schwarz', 'nebelring')
        V, M, F = drehkoerper(pr, 40, a, m)
        T.dazu(V, M, F)
        T.dazu(V, -M, F[:, ::-1])
        T.dazu(*spiegel(V, M, F))
        T.dazu(*[q for q in spiegel(V, -M, F[:, ::-1])])
        k = np.linspace(0, 1, 8)
        T = s.teil('klar', 'nebel')
        V, M, F = drehkoerper(np.c_[41 * k, -6 + 4 * (1 - k**2)], 36, a, m)
        M = np.where((M @ a)[:, None] < 0, -M, M)
        T.dazu(V, M, F)
        T.dazu(*spiegel(V, M, F))
        fl = lambda V, M, F: (V, M, F)
        T = s.teil('reflektor', 'nebel')
        V, M, F = drehkoerper(np.c_[41 * k + 0.01, -40 + 30 * k**2], 36, a, m)
        M = np.where((M @ a)[:, None] < 0, -M, M)
        T.dazu(V, M, F)
        T.dazu(V, M, F[:, ::-1])
        W = spiegel(V, M, F)
        T.dazu(*W)
        T.dazu(W[0], W[1], W[2][:, ::-1])
        T = s.teil('chrom', 'nebelbirne')
        V, M, F = drehkoerper([(0.01, -14), (7, -15), (9, -19), (9, -34)], 18, a, m)
        T.dazu(V, M, F)
        T.dazu(*spiegel(V, M, F))

    def nieren(s):
        """Chromrahmen, Staebe, dunkler Grund"""
        N = s.N
        c = np.array(s.niere.exterior.coords)[:-1]
        k = s.hk
        c = dicht(np.r_[c, c[:1]], 5.0)[:-1]
        mitte = np.array(s.niere.centroid.coords[0])
        ring = []
        # Rahmen: von der Haubenoeffnung nach innen, Breite oben/aussen groesser
        d = c - mitte
        w = np.linalg.norm(d, axis=1)
        e = d / w[:, None]
        aus = np.clip(-e[:, 1], 0, 1)
        oben = np.clip(e[:, 0], 0, 1)
        b = 11 + 8 * aus**2 + 5 * oben**2
        hoch = [(0, -6), (0.02, 1.5), (0.18, 5.5), (0.45, 7), (0.75, 5), (0.97, -1), (1.0, -8)]
        for q, h in hoch:
            p = c - e * (b * q)[:, None]
            P = N.P(p[:, 0] / k, p[:, 1])
            n = normale(s.fh, p[:, 0], p[:, 1], 3, 3)
            n = -n
            ring.append(P + n * h)
        S3 = np.stack(ring)
        V, M, F = loft(S3, zu=True)
        T = s.teil('chrom', 'niere')
        i = S3.shape[1]
        aussen = (M.reshape(S3.shape)[3] * -normale(s.fh, c[:, 0] - e[:, 0] * b * 0.45, c[:, 1] - e[:, 1] * b * 0.45, 3, 3)).sum()
        if aussen < 0:
            M = -M
        fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
        sg = (fn * M[F].mean(1)).sum(1)
        F = np.where((sg < 0)[:, None], F[:, ::-1], F)
        T.dazu(V, M, F)
        T.dazu(*spiegel(V, M, F))
        nf_ = (
            lambda h: N.P((c - e * b[:, None])[:, 0] / k, (c - e * b[:, None])[:, 1])
            - normale(s.fh, (c - e * b[:, None])[:, 0], (c - e * b[:, None])[:, 1], 3, 3) * h
        )
        V, M, F = loft(np.stack([nf_(-8), nf_(-46)]), zu=True)
        K = s.teil('schwarz', 'niere')
        K.dazu(V, M, F)
        K.dazu(V, -M, F[:, ::-1])
        W = spiegel(V, M, F)
        K.dazu(*W)
        K.dazu(W[0], -W[1], W[2][:, ::-1])
        innen = Polygon(c - e * (b * 1.0)[:, None]).buffer(0)
        s.niere_innen = innen
        L = s.teil('silber', 'stab')
        G = s.teil('schwarz', 'niere')
        y0, y1 = innen.bounds[1], innen.bounds[3]
        for y in np.linspace(y0, y1, 12)[1:-1]:
            q = innen.buffer(1).intersection(LineString([(0, y), (4000, y)]))
            for l in _l(q):
                a = np.linspace(l.bounds[0], l.bounds[2], 14)
                P = N.P(a / k, np.full(14, y))
                n = -normale(s.fh, a, np.full(14, y), 3, 3)
                V, M, F = band(P - n * 7, n, [(-3.0, -26), (-3.0, -3), (-1.6, -0.4), (0, 0.2), (1.6, -0.4), (3.0, -3), (3.0, -26)])
                L.dazu(V, M, F)
                L.dazu(*spiegel(V, M, F))
        A = np.linspace(innen.bounds[0] - 10, innen.bounds[2] + 10, 9)
        Y = np.linspace(y0 - 4, y1 + 4, 9)
        f = lambda a, y: N.P(a / k, y) - (-normale(s.fh, a, y, 3, 3)) * 44
        blech(G, f, A, Y, None, um=True)
        # Haubenkante im Nierenschacht

    def lampenflaeche(s, p):
        """Bugflaeche plus Verschiebung, die aussen genau in den Kotfluegelausschnitt und unten in die Stossfaengerfuge laeuft"""
        N = s.N
        k = s.hk
        c = dichter(np.array(p.exterior.coords), np.arange(0, 9, 8.0), np.arange(0, 9, 8.0))[:-1]
        P = N.P(c[:, 0] / k, c[:, 1])
        li = s.fe.f(s.fe.licht[:, 0], s.fe.licht[:, 1])
        li = glattlinie(li, 60, 1.5)
        d = bogenlaenge(li) / bogenlaenge(li)[-1]
        i0 = np.argmax(P[:, 0] - 3 * np.abs(P[:, 1] + 680) - 8 * np.abs(P[:, 2] - 640))
        m = P[:, 1] < -690
        au = np.where(m)[0]
        o = au[np.argsort(-P[au][:, 2])]
        z = P[o][:, 2]
        t = (li[0, 2] - z) / (li[0, 2] - li[-1, 2])
        t = np.clip(t, 0, 1)
        zz = (li[0, 2] - li[:, 2]) / (li[0, 2] - li[-1, 2])
        Z = np.stack([np.interp(t, zz, li[:, j]) for j in range(3)], 1)
        n = Nn(uh(Z)[0])
        Z[:, :2] -= n * 1.0
        A = [c[o]]
        V = [Z - P[o]]
        f = (~m) & (P[:, 2] > 560) | ((P[:, 1] > -520))
        A.append(c[f])
        V.append(np.zeros((f.sum(), 3)))
        q = Polygon(np.array(s.hpoly.exterior.coords))
        u = np.linspace(560, 905, 24)
        B0 = s.sf.P
        J = np.stack([np.interp(u, s.sf.U, B0[:, 0, i]) for i in range(3)], 1) + [0, 0, 2 * SP]
        a = s.py(J) * [k, 1]
        A.append(a)
        V.append(J - N.P(a[:, 0] / k, a[:, 1]))
        s.strebe = a
        from scipy.interpolate import RBFInterpolator

        A = np.concatenate(A)
        V = np.concatenate(V)
        s.dl = RBFInterpolator(A / 100, V, kernel='thin_plate_spline', smoothing=0.02, neighbors=None)

        def g(q, y):
            q, y = np.broadcast_arrays(np.asarray(q, float), np.asarray(y, float))
            D_ = s.dl(np.c_[q.ravel(), y.ravel()] / 100)
            return N.P(q / k, y) + D_.reshape(q.shape + (3,))

        s.gl = g
        return g

    def lampe(s, stoff, name, T, art, plg, ax):
        """Lampenteil am Scheibenumriss abschneiden; art 1 = innen sichtbar (beidseitig), 2 = Normale nach vorn"""
        V, M, F = T
        F = F[contains_xy(plg, *V[F].mean(1)[:, 1:].T)]
        Q = s.teil(stoff, name)
        if art:
            M = np.where((M @ ax)[:, None] < 0, -M, M)
        fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
        sg = (fn * M[F].mean(1)).sum(1)
        F = np.where((sg < 0)[:, None], F[:, ::-1], F)
        Q.dazu(V, M, F)
        Q.dazu(*spiegel(V, M, F))
        if art == 1:
            Q.dazu(V, M, F[:, ::-1])
            Q.dazu(*spiegel(V, M, F[:, ::-1]))

    def scheinwerfer(s):
        N = s.N
        k = s.hk
        R3 = lad('linien3')
        o = R3[('licht_o', 'front')]
        a = R3[('licht_a', 'front')]
        u = R3[('licht_u', 'front')]
        rand = np.r_[
            o[o[:, 0] < 566], [(571.5, 1531.5), (573.5, 1537.5)], u, [(408.5, 1520.5), (405.4, 1515), (404.6, 1508)], a[::-1][a[::-1][:, 1] < 1499]
        ]
        X = N.auf('front', dicht(np.r_[rand, rand[:1]], 2.0)[:-1])
        py = s.py(X) * [k, 1]
        p = Polygon(py).buffer(0)
        p = max(_r(p), key=lambda q: q.area).buffer(2).buffer(-2)
        s.licht = p
        g = s.lampenflaeche(p)
        T = s.teil('klar', 'scheinwerfer')
        A = np.arange(p.bounds[0] - 12, p.bounds[2] + 12, 12.0)
        Y = np.arange(p.bounds[1] - 12, p.bounds[3] + 12, 12.0)
        blech(T, lambda q, y: g(q, y) + normale(g, q, y, 3, 3) * 2.0, A, Y, p.buffer(-4), saum=True, r=1.5, tief=8, um=True)
        # Dichtungsfuge rundum
        G = s.teil('schwarz', 'lichtrand')
        c = dichter(np.array(p.exterior.coords), A, Y)[:-1]
        P = g(c[:, 0], c[:, 1])
        n = -normale(g, c[:, 0], c[:, 1], 3, 3)
        G.dazu(*band(P - n * 3.5, n, [(-6, -14), (-5, 0), (0, 0.4), (5, 0), (6, -14)], True))
        V, M, F = band(P - n * 3.5, n, [(-6, -14), (-5, 0), (0, 0.4), (5, 0), (6, -14)], True)
        G.dazu(*spiegel(V, M, F))

        # Gehaeuse: Flaeche 62 mm hinter der Scheibe, zur Kante hin auslaufend
        def tief(q, y):
            d = distance(p.exterior, shp_points(np.c_[np.ravel(q), np.ravel(y)])).reshape(np.shape(q))
            return 6 + np.minimum(d, 34) * 1.75

        gh = lambda q, y: g(q, y) - np.array([1.0, 0, -0.02]) * tief(q, y)[..., None]
        H = s.teil('gehaeuse', 'scheinwerfer')
        # Lampen: Mitte im Frontfoto, Achse nach vorn
        L = [((474.0, 1503.0), 73, 'x'), ((531.0, 1507.5), 60, 'f')]
        ax = np.array([1.0, 0, -0.02])
        ax /= np.linalg.norm(ax)
        lo = []
        co = dichter(np.array(p.exterior.coords), np.arange(0, 9, 8.0), np.arange(0, 9, 8.0))
        plg = Polygon(g(co[:, 0], co[:, 1])[:, 1:]).buffer(0).buffer(-3.5)
        for px, r, art in L:
            C = N.auf('front', np.array([px]))[0]
            Cq = s.py(C[None])[0] * [k, 1]
            C = g(Cq[0], Cq[1])
            r0 = r
            m = C - ax * (52 if art == 'x' else 48)
            lo.append((m, r0))
            t = np.linspace(0, 1, 12)
            ringe = [(r0 + 5, -30), (r0 + 5, 2), (r0 + 3, 5), (r0 - 1, 5), (r0 - 4, 1)]
            s.lampe('chrom', 'lampenring', drehkoerper(ringe, 72, ax, m), 0, plg, ax)
            q = np.c_[(r0 - 4) * t + 0.01, 1 - 58 * (1 - t**1.7)]
            s.lampe('reflektor', 'lampe', drehkoerper(q, 72, ax, m), 1, plg, ax)
            if art == 'x':
                s.lampe('schwarz', 'blende_x', drehkoerper([(r0 - 6, -6), (44, -24), (37, -14), (36, -8)], 72, ax, m), 1, plg, ax)
                th = np.linspace(0, 1.15, 10)
                s.lampe('linse', 'projektor', drehkoerper(np.c_[39 * np.sin(th) + 0.01, -24 + 30 * np.cos(th) - 8], 44, ax, m), 2, plg, ax)
            else:
                s.lampe('chrom', 'birne', drehkoerper([(0.01, -16), (8, -18), (10, -24), (10, -50)], 20, ax, m), 0, plg, ax)
        # Loecher im Gehaeuse fuer die Lampen
        q = proj('front', g(np.repeat(A, len(Y)), np.tile(Y, len(A))))
        inv = LinearNDInterpolator(q, np.stack(np.meshgrid(A, Y, indexing='ij'), -1).reshape(-1, 2))
        l = []
        for px, r, art in L:
            w = np.linspace(0, 2 * np.pi, 49)[:-1]
            rr = r * 1774 / 4330.0
            z = inv(np.c_[px[0] + (rr + 1) * np.cos(w), px[1] + (rr + 1) * np.sin(w)])
            z = z[~np.isnan(z[:, 0])]
            l.append(Polygon(z).buffer(0))
        # Blinkerfach aussen: durch dunklen Bogen getrennt
        w = np.linspace(np.radians(100), np.radians(262), 30)
        bo = inv(np.c_[476 + 34 * np.cos(w), 1507 + 36 * np.sin(w)])
        bo = bo[~np.isnan(bo[:, 0])]
        e = bo[np.argsort(bo[:, 0])]
        tr_ = Polygon(np.r_[e, [(e[-1, 0] + 80, e[-1, 1] - 20), (e[-1, 0] + 80, -900), (e[0, 0] - 80, -900), (e[0, 0] - 80, e[0, 1] - 20)]]).buffer(0)
        s.bl = p.intersection(tr_)
        rest = p.buffer(-2).difference(tr_.buffer(4)).difference(unary_union(l))
        blech(H, gh, A, Y, rest, um=True)
        bl = s.bl.buffer(-5)
        rip = (
            lambda q, y: g(q, y)
            - np.array([1.0, 0, 0])
            * (
                14
                + 16 * np.clip(distance(p.exterior, shp_points(np.c_[np.ravel(q), np.ravel(y)])).reshape(np.shape(q)) / 30, 0, 1)
                + 1.8 * np.abs(((y + q * 0.35) / 9) % 2 - 1)
            )[..., None]
        )
        R = s.teil('reflektor', 'blinker')
        A2 = np.arange(p.bounds[0] - 6, p.bounds[2] + 6, 4.0)
        Y2 = np.arange(p.bounds[1] - 6, bl.bounds[3] + 6, 2.25)
        blech(R, rip, A2, Y2, bl, um=True)
        S1 = s.teil('schwarz', 'trennung')
        P = g(e[:, 0], e[:, 1])
        n = -normale(g, e[:, 0], e[:, 1], 3, 3)
        V, M, F = band(P - n * 12, n, [(-4, -40), (-3, 0), (3, 0), (4, -40)])
        S1.dazu(V, M, F)
        S1.dazu(*spiegel(V, M, F))
        # lackierte Blende unter dem Scheinwerfer
        uk = np.r_[u, [(408.5, 1520.5)]]
        X = N.auf('front', uk)
        a1 = s.py(X) * [k, 1]
        ff = lad('front3d')['fuge']
        ff = ff[(ff[:, 0] > 424)]
        ff = ff[ff[:, 2] < 484]
        b1 = s.py(ff) * [k, 1]
        b1 = b1[np.argsort(b1[:, 1])]
        b1 = b1[(b1[:, 1] <= -300) & (b1[:, 1] >= -772)]
        a1 = a1[np.argsort(-a1[:, 1])]
        hr = s.c[2][0] * [k, 1]
        bl = Polygon(np.r_[a1, b1[:1] * [1, 1], b1[1:]]).buffer(0)
        bl = max(_r(bl), key=lambda q: q.area)
        frei = bl.difference(p.buffer(1.5)).difference(Polygon(np.array(s.hpoly.exterior.coords)).buffer(4))
        frei = frei.buffer(-1.5).buffer(0)
        T = s.teil('lack', 'lampenblende')
        s.lb = frei
        A3 = np.arange(frei.bounds[0] - 8, frei.bounds[2] + 8, 9.0)
        Y3 = np.arange(frei.bounds[1] - 8, frei.bounds[3] + 8, 14.0)
        duese = (
            Polygon(
                inv(
                    np.array(
                        [
                            (486, 1546.5),
                            (485, 1543.5),
                            (488, 1539.5),
                            (494, 1536.5),
                            (504, 1537),
                            (512, 1538),
                            (518, 1542),
                            (521.5, 1545),
                            (521.5, 1549.5),
                            (505, 1548.5),
                        ]
                    )
                )
            )
            .buffer(-2)
            .buffer(2)
        )
        blech(T, g, A3, Y3, frei.difference(duese.buffer(1.4).difference(duese.buffer(-1.4))), saum=True, r=1.2, tief=9, um=True, ha=3, hb=3)


def _l(q):
    return [g for g in (getattr(q, 'geoms', None) or [q]) if g.geom_type == 'LineString' and g.length > 1]


if __name__ == '__main__':
    import sys
    from ausgabe import schreibe
    import time

    t = time.time()
    w = Wagen3()
    for k in ('seite', 'rahmen', 'dach', 'haube', 'scheiben', 'fenster', 'schuerze', 'nieren', 'scheinwerfer'):
        getattr(w, k)()
        print(k, round(time.time() - t, 1), end=' ')
    schreibe(w.T, (sys.argv + [S + '/roh.bin'])[1])
