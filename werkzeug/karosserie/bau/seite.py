# Seitenflaeche: Kotfluegel, Tuer, Seitenteil als h(u,z) ueber der Leitkurve. Sicke trennt oben/unten, Radlaeufe als Ausstellung.
from daten import *
import scipy.sparse as sp
from scipy.interpolate import CubicSpline, PchipInterpolator
from scipy.ndimage import gaussian_filter1d

VL = 480.0
VU = 150.0
STUFE = 4.5  # Höhe des Absatzes unter der Sicke, in den Fotos die dunkle Linie über die ganze Seite
SIL_D = [
    (200, 1412),
    (196, 1422),
    (193.5, 1432),
    (192.5, 1440),
    (190, 1447),
    (188, 1452),
    (186, 1460),
    (183, 1470),
    (181.5, 1478),
    (180.3, 1485),
    (180, 1494),
]
SIL_S = [
    (60.5, 1565),
    (61.5, 1575),
    (62.5, 1585),
    (62.5, 1595),
    (60.5, 1605),
    (59, 1615),
    (57, 1628),
    (54.5, 1640),
    (52.5, 1650),
    (51, 1660),
    (50.3, 1670),
    (50, 1681),
]
SICKE_F = [(444.5, 1341.2), (438.7, 1352.8), (433.7, 1369.5), (429.8, 1386.2), (427, 1402.8), (426.2, 1419.5)]
SICKE_FL = [(947, 1344.5), (957.8, 1369.5), (965.8, 1394.5), (969.8, 1412.8)]


def strahl(n, p):
    C, d = ray(n, np.asarray(p, float))
    return C, d


def auf_h(n, p, hf, it=12):
    """Strahlen aus Foto n mit der Flaeche h=hf(u,z) schneiden -> Punkte"""
    C, d = ray(n, np.asarray(p, float))
    y = np.full(len(d), -845.0)
    t = (y - C[1]) / d[:, 1]
    for _ in range(it):
        X = C + t[:, None] * d
        u, h = uh(X)
        e = h - hf(u, X[:, 2])
        N = Nn(u)
        t = t - e / ((d[:, :2] * N).sum(1))
    X = C + t[:, None] * d
    return X, uh(X)[0]


