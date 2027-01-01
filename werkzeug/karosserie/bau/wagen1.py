# Blechteile der Seite, Rahmen, Dach, Haube, Scheiben
from felder import *
import nase as NM

SP = 2.7  # halbe Fugenbreite einschl. Rundung
RUND = 1.0  # Kantenrundung an den Fugen: offen bleiben 2 * (SP - RUND)
FLANSCH = 12.0  # Tiefe der umgelegten Kante, am Radlauf die Boerdelkante (Annahme)


def schritte(a, b, h, fein=()):
    """Gitterlinien mit feineren Stellen: fein = [(mitte, breite, schritt)]"""
    x = [a]
    while x[-1] < b - 1e-6:
        st = h
        for m, w, s in fein:
            d = abs(x[-1] - m) / w
            st = min(st, s + (h - s) * min(1, max(0, d - 1))) if d < 2 else st
        x.append(x[-1] + st)
    x[-1] = b
    return np.array(x)


def naht(P, breite=2 * SP):
    return lin(P).buffer(breite / 2, cap_style=2, join_style=1)


class Wagen:
    def __init__(s):
        s.se = baue(False)
        s.fe = Felder(s.se)
        s.ra = Rahmen(s.se)
        s.N = NM.Nase(lade('nase'))
        s.T = {}
        s.kurven = {}

    def teil(s, stoff, name):
        k = (stoff, name)
        s.T.setdefault(k, Teil(stoff, name))
        return s.T[k]

    def hf(s, u, z, ring=True):
        """Seitenflaeche mit Schattenkante unter der Sicke"""
        u, z = np.broadcast_arrays(np.asarray(u, float), np.asarray(z, float))
        e = s.se.zs(u) - z
        k = np.where(e <= 0, 0, np.where(e < 4.5, e / 4.5, np.clip(1 - (e - 4.5) / 24, 0, 1) ** 2))
        a = np.clip((u - 900) / 160, 0, 1)
        d = 4.2 * k * a * a * (3 - 2 * a)
        return h_voll(s.se, u, z, ring=ring) - d

    def leiste_zm(s, x):
        """Mitte der Stossleiste"""
        return np.interp(-np.asarray(x, float), [364, 2440], [498, 557]) - 14

    def leiste_x(s, n=0):
        """Anfang und Ende der Stossleiste; mit n die Stuetzstellen dazwischen, an den runden Enden dichter"""
        b = s.se.bh
        a = np.linspace(20, 75, 400)
        r = b.r(a) + LIPPE + 4
        x, z = b.cx + r * np.cos(np.radians(a)), b.cz + r * np.sin(np.radians(a))
        e = float(x[np.argmin(np.abs(z - s.leiste_zm(x)))])
        if not n:
            return -318.0, e
        k = 20 * (1 - np.cos(np.linspace(0, np.pi / 2, 12)))
        return np.r_[-318 - k, np.linspace(-338, e + 20, n)[1:-1], (e + k)[::-1]]

    def leiste_h(s, x):
        """halbe Hoehe der Stossleiste; beide Enden sind rund"""
        a, e = s.leiste_x()
        q = np.clip(np.minimum(a - np.asarray(x, float), np.asarray(x, float) - e) / 20, 0, 1)
        return 15.5 * np.sqrt(1 - (1 - q) ** 2)

    def blinkerform(s):
        """Umriss der Seitenblinkleuchte in (u, z)"""
        X = plane('seite', np.array([(1032, 1731), (1062.5, 1732.5), (1063, 1737), (1059.5, 1740.5), (1034, 1739), (1031.5, 1737)], float), 1, -842.0)
        return Polygon(np.c_[ux(X[:, 0]), X[:, 2]]).buffer(-3).buffer(5)

    def griffloch(s, G=None):
        a = np.linspace(0, 2 * np.pi, 49)
        L = np.c_[ux(-1803.0) + 62 * np.cos(a), 784.5 + 42.5 * np.sin(a)]
        return Polygon(G(L)) if G else L

    def fseite(s, u, z):
        return ort(u, s.hf(u, z), z)

    def seite(s):
        fe = s.fe
        zo = s.se.zo
        zu = s.se.zu
        zs = s.se.zs
        f = s.fseite
        ug = float(ux(-1804.0))
        s.u_k = 5104.0
        U = schritte(740, 5226, 22.0, [(float(ux(20)), 420, 10.0), (float(ux(-2725)), 420, 10.0)])
        o = np.c_[U, zo(U) - 0.3]

        # Gitter in (u, v): v = z normiert auf Sicke, damit eine Gitterlinie auf der Sicke liegt
        def z_(u, v):
            return np.where(v <= 0, zs(u) + v * (zs(u) - zu(u) + 30) / 560.0, zs(u) + v * (zo(u) - zs(u)) / 100.0)

        def v_(u, z):
            e = z - zs(u)
            return np.where(e <= 0, e * 560.0 / (zs(u) - zu(u) + 30), e * 100.0 / (zo(u) - zs(u)))

        s.z_, s.v_ = z_, v_
        g = lambda u, v: f(u, z_(u, v))

        def G(L):
            L = np.asarray(L, float)
            return np.c_[L[:, 0], v_(L[:, 0], L[:, 1])]

        s.G = G
        s.gs = g
        V = np.unique(
            np.r_[
                np.arange(-560, -420, 19.0),
                np.arange(-420, -60, 11.0),
                -60,
                -52,
                -44,
                -37,
                -30,
                -24,
                -18,
                -13,
                -9.5,
                -7,
                -5,
                -3.5,
                -1.8,
                0,
                1.5,
                4,
                8,
                13,
                19,
                26,
                33,
                41,
                50,
                60,
                70,
                80,
                90,
                96,
                100,
            ]
        )
        fug = lambda L, b=2 * SP: naht(G(dichter(np.asarray(L, float), U, V)), b)
        bv = G(fe.bv)
        bh = G(fe.bh)
        ub = 1740
        # Radlauf vorn unten hinten
        au = Polygon([(740, -560), (5226, -560), (5226, 100), (740, 100)])

        # Ausschnitte
        def kreis(b, a0, a1, z0):
            L = np.asarray(b)
            return Polygon(np.r_[L, [(L[-1, 0], -700), (L[0, 0], -700)]]).buffer(0)

        rad = unary_union([kreis(bv, 0, 0, 0), kreis(bh, 0, 0, 0)])
        # vorn: Haube, Scheinwerfer, Stossfaenger
        H = G(fe.haube)
        LI = G(fe.licht)
        FU = G(fe.fug)
        kopf = Polygon(
            np.r_[
                [(700, 140), (700, -600)],
                [(1095, -600), (1095, FU[-1, 1])],
                FU[::-1],
                [(FU[0, 0] - 1, FU[0, 1])],
                LI[::-1][:-1],
                H[::-1],
                [(1973, 140)],
            ]
        ).buffer(0)
        # Heck: Stossfaenger und Leuchte
        hf = G(fe.heckfuge)
        lv = G(fe.lv)
        lu = G(fe.lu)
        heck = Polygon(np.r_[[(4280, -700), (4280, hf[-1, 1])], hf[::-1], [(5300, hf[0, 1]), (5300, -700)]]).buffer(0)
        ll = np.r_[lv, lu[1:]]
        leuchte = Polygon(np.r_[ll, [(5300, ll[-1, 1]), (5300, ll[0, 1])]]).buffer(0)
        s.leuchte = ll
        tv = naht(G(verl(fe.tv, 60, 60)))
        th = naht(G(verl(fe.th, 60, 60)))
        unten = Polygon(np.c_[np.r_[700, 5300, 5300, 700], [-700, -700, -540, -540]])
        zub = lambda u: v_(u, zu(u))
        K = np.arange(1500, 4000, 40.0)
        tb = naht(np.c_[K, zub(K)], 2 * SP)
        tank = Polygon(G(fe.tank))
        tr_ = tank.buffer(SP).difference(tank.buffer(-SP))
        sch = Polygon(np.r_[np.c_[K, zub(K)], [(4000, -700), (1500, -700)]])
        geb = au.difference(
            unary_union(
                [
                    rad,
                    kopf.buffer(SP - 0.6),
                    heck.buffer(SP * 0.9),
                    leuchte.buffer(SP),
                    tv,
                    th,
                    tb,
                    tr_,
                    unten,
                    sch,
                    s.griffloch(G),
                    Polygon([(s.u_k + SP, -800), (5400, -800), (5400, 300), (s.u_k + SP, 300)]),
                ]
            )
        )
        s.blech = geb
        T = s.teil('lack', 'seite')

        def flansch(p):
            # Boerdelkante der Radlaeufe: waagerecht zur Wagenmitte
            w = np.zeros(len(p), bool)
            for b in (s.se.bv, s.se.bh):
                a, r = b.pol(p[:, 0], p[:, 2])
                w |= (a > b.a0 + 1) & (a < b.a1 - 1) & (abs(r - b.r(np.clip(a, b.a0, b.a1))) < 3)
            return w, np.tile([0.0, 1.0, 0.0], (len(p), 1))

        # Anbauteile decken das Blech zu. Dicht um sie herum liegt ein schmaler Ring im Netz,
        # sonst zieht sich die Dunkelheit darunter als Keil ins sichtbare Blech
        uz = lambda p: G(np.c_[ux(p[:, 0]), p[:, 1]])
        x = s.leiste_x(200)
        lp = Polygon(np.r_[np.c_[x, s.leiste_zm(x) + s.leiste_h(x)], np.c_[x, s.leiste_zm(x) - s.leiste_h(x)][::-1]]).buffer(0)
        leiste = lambda d: lp.buffer(d, join_style=2)
        bl = s.blinkerform()
        blink = lambda d: Polygon(G(np.array(bl.buffer(d).exterior.coords)))
        aussen = unary_union([Polygon(uz(np.array(leiste(2.5).exterior.coords))), blink(4.5)])
        innen = unary_union([Polygon(uz(np.array(leiste(-3).exterior.coords))), blink(0.5)])
        xb = lambda c: np.c_[ort(c[:, 0], s.hf(c[:, 0], c[:, 1]), c[:, 1])[:, 0], c[:, 1]]
        ring = [LineString(leiste(d).exterior.coords) for d in (2.5, -3)]
        ring += [LineString(xb(np.array(bl.buffer(d).exterior.coords))) for d in (4.5, 0.5)]

        # Flacher Streifen an den Radlaufkanten als eigenes Feld: die Kante zur Woelbung bleibt scharf
        lippe = []
        for b, a0, a1 in ((s.se.bv, 18, 190), (s.se.bh, -22, 188)):
            a = np.radians(np.linspace(a0, a1, 260))
            r = b.r(np.clip(np.degrees(a), b.a0, b.a1))
            K = [np.c_[b.cx + (r + d) * np.cos(a), b.cz + (r + d) * np.sin(a)] for d in (-8, LIPPE)]
            lippe.append(Polygon(G(np.r_[np.c_[u_zu(s.se, *K[0].T), K[0][:, 1]], np.c_[u_zu(s.se, *K[1].T), K[1][:, 1]][::-1]])).buffer(0))
            ring.append(LineString(K[1]))
        lippe = unary_union(lippe)
        ring = unary_union(ring)
        ga = lambda u, v: ort(u, s.hf(u, z_(u, v), False), z_(u, v))
        nw = lambda u, v: normale(ga, u, v, 1.0, 1.0, (U[0], U[-1]), (V[0], V[-1]))
        nl = lambda u, v: -np.concatenate([np.broadcast_to(Nn(u), (*np.shape(u), 2)), np.zeros((*np.shape(u), 1))], -1)

        def ohne(p):
            # Hinter dem Seitenfenster geht die C-Saeule ohne Fuge in die Seitenwand ueber
            c = (p[:, 0] < -2712) & (np.abs(p[:, 2] - zo(ux(p[:, 0]))) < 1.5)
            return c | (distance(ring, shp_points(p[:, [0, 2]])) < 1.2)

        k = dict(saum=True, r=lambda p: np.where(flansch(p)[0], 1.7, RUND), tief=FLANSCH, um=True, flansch=flansch, ohne=ohne)
        blechfeld = geb.difference(lippe)
        for q, nf in ((blechfeld.difference(aussen), nw), (blechfeld.intersection(aussen).difference(innen), nw), (geb.intersection(lippe), nl)):
            # Tankklappe nur rechts
            blech(T, g, U, V, q, spieg=False, nf=nf, **k)
            blech(T, g, U, V, q.union(tank.buffer(SP * 1.2)).buffer(0) if q.intersects(tank) else q, rechts=False, nf=nf, **k)
        s.U, s.V = U, V
        return geb

    def dlo(s):
        """Fensterausschnitt in (t,w) des Rahmens und als Raumkurve"""
        R = lad('linien8')
        d = lad('dach3d')['dlo2']
        # Die Fotokante zittert: glaetten, an der engen hinteren Ecke vorsichtiger als am langen Bogen
        L = n_(R[('dlo', 'seite')], 400)
        b = np.r_[0, np.cumsum(np.linalg.norm(np.diff(L, axis=0), axis=1))]
        w = np.clip((b / b[-1] - 0.1) / 0.08, 0, 1)[:, None]
        L = glattlinie(L, 400, 5) * (1 - w) + glattlinie(L, 400, 17) * w
        X = s.ra
        # Seitenfoto: Strahl mit dem Band schneiden
        C, q = ray('seite', L)
        t = (-650 - C[1]) / q[:, 1]
        for _ in range(9):
            P = C + t[:, None] * q
            tw = X.tw(P[:, [0, 2]])
            m = ~np.isnan(tw[:, 0])
            Y = np.where(m, 0, 0.0) - 650
            Q = X.P(np.nan_to_num(tw[:, 0]), np.nan_to_num(tw[:, 1]))
            y = np.where(m, Q[:, 1], -D.G(P[:, 0], P[:, 2]))
            t = (y - C[1]) / q[:, 1]
        P = C + t[:, None] * q
        return P, X.tw(P[:, [0, 2]])


if __name__ == '__main__':
    import time

    t = time.time()
    w = Wagen()
    print('Flaechen', round(time.time() - t, 1))
    g = w.seite()
    (
        print('Felder', [(round(p.area), p.is_valid) for p in _ringe(g)])
        if False
        else print('Felder', [(type(g).__name__, len(getattr(g, 'geoms', [g])))], round(time.time() - t, 1))
    )
    P, N, F, _ = w.T[('lack', 'seite')].fertig()
    print(P.shape, F.shape)
    Q, tw = w.dlo()
    print(np.c_[Q, tw][::12].round(2))
