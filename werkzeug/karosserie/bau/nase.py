# Haube, Nieren, Scheinwerferzone: R(phi,y) um die Achse x=-200,z=0; gerade in y
from dach import *

XA = -200.0
KP = kn([22, 30, 34, 38, 42, 46, 50, 55, 62, 72, 85, 100, 113, 124])
KY2 = kn([-800, -755, -705, -640, -560, -450, -320, -160, 0, 160, 320, 450, 560, 640, 705, 755, 800])
nP, nY = len(KP) - 4, len(KY2) - 4
nYs = (nY + 1) // 2


def stufe(t):
    t = np.clip(t, 0, 1)
    return t * t * t * (10 + t * (-15 + 6 * t))


class Nase:
    def __init__(s, v):
        s.v = v
        c = v[: nP * nYs].reshape(nP, nYs)
        s.c = np.concatenate([c, c[:, : nY - nYs][:, ::-1]], 1)

    def R(s, ph, y, falte=True):
        ph, y = np.broadcast_arrays(np.asarray(ph, float), np.asarray(y, float))
        A = basisM(ph, KP)
        B = basisM(y, KY2)
        r = np.einsum('ni,ij,nj->n', A, s.c, B).reshape(ph.shape)
        if falte:
            yf = np.interp(ph, FP, FY)
            w = np.interp(ph, FP, FW)
            a = np.interp(ph, FP, FA)
            r = r + a * (1 - stufe((np.abs(y) - yf) / w))
        return r

    def P(s, ph, y):
        r = s.R(ph, y)
        a = np.radians(ph)
        return np.stack([XA + r * np.cos(a), np.broadcast_to(y, r.shape), r * np.sin(a)], -1)

    def f(s, X):
        return np.hypot(X[..., 0] - XA, X[..., 2]) - s.R(np.degrees(np.arctan2(X[..., 2], X[..., 0] - XA)), X[..., 1])

    def auf(s, n, p, sp=1, k=90, it=3):
        C, d = ray(n, np.asarray(p, float))
        C = C * [1, sp, 1]
        d = d * [1, sp, 1]
        if n == 'front':
            g = np.linspace(790, -760, k)[None]
            t = (g - C[0]) / d[:, 0:1]
        elif n == 'dreiviertel':
            m = np.array([0.57, -0.82])
            g = np.linspace(1100, -1000, k)[None]
            t = (g - C[:2] @ m) / (d[:, :2] @ m)[:, None]
        else:
            g = np.linspace(-800, 790, k)[None]
            t = (g - C[1]) / d[:, 1:2]
        F = lambda t: s.f(C + t[..., None] * d[:, None])
        e = F(t)
        X = C + t[..., None] * d[:, None]
        gut = (X[..., 2] > 200) & (np.abs(X[..., 1]) < 800)
        e = np.where(gut, e, np.abs(e) + 5)
        neg = (e[:, 1:] <= 0) & (e[:, :-1] > 0)
        hat = neg.any(1)
        i = np.where(hat, neg.argmax(1), e.argmin(1).clip(1, k - 2) - 1)
        j = np.arange(len(d))
        t0, t1, e0, e1 = t[j, i], t[j, i + 1], e[j, i], e[j, i + 1]
        tt = np.where(hat, t0 + (t1 - t0) * e0 / np.where(hat, e0 - e1, 1), t[j, i + 1])
        for _ in range(it):
            h = 3.0
            ea = F(tt[:, None])[:, 0]
            eb = F(tt[:, None] + h)[:, 0]
            de = (eb - ea) / h
            tt = np.where(hat, tt - np.clip(ea / np.where(abs(de) < 1e-3, -1e-3, de), -40, 40), tt)
        s.fehlt = np.where(hat, 0, F(tt[:, None])[:, 0])
        return C + tt[:, None] * d


# Falte: Lage aus der ersten Runde, Breite und Hoehe nach Bild
FP = np.array([36, 40, 45, 50, 58, 70, 85, 100, 118.0])
FY = np.array([352, 372, 398, 420, 455, 490, 515, 530, 540.0])
FW = np.array([62, 66, 68, 66, 60, 50, 41, 34, 28.0])
FA = np.array([3, 4.2, 4.8, 4.9, 4.5, 3.9, 3.3, 2.7, 2.1])