class Seite:
    def __init__(s):
        s.L = Netz(
            np.r_[
                720,
                770,
                820,
                870,
                920,
                ux([400, 300, 80, -150, -400, -650, -950, -1300, -1650, -1950, -2250, -2500, -2725, -2950, -3150, -3300]),
                4830,
                4930,
                5010,
                5080,
                5150,
                5230,
            ],
            np.r_[0, 14, 30, 50, 80, 120, 170, 230, 290, 345, 400, 440, 480],
        )
        s.U = Netz(
            np.r_[
                720,
                770,
                820,
                870,
                920,
                ux([400, 300, 80, -150, -400, -650, -950, -1300, -1650, -1950, -2250, -2500, -2725, -2950, -3150, -3300]),
                4830,
                4930,
                5010,
                5080,
                5150,
                5230,
            ],
            np.r_[0, 25, 50, 80, 115, 150],
        )
        s.ecke_h = None
        s.licht = lad('seitenlicht')
        s.tief = s.licht['absatz']

    # Hoehenlinien
    def setz_linien(s, hs):
        """z der Sicke, der Tuerunterkante und der Oberkante als Funktion von u; hs = h der Sicke"""
        R2 = lad('linien2')
        R7 = lad('linien7')
        cr = np.r_[R2[('sicke1', 'seite')], R2[('sicke2', 'seite')]]
        X, u = auf_h('seite', cr, lambda u, z: hs(u))
        i = np.argsort(u)
        # Nachgezogen ist die Mitte der dunklen Linie, zs ist die Oberkante des Absatzes
        s.zs = glatt1d(u[i], X[i, 2] + STUFE / 2, 14, lam=3e4, rand=(720, 5230))
        tb = R2[('tb', 'seite')]
        X, u = auf_h('seite', tb, lambda u, z: hs(u) - 6)
        i = np.argsort(u)
        s.zu = glatt1d(u[i], X[i, 2], 3, lam=1e5, rand=(720, 5230))
        o = []
        H = lad('front3d')['haube']
        H = np.r_[[HAUBENECK], H[H[:, 0] > -560]]
        u, h = uh(H)
        o += [(a, b) for a, b in zip(u, H[:, 2])]
        g = R2[('gurt', 'seite')]
        X, u = auf_h('seite', g, lambda u, z: np.full(len(u), -88.0))
        o += [(a, b) for a, b in zip(u, X[:, 2])]
        g = R7[('schulter', 'seite')]
        X, u = auf_h('seite', g, lambda u, z: np.full(len(u), -60.0))
        o += [(a, b) for a, b in zip(u, X[:, 2])]
        o = np.array(sorted(o))
        zo = glatt1d(o[:, 0], o[:, 1], 14, lam=1e4, rand=(720, 5230))
        # Am Fuss der A-Saeule knickt die Oberkante in die Haubenfuge ab: dort genauer als die Ausgleichskurve
        u = np.where(ECKE[:, 1] < 0, uh(np.where(ECKE < 0, ECKE, -800))[0], ux(ECKE[:, 0]))
        k = np.r_[u.min() - 90, np.sort(u), u.max() + 150]
        e = np.r_[0, (ECKE[:, 2] - zo(u))[np.argsort(u)], 0]
        f = PchipInterpolator(k, e)
        s.zo = lambda u: zo(u) + np.where((u > k[0]) & (u < k[-1]), f(np.clip(u, k[0], k[-1])), 0)

    def neigung(s, u):
        """Bedingungen an die Steigung der Fläche, aus dem Helligkeitsverlauf im Lack gerechnet.
        Licht und Querschnitt sind gemeinsam an drei Fotos angepasst; an beiden Türfugen stimmt das Ergebnis mit
        der dort direkt gemessenen Tiefe auf 1 bis 3 mm überein. Zeilen: (u, v, dh/dv) für unten und oben"""
        d = s.licht
        x = O(u)[:, 0]
        k = np.array(d['x'])
        b = [s.bv, s.bh]
        unten, oben = [], []
        for v, w, aus in ((np.array(d['unten']), np.array(d['neigung_unten']), unten), (np.array(d['oben']), np.array(d['neigung_oben']), oben)):
            g = np.sort(np.r_[v, (v[1:] + v[:-1]) / 2])
            for a, xa in zip(u, x):
                n = np.interp(g, v, [np.interp(xa, k, q) for q in w])
                hoch = float(s.zs(a) - s.zu(a)) / VL if aus is unten else float(s.zo(a) - s.zs(a)) / VU
                for vi, ni in zip(g, n):
                    z = float(s.zs(a)) + (-vi * hoch if aus is unten else vi)
                    if any(np.hypot(xa - c.cx, z - c.cz) < c.r(90) + 60 for c in b) or (aus is oben and vi > VU * hoch - 6):
                        continue
                    t = np.tan(np.radians(ni)) * hoch
                    aus.append((a, vi, t, hoch) if aus is unten else (a, vi / hoch, -t, hoch))
        return np.array(unten), np.array(oben)

    def setz_ecke(s):
        """Oberkante am Fuss der A-Saeule seitlich auf die gemessenen Punkte ziehen, nach unten auslaufend"""
        m = ECKE[:, 1] < 0
        u, h = uh(ECKE[m])
        i = np.argsort(u)
        e = (h - s.basis_h(u, s.zo(u)))[i]
        q = np.linspace(u.min() - 220, u.max() + 260, 240)
        f = PchipInterpolator(np.r_[q[0], u.min() - 110, u[i], u.max() + 130, q[-1]], np.r_[0, 0, e, 0, 0])
        # rund statt geknickt, sonst zeichnen sich die Stuetzpunkte in der Spiegelung ab
        s.ecke_h = CubicSpline(q, gaussian_filter1d(f(q), 11 / (q[1] - q[0])))

    def absatz(s, u):
        """So weit springt das Blech unter der Sicke zurück; nach vorn läuft der Absatz aus"""
        a = np.clip((np.asarray(u, float) - 900) / 160, 0, 1)
        return s.tief * a * a * (3 - 2 * a)

    def vL(s, u, z):
        return (s.zs(u) - z) / (s.zs(u) - s.zu(u)) * VL

    def vU(s, u, z):
        return (z - s.zs(u)) / (s.zo(u) - s.zs(u)) * VU

    def basis_h(s, u, z):
        u, z = np.broadcast_arrays(np.asarray(u, float), np.asarray(z, float))
        a = s.vL(u, z)
        b = s.vU(u, z)
        h = np.where(z <= s.zs(u), s.L(u, np.clip(a, 0, VL)), s.U(u, np.clip(b, 0, VU)))
        if s.ecke_h is not None:
            x = s.ecke_h.x
            h = h + np.where((u > x[0]) & (u < x[-1]), s.ecke_h(np.clip(u, x[0], x[-1])), 0) * np.clip((b - 40) / 110, 0, 1) ** 2
        return h


