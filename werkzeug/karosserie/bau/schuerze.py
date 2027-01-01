# Frontschuerze: Flaeche aus Querschnittsreihen, Oeffnungen mit lackiertem Einzug, Lippe, Gitter, Nebelleuchten
from profil import *


class Schuerze(Wagen2):
    def schuerze(s):
        se = s.se
        L14 = lad('linien14')
        us = np.array([0, 100, 200, 300, 400, 500, 600, 700, 800, 880, 940, 1000, 1050, 1075], float)
        z = lambda v: kurve(us, v, 25)
        # Oberkante und Schelf: am Radlauf laufen beide spitz zusammen und buendig in den Kotfluegel (Seite, nah, Dreiviertel)
        uo = np.r_[us[:11], 964, 982, 1000, 1018, 1036, 1050, 1064, 1080]
        zo = np.array(
            [471.3, 472.3, 469.3, 474.3, 476.5, 478.8, 479.3, 479.3, 479.8, 480.4, 480.6, 480.4, 479.8, 478.5, 477, 475.7, 474.7, 474, 473.6]
        )
        o = lambda v, g=9: kurve(uo, v, g)
        # Hinterkante: 1,6 mm unter der gemessenen Fuge zur Haube und zur Scheinwerferblende, aussen am Kotfluegel
        hf = lad('haubenfuge')
        F_ = np.r_[hf['fuge'][::-1], hf['blende'][3:]]
        fu, fh = uh(F_)
        m = uo >= 880
        ku = np.r_[-fu[10:0:-1], 0, fu[fu > 4], 800, uo[m]]
        kh = np.r_[fh[10:0:-1], fh[0], fh[fu > 4], -67.5, h_voll(se, uo[m], zo[m] + 5) - 2.0] + 1.5
        kz = np.r_[F_[10:0:-1, 2], F_[0, 2], F_[fu > 4, 2], 481.4, zo[m] + 1.6] - 1.6
        # Am Radlauf taucht das Schelf unter die Kante des Kotfluegels, sonst stuende es dort senkrecht
        ein = np.interp(ku, [940, 964, 982, 1000, 1018, 1036, 1050, 1064, 1080], [0, 6, 10, 14, 14, 13, 10, 5, 2])
        A0 = (kurve(ku, kh - ein, 5), kurve(ku, kz - 0.17 * ein, 5))
        A1 = (
            o([-4, -4, -4, -4, -4, -4, -4, -4, -4, -4.5, -6.4, -6.2, -5.2, -3.6, -1.6, 0.6, 3.4, 8.2, 9.4]),
            o([449, 449, 448, 447, 446, 447, 450, 452, 451, 449.5, 448.5, 448.5, 449.1, 451, 455.4, 463, 469.5, 471, 471]),
        )
        A2 = (z([0, 0, 0, 0, 0, 0, 0, 0, 0, -0.5, -2, -0.5, 5.5, 7.5]), z([420, 420, 420, 420, 419, 420, 421, 423, 424, 423, 423, 425, 428, 430]))
        # Flaeche zwischen den Oeffnungen nach deren Kanten (Front, nah, Dreiviertel): bis 300 mm senkrecht, darunter 17 Grad zurueck
        A3 = (
            z([-3, -3, -3, -3, -3, -4, -9, -16, -14, -9, -7.5, -10, -12, -12]),
            z([308, 308, 308, 308, 308, 308, 315, 325, 328, 328, 328, 330, 332, 334]),
        )
        # Vorderkante der Lippe, aussen die Sicke zum Radlauf: symmetrische Raumkurve an drei Fotos (0,8 Bildpunkte)
        uk = np.array([0, 90, 180, 270, 360, 440, 520, 600, 680, 760, 840, 920, 1000, 1080], float)
        hk = np.array([-30, -27, -28, -23, -16, -12.8, -14, -20, -27.5, -30, -22.5, -12.8, -2.5, -1.5])
        zk = np.array([165, 167.5, 167.5, 170.5, 175, 180, 186, 193.8, 206.7, 231.5, 239.5, 242.3, 243.6, 244])
        K5 = (kurve(uk, hk, 14), kurve(uk, zk, 14))
        # Oberseite der Lippe steigt nach hinten zu den Oeffnungen, neben der Nebelleuchte wird daraus die Kehle ueber der Sicke
        dh = np.array([-16.5, -16.5, -16.5, -16.5, -17, -18, -15.5, -12.5, -8, -3, -2, -5, -10.5, -10.5])
        dz = np.array([25.5, 25.5, 25.5, 25.5, 27, 30, 26, 20.5, 14.5, 18, 29, 32, 30, 30])
        A4 = (kurve(uk, hk + dh, 14), kurve(uk, zk + dz, 14))
        # Kehle unter der Kante; am Ende des Flaps gemessen (464, -32.9, 150.9)
        u6 = np.array([0, 300, 380, 430, 464, 489, 540, 600, 660, 720, 780, 840, 900, 960, 1080], float)
        A6 = (
            kurve(u6, [-39, -31, -28.5, -30, -32.9, -33.5, -34.5, -37, -40, -40, -34, -23, -15, -12, -11], 10),
            kurve(u6, [152, 158, 158, 154, 150.9, 151, 154, 160, 168, 178, 186, 191, 195, 197, 198], 10),
        )
        U = np.arange(0, 1081, 9.0)
        r4 = kurve([0, 470, 680, 800, 1080], [14, 14, 9, 16, 24])
        r5 = kurve([0, 690, 740, 780, 850, 900, 960, 1080], [3.5, 3.5, 12, 24, 20, 8, 2, 2])
        fest = lambda a, b: (lambda q: np.full(np.shape(q), float(a)), lambda q: np.full(np.shape(q), float(b)))
        oben = [A0, A1, A2, A3, A4, K5, A6]
        r1 = kurve([0, 900, 985, 1080], [9, 9, 3, 2])
        r6 = kurve([0, 440, 500, 1080], [3, 3, 24, 24])
        r = [0, r1, 3, 60, r4, r5, r6]
        bauch = [0, 0.6, -2.0, 0, 0, 0]
        # Flap in der Ecke: schwingt nach vorn unten aus und endet mit schraegem Schnitt (488, -14.5, 123.6)
        u7 = np.array([400, 489, 540, 600, 660, 720, 780, 840, 900, 960, 1080], float)
        h7 = np.array([-13, -14, -17.5, -18, -17.3, -15.5, -17.5, -19, -18, -17, -16])
        z7 = np.array([119, 118, 115.5, 119, 125.5, 131, 133.5, 134, 134.5, 135, 135])
        B7 = (kurve(u7, h7, 10), kurve(u7, z7, 10))
        B8 = (kurve(u7, h7 - 26, 10), kurve(u7, z7 - 5, 10))
        # Unter der Kehle folgt die Schuerze in der Mitte dem Boden, seitlich dem Flap: beide Bleche haben dort dieselbe Rundung
        m7 = np.clip((U - 450) / 14, 0, 1)
        reihe = lambda a, b: (kurve(U, a * (1 - m7) + B7[0](U) * m7, 1), kurve(U, b * (1 - m7) + B7[1](U) * m7, 1))
        PF = s.sf = Profilflaeche(U, oben + [reihe(-92, 150), fest(-150, 150), fest(-230, 156)], r + [8, 8, 0], bauch + [0, 0, 0], zwischen=[9])
        PL = s.lippe = Profilflaeche(
            U[U >= 396], oben + [B7, B8, fest(-150, 133)], r + [6, 7, 0], bauch + [0, 0, 0], spiegelmitte=False, zwischen=PF.zwischen[:6]
        )
        vr = PF.vr
        v6 = vr[6][0]
        assert PL.vr[6][0] == v6
        # Radlaufkante als (u, v)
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

        def rand(G):
            zz = G.C[np.argmin(np.abs(G.U - 990)), :, 1]
            f = kurve(bog[:, 1], bog[:, 0], 8)
            ub = f(zz)
            for _ in range(3):
                zz = np.array([np.interp(ub[k], G.U, G.C[:, k, 1]) for k in range(len(ub))])
                ub = f(zz)
            return np.c_[ub, G.V]

        # Oeffnungen: sichtbare Innenkante im Foto; das Blech endet um die Rundung davor
        def auf(name, u0, u1, px):
            p = Polygon(ringlinie(L14[(name, 'front')], 240, 0.03)).buffer(px)
            q = PF.uv('front', dichter_(np.array(p.exterior.coords), 1.5)[:-1], u0, u1, vr[2][1], v6)
            return Polygon(q[~np.isnan(q[:, 0])]).buffer(0)

        s.o_nebel = auf('nebel_auf', 400, 860, 1.5)
        g = np.array(L14[('gitter_auf', 'front')], float)
        sp = g[::-1] * [-1, 1] + [2 * 703.7, 0]
        s.o_gitter = tiefer(PF, _gitter(PF, ringlinie(np.r_[g, sp[1:-1]], 480, 0.03), vr[2][1], v6))
        R = rand(PF)
        geb = Polygon(np.r_[[(0, 0)], R[: v6 + 1], [(0, v6)]]).buffer(0)
        T = s.teil('lack', 'frontschuerze')
        s.haut(T, PF, geb.difference(unary_union([s.o_nebel, s.o_gitter])), unten=v6)
        # Unterseite in der Mitte, hinter dem Flap durchgezogen
        s.haut(T, PF, Polygon([(0, v6), (450, v6), (450, PF.V[-1]), (0, PF.V[-1])]), frei=True)
        # Flap
        R = rand(PL)
        v7 = (PL.vr[7][0] + PL.vr[7][1]) / 2
        v6m = (PL.vr[6][0] + PL.vr[6][1]) / 2
        # etwas Ueberlappung mit der Haut darueber: dieselbe Flaeche, aber keine Ritze zwischen den Netzen
        R[v6, 1] -= 0.6
        L = np.r_[[(464.4, v6 - 0.6), (464.4, v6m), (488.5, v7), (492, PL.V[-1])], R[: v6 - 1 : -1]]
        s.haut(T, PL, Polygon(L).buffer(0), oben=v6)
        s.nut(PF, vr)
        s.abdeckung(PF)
        s.gitter_netz()
        s.nebellampe()

    def haut(s, T, G, geb, unten=None, oben=None, frei=False):
        """Flaeche mit Kanten: an den Oeffnungen tiefer lackierter Einzug, sonst schmaler Flansch, an Anschluessen nichts"""
        for P, N, F, ri, q in netz(G.f, G.U, G.V, geb, nf=G.n, ringe=(2.5, 8.0)):
            T.dazu(P, N, F)
            T.dazu(*spiegel(P, N, F))
            if frei:
                continue
            for ring in ri:
                a = q[ring]
                weg = a[:, 0] < 0.5
                if unten is not None:
                    weg |= a[:, 1] > unten - 0.01
                if oben is not None:
                    weg |= a[:, 1] < oben + 0.01
                loch = np.zeros(len(a), int)
                for k, o in enumerate((s.o_nebel, s.o_gitter), 1):
                    if unten is not None:
                        loch[distance(o.exterior, shp_points(a)) < 0.02] = k
                weg &= ~((loch > 0) & (a[:, 0] >= 0.5))
                p = P[ring]
                zt = np.zeros(len(a))
                for k in (1, 2):
                    if (loch == k).any():
                        h = p[loch == k, 2]
                        zt[loch == k] = 1 - (h - h.min()) / np.ptp(h)
                # nach hinten, unten steigt der Einzug leicht an und weicht an der Nebelleuchte nach aussen aus
                e = np.c_[-np.ones(len(a)), -0.19 * (loch == 1) * zt, 0.18 * np.clip(2 * zt - 1, 0, 1)]
                e /= np.linalg.norm(e, axis=1, keepdims=True)
                # Gitter unten in der Mitte: kein Knick, die Lippe laeuft weich in den Einzug
                r = np.where(loch > 0, 3.6, RUND) + 10.4 * (loch == 2) * weich(a[:, 0]) * (zt > 0.6)
                t = np.select([loch == 1, loch == 2], [31.0, 42.0], 14.0)
                V, M, K = bordel(
                    P,
                    N,
                    ring,
                    lambda _: r,
                    lambda _: t,
                    stufen=5,
                    flip=ringrichtung(P, N, F, ring),
                    flansch=lambda _: (loch > 0, e),
                    ohne=lambda _: weg,
                    reihen=(0.45, 0.8, 0.93, 1.0) if loch.any() else (1.0,),
                    glatt=3 if loch.any() else 0,
                )
                if not len(K):
                    continue
                T.dazu(V, M, K)
                T.dazu(*spiegel(V, M, K))
                ende = V[-len(ring) :]
                if (loch == 1).any():
                    s.nebel_ende = ende[loch == 1]
                if (loch == 2).any():
                    i = np.where((loch == 2) & (a[:, 0] >= 0.5))[0]
                    k = np.where(np.diff(i) > 1)[0]
                    i = np.r_[i[k[0] + 1 :], i[: k[0] + 1]] if len(k) else i
                    s.gitter_ende = ende[i]

    def nut(s, PF, vr):
        """Fuge unter der Kante: oben ein dunkler Strich, darunter faengt die lackierte Flanke den Himmel"""
        u = np.r_[np.arange(0, 940, 12.0), 946]
        v = np.full(len(u), (vr[2][0] + vr[2][1]) / 2)
        P = PF.f(u, v)
        N = PF.n(u, v)
        P = P + N * 0.3
        b = np.clip((950 - u) / 40, 0.15, 1)
        for stoff, pr, pn in (
            ('gummi', [(-2.2, -0.25), (-1.5, 0.02), (-0.3, 0.02)], [(-0.3, 1), (0, 1), (0, 1)]),
            ('lack', [(-0.3, 0.02), (1.2, 0.05), (2.8, 0.02), (3.6, -0.25)], [(-0.95, 0.75), (-0.85, 0.85), (-0.35, 1), (0, 1)]),
        ):
            pn = np.array(pn, float)
            pn /= np.linalg.norm(pn, axis=1, keepdims=True)
            V, M, F = band(P, N, pr, pn=pn)
            k = len(pr)
            V = np.repeat(P, k, 0) + (V - np.repeat(P, k, 0)) * np.repeat(b, k)[:, None]
            s.rund(stoff, 'nut', V, M, F)

    def abdeckung(s, PF):
        """Deckel der Abschleppoese, nur rechts"""
        c = np.array([(706.3, -396.5, 407), (717.5, -347, 407), (717.5, -347, 369), (706.3, -396.5, 369.5)])
        u, h = uh(c)
        r = 5.0
        g = np.array(Polygon(np.c_[u, c[:, 2]]).buffer(-r).buffer(r, quad_segs=5).exterior.coords)[:-1]
        g = dichter_(np.r_[g, g[:1]], 8)[:-1]
        iz = lambda q: np.array([np.interp(-b, -np.array([np.interp(a, PF.U, PF.C[:, k, 1]) for k in PF.V]), PF.V) for a, b in q])
        v = iz(g)
        P = PF.f(g[:, 0], v)
        N = PF.n(g[:, 0], v)
        pn = np.array([(0, 1), (0.75, 0.66), (0.75, 0.66), (-0.75, 0.66), (-0.75, 0.66), (0, 1)], float)
        V, M, F = band(P + N * 0.3, N, [(-1.9, -0.25), (-1.3, 0), (-0.1, 0), (0.1, 0), (1.3, 0), (1.9, -0.25)], zu=True, pn=pn)
        fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
        F = np.where(((fn * M[F].mean(1)).sum(1) < 0)[:, None], F[:, ::-1], F)
        s.teil('lack', 'oesendeckel').dazu(V, M, F)

    def gitter_netz(s):
        """Rautengitter am hinteren Ende des Einzugs, Teilung 22 mm unter 45 Grad"""
        E = s.gitter_ende
        E = E if E[0, 1] > E[-1, 1] else E[::-1]
        R = np.r_[E, (E * [1, -1, 1])[::-1]]
        po = Polygon(R[:, 1:]).buffer(0).buffer(1.5)
        tiefe = LinearNDInterpolator(R[:, 1:], R[:, 0])
        nah = cKDTree(R[:, 1:])

        def xs(q):
            t = tiefe(q)
            i = np.isnan(t)
            if i.any():
                t[i] = R[nah.query(q[i])[1], 0]
            return t

        T = s.teil('gitter', 'front')
        z0 = R[:, 2].min() - 5
        H = np.ptp(R[:, 2]) + 12
        for sg in (1, -1):
            for c in np.arange(-44, 44) * 22.0:
                q = po.intersection(LineString([(c, z0), (c + sg * H, z0 + H)]))
                for l in getattr(q, 'geoms', None) or [q]:
                    if l.is_empty or l.length < 4:
                        continue
                    m = max(2, int(l.length // 40) + 1)
                    k = np.array([l.interpolate(t, normalized=True).coords[0] for t in np.linspace(0, 1, m)])
                    X = np.c_[xs(k) + 2.0 + 0.5 * sg, k]
                    T.dazu(*band(X, np.tile([1.0, 0, 0], (m, 1)), [(-1.9, -3.2), (-1.5, -0.8), (-0.6, 0), (0.6, 0), (1.5, -0.8), (1.9, -3.2)]))
        # dunkle Rueckwand
        K = s.teil('schwarz', 'rueckwand')
        m = R.mean(0)
        X = np.stack([R + [1, 0, 0], R + [-26, 0, 0], (R - m) * [1, 0.97, 0.03] + m + [-26, 0, 0]])
        V, M, F = loft(X, zu=True)
        K.dazu(V, M, F)
        K.dazu(V, -M, F[:, ::-1])

    def nebellampe(s):
        """Ovales, schraeg geschnittenes Glas 95 x 72 mm; Lage und Achsen aus Front-, Nah- und Dreiviertelfoto (0,3 bis 0,6 Bildpunkte)"""
        m = np.array([582.2, -634.5, 270.4])
        A = np.array([14.9, 44.7, -6.8])
        B = np.array([9.1, 3.7, 34.4])
        a, b = np.linalg.norm(A), np.linalg.norm(B)
        nach = np.cross(A, B)
        nach *= np.sign(nach[0]) / np.linalg.norm(nach)
        hinten = np.array([-1.0, 0, 0])
        w = np.linspace(0, 2 * np.pi, 56, endpoint=False)[:, None]

        def oval(weite, vor, tief=0.0):
            """Ring um das Glas: Aufmass in der Glasebene, Hoehe darueber, Versatz nach hinten"""
            return m + A / a * (a + weite) * np.cos(w) + B / b * (b + weite) * np.sin(w) + nach * vor + hinten * tief

        def teil(stoff, name, R, beide=False, innen=False):
            V, M, F = loft(np.stack([oval(*r) for r in R]), zu=True)
            # Kragen und Glas zeigen nach vorn, der Trichter zur Achse
            M = M if (((m - V) * M).sum() if innen else (M @ nach).sum()) > 0 else -M
            s.rund(stoff, name, V, M, F)
            if beide:
                s.rund(stoff, name, V, -M, F)

        # Kragen: helle Glaskante, Rille, zweiter Ring, aussen die Huelse
        teil('gehaeuse', 'nebelring', [(-0.1, -6), (0.1, -0.6), (0.9, 0.5), (2.2, 0.5), (3.0, -0.8), (3.5, -3.4), (5.0, -3.8)])
        teil('gehaeuse', 'nebelring', [(5.0, -3.8), (5.6, -2.3), (6.9, -2.3), (7.5, -4.2), (9.0, -4.8)])
        teil('gehaeuse', 'nebelring', [(9.0, -4.8), (9.6, -3.5), (10.8, -3.7), (11.4, -5.6), (11.8, -12), (11.8, -12, 60)])
        k = np.linspace(1, 0.001, 9)
        teil('klar', 'nebel', [((q - 1) * b, -2 + 7 * (1 - q * q)) for q in k])
        # Trichter in schwarz, der Spiegel sitzt 36 mm dahinter, davor die Blendkappe der Lampe
        teil('gehaeuse', 'nebel', [(-0.3, -5), (-2.5, -6, 8), (-6.5, -6, 24), (-8.0, -6, 36)], innen=True)
        teil('nebelspiegel', 'nebel', [(-8.0 - (b - 8.0) * (1 - q), -6, 36 + 24 * (1 - q * q)) for q in k])
        V, M, F = drehkoerper([(0.01, 0), (6, -0.6), (8, -3), (8.4, -7), (8.4, -26)], 18, nach * 0 - hinten, m + hinten * 34)
        s.rund('chrom', 'nebelbirne', V, M, F)
        # Schacht hinter dem Einzug
        E = s.nebel_ende
        c = E.mean(0)
        X = np.stack([E, c + (E - c) * 0.97 + [-22, 0, 0], c + (E - c) * 0.9 + [-62, 0, 0], c + (E - c) * 0.02 + [-62, 0, 0]])
        V, M, F = loft(X, zu=True)
        for v in (1, -1):
            s.rund('schwarz', 'tunnel', V, v * M, F)


def weich(u):
    """1 in der Mitte des Gitters, 0 neben seiner unteren Ecke"""
    t = np.clip((345 - u) / 75, 0, 1)
    return t * t * (3 - 2 * t)


def hoehe_zu(PF, u):
    """Hoehe z der Flaeche laengs v an der Stelle u"""
    return np.array([np.interp(u, PF.U, PF.C[:, k, 1]) for k in PF.V])


def tiefer(PF, o, d=16.0):
    """Unterkante in der Mitte um die grosse Rundung absenken"""
    q = np.array(o.exterior.coords)[:-1]
    m = (q[:, 1].min() + q[:, 1].max()) / 2
    for i in np.where((q[:, 1] > m) & (weich(q[:, 0]) > 0))[0]:
        z = hoehe_zu(PF, q[i, 0])
        q[i, 1] = np.interp(-(np.interp(q[i, 1], PF.V, z) - d * weich(q[i, 0])), -z, PF.V)
    return Polygon(q).buffer(0)


def dichter_(L, h):
    """Linienzug mit Schritten bis h"""
    o = [L[:1]]
    for a, b in zip(L[:-1], L[1:]):
        n = max(1, int(np.ceil(np.linalg.norm(b - a) / h)))
        o.append(a + (b - a) * (np.arange(1, n + 1) / n)[:, None])
    return np.concatenate(o)


def _gitter(PF, px, v0, v1):
    """Mittlere Oeffnung: Umriss im Foto (beide Haelften), um die Kantenrundung geweitet, auf die rechte Haelfte gelegt"""
    p = Polygon(px).buffer(1.5)
    c = dichter_(np.array(p.exterior.coords), 2.0)[:-1]
    c = c[c[:, 0] < 703.0]
    q = PF.uv('front', c, 0, 480, v0, v1)
    q = q[~np.isnan(q[:, 0])]
    # Anfang und Ende an der Mitte
    i = np.argmin(q[:, 0] + 1e3 * (q[:, 1] > np.median(q[:, 1])))
    q = np.roll(q, -i, 0)
    if q[1, 0] < q[0, 0] or np.abs(q[1, 1] - q[0, 1]) > 3:
        q = np.r_[q[:1], q[:0:-1]]
    return Polygon(np.r_[[(0, q[0, 1])], q, [(0, q[-1, 1])]]).buffer(0)
