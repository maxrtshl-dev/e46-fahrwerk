# Umriss des Wagens in der Draufsicht als glatte Leitkurve; Flaechen sind Abstaende h dazu. Rechte Wagenhaelfte (y<0), u laeuft von vorn Mitte nach hinten Mitte.
import numpy as np
from scipy.interpolate import BSpline, make_lsq_spline, CubicSpline
from scipy.spatial import cKDTree

_K = np.array(
    [
        (765, 0),
        (758, -130),
        (737, -253),
        (708, -367),
        (666, -506),
        (630, -635),
        (569, -733),
        (478, -795),
        (340, -832),
        (150, -846),
        (-100, -850),
        (-640, -850),
        (-1300, -856),
        (-1940, -860),
        (-2500, -862),
        (-2850, -852),
        (-3150, -825),
        (-3400, -788),
        (-3560, -735),
        (-3650, -640),
        (-3697, -480),
        (-3715, -300),
        (-3723, 0),
    ],
    float,
)


def _glatt(K):
    # Sehnenlaenge, dann ausgleichender Spline 5. Grades mit wenigen Knoten; an den Mittelpunkten symmetrisch (Spiegelung)
    Q = np.r_[K[::-1][:-1] * [1, -1], K, K[::-1][1:] * [1, -1]]
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(Q, axis=0), axis=1))]
    n = len(K)
    d -= d[n - 1]
    f = CubicSpline(d, Q)
    L = d[2 * n - 2]
    t = np.linspace(-L * 0.5, L * 1.5, 6000)
    P = f(t)
    # mehrfach glaetten (Gauss ueber Bogenlaenge), dadurch stetige Kruemmung
    from scipy.ndimage import gaussian_filter1d

    s = 70 / (t[1] - t[0])
    P2 = gaussian_filter1d(P, s, axis=0, mode='nearest')
    P2 = P2 + gaussian_filter1d(P - P2, s, axis=0, mode='nearest')
    m = (t >= -1e-9) & (t <= L + 1e-9)
    P2 = P2[m]
    P2[0, 1] = 0
    P2[-1, 1] = 0
    return P2


_P = _glatt(_K)
_s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(_P, axis=0), axis=1))]
UE = float(_s[-1])
# Randbedingung: Tangente an den Mittelpunkten quer
_f = CubicSpline(_s, _P, bc_type=((1, (0.0, -1.0)), (1, (0.0, 1.0))))
_f1 = _f.derivative()
_dicht = np.linspace(0, UE, 20001)
_baum = cKDTree(_f(_dicht))


def O(u):
    return _f(u)


def T(u):
    t = _f1(u)
    return t / np.linalg.norm(t, axis=-1, keepdims=True)


def Nn(u):
    t = T(u)
    return np.stack([-t[..., 1], t[..., 0]], -1)  # nach aussen


def ort(u, h, z):
    u = np.asarray(u, float)
    p = O(u) + Nn(u) * np.asarray(h, float)[..., None]
    return np.concatenate([p, np.broadcast_to(np.asarray(z, float), p.shape[:-1])[..., None]], -1)


def uh(X):
    X = np.asarray(X, float)[..., :2]
    s = X.shape[:-1]
    q = X.reshape(-1, 2)
    _, i = _baum.query(q)
    u = _dicht[i]
    for _ in range(4):
        e = q - _f(u)
        t = _f1(u)
        u = np.clip(u + (e * t).sum(1) / (t**2).sum(1), 0, UE)
    e = q - _f(u)
    return u.reshape(s), (e * Nn(u)).sum(1).reshape(s)


def ux(x):
    # u zu gegebenem x auf der Flanke (nur eindeutiger Bereich)
    g = _dicht
    X = _f(g)[:, 0]
    return np.interp(-np.asarray(x, float), -X, g)