# Oberkante der Seite am Fuss der A-Saeule: Tuer, Saeule, Haubenfuge
ECKE = np.array(
    [
        (-850, 1, 846.5),
        (-778, 1, 848),
        SAEULE_H,
        (-670, -741, 850.3),
        SAEULE_V,
        HAUBENECK,
        (-593, -733, 846),
        (-574, -737.5, 840.5),
        (-547, -741.8, 834),
        (-509, -745.6, 826.3),
        (-471, -748, 820.2),
    ],
    float,
)


def glatt1d(x, y, k, lam=1e4, rand=None, w=None):
    a, b = rand or (x.min(), x.max())
    kn = np.r_[[a] * 3, np.linspace(a, b, k + 1), [b] * 3]
    B = BSpline.design_matrix(np.clip(x, a, b - 1e-9 * (b - a)), kn, 3).toarray()
    n = B.shape[1]
    g = np.array([kn[i + 1 : i + 4].mean() for i in range(n)])
    D = np.zeros((n - 2, n))
    for i in range(n - 2):
        p = g[i + 1] - g[i]
        q = g[i + 2] - g[i + 1]
        D[i, i] = 2 / (p * (p + q))
        D[i, i + 1] = -2 / (p * q)
        D[i, i + 2] = 2 / (q * (p + q))
    w = np.ones(len(x)) if w is None else w
    W = w / np.sqrt(len(x) / 20)
    c = np.linalg.lstsq(np.r_[B * W[:, None], D * lam], np.r_[y * W, np.zeros(n - 2)], rcond=None)[0]
    f = BSpline(kn, c, 3)
    return lambda t: f(np.clip(t, a, b))


LIPPE = 17.0  # senkrechter Streifen ueber der Radlaufkante, in den Fotos als schmales graues Band zu sehen
WULST = 112.0  # Breite der Ausstellung ab der Kante, im Seitenfoto am Glanz abzulesen


def wulst(q):
    """Verlauf der Ausstellung ab dem flachen Ring (q = 0) bis zum Auslauf (q = 1): aussen am steilsten.
    Unter null geht es gerade weiter, damit Differenzen am Ring einseitig stimmen"""
    p = np.clip(q, 0, 1)
    return np.where(q < 0, 1 - 0.25 * q, (1 - 0.25 * p) * (1 - p * p) ** 1.7)


def weichmin(a, b, k):
    return -k * np.logaddexp(-a / k, -b / k)


def flanke_s(rho, w):
    """Weicher Uebergang fuer Anbauteile: 1 an der Kante, 0 im Abstand w"""
    q = np.clip((rho - LIPPE) / (w - LIPPE), 0, 1)
    return (1 - q) ** 2 * (1 + 2 * q)


