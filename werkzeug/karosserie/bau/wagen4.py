# Heck: Stossfaenger, Klappe, Leuchten; Schweller
from wagen3 import *
from reihen import *
from wagen2 import _r
from shapely.affinity import scale as _scale


def _sk(p, a, b):
    return _scale(p, a, b, origin=(0, 0))


def hs_(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


class Wagen4(Wagen3):
    def heckform(s):
        """h der Heckflaeche ueber der Leitkurve: aussen Seitenflaeche, innen Klappe"""
        se = s.se
        zc = np.array([560, 600, 640, 700, 760, 820, 880, 930])
        hc = np.array([-88, -87, -85, -82, -80, -79, -78, -77.0])
        c = kurve(zc, hc)

        def h(u, z):
            u, z = np.broadcast_arrays(np.asarray(u, float), np.asarray(z, float))
            w = hs_((u - 5010) / 200)
            return h_voll(se, np.minimum(u, 5225), z) * (1 - w) + c(np.clip(z, 560, 930)) * w

        s.hh = h
        return h

    def heckschuerze(s):
        se = s.se
        hh = s.heckform()
        hf = s.fe.heckfuge
        us = np.array([4275, 4350, 4427, 4523, 4620, 4702, 4785, 4854, 4917, 5010, 5100, 5200, 5320, 5500, UE], float)
        k = lambda y, g=22: kurve(us, y, g)
        U = np.arange(0, UE - 4275, 9.0)
        U = np.r_[U, UE - 4275.0]
        u = UE - U
        zj = np.where(u < hf[-1, 0], np.interp(u, *hf[np.argsort(hf[:, 0])].T), 0)
        ue = hf[:, 0].max()
        ze = np.interp(ue, *hf[np.argsort(hf[:, 0])].T)
        zj = np.where(u > ue, ze + (583 - ze) * hs_((u - ue) / 300), np.interp(u, *hf[np.argsort(hf[:, 0])].T))
        s.zfuge = lambda q: np.interp(UE - np.asarray(q, float), U, zj)
        A0 = ort(u, hh(u, zj) - 1.0, zj - SP)

        def dichte(h, z, bund=1.0):
            """Reihe aus h und z; am Radlauf buendig mit der Ausstellung des Seitenteils"""
            g = bund * radlaufnah(se, se.bh, u, z(u))
            return ort(u, h(u) * (1 - g) + h_voll(se, u, z(u)) * g, z(u))

        A1 = dichte(
            k([0, 0, 0, 0, 3, 8, 16, 23, 28, 20, 12, 6, 3, 1, 0]), k([531, 527, 526, 529, 535, 541, 547, 552, 555, 553, 551, 552, 554, 556, 557])
        )
        A2 = dichte(
            k([-5, -5, -5, -5, -3, 2, 11, 20, 25, 18, 11, 5, 1, -1, -2]),
            k([503, 502, 502, 504, 508, 512, 516, 519, 521, 521, 521, 521, 522, 522, 522]),
        )
        A3 = dichte(
            k([-11, -11, -11, -11, -10, -8, -5, -2, -1, -8, -18, -24, -27, -29, -30]),
            k([350, 350, 350, 350, 352, 355, 359, 363, 365, 362, 360, 360, 360, 360, 360]),
        )
        A4 = dichte(
            k([-14, -14, -14, -15, -15, -13, -8, -5, -4, -14, -26, -32, -36, -39, -40]),
            k([320, 321, 322, 324, 326, 328, 331, 333, 334, 332, 330, 330, 330, 330, 330]),
        )
        A5 = dichte(
            k([-34, -34, -34, -34, -34, -34, -34, -35, -37, -42, -49, -52, -54, -56, -57]),
            k([192, 192, 193, 196, 201, 206, 212, 217, 221, 219, 217, 217, 218, 220, 221]),
            0.6,
        )
        A6 = dichte(
            k([-56, -56, -57, -60, -65, -70, -76, -81, -84, -86, -86, -84, -84, -85, -86]),
            k([170, 171, 173, 177, 181, 184, 186, 188, 190, 195, 201, 204, 206, 207, 207]),
            0.25,
        )
        A7 = dichte(
            k([-110, -110, -112, -116, -120, -126, -132, -138, -144, -150, -160, -170, -180, -190, -200]),
            k([178, 179, 181, 185, 189, 193, 196, 199, 202, 205, 211, 214, 216, 217, 217]),
            0,
        )
        rr = lambda a: (lambda q: np.full(np.shape(q), float(a)))
        PF = s.sh = Reihen(
            U, np.stack([A0, A1, A2, A3, A4, A5, A6, A7], 1), [0, 8, 3, 14, 9, 70, 60, 0], [0, 0.4, -1.5, 0, 1.0, 0, 0], sinn=-1, mitte=True
        )
        vr = PF.vr
        bog = np.array(
            [(-3098, 160), (-3095, 204), (-3084, 291), (-3062, 366), (-3032, 437), (-2988, 498), (-2946, 532), (-2911, 555), (-2890, 566)], float
        )
        ub = []
        for j in range(len(PF.V)):
            P = PF.P[:, j]
            x = np.interp(P[:, 2], bog[:, 1], bog[:, 0])
            e = P[:, 0] - x
            i = np.where((e[:-1] <= 0) & (e[1:] > 0))[0]
            ub.append(U[i[-1]] + (U[i[-1] + 1] - U[i[-1]]) * (-e[i[-1]]) / (e[i[-1] + 1] - e[i[-1]]) if len(i) else U[-1])
        ub = gaussian_filter1d(np.array(ub), 1.0)
        s.ub_h = ub
        geb = Polygon(np.r_[[(0, 0)], np.c_[ub, PF.V], [(0, PF.V[-1])]]).buffer(0)
        # Diffusor-Einsatz in der Mitte
        yd = np.array([(0, 322), (300, 322), (352, 318), (384, 300), (392, 270), (398, 236), (392, 222), (0, 222)], float)
        q = lambda y: np.interp(y, -PF.P[:, vr[4][1], 1], U)
        L = np.array([(q(y), PF.vz([q(y)], z, vr[3][0], vr[6][0])[0]) for y, z in dicht(yd, 25)])
        diff = Polygon(L).buffer(0)
        s.diff = diff
        blech(s.teil('lack', 'heckschuerze'), PF.f, PF.gu(), PF.V, PF.ganz(geb.difference(diff)), saum=True, r=RUND, tief=14, nf=PF.n, spieg=False)
        rippe = lambda a, v: PF.f(a, v) - PF.n(a, v) * (7 + 2.2 * np.clip(np.abs(((np.abs(a) / 14.0) % 2) - 1) * 2 - 0.5, 0, 1))[..., None]
        blech(s.teil('schwarz', 'diffusor'), rippe, np.arange(-420, 421, 3.5), PF.V, PF.ganz(diff.buffer(3)), spieg=False, um=True)
        # Nut
        G = s.teil('gummi', 'nut')
        a = np.arange(0, UE - 4300, 14.0)
        v = np.full(len(a), (vr[2][0] + vr[2][1]) / 2)
        P = PF.f(a, v)
        N = PF.n(a, v)
        V, M, F = band(P + N * 0.25, N, [(-1.5, 0), (0, 0.05), (1.5, 0)])
        G.dazu(V, M, F)
        G.dazu(*spiegel(V, M, F))
        # Endrohre links
        for y in (318, 398):
            m = np.array([-3632.0, y, 247])
            T = s.teil('chrom', 'endrohr')
            V, M, F = drehkoerper([(29, -160), (35, -150), (35, -6), (34, -1), (32.5, 0), (31, -2), (30.5, -60)], 40, (-1, 0, 0), m)
            T.dazu(V, M, F)
            K = s.teil('schwarz', 'endrohr')
            V, M, F = drehkoerper([(30.4, -8), (30.2, -90), (0.1, -92)], 32, (-1, 0, 0), m)
            M = np.where(((V - m) * M)[:, 1:].sum(1)[:, None] > 0, -M, M)
            K.dazu(V, M, F)
            K.dazu(V, M, F[:, ::-1])

    def klappe(s):
        hh = s.hh
        S_ = np.linspace(0, 1, 64)
        yt = 617 * S_
        ur = np.interp(575 * S_, [0, 575], [0, 1])
        # u der Heckflaeche zu y
        ug = np.linspace(5060, UE, 1200)
        yg = -ort(ug, hh(ug, 800.0), 800.0)[:, 1]
        yk = float(-ort(5104.0 + 2 * SP, hh(5104.0 + 2 * SP, 800.0), 800.0)[1])
        s.yk = yk
        ur = np.interp(-yk * S_, -yg, ug)
        ur = ur + (5104.0 - ur[-1] + 2 * SP) * S_**6 * 0
        s.u_klappe = float(ur[-1])
        c = kurve([-3700, -3624, -3531, -3434, -3270, -3120, -3050], [933, 944, 958, 971, 985, 1003, 1012])
        drop = lambda y: 14 * (np.abs(y) / 620) ** 2 + 26 * (np.abs(y) / 620) ** 10
        L0 = lambda x, y: c(x) - drop(y) * (1 - 0.15 * hs_((-x - 3400) / 150))
        I = s.ra.I
        i = np.argsort(I[:, 0])
        ye = lambda x: np.interp(x, I[i, 0], -I[i, 1]) - 2 * SP

        def L(x, y):
            # zum Rand hin auf die Hoehe des Seitenteils gezogen, damit das Deck buendig anschliesst
            x, y = np.broadcast_arrays(np.asarray(x, float), np.abs(np.asarray(y, float)))
            r = ye(np.maximum(x, -3553))
            return L0(x, y) + (np.interp(x, I[i, 0], I[i, 2]) + 0.22 * 2 * SP - L0(x, r)) * hs_(1 - (r - y) / 220)

        s.deckel = L
        hu = np.array([(-3135, -560), (-3180, -450), (-3225, -300), (-3255, -150), (-3265, 0)], float)
        x0 = np.interp(yt, [0, 150, 300, 450, 560, 617], [-3289, -3279, -3249, -3203, -3155, -3118])
        x0 = gaussian_filter1d(np.r_[x0[:0:-1], x0], 5, mode='nearest')[63:]
        xb = kurve([0, 300, 450, 560, 600, 617], [-3622, -3609, -3588, -3553, -3533, -3522])(yt)
        xe = kurve([0, 300, 450, 560, 600, 617], [-3672, -3655, -3632, -3594, -3570, -3553])(yt)
        zb = L(xb, yt) - np.interp(yt, [0, 300, 600], [0, 0, 0])
        ze = kurve([0, 300, 450, 560, 600, 617], [958, 948, 942, 936, 931, 925])(yt)
        z0 = L(x0, yt)
        Y = lambda x: S_ * ye(np.maximum(x, -3553))
        z0 = L(x0, Y(x0))
        P = lambda x, z: np.stack([x, -Y(x), z], 1)
        row = [P(x0, z0)]
        for f in (0.25, 0.5, 0.75):
            x = x0 + (xb - x0) * f
            row.append(P(x, L(x, Y(x))))
        row += [P(xb, zb), P(xe, ze), P(xe + 3, ze - 8)]
        H = lambda z, d=0: ort(ur, hh(ur, z) + d, np.full(64, float(z)))
        a = H(905, 1.0)
        row.append(np.c_[(xe + 3) * 0.25 + a[:, 0] * 0.75, -Y(xe) * 0.25 + a[:, 1] * 0.75, ze - 19])
        row += [H(890), H(840), H(780), H(700), H(640), ort(ur, hh(ur, 592.0), s.zfuge(ur) + 2 * SP)]
        PF = s.kl = Reihen(S_ * 617, np.stack(row, 1), [0, 60, 60, 60, 26, 3, 2.5, 9, 22, 40, 40, 40, 30, 0], sinn=-1, mitte=True)
        vr = PF.vr
        # Mulde fuer das Schild
        zy = lambda y, z: (
            float(np.interp(y, -PF.P[:, vr[9][0], 1], PF.U)),
            float(PF.vz([np.interp(y, -PF.P[:, vr[9][0], 1], PF.U)], z, vr[8][0])[0]),
        )
        mu = [(0, 812), (270, 812), (286, 806), (292, 794), (292, 684), (286, 670), (270, 664), (0, 664)]
        M = Polygon([zy(*p) for p in dicht(np.array(mu, float), 20)]).buffer(0)
        s.mulde = M
        # innere Leuchte: Oberkante auf Hoehe der aeusseren, Innenkante schraeg
        ym = s.yk - 0.2
        il = [(ym, 838), (480, 846), (400, 848), (384, 842), (378, 832), (384, 806), (404, 740), (424, 672), (432, 656), (448, 648), (ym, 645)]
        IL = Polygon([zy(y, z) for y, z in dicht(np.array(il, float), 14)] + [(640, zy(ym, 645)[1]), (640, zy(ym, 838)[1])]).buffer(0)
        s.il = IL
        rand = Polygon([(0, 0), (617, 0), (617, PF.V[-1]), (0, PF.V[-1])])
        fv = (840 - 640) / abs(float(PF.vz([300.0], 640, vr[7][1])[0] - PF.vz([300.0], 840, vr[7][1])[0]))
        s.puf = lambda p, d, k=fv: _sk(_sk(p, 1, k).buffer(d), 1, 1 / k)
        # Unter der Plakette ein Loch, damit ihr Schatten nicht ins Blech zackt
        v0 = PF.vz([0.0], 880, vr[7][1])[0]
        mm = [np.linalg.norm(np.diff(PF.f(np.array(u), np.array(v)), axis=0)) for u, v in (([-5.0, 5.0], [v0, v0]), ([0.0, 0.0], [v0 - 0.5, v0 + 0.5]))]
        w = np.linspace(0, 2 * np.pi, 73)[:-1]
        plak = Polygon(np.c_[39 * np.cos(w) / (mm[0] / 10), v0 + 39 * np.sin(w) / mm[1]])
        geb = rand.difference(M).difference(s.puf(IL, 1.6))
        blech(s.teil('lack', 'klappe'), PF.f, PF.gu(), PF.V, PF.ganz(geb).difference(plak), saum=True, r=RUND, tief=12, nf=PF.n, spieg=False)
        # Schildmulde: Seiten und Grund
        c = dichter(np.array(M.exterior.coords), PF.U, PF.V)[:-1]
        c = np.array([q for q in c if q[0] > 0.5])
        Q = PF.f(c[:, 0], c[:, 1])
        j = np.argmax(np.linalg.norm(np.diff(np.r_[Q, Q[:1]], axis=0), axis=1))
        Q = np.roll(Q, -(j + 1), 0)
        G_ = np.c_[np.full(len(Q), -3612.0), Q[:, 1] * 0.965, 738 + (Q[:, 2] - 738) * 0.93]
        T = s.teil('lack', 'mulde')
        V, N, F = loft(np.stack([Q, Q * 0.55 + G_ * 0.45, G_]))
        m = np.array([-3640, 0, 738.0])
        si = np.sign(((m - V) * N).sum())
        N = N * si
        fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
        sg = (fn * N[F].mean(1)).sum(1)
        F = np.where((sg < 0)[:, None], F[:, ::-1], F)
        T.dazu(V, N, F)
        T.dazu(*spiegel(V, N, F))
        ring = np.r_[G_, (G_ * [1, -1, 1])[::-1]]
        p = Polygon(ring[:, 1:]).buffer(0)
        blech(
            T,
            lambda y, z: np.stack([np.full(np.shape(y), -3612.0), y, z], -1),
            np.arange(-300, 301, 40.0),
            np.arange(640, 830, 30.0),
            p,
            spieg=False,
            um=True,
        )
        # leeres Schild
        W = s.teil('weiss', 'schild')
        V, N, F = quader((-3617.5, 0, 737), (5, 520, 110))
        W.dazu(V, N, F)
        K = s.teil('schwarz', 'schildrahmen')
        V, N, F = quader((-3615.5, 0, 735), (5, 528, 122))
        K.dazu(V, N, F)
        # Emblemscheibe ohne Zeichen
        a = np.array([0.0, PF.vz([0.0], 880, vr[7][1])[0]])
        P0 = PF.f(*a)
        N0 = PF.n(*a)
        marke(s, 'plakette_h', P0, N0, 41.0)

    def leuchten(s):
        """Rueckleuchten: aussen auf der Seitenflaeche, innen auf der Klappe; oben klar, unten rot"""
        hh = s.hh
        g = lambda u, z: ort(u, hh(u, z), z)
        L = np.array(s.fe.lv)
        lu = np.array(s.fe.lu)
        ob = np.array([(4871, 797), (4897, 808), (4936, 819), (4977, 827), (5039, 832), (5104, 836)], float)
        ll = np.r_[L, lu[1:]]
        ue = s.u_k
        p = (
            Polygon(np.r_[ll, [(5300, ll[-1, 1]), (5300, ll[0, 1])]])
            .buffer(0)
            .intersection(Polygon([(4700, 560), (ue, 560), (ue, 900), (4700, 900)]))
        )
        s.la = p
        U = np.arange(4740, 5140, 8.0)
        Z = np.arange(620, 860, 5.0)

        def linse(teil, poly, f, A, B, n=None, sp=True, **k):
            blech(teil, f, A, B, poly, saum=True, r=0.8, tief=9, spieg=sp, **k)

        klar = Polygon([(4600, 771), (5300, 768), (5300, 900), (4600, 900)])
        hin = p.buffer(-1.6)
        rip = lambda t, amp, off: (lambda u, z: ort(u, hh(u, z) + off + amp * np.abs(((z / t) % 2) - 1), z))
        linse(s.teil('rueckrot', 'aussen'), hin.difference(klar.buffer(0.4)), g, U, Z, um=True)
        linse(s.teil('rueckklar', 'aussen'), hin.intersection(klar.buffer(-0.4)), g, U, Z, um=True)
        K = s.teil('schwarz', 'leuchtrand')
        blech(K, lambda u, z: ort(u, hh(u, z) - 5, z), U, Z, p.buffer(3), um=True)
        # innen
        PF = s.kl
        A = np.arange(370, 621, 8.0)
        V = PF.V[PF.vr[7][0] :]
        V = np.arange(V[0], V[-1] + 0.01, 0.25)
        pi = s.il.intersection(Polygon([(0, 0), (616.5, 0), (616.5, 99), (0, 99)]))
        zt = lambda a: PF.vz(np.atleast_1d(a), 770, PF.vr[8][0])
        aa = np.linspace(360, 620, 14)
        kl = Polygon(np.r_[np.c_[aa, zt(aa)], [(620, 0), (360, 0)]])
        hin = s.puf(pi, -1.5)
        f = PF.f
        linse(s.teil('rueckrot', 'innen'), hin.difference(s.puf(kl, 0.4)), f, A, V, nf=PF.n)
        linse(s.teil('rueckklar', 'innen'), hin.intersection(s.puf(kl, -0.4)), f, A, V, nf=PF.n)
        blech(K, lambda a, v: PF.f(a, v) - PF.n(a, v) * 5, A, V, s.puf(pi, 3).intersection(Polygon([(0, 0), (617, 0), (617, 99), (0, 99)])))

    def ecke(s):
        """Heckecke des Seitenteils oben: vom Bandende ueber die Schulter bis zur Klappenfuge"""
        R = s.ra
        t0 = float(R.tt[np.argmin(np.abs(R.I[:, 0] + 3535))])
        s.t_ende = t0

    def schweller(s):
        se = s.se
        x = np.linspace(-330, -2372, 150)
        u = ux(x)
        zt = se.zu(u)
        ht = h_voll(se, u, zt + 1.0)
        ht = gaussian_filter1d(ht, 6, mode='nearest')
        f = lambda a, b, g=60: kurve(
            [330, 420, 700, 1000, 1400, 1800, 2150, 2372], np.interp([330, 420, 700, 1000, 1400, 1800, 2150, 2372], a, b), g
        )(-x)
        z1 = np.interp(-x, [412, 2310], [228, 272])
        z0 = np.interp(-x, [412, 2310], [218, 263])
        zf = np.interp(
            -x, [330, 595, 792, 985, 1182, 1374, 1566, 1762, 1958, 2150, 2372], [118, 127, 131.5, 137, 144, 150, 156, 161, 165.5, 170, 175]
        )
        zf = gaussian_filter1d(zf, 5, mode='nearest')
        e = hs_((-x - 420) / 900)
        P = lambda h, z: ort(u, h, z)
        r0 = P(ht - 13, zt + 6)
        r1 = P(ht - 14, z1 + 4)
        r2 = P(ht - 1, z1 + 0.0)
        r3 = P(ht + 0.5, z0)
        r4 = P(ht - 5 * e - 1, zf + 46 - 10 * (1 - e))
        r5 = P(ht - 1 + 13 * e, zf + 8)
        r6 = P(ht - 3 + 11 * e, zf - 8)
        r7 = P(ht - 75, zf - 12)
        A = -x
        PF = s.sw = Reihen(
            A,
            np.stack([r0, r1, r2, r3, r4, r5, r6, r7], 1),
            [0, 1.5, 3.5, 2, lambda a: 14 + 20 * (1 - hs_((a - 420) / 900)), lambda a: 5 + 14 * (1 - hs_((a - 420) / 900)), 6, 0],
            [0, 0, 0, -1.0, 0, 0, 0],
            sinn=1,
        )
        # Enden an den Radlaeufen
        C, d = ray('seite', np.array([(1071.5, 1835), (1070, 1850), (1068.5, 1865), (1066.5, 1881)], float))
        X = plane('seite', np.array([(1071.5, 1835), (1070, 1850), (1068.5, 1865), (1066.5, 1881)], float), 1, -842.0)
        v_ = np.array([-np.interp(-z, -X[:, 2], X[:, 0]) for z in PF.P[4, :, 2]])
        bh = s.fe.bh
        hx = np.array([2725 - np.cos(np.radians(a)) * 0 for a in (0,)])
        rh = se.bh.r(se.bh.a0)
        wz = PF.P[-6, :, 2]
        ah = 2725 - np.sqrt(np.maximum(rh**2 - (wz - 301) ** 2, 1))
        ah = np.maximum(ah, 2725 - rh * np.cos(np.radians(24)))
        geb = Polygon(np.r_[np.c_[v_, PF.V], np.c_[ah, PF.V][::-1]]).buffer(0)
        s.sw_ende = (v_, ah)
        blech(s.teil('lack', 'schweller'), PF.f, PF.U, PF.V, geb, saum=True, r=1.5, tief=30, nf=PF.n, um=False)
        G = s.teil('gummi', 'schwellernut')
        for zz, off in ((3, 0.3),):
            a = np.linspace(340, 2355, 90)
            v = np.full(90, (PF.vr[zz][0] + PF.vr[zz][1]) / 2)
            Q = PF.f(a, v)
            N = PF.n(a, v)
            V, M, F = band(Q + N * off, N, [(-1.6, 0), (0, 0.05), (1.6, 0)])
            G.dazu(V, M, F)
            G.dazu(*spiegel(V, M, F))


if __name__ == '__main__':
    import sys
    from ausgabe import schreibe
    import time

    t = time.time()
    w = Wagen4()
    for k in (
        'seite',
        'rahmen',
        'dach',
        'scheiben',
        'fenster',
        'haube',
        'schuerze',
        'nieren',
        'plakette',
        'scheinwerfer',
        'heckschuerze',
        'klappe',
        'leuchten',
        'schweller',
    ):
        getattr(w, k)()
        print(k, round(time.time() - t, 1), end=' ')
    schreibe(w.T, (sys.argv + [S + '/roh.bin'])[1])
