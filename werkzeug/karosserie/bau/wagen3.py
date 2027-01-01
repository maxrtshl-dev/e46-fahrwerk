# Front: Schuerze, Scheinwerfer, Nieren, Nebellampen, Gitter
from lampen import *
from nieren import Nieren, marke
from lampen import _r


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


class Wagen3(Lampen, Nieren):
    def schuerze(s):
        se = s.se
        us = np.array([0, 100, 200, 300, 400, 500, 600, 700, 800, 880, 940, 1000, 1050, 1075], float)
        z = lambda v: kurve(us, v, 25)
        # Oberkante und Schelf: am Radlauf laufen beide spitz zusammen und buendig in den Kotfluegel (Seite, nah, Dreiviertel)
        uo = np.r_[us[:11], 964, 982, 1000, 1018, 1036, 1050, 1064, 1080]
        zo = np.array([471.3, 472.3, 469.3, 474.3, 476.5, 478.8, 479.3, 479.3, 479.8, 480.4, 480.6, 480.4, 479.8, 478.5, 477, 475.7, 474.7, 474, 473.6])
        o = lambda v, g=9: kurve(uo, v, g)
        # Hinterkante: 1,6 mm unter der gemessenen Fuge zur Haube und zur Scheinwerferblende, aussen am Kotfluegel
        hf = lad('haubenfuge')
        F_ = np.r_[hf['fuge'][::-1], hf['blende'][3:]]
        fu, fh = uh(F_)
        m = uo >= 880
        ku = np.r_[-fu[10:0:-1], 0, fu[fu > 4], 800, uo[m]]
        kh = np.r_[fh[10:0:-1], fh[0], fh[fu > 4], -67.5, h_voll(se, uo[m], zo[m] + 5) - 2.0] + 1.5
        kz = np.r_[F_[10:0:-1, 2], F_[0, 2], F_[fu > 4, 2], 481.4, zo[m] + 1.6] - 1.6
        A0 = (kurve(ku, kh, 5), kurve(ku, kz, 5))
        A1 = (
            o([-4, -4, -4, -4, -4, -4, -4, -4, -4, -4.5, -6.4, -6.2, -5.2, -3.6, -1.6, 0.6, 3.4, 8.2, 9.4]),
            o([449, 449, 448, 447, 446, 447, 450, 452, 451, 449.5, 448.5, 448.5, 449.1, 451, 455.4, 463, 469.5, 471, 471]),
        )
        A2 = (z([0, 0, 0, 0, 0, 0, 0, 0, 0, -0.5, -2, -0.5, 5.5, 7.5]), z([420, 420, 420, 420, 419, 420, 421, 423, 424, 423, 423, 425, 428, 430]))
        A3 = (
            z([-9, -9, -9, -9, -10, -11, -11, -10, -9, -8, -7.5, -10, -12, -12]),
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


if __name__ == '__main__':
    import sys
    from ausgabe import schreibe
    import time

    t = time.time()
    w = Wagen3()
    for k in ('seite', 'rahmen', 'dach', 'haube', 'scheiben', 'fenster', 'schuerze', 'nieren', 'plakette', 'scheinwerfer'):
        getattr(w, k)()
        print(k, round(time.time() - t, 1), end=' ')
    schreibe(w.T, (sys.argv + [S + '/roh.bin'])[1])
