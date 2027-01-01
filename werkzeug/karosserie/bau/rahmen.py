# Seitenrahmen: ein Band von der A-Saeule ueber den Dachholm und die C-Saeule bis zum Heck, zwischen Fensterflaeche/Schulter (aussen) und Scheiben-/Dach-/Deckelkante (innen)
from seite import *
import dach as DM
from scipy.interpolate import PchipInterpolator, CubicSpline, make_smoothing_spline, LinearNDInterpolator
from scipy.ndimage import gaussian_filter1d

D = DM.Dach(lade('dach'))


def bogenlaenge(L):
    return np.r_[0, np.cumsum(np.linalg.norm(np.diff(L, axis=0), axis=1))]


def gleich(L, n):
    d = bogenlaenge(L)
    t = np.linspace(0, d[-1], n)
    return np.stack([np.interp(t, d, L[:, i]) for i in range(L.shape[1])], 1)


def glattlinie(L, n=400, s=12):
    """Kurve gleichmaessig teilen und glaetten, Enden fest"""
    P = gleich(np.asarray(L, float), n)
    a = np.linspace(0, 1, n)[:, None]
    g = P[0] * (1 - a) + P[-1] * a
    Q = P - g
    Q = np.r_[-Q[::-1], Q, -Q[::-1]]
    Q = gaussian_filter1d(Q, s, axis=0, mode='nearest')[n : 2 * n]
    return Q + g


R8 = lade('linien8')
FUSS = -742.0  # x, ab dem die A-Saeule nach vorn die Scheibe verlaesst


def innen():
    """innere Leitkurve I: Scheibenrand, Dachleiste, Heckscheibe, Deckelkante"""
    n = lambda L, m, a=0, b=1: L[np.linspace(a * (len(L) - 1), b * (len(L) - 1), m).round().astype(int)]
    A = D.auf_T('front', n(R8[('ws_r', 'front')], 30, 0.0, 0.93))
    A = A[np.argsort(-A[:, 0])]
    A = A[A[:, 0] > -1215]
    B1 = D.auf_T('front', n(R8[('leiste_ra', 'front')], 16, 0.05, 0.95))
    B2 = D.auf_T('front', n(R8[('leiste_la', 'front')], 16, 0.05, 0.95), -1)
    xs = np.linspace(-1290, -1900, 14)
    y = []
    for B in (B1, B2):
        B = B[np.argsort(B[:, 0])]
        y.append(np.interp(xs, B[:, 0], B[:, 1]))
    y = (y[0] + y[1]) / 2
    y = np.polyval(np.polyfit(xs + 1600, y, 3), xs + 1600)
    B = np.c_[xs, y, D.T(xs, y)]
    xc = np.array([-2050, -2200, -2350, -2470])
    yc = np.array([-501, -505, -510, -515.0])
    C = np.c_[xc, yc, D.T(xc, yc)]
    hu = n(R8[('hs_u', 'seite')], 24, 0.0, 0.98)[::-1]
    yy = np.full(24, -550.0)
    for _ in range(3):
        X = np.stack([plane('seite', hu[i : i + 1], 1, yy[i])[0] for i in range(24)])
        yy = -(515 + (1243 - X[:, 2]) * 75 / 268)
    X[:, 2] = (X[:, 2] + D.T(X[:, 0], X[:, 1])) / 2
    R7 = lad('linien7')
    df = n(R7[('deckel_f', 'seite')], 7)[::-1]
    yd = np.linspace(-604, -622, 7)
    E = np.stack([plane('seite', df[i : i + 1], 1, yd[i])[0] for i in range(7)])
    E = E[1:]
    E = np.r_[E, [(-3590, -622, 914)]]
    return glattlinie(np.r_[A, B, C, X, E], 700, 9)