class Bogen:
    def __init__(s, name, cx, cz):
        P = lad('bogen3d')[name]
        s.cx, s.cz = cx, cz
        a = np.degrees(np.arctan2(P[:, 2] - cz, P[:, 0] - cx))
        a = np.where(a < -90, a + 360, a)
        r = np.hypot(P[:, 2] - cz, P[:, 0] - cx)
        i = np.argsort(a)
        s.a0, s.a1 = a.min(), a.max()
        s.r = glatt1d(a[i], r[i], 12, lam=10, rand=(s.a0, s.a1))
        u, h = uh(P)
        s.h = glatt1d(a[i], h[i], 10, lam=30, rand=(s.a0, s.a1))

    def pol(s, x, z):
        a = np.degrees(np.arctan2(z - s.cz, x - s.cx))
        a = np.where(a < -90, a + 360, a)
        return a, np.hypot(x - s.cx, z - s.cz)


def baue(verb=True, runden=5):
    S_ = Seite()
    hs = lambda u: np.full(np.shape(u), -20.0)
    T3 = lad('tuer3d')
    F = lad('front3d')
    bv = Bogen('bogen_v', 0, 304)
    bh = Bogen('bogen_h', -2725, 301)
    S_.bv, S_.bh = bv, bh
    for rd in range(runden):
        S_.setz_linien(hs)
        pts = []  # (u,z,h,w,teil)

        def add(X, sig, mind=None):
            X = np.atleast_2d(X)
            u, h = uh(X)
            for a, z, b in zip(u, X[:, 2], h):
                pts.append((a, z, b, 1 / sig))

        n = lambda X, m: X[np.linspace(0, len(X) - 1, m).round().astype(int)]
        for k, sg in (('tuer_v1', 3.0), ('tuer_v2', 3.0)):
            for j, L in enumerate(T3[k]):
                add(n(L[2:-2], 16), sg * (1.3 if j else 1.0))
        for k, sg in (('tuer_h1', 4.0), ('tuer_h1b', 3.5), ('tuer_h2', 3.0)):
            add(n(T3[k][0][1:-1], 12), sg)
        H = F['haube']
        H = np.r_[[HAUBENECK], H[H[:, 0] > -560]]
        add(n(H, 24), 2.0)
        # Ausschnitt des Scheinwerfers: das Blech steht 2 mm vor der Mitte der Dichtung
        LR = lad('lampe3d')
        X = LR['rand'][LR['haube'] : LR['unten'] + 1].copy()
        X[:, :2] += 2 * Nn(uh(X)[0])
        add(n(X, 22), 1.5)
        fg = F['fuge']
        m = (fg[:, 0] < 425) & (fg[:, 0] > 345)
        add(n(fg[m], 7), 2.0)
        add(np.array([(330, -828, 476), (302, -842, 470)], float), 5.0)
        for k in ('blink_lo', 'blink_lu', 'blink_ro', 'blink_ru', 'tuerv_leiste', 'tuerv_leiste2', 'tuerh_leiste', 'tuerh_leiste2'):
            add(P3[k] + np.array([0, 4.0 if 'leiste' in k else 0, 0]), 4.0)
        add(P3['tuerv_oben'], 5.0)
        add(P3['tuerh_oben'], 6.0)
        # Oberkante der Tuer: zwischen den gemessenen Ecken vorn und hinten stetig
        add(np.array([(-820, -758, 847), (-900, -763, 847), (-1050, -770, 850.7), (-1200, -776, 855.5)], float), 3.0)
        R7 = lad('linien7')
        X = tri_kurve(R7[('tank_r', 'seite')], R7[('tank_r', 'dreiviertel')], 'seite', 'dreiviertel')
        X = X[~np.isnan(X[:, 0])][:, :3]
        add(n(X, 6), 4.0)
        X = tri_kurve(R7[('tank_u', 'seite')], R7[('tank_u', 'dreiviertel')], 'seite', 'dreiviertel')[:, :3]
        add(X[1:4], 6.0)
        # Sicke im Frontfoto: Strahl trifft die bekannte Hoehenlinie
        for L_, sp_ in ((SICKE_F, 1), (SICKE_FL, -1)):
            C, d = ray('front', np.array(L_, float))
            for q in d:
                t = np.linspace(4000, 6500, 2500)
                X = C + t[:, None] * q
                X = X * [1, sp_, 1]
                u, h = uh(X)
                e = X[:, 2] - S_.zs(u)
                i = np.where(e[:-1] * e[1:] <= 0)[0]
                if len(i):
                    pts.append((u[i[0]], X[i[0], 2], h[i[0]], 1 / 6.0))
        # Silhouetten am Heck: Stuetzlinie
        if rd:
            for nm, L_ in (('dreiviertel', SIL_D), ('seite', SIL_S)):
                C, d = ray(nm, np.array(L_, float))
                for q in d:
                    nn = np.array([q[1], -q[0]])
                    nn /= np.linalg.norm(nn)
                    nn = nn if nn[0] < 0 else -nn
                    ug = np.linspace(4300, 5225, 400)
                    z = 750.0
                    for _ in range(4):
                        hh = S_.basis_h(ug, np.full(400, z))
                        Pq = O(ug) + Nn(ug) * hh[:, None]
                        j = int((Pq @ nn).argmax())
                        t = ((Pq[j] - C[:2]) @ q[:2]) / (q[:2] @ q[:2])
                        z = C[2] + t * q[2]
                    us = ug[j]
                    b = (C[:2] @ nn - O(us) @ nn) / (Nn(us) @ nn)
                    pts.append((us, z, float(b), 1 / 3.0))
        Q = np.array(pts)
        ob = Q[:, 1] > S_.zs(Q[:, 0])
        nl = S_.L.nu * S_.L.nv
        no = S_.U.nu * S_.U.nv
        QL = Q[~ob]
        QU = Q[ob]
        AL = S_.L.zeilen(QL[:, 0], np.clip(S_.vL(QL[:, 0], QL[:, 1]), 0, VL))
        AU = S_.U.zeilen(QU[:, 0], np.clip(S_.vU(QU[:, 0], QU[:, 1]), 0, VU))
        ug = np.linspace(S_.L.ku[0], S_.L.ku[-1], 60)
        K0 = sp.hstack([S_.L.zeilen(ug, 0 * ug), -S_.U.zeilen(ug, 0 * ug)]) * 3
        # Hinter dem vorderen Radlauf geben die Neigungen die Form vor, davor muss die Flaeche von selbst glatt sein
        steif = lambda a, b: lambda u: np.interp(u, [ux(150), ux(-450)], [a, b])
        GL = S_.L.glatt(500, steif(26, 6), 60)
        GU = S_.U.glatt(500, steif(60, 8), 40)
        nu, no_ = S_.neigung(ux(np.arange(-3300, -290, 75.0)))
        sg = 0.02  # Unsicherheit der Neigung, rund 1 Grad
        NL = sp.diags(1 / (sg * nu[:, 3])) @ S_.L.zeilen(nu[:, 0], nu[:, 1], 0, 1)
        NU = sp.diags(1 / (sg * no_[:, 3])) @ S_.U.zeilen(no_[:, 0], no_[:, 1], 0, 1)
        A = sp.vstack(
            [
                sp.hstack([sp.diags(QL[:, 3]) @ AL, sp.csr_matrix((len(QL), no))]),
                sp.hstack([sp.csr_matrix((len(QU), nl)), sp.diags(QU[:, 3]) @ AU]),
                K0,
                sp.hstack([NL, sp.csr_matrix((NL.shape[0], no))]),
                sp.hstack([sp.csr_matrix((NU.shape[0], nl)), NU]),
                sp.hstack([GL, sp.csr_matrix((GL.shape[0], no))]),
                sp.hstack([sp.csr_matrix((GU.shape[0], nl)), GU]),
            ]
        ).tocsr()
        b = np.r_[
            QL[:, 2] * QL[:, 3],
            QU[:, 2] * QU[:, 3],
            -3 * S_.absatz(ug),
            nu[:, 2] / (sg * nu[:, 3]),
            no_[:, 2] / (sg * no_[:, 3]),
            np.zeros(GL.shape[0] + GU.shape[0]),
        ]
        from scipy.sparse.linalg import spsolve

        c = spsolve((A.T @ A + sp.eye(A.shape[1]) * 1e-9).tocsc(), A.T @ b)
        S_.L.c = c[:nl].reshape(S_.L.nu, S_.L.nv)
        S_.U.c = c[nl:].reshape(S_.U.nu, S_.U.nv)
        hc = S_.L
        hs = lambda u, f=S_.L: f(u, 0 * np.asarray(u, float))
        r = np.r_[AL @ S_.L.c.ravel() - QL[:, 2], AU @ S_.U.c.ravel() - QU[:, 2]]
        if verb:
            print('Runde', rd, 'Punkte', len(Q), 'rms', np.sqrt((r**2).mean()).round(2), 'max', np.abs(r).max().round(1))
    S_.setz_ecke()
    S_.Q = np.c_[np.r_[QL, QU], r]
    return S_


