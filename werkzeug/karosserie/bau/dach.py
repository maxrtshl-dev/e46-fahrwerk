# Dach + Scheiben als z=T(x,y) (gerade in y) und Fensterseite y=-G(x,z); gemeinsam an die Linien der Fotos angepasst.

from k3 import *
from scipy.interpolate import BSpline
from scipy.optimize import least_squares


def kn(a):
    return np.r_[[a[0]] * 3, a, [a[-1]] * 3].astype(float)


KX = kn([-3250, -3050, -2850, -2680, -2560, -2460, -2340, -2200, -2000, -1750, -1500, -1340, -1240, -1160, -1080, -960, -800, -640, -480])
KY = kn([-3250, -2700, -2250, -1700, -1250, -1100, -800, -480])
KGX = kn([-3150, -2950, -2750, -2550, -2300, -1900, -1400, -1000, -750, -560])
KGZ = kn([800, 880, 940, 1020, 1120, 1220, 1330])
nZ, nK = len(KX) - 4, len(KY) - 4
nGx, nGz = len(KGX) - 4, len(KGZ) - 4


def bs(k, c, x, nu=0):
    return BSpline(k, c, 3)(np.clip(x, k[0], k[-1]), nu=nu) if nu == 0 else BSpline(k, c, 3).derivative(nu)(np.clip(x, k[0], k[-1]))


def basisM(x, k):
    x = np.clip(np.asarray(x, float).ravel(), k[0], k[-1] - 1e-9)
    return BSpline.design_matrix(x, k, 3).toarray()


class Dach:
    def __init__(s, v):
        s.setz(v)

    def setz(s, v):
        s.v = v
        i = 0
        s.c0 = v[i : i + nZ]
        i += nZ
        s.k2 = v[i : i + nK]
        i += nK
        s.k4 = v[i : i + nK]
        i += nK
        s.bv, s.bh = v[i : i + 2]
        i += 2
        s.g = v[i : i + nGx * nGz].reshape(nGx, nGz)

    def xi(s, x, y):
        q = (y / 500) ** 2
        w = 1 / (1 + np.exp(-(x + 1750) / 160))
        return x + q * (s.bv * w - s.bh * (1 - w))

    def T(s, x, y):
        x, y = np.broadcast_arrays(np.asarray(x, float), np.asarray(y, float))
        q = (y / 500) ** 2
        e = s.xi(x, y)
        return bs(KX, s.c0, e) - bs(KY, s.k2, e) * q - bs(KY, s.k4, e) * q * q

    def G(s, x, z):
        x, z = np.broadcast_arrays(np.asarray(x, float), np.asarray(z, float))
        A = basisM(x, KGX)
        B = basisM(z, KGZ)
        return np.einsum('ni,ij,nj->n', A, s.g, B).reshape(x.shape)

    def auf_T(s, n, p, sp=1, x0=None, it=3, k=110):
        """erster Schnitt des Strahls mit T von aussen; Strahl nach x (front) bzw. y (sonst) abgetastet"""
        C, d = ray(n, np.asarray(p, float))
        C = C * [1, sp, 1]
        d = d * [1, sp, 1]
        if n == 'front':
            g = np.linspace(-500, -2000, k)[None]
            t = (g - C[0]) / d[:, 0:1]
        else:
            g = np.linspace(-760, 560, k)[None]
            t = (g - C[1]) / d[:, 1:2]
        f = lambda t: (C[2] + t * d[:, 2:3]) - s.T(C[0] + t * d[:, 0:1], C[1] + t * d[:, 1:2])
        e = f(t)
        neg = (e[:, 1:] <= 0) & (e[:, :-1] > 0)
        hat = neg.any(1)
        i = np.where(hat, neg.argmax(1), e.argmin(1).clip(1, k - 2) - 1)
        j = np.arange(len(d))
        t0, t1 = t[j, i], t[j, i + 1]
        e0, e1 = e[j, i], e[j, i + 1]
        tt = np.where(hat, t0 + (t1 - t0) * e0 / np.where(hat, e0 - e1, 1), t[j, i + 1])
        for _ in range(it):
            h = 3.0
            ea = f(tt[:, None])[:, 0]
            eb = f(tt[:, None] + h)[:, 0]
            de = (eb - ea) / h
            tt = np.where(hat, tt - np.clip(ea / np.where(abs(de) < 1e-3, -1e-3, de), -40, 40), tt)
        s.fehlt = np.where(hat, 0, f(tt[:, None])[:, 0])
        return C + tt[:, None] * d

    def auf_G(s, n, p, it=7):
        C, d = ray(n, np.asarray(p, float))
        t = (-620 - C[1]) / d[:, 1]
        for _ in range(it):
            X = C + t[:, None] * d
            e = X[:, 1] + s.G(X[:, 0], X[:, 2])
            h = 4.0
            X2 = C + (t + h)[:, None] * d
            e2 = X2[:, 1] + s.G(X2[:, 0], X2[:, 2])
            t = t - np.clip(e * h / (e2 - e + 1e-9), -300, 300)
        return C + t[:, None] * d