def aussen(se):
    """aeussere Leitkurve O auf der Fensterflaeche innerhalb des Rahmens, hinten auf der Schulter"""
    K = np.array(
        [
            (SAEULE_H[0], SAEULE_H[2] + 1.5),
            (-780, 896),
            (-900, 972),
            (-1020, 1050),
            (-1150, 1122),
            (-1300, 1186),
            (-1480, 1222),
            (-1700, 1236),
            (-1950, 1229),
            (-2150, 1204),
            (-2320, 1160),
            (-2450, 1106),
            (-2550, 1040),
            (-2630, 972),
            (-2710, 922),
        ],
        float,
    )
    y = -D.G(K[:, 0], K[:, 1])
    y += (SAEULE_H[1] - y[0]) * np.clip((K[:, 0] + 900) / 196, 0, 1)
    A = np.c_[K[:, 0], y, K[:, 1]]
    x = np.array([-2820, -2920, -3040, -3170, -3300, -3430, -3530, -3590])
    u = ux(x)
    z = se.zo(u)
    B = ort(u, se.basis_h(u, z - 0.01), z)
    return glattlinie(np.r_[A, B], 700, 16)


class Rahmen:
    PA = [
        (SAEULE_H[0], 851),
        (-900, 972),
        (-1150, 1122),
        (-1330, 1192),
        (-1480, 1222),
        (-1700, 1236),
        (-1950, 1229),
        (-2320, 1160),
        (-2450, 1106),
        (-2550, 1040),
        (-2630, 972),
        (-2710, 922),
        (-2920, None),
        (-3170, None),
        (-3430, None),
        (-3590, None),
    ]
    PI = [
        (SAEULE_V[0], None),
        (-815, None),
        (-1075, None),
        (-1262, None),
        (-1440, None),
        (-1700, None),
        (-2010, None),
        (-2560, None),
        (-2740, None),
        (-2870, None),
        (-2965, None),
        (-3040, None),
        (-3165, None),
        (-3310, None),
        (-3500, None),
        (-3590, None),
    ]

    def __init__(s, se):
        s.se = se
        O_ = aussen(se)
        I_ = innen()
        s.O_, s.I_ = O_, I_
        # Am Fuss loest sich die Saeule von der Scheibe und laeuft gerade auf den Kotfluegel zu
        I_ = I_[I_[:, 0] < FUSS]
        k = np.linspace(0, 1, 40)[:-1, None]
        I_ = np.r_[(np.array(SAEULE_V) + [0, 0, 1.5]) * (1 - k) + I_[0] * k, I_]
        t = np.linspace(0, 1, len(s.PA))
        lo = [np.argmin(np.abs(O_[:, 0] - p[0])) for p in s.PA]
        li = [np.argmin(np.abs(I_[:, 0] - p[0])) for p in s.PI]
        n = 700
        s.n = n
        so = PchipInterpolator(t, np.array(lo, float))
        si = PchipInterpolator(t, np.array(li, float))
        tt = np.linspace(0, 1, n)
        a = gaussian_filter1d(so(tt), 14, mode='nearest')
        b = gaussian_filter1d(si(tt), 14, mode='nearest')
        a[0], b[0] = so(0), si(0)
        a[-1], b[-1] = so(1), si(1)
        g = lambda L, q: np.stack([np.interp(q, np.arange(len(L)), L[:, i]) for i in range(3)], 1)
        s.O = g(O_, a)
        s.I = g(I_, b)
        W = s.I - s.O
        s.W = np.linalg.norm(W, axis=1)
        # Tangenten: aussen in der Fensterflaeche bzw. Schulter, innen in Dach/Scheibe bzw. Deckel
        e = 2.0
        x, z = s.O[:, 0], s.O[:, 2]
        Gx = (D.G(x + e, z) - D.G(x - e, z)) / (2 * e)
        Gz = (D.G(x, z + e) - D.G(x, z - e)) / (2 * e)
        nG = np.stack([Gx, np.ones(n), Gz], 1) * [1, 1, 1]
        nG = np.stack([-Gx, -np.ones(n), -Gz], 1)
        u = ux(x)
        hz = (se.basis_h(u, se.zo(u) - 1) - se.basis_h(u, se.zo(u) - 9)) / 8
        nS = np.concatenate([Nn(u), (-hz)[:, None]], 1)
        w = np.clip((-x - 2600) / 250, 0, 1)[:, None]
        w = w * w * (3 - 2 * w)
        nG /= np.linalg.norm(nG, axis=1, keepdims=True)
        nS /= np.linalg.norm(nS, axis=1, keepdims=True)
        nO = nG * (1 - w) + nS * w
        nO /= np.linalg.norm(nO, axis=1, keepdims=True)
        s.nO = gaussian_filter1d(nO, 10, axis=0, mode='nearest')
        x, y = s.I[:, 0], s.I[:, 1]
        xe = np.clip(x, -3080, FUSS)
        Tx = (D.T(xe + e, y) - D.T(xe - e, y)) / (2 * e)
        Ty = (D.T(xe, y + e) - D.T(xe, y - e)) / (2 * e)
        w = np.clip((-x - 3010) / 140, 0, 1)
        w = w * w * (3 - 2 * w)
        Tx = Tx * (1 - w) + 0.09 * w
        Ty = Ty * (1 - w) + 0.22 * w
        nI = np.stack([-Tx, -Ty, np.ones(n)], 1)
        nI /= np.linalg.norm(nI, axis=1, keepdims=True)
        s.nI = gaussian_filter1d(nI, 10, axis=0, mode='nearest')
        W1 = W / s.W[:, None]
        a = W1 - (W1 * s.nO).sum(1, keepdims=True) * s.nO
        a /= np.linalg.norm(a, axis=1, keepdims=True)
        b = W1 - (W1 * s.nI).sum(1, keepdims=True) * s.nI
        b /= np.linalg.norm(b, axis=1, keepdims=True)
        s.a, s.b = a, b
        s.kO = np.interp(tt, [0, 0.2, 0.45, 0.62, 0.8, 1], [1.25, 1.2, 1.05, 1.45, 1.35, 1.1])
        s.kI = np.interp(tt, [0, 0.2, 0.45, 0.62, 0.8, 1], [0.55, 0.6, 0.8, 0.55, 0.8, 0.9])
        s.tt = tt
        M = s.P(np.repeat(np.linspace(0, 1, 160)[:, None], 30, 1), np.repeat(np.linspace(-0.02, 1, 30)[None], 160, 0))
        q = M.reshape(-1, 3)
        sw = np.stack(np.meshgrid(np.linspace(0, 1, 160), np.linspace(-0.02, 1, 30), indexing='ij'), -1).reshape(-1, 2)
        s.inv = LinearNDInterpolator(q[:, [0, 2]], sw)

    def _i(s, A, t):
        q = np.clip(np.asarray(t, float), 0, 1) * (s.n - 1)
        i = np.minimum(q.astype(int), s.n - 2)
        f = q - i
        return A[i] * (1 - f)[..., None] + A[i + 1] * f[..., None] if A.ndim == 2 else A[i] * (1 - f) + A[i + 1] * f

    def P(s, t, w):
        t, w = np.broadcast_arrays(np.asarray(t, float), np.asarray(w, float))
        O1 = s._i(s.O, t)
        I1 = s._i(s.I, t)
        a = s._i(s.a, t) * (s._i(s.W, t) * s._i(s.kO, t))[..., None]
        b = s._i(s.b, t) * (s._i(s.W, t) * s._i(s.kI, t))[..., None]
        w = w[..., None]
        h0 = 2 * w**3 - 3 * w**2 + 1
        h1 = w**3 - 2 * w**2 + w
        h2 = -2 * w**3 + 3 * w**2
        h3 = w**3 - w**2
        return h0 * O1 + h1 * a + h2 * I1 + h3 * b

    def tw(s, xz):
        return s.inv(np.asarray(xz, float))


if __name__ == '__main__':
    se = baue(False)
    r = Rahmen(se)
    print('Breite', r.W[::70].round())
    f = lambda a: np.round(a).astype(int).tolist()
    for t in np.linspace(0, 1, 13):
        print(round(t, 2), f(r.P(np.full(5, t), np.linspace(0, 1, 5))))
    from cam import *

    im = {k: foto(k) for k in ('seite', 'dreiviertel', 'front')}
    Z = 2.0
    for k, (x0, y0, x1, y1) in dict(seite=(30, 1430, 1000, 1660), dreiviertel=(170, 1300, 860, 1520), front=(430, 1130, 960, 1340)).items():
        L = [
            (proj(k, r.P(np.linspace(0, 1, 300), np.full(300, w))), (0, 0, 255) if w in (0, 1) else (0, 200, 255)) for w in (0, 0.25, 0.5, 0.75, 1)
        ] + [(proj(k, r.P(np.full(20, t), np.linspace(0, 1, 20))), (0, 220, 0)) for t in np.linspace(0, 1, 25)]
        crop(k, x0, y0, x1, y1, 1.9 if k != 'front' else 2.6, f'{S}/probe/k_{k}.png', step=0, gamma=0.8, lines=L)