def h_voll(S_, u, z, w=WULST, ring=True):
    """Flaeche mit Radlaufausstellung. ring=False: ohne den flachen Streifen an der Kante (fuer Normalen daneben)"""
    u, z = np.broadcast_arrays(np.asarray(u, float), np.asarray(z, float))
    h = S_.basis_h(u, z)
    x = O(u)[..., 0] + Nn(u)[..., 0] * h
    for b in (S_.bv, S_.bh):
        a, r = b.pol(x, z)
        aa = np.clip(a, b.a0, b.a1)
        re = b.r(aa)
        rho = r - re
        c, si = np.cos(np.radians(aa)), np.sin(np.radians(aa))
        # Ueberstand am aeusseren Rand des Streifens, damit beide Flaechen dort aufeinandertreffen
        rl = re + LIPPE
        A = b.h(aa) - S_.basis_h(u_zu(S_, b.cx + rl * c, b.cz + rl * si), b.cz + rl * si)
        frei = (S_.zs(ux(b.cx + re * c)) - 6 - (b.cz + re * si)) / np.maximum(si, 0.05)
        wa = np.maximum(weichmin(frei, w, 16.0), LIPPE + 24)
        q = (rho - LIPPE) / (wa - LIPPE)
        h = np.where(q < 1, h + A * wulst(q), h)
        if ring:
            h = np.where(rho < LIPPE, b.h(aa), h)
    return h