def linien_lade():
    R = lade('linien8')
    n = lambda L, m, a=0, b=1: L[np.linspace(a * (len(L) - 1), b * (len(L) - 1), m).round().astype(int)]
    return R, n


def abst(P, L):
    # vorzeichenbehafteter Abstand projizierter Punkte zum Linienzug
    a = L[:-1]
    d = np.diff(L, axis=0)
    l = (d**2).sum(1) + 1e-12
    t = np.clip(((P[:, None] - a[None]) * d[None]).sum(-1) / l, 0, 1)
    f = a[None] + t[..., None] * d[None]
    e = P[:, None] - f
    D = (e**2).sum(-1)
    i = D.argmin(1)
    j = np.arange(len(P))
    nn = np.stack([-d[i, 1], d[i, 0]], 1) / np.sqrt(l[i])[:, None]
    return (e[j, i] * nn).sum(1)


def start():
    prof = np.array(
        [
            (-3250, 985),
            (-3104, 1055),
            (-3020, 1095),
            (-2933, 1132),
            (-2843, 1168),
            (-2758, 1202),
            (-2667, 1235),
            (-2560, 1270),
            (-2450, 1297),
            (-2300, 1318),
            (-2140, 1330),
            (-1750, 1338),
            (-1500, 1325),
            (-1340, 1303),
            (-1240, 1275),
            (-1160, 1240),
            (-1080, 1190),
            (-960, 1115),
            (-800, 1015),
            (-640, 915),
            (-480, 815),
        ],
        float,
    )
    x = np.linspace(-3250, -480, 300)
    c0 = np.linalg.lstsq(basisM(x, KX), np.interp(x, prof[:, 0], prof[:, 1]), rcond=None)[0]
    k2 = np.interp(np.array([KY[i + 1 : i + 4].mean() for i in range(nK)]), [-3000, -2400], [62, 28])
    k4 = np.full(nK, 2.0)
    X, Z = np.meshgrid(np.linspace(-3150, -560, 60), np.linspace(800, 1330, 30), indexing='ij')
    y = 770 - (Z - 880) * 0.46 - np.maximum(0, -X - 2400) * 0.03
    A = np.einsum('ni,nj->nij', basisM(X, KGX), basisM(Z, KGZ)).reshape(X.size, -1)
    g = np.linalg.lstsq(np.r_[A, np.eye(A.shape[1]) * 1e-3], np.r_[y.ravel(), np.zeros(A.shape[1])], rcond=None)[0]
    return np.r_[c0, k2, k4, 60.0, 60.0, g]