def dat():
    R = lade('linien9')
    R.update(lade('linien13'))
    F = lade('front3d')
    F['haubenfuge'] = lade('haubenfuge')['fuge']
    L = lade('lampe3d')
    F['lampe'] = np.r_[L['rand'][L['innen'] + 8 :], L['rand'][:1]]
    n = lambda L, m, a=0, b=1: L[np.linspace(a * (len(L) - 1), b * (len(L) - 1), m).round().astype(int)]
    return R, F, n


def res(v, R, F, n, teile=False):
    s = Nase(v)
    r = {}
    L = F['haube']
    L = np.r_[[HAUBENECK], L[L[:, 0] > -560]]
    r['haube'] = s.f(n(L, 20)) / 2.0
    LA = F['licht_a']
    LA = np.array([(463, -723, 640), (436, -745, 624), (415, -762, 606), (402, -776, 580), (394, -785, 548)], float)
    r['licht_a'] = s.f(LA) / 9
    g = F['fuge']
    g = g[g[:, 0] > 400]
    r['fuge'] = (s.f(n(g, 8)) + 3) / 20
    r['haubenfuge'] = s.f(n(F['haubenfuge'], 14)) / 1.5
    r['lampe'] = s.f(n(F['lampe'], 14) + [0.5, 0, 2.5]) / 2.5
    # Nieren: Umriss aus dem Frontfoto auf die Flaeche, von dort ins Dreiviertelfoto; die linke gespiegelt
    X = s.auf('front', R[('niere', 'front')])
    for k, sp in (('niere', 1), ('niere_l', -1)):
        q = proj('dreiviertel', X * [1, sp, 1])
        # von der linken ist nur die linke und untere Kante nachgezogen
        w = 1.0 if sp == 1 else np.where((q[:, 0] < 1221) | ((q[:, 1] > 1645) & (q[:, 0] < 1251)), 0.8, 0)
        r[k] = abst(q, R[(k, 'dreiviertel')]) * w + s.fehlt / 3
    X = s.auf('front', n(R[('haube_h', 'front')], 14))
    fe = s.fehlt / 3
    r['hh_d'] = abst(proj('dreiviertel', X), R[('haube_h', 'dreiviertel')]) * np.where(X[:, 1] < 450, 1, 0) + fe
    r['hh_s'] = abst(proj('seite', X), R[('haube_h', 'seite')]) * np.where(X[:, 1] < 250, 0.7, 0)
    X = s.auf('front', n(R[('falz', 'front')], 10, 0.05, 0.95))
    r['falz'] = abst(proj('dreiviertel', X), R[('falz', 'dreiviertel')]) * np.where(X[:, 0] > -450, 0.4, 0) + s.fehlt / 3

    def sil(nm, P, k=80):
        C, d = ray(nm, P)
        if nm == 'seite':
            g = np.linspace(-740, 740, k)[None]
            t = (g - C[1]) / d[:, 1:2]
        else:
            m = np.array([0.57, -0.82])
            g = np.linspace(400, -900, k)[None]
            t = (g - C[:2] @ m) / (d[:, :2] @ m)[:, None]
        X = C + t[..., None] * d[:, None]
        e = s.f(X)
        e = np.where((np.abs(X[..., 1]) < 745) & (X[..., 2] > 560), e, 1e3)
        i = np.clip(e.argmin(1), 1, k - 2)
        j = np.arange(len(P))
        a, b, c = e[j, i - 1], e[j, i], e[j, i + 1]
        w = (a - c) / (2 * (a - 2 * b + c) + 1e-9)
        return (b - 0.25 * (a - c) * np.clip(w, -1, 1)) / 6400 * 1770

    r['sil_s'] = sil('seite', n(R[('sil_s', 'seite')], 14, 0.12, 1)) * 0.7
    r['sil_d'] = sil('dreiviertel', n(R[('sil_d', 'dreiviertel')], 14)) * 0.7
    r['emblem'] = s.f(np.array([[617.0, 0, 684]])) / 3
    c = s.c
    gp = np.array([KP[i + 1 : i + 4].mean() for i in range(nP)])

    def d2(g, c):
        h1 = np.diff(g)[:-1]
        h2 = np.diff(g)[1:]
        return (2 / (h1 * (h1 + h2)))[:, None] * c[:-2] - (2 / (h1 * h2))[:, None] * c[1:-1] + (2 / (h2 * (h1 + h2)))[:, None] * c[2:]

    gy = np.array([KY2[i + 1 : i + 4].mean() for i in range(nY)])
    a = d2(gp, c - c.mean())
    r['gp'] = (np.diff(a, axis=0) * 1.1).ravel() * 0.12
    r['gy'] = (d2(gy, c.T) * 2200).ravel() * 0.03
    r['gyy'] = (np.diff(d2(gy, c.T), axis=1) * 3500).ravel() * 0.10
    r['gy3'] = (np.diff(d2(gy, c.T), axis=0)[1:-1] * 3500).ravel() * 0.08
    if teile:
        return r
    return np.concatenate([np.nan_to_num(q, nan=20.0, posinf=20, neginf=-20) for q in r.values()])