def u_zu(S_, x, z):
    """Laufmass u der Flaechenpunkte mit gegebenem x und z"""
    u = ux(x)
    for _ in range(4):
        u = ux(x - Nn(u)[..., 0] * S_.basis_h(u, z))
    return u


def radlaufnah(S_, b, u, z, w=95.0):
    """1 an der Radlaufkante, weich auf 0 im Abstand w; damit laufen Anbauteile buendig in die Ausstellung"""
    x = O(u)[..., 0] + Nn(u)[..., 0] * S_.basis_h(u, z)
    a, r = b.pol(x, z)
    return flanke_s(np.maximum(r - b.r(np.clip(a, b.a0, b.a1)), 0), w)


if __name__ == '__main__':
    s = baue()
    q = s.Q[np.argsort(-np.abs(s.Q[:, 4]))][:14]
    print('groesste Abweichungen u z h w r')
    print(q.round(1))
    for x in (300, 0, -300, -650, -1300, -1940, -2450, -2725, -3000, -3300, -3450):
        u = ux(x)
        z = np.array([300, 350, 400, 450, 500, 550, 600, 650, 700, float(s.zs(u)), 800, 840, 870, float(s.zo(u))])
        P = ort(np.full(len(z), u), h_voll(s, np.full(len(z), u), z), z)
        print(x, 'zs', round(float(s.zs(u))), 'zo', round(float(s.zo(u))), 'zu', round(float(s.zu(u))), 'y', P[:, 1].round(0).astype(int).tolist())
    pass