def res(v, R, n, teile=False):
    s = Dach(v)
    r = {}
    # Fensterrahmen: Seite -> Dreiviertel und Front
    D = R[('dlo', 'seite')]
    X = s.auf_G('seite', n(D, 46, 0.02, 0.985))
    q = proj('dreiviertel', X)
    r['dlo_d'] = abst(q, R[('dlo', 'dreiviertel')])
    m = X[:, 0] > -1230
    r['dlo_f'] = abst(proj('front', X[m]), R[('dlo', 'front')]) * 0.7
    # Scheibenrand vorn, Front rechts/links gespiegelt -> Dreiviertel
    w = n(R[('ws_r', 'front')], 12, 0.03, 0.97)
    X = s.auf_T('front', w)
    r['ws_d'] = abst(proj('dreiviertel', X), R[('ws_r', 'dreiviertel')])
    wl = n(R[('ws_l', 'front')], 12, 0.05, 0.95)
    Xl = s.auf_T('front', wl, -1)
    r['ws_sym'] = abst(proj('front', Xl), R[('ws_r', 'front')]) * 0.5
    o = n(R[('ws_o', 'front')], 26, 0.0, 1)
    X = s.auf_T('front', o)
    m = X[:, 1] < 330
    r['ws_o'] = abst(proj('dreiviertel', X), R[('ws_o', 'dreiviertel')]) * np.where(m, 1, 0) + s.fehlt / 3
    # Dachzierleisten: rechts/links gleich, und Dreiviertel
    a = n(R[('leiste_ra', 'front')], 7, 0.0, 0.95)
    X = s.auf_T('front', a)
    fe = s.fehlt.copy()
    L3 = s.auf_T('front', n(R[('leiste_la', 'front')], 20), -1)
    L3 = L3[np.argsort(L3[:, 0])]
    r['lst_sym'] = (X[:, 1] - np.interp(X[:, 0], L3[:, 0], L3[:, 1])) / 8 + fe / 3
    r['lst_d'] = abst(proj('dreiviertel', X[:4]), R[('leiste_d', 'dreiviertel')]) * 0.7

    # Silhouetten: Strahl beruehrt die Flaeche
    def sil(nm, P, ya, yb, k=70, x_=None):
        C, d = ray(nm, P)
        ys = np.linspace(ya, yb, k)
        t = (ys[None] - C[1]) / d[:, 1:2]
        X = C[0] + t * d[:, 0:1]
        Z = C[2] + t * d[:, 2:3]
        e = Z - s.T(X, ys[None])
        e = np.where((X > -3200) & (X < -500), e, 1e3)
        i = e.argmin(1)
        i = np.clip(i, 1, k - 2)
        j = np.arange(len(P))
        a, b, c = e[j, i - 1], e[j, i], e[j, i + 1]
        w = (a - c) / (2 * (a - 2 * b + c) + 1e-9)
        mm = b - 0.25 * (a - c) * np.clip(w, -1, 1)
        return mm / np.linalg.norm(C - np.array([-1500, 0, 1300])) * 1770

    r['sil_s'] = np.r_[
        sil('seite', n(R[('dach_s', 'seite')], 18), -450, 450),
        sil('seite', n(R[('ws_s', 'seite')], 9), -620, 620),
        sil('seite', n(R[('hs_s', 'seite')], 10), -600, 600),
    ]
    dd = R[('dach_d', 'dreiviertel')]
    dd = dd[(dd[:, 0] < 770) & (dd[:, 0] > 440)]
    r['sil_d'] = sil('dreiviertel', n(dd, 16), -560, 560, 90)
    # Heckscheibe: Seitenkante aus dem Seitenfoto, Breite aus der Fortsetzung der Dachleisten (Annahme 515 oben, 590 unten)
    hu = n(R[('hs_u', 'seite')], 10, 0.03, 1)
    yy = np.full(10, -550.0)
    for _ in range(3):
        X = np.stack([plane('seite', hu[i : i + 1], 1, yy[i])[0] for i in range(10)])
        yy = -(515 + (1243 - X[:, 2]) * 75 / 268)
    r['hs'] = (s.T(X[:, 0], X[:, 1]) - X[:, 2]) / 3
    hm = n(R[('hs_h', 'seite')], 5, 0.75, 1.0)
    X = plane('seite', hm[1:2], 1, -330.0)
    r['hsm'] = (s.T(X[:, 0], X[:, 1]) - X[:, 2]) / 10
    # Glaette
    x = np.linspace(-3250, -480, 160)
    w = np.ones(160)
    w[(x > -1330) & (x < -1080)] = 0.45
    w[(x < -2300) & (x > -2640)] = 0.5
    r['g0'] = bs(KX, s.c0, x, 3) * w * 2.2e5 * np.sqrt(1 / 160) * 8 / 8
    x = np.linspace(-3250, -480, 60)
    r['g2'] = bs(KY, s.k2, x, 2) * 0.3e4 / np.sqrt(60) * 3
    r['g4'] = bs(KY, s.k4, x, 2) * 1.5e4 / np.sqrt(60) * 3
    r['k4'] = (s.k4 - 3) / 6
    # Seitenscheibe glatt
    g = s.g
    r['gx'] = (np.diff(g, 2, axis=0) * 0.035).ravel()
    r['gz'] = (np.diff(g, 2, axis=1) * 0.045).ravel()
    r['b'] = np.array([(s.bv - 70) / 40, (s.bh - 60) / 40])
    # Tuerkanten oben (Punkte aus zwei Fotos)
    for (x, y, z), sg in (((-781, -771, 841), 5.0), ((-2673, -757, 898), 4.0), ((-1700, -768, 868), 8.0)):
        r[f'gurt{x}'] = np.array([(s.G(np.array([x]), np.array([z]))[0] + y) / sg])
    if teile:
        return r
    return np.concatenate([np.nan_to_num(q, nan=20.0, posinf=20, neginf=-20) for q in r.values()])