class Netz:
    """Kubische Tensor-B-Spline-Funktion f(u,v), linear angepasst."""

    def __init__(s, ku, kv):
        s.ku = np.r_[[ku[0]] * 3, ku, [ku[-1]] * 3].astype(float)
        s.kv = np.r_[[kv[0]] * 3, kv, [kv[-1]] * 3].astype(float)
        s.nu = len(s.ku) - 4
        s.nv = len(s.kv) - 4
        s.c = np.zeros((s.nu, s.nv))

    def _b(s, x, k, d=0):
        x = np.clip(np.asarray(x, float).ravel(), k[0], k[-1] - 1e-9 * (k[-1] - k[0]))
        n = len(k) - 4
        if d == 0:
            return BSpline.design_matrix(x, k, 3).tocsr()
        import scipy.sparse as sp

        C = np.eye(n)
        b = BSpline(k, C, 3).derivative(d)
        return sp.csr_matrix(b(x))

    def zeilen(s, u, v, du=0, dv=0):
        import scipy.sparse as sp

        A = s._b(u, s.ku, du)
        B = s._b(v, s.kv, dv)
        m = A.shape[0]
        A = A.tocoo()
        # zeilenweises Kronecker-Produkt
        A = A.tocsr()
        B = B.tocsr()
        rows = []
        cols = []
        vals = []
        for i in range(m):
            a0, a1 = A.indptr[i], A.indptr[i + 1]
            b0, b1 = B.indptr[i], B.indptr[i + 1]
            c = (A.indices[a0:a1][:, None] * s.nv + B.indices[b0:b1][None]).ravel()
            w = (A.data[a0:a1][:, None] * B.data[b0:b1][None]).ravel()
            rows.append(np.full(len(c), i))
            cols.append(c)
            vals.append(w)
        return sp.csr_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), shape=(m, s.nu * s.nv))

    def __call__(s, u, v, du=0, dv=0):
        u, v = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float))
        sh = u.shape
        from scipy.interpolate import NdBSpline

        x = np.stack([np.clip(u.ravel(), s.ku[0], s.ku[-1]), np.clip(v.ravel(), s.kv[0], s.kv[-1])], 1)
        return NdBSpline((s.ku, s.kv), s.c, 3)(x, nu=(du, dv)).reshape(sh)

    def glatt(s, lu, lv, luv=0, ord=2):
        # Strafterm auf 2. Ableitungen der Kontrollwerte, auf Greville-Abstaende bezogen; lv darf von u abhaengen
        import scipy.sparse as sp

        gu = np.array([s.ku[i + 1 : i + 4].mean() for i in range(s.nu)])
        gv = np.array([s.kv[i + 1 : i + 4].mean() for i in range(s.nv)])
        lv = np.broadcast_to(lv(gu) if callable(lv) else lv, s.nu).astype(float)

        def D(g):
            n = len(g)
            M = np.zeros((n - 2, n))
            for i in range(n - 2):
                a = g[i + 1] - g[i]
                b = g[i + 2] - g[i + 1]
                M[i, i] = 2 / (a * (a + b))
                M[i, i + 1] = -2 / (a * b)
                M[i, i + 2] = 2 / (b * (a + b))
                M[i] *= np.sqrt((a + b) / 2)
            return M

        Du = sp.kron(sp.csr_matrix(D(gu)), sp.eye(s.nv))
        Dv = sp.kron(sp.diags(lv), sp.csr_matrix(D(gv)))
        R = [Du * lu, Dv]
        if luv:
            d1 = lambda g: np.array(
                [[(-1 if j == i else 1 if j == i + 1 else 0) / (g[i + 1] - g[i]) for j in range(len(g))] for i in range(len(g) - 1)]
            )
            R.append(sp.kron(sp.csr_matrix(d1(gu)), sp.csr_matrix(d1(gv))) * luv)
        return sp.vstack(R)

    def passe(s, A, b, G):
        import scipy.sparse as sp
        from scipy.sparse.linalg import spsolve

        K = sp.vstack([A, G]).tocsr()
        y = np.r_[b, np.zeros(G.shape[0])]
        N = (K.T @ K + sp.eye(K.shape[1]) * 1e-10).tocsc()
        s.c = spsolve(N, K.T @ y).reshape(s.nu, s.nv)
        return s


if __name__ == '__main__':
    print('Laenge', UE)
    u = np.linspace(0, UE, 25)
    p = O(u)
    n = Nn(u)
    k = np.gradient(np.unwrap(np.arctan2(*T(u).T[::-1])), u)
    for a, b, c in zip(u, p, n):
        print(round(a), b.round(0), c.round(2))
    print('Leitpunkte h', uh(np.c_[_K, _K[:, 0]])[1].round(1))