def start():
    prof = np.array(
        [(22, 1010), (27, 1040), (33, 1062), (40, 1064), (46, 1035), (55, 965), (65, 905), (75, 868), (90, 852), (105, 880), (118, 965), (124, 1020)],
        float,
    )
    ph = np.linspace(22, 124, 100)
    c0 = np.linalg.lstsq(basisM(ph, KP), np.interp(ph, prof[:, 0], prof[:, 1]), rcond=None)[0]
    gy = np.array([KY2[i + 1 : i + 4].mean() for i in range(nY)])[:nYs]
    return np.r_[
        (
            c0[:, None]
            - (np.abs(gy) / 750)[None] ** 2.6
            * np.interp(np.array([KP[i + 1 : i + 4].mean() for i in range(nP)]), [30, 45, 60, 90, 120], [260, 190, 110, 70, 25])[:, None]
        ).ravel(),
        np.zeros(5),
    ]


_W = {}


def _sp(a):
    v, i, h = a
    w = v.copy()
    w[i] += h
    return res(w, *_W['a'])


def rechne(v=None, nf=30):
    a = dat()
    _W['a'] = a
    v = start() if v is None else v
    from concurrent.futures import ProcessPoolExecutor
    import multiprocessing as mp

    ex = ProcessPoolExecutor(4, mp_context=mp.get_context('fork'))
    N = nP * nYs

    def jac(v):
        f0 = res(v, *a)
        J = np.zeros((len(f0), len(v)))
        for i, q in enumerate(ex.map(_sp, [(v, i, 0.6) for i in range(N)], chunksize=8)):
            J[:, i] = (q - f0) / 0.6
        return J

    s = least_squares(lambda v: np.r_[res(v, *a)], v, jac=jac, loss='soft_l1', f_scale=1.5, max_nfev=nf, ftol=1e-4)
    r = res(s.x, *a, teile=True)
    print('Kosten', round(s.cost, 1), s.nfev, {k: round(float(np.sqrt((q**2).mean())), 2) for k, q in r.items()})
    return Nase(s.x)


if __name__ == '__main__':
    import time

    t = time.time()
    N = rechne()
    print('s', round(time.time() - t))
    sichere('nase', N.v)
    R, F, n = dat()
    f = lambda a: np.round(a).astype(int).tolist()
    print('Mitte', f(N.P(np.array([26, 30, 35, 40, 45, 50, 60, 75, 90, 105, 115, 120.0]), np.zeros(12))))
    for y in (300, 500, 650, 720):
        print(y, f(N.P(np.array([35, 40, 45, 50, 60, 75, 90, 105, 118.0]), np.full(9, float(-y)))[:, [0, 2]]))
    X = N.auf('front', n(R[('falz', 'front')], 10, 0, 1))
    print('Falz', f(X), np.degrees(np.arctan2(X[:, 2], X[:, 0] - XA)).round(0).tolist())
    print('hinten', f(N.auf('front', n(R[('haube_h', 'front')], 8))))
    print('Niere', f(N.auf('front', n(R[('niere_r', 'front')], 12))))