_W = {}


def _sp(a):
    v, i, h = a
    w = v.copy()
    w[i] += h
    return res(w, _W['R'], _W['n'])


def rechne(v=None, nf=45):
    R, n = linien_lade()
    v = start() if v is None else v
    _W.update(R=R, n=n)
    from concurrent.futures import ProcessPoolExecutor
    import multiprocessing as mp

    ex = ProcessPoolExecutor(4, mp_context=mp.get_context('fork'))

    def jac(v, *a):
        f0 = res(v, R, n)
        h = np.r_[np.full(nZ, 0.5), np.full(2 * nK, 0.5), 1.0, 1.0, np.full(nGx * nGz, 0.5)]
        return np.stack([(q - f0) / h[i] for i, q in enumerate(ex.map(_sp, [(v, i, h[i]) for i in range(len(v))], chunksize=8))], 1)

    s = least_squares(lambda v: res(v, R, n), v, jac=jac, loss='soft_l1', f_scale=1.5, max_nfev=nf, x_scale=1.0, ftol=1e-5)
    r = res(s.x, R, n, True)
    print('Kosten', round(s.cost, 2), 'Schritte', s.nfev, {k: round(float(np.sqrt((q**2).mean())), 2) for k, q in r.items()})
    return Dach(s.x)


if __name__ == '__main__':
    import time

    t = time.time()
    D = rechne()
    print('s', round(time.time() - t))
    sichere('dach', D.v)
    R, n = linien_lade()
    print('Mitte', [(x, round(float(D.T(x, 0)))) for x in range(-3200, -450, 200)])
    print('y500', [(x, round(float(D.T(x, 500)))) for x in range(-3200, -450, 200)])
    print('bv bh', D.bv, D.bh)
    X = D.auf_G('seite', n(R[('dlo', 'seite')], 20))
    print('Rahmen', X.round(0).astype(int).tolist())
    print('Header', D.auf_T('front', n(R[('ws_o', 'front')], 9)).round(0).astype(int).tolist())
    print('ws_r', D.auf_T('front', n(R[('ws_r', 'front')], 6)).round(0).astype(int).tolist())
    print(
        'Leiste',
        D.auf_T('front', n(R[('leiste_ra', 'front')], 5)).round(0).astype(int).tolist(),
        D.auf_T('front', n(R[('leiste_la', 'front')], 5), -1).round(0).astype(int).tolist(),
    )
    print('G z=900..1280', [[round(float(D.G(x, z))) for z in (850, 900, 1000, 1100, 1200, 1280)] for x in (-700, -1000, -1500, -2000, -2500, -2900)])
