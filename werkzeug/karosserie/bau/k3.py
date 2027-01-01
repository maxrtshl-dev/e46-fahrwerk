# Raumkurve P(x)=(x, y(x), z(x)) aus Linienzügen in mehreren Fotos (Abstand zum Linienzug wird ausgeglichen)
from spur import *
from scipy.interpolate import BSpline
from scipy.optimize import least_squares

# Fuss der A-Saeule rechts, aus vier Fotos trianguliert (Rest unter 1,5 Bildpunkten)
SAEULE_H = (-704.0, -752.0, 850.5)  # hintere untere Ecke der Saeule
SAEULE_V = (-636.0, -729.5, 850.0)  # vordere untere Ecke
HAUBENECK = (-612.0, -727.0, 849.0)


def basis(x, a, b, k):
    # k innere Abschnitte, kubisch, geklemmt
    kn = np.r_[[a] * 3, np.linspace(a, b, k + 1), [b] * 3]
    n = len(kn) - 4
    B = np.zeros((len(x), n))
    xc = np.clip(x, a + 1e-9, b - 1e-9)
    return BSpline.design_matrix(xc, kn, 3).toarray(), kn


def abstand(q, L):
    # vorzeichenloser Abstand mit Richtung: Normalenabstand zum naechsten Segment; ausserhalb der Enden nan
    P0 = L[:-1]
    d = L[1:] - P0
    l2 = (d**2).sum(1)
    t = np.clip(((q[:, None] - P0[None]) * d[None]).sum(-1) / l2, 0, 1)
    f = P0[None] + t[..., None] * d[None]
    D = np.linalg.norm(q[:, None] - f, axis=-1)
    i = D.argmin(1)
    r = np.arange(len(q))
    dd = d[i] / np.sqrt(l2[i])[:, None]
    e = q - f[r, i]
    s = e[:, 1] * dd[:, 0] - e[:, 0] * dd[:, 1]
    aus = ((i == 0) & (t[r, i] <= 0)) | ((i == len(P0) - 1) & (t[r, i] >= 1))
    return np.where(aus, np.nan, s)


def kurve(obs, xa, xb, k=4, y0=-840, z0=500, sy=1e-3, sz=1e-3, N=90, prior=None, verb=True, name=''):
    # sy,sz: Glaettung (Gewicht der 2. Ableitung); prior: Liste (x,y,z,sig)
    x = np.linspace(xa, xb, N)
    B, kn = basis(x, xa, xb, k)
    n = B.shape[1]
    h = (xb - xa) / k
    y0 = np.interp(x, *zip(*y0)) if isinstance(y0, list) else np.full(N, y0, float)
    z0 = np.interp(x, *zip(*z0)) if isinstance(z0, list) else np.full(N, z0, float)
    cy = np.linalg.lstsq(B, y0, rcond=None)[0]
    cz = np.linalg.lstsq(B, z0, rcond=None)[0]
    D2 = np.diff(np.eye(n), 2, axis=0)

    def f(v, full=False):
        cy, cz = v[:n], v[n:]
        P = np.stack([x, B @ cy, B @ cz], 1)
        r = []
        info = {}
        for m, L in obs.items():
            e = abstand(proj(m, P), L)
            info[m] = e
            r.append(np.nan_to_num(e) * np.sqrt(12 / N) * 2)
        r += [D2 @ cy * sy * 50, D2 @ cz * sz * 50]
        for px, py, pz, s in prior or []:
            b, _ = basis(np.array([px], float), xa, xb, k)
            r.append(np.array([0 if py is None else (b @ cy - py)[0] / s, 0 if pz is None else (b @ cz - pz)[0] / s]))
        return (P, info) if full else np.concatenate(r)

    s = least_squares(f, np.r_[cy, cz], loss='soft_l1', max_nfev=200)
    P, info = f(s.x, True)
    if verb:
        print(f'{name:9s}', {m: (round(float(np.sqrt(np.nanmean(e**2))), 2), int((~np.isnan(e)).sum())) for m, e in info.items()})
    return P


if __name__ == '__main__':
    R = lade('linien2')
    P3 = json.load(open(ORT + '/punkte3d.json'))['punkte']
    O = {}
    pr = lambda *ks: [(*P3[k], 4.0) for k in ks]

    def ob(k):
        return {n: R[(kk, n)] for (kk, n) in R if kk == k}

    O['sicke_v'] = kurve(
        ob('sicke2'),
        -1700,
        310,
        6,
        y0=-830,
        z0=[(-1700, 777), (-650, 733), (310, 660)],
        sy=0.02,
        sz=0.01,
        prior=pr('tuerv_sicke', 'griff_v'),
        name='sicke_v',
    )
    O['sicke_h'] = kurve(
        ob('sicke1'), -3560, -1950, 5, y0=-830, z0=[(-3560, 800), (-1950, 783)], sy=0.02, sz=0.01, prior=pr('tuerh_sicke'), name='sicke_h'
    )
    O['leiste_o'] = kurve(
        ob('leiste_o'),
        -2440,
        -340,
        4,
        y0=-845,
        z0=[(-2440, 540), (-340, 495)],
        sy=0.02,
        sz=0.01,
        prior=pr('tuerv_leiste', 'tuerh_leiste'),
        name='leiste_o',
    )
    O['leiste_u'] = kurve(
        ob('leiste_u'),
        -2420,
        -360,
        4,
        y0=-850,
        z0=[(-2420, 512), (-340, 470)],
        sy=0.02,
        sz=0.01,
        prior=pr('tuerv_leiste2', 'tuerh_leiste2'),
        name='leiste_u',
    )
    O['tb'] = kurve(ob('tb'), -2340, -430, 3, y0=-840, z0=[(-2340, 300), (-430, 260)], sy=0.02, sz=0.01, name='tb')
    O['sk1'] = kurve(ob('sk1'), -1800, -420, 3, y0=-840, z0=[(-1800, 280), (-430, 240)], sy=0.02, sz=0.01, name='sk1')
    O['sk0'] = kurve(ob('sk0'), -2360, -420, 3, y0=-840, z0=[(-2360, 270), (-430, 230)], sy=0.02, sz=0.01, name='sk0')
    O['skf'] = kurve(ob('skf'), -2300, -600, 3, y0=-850, z0=[(-2300, 190), (-600, 150)], sy=0.02, sz=0.01, name='skf')
    O['gurt'] = kurve(
        ob('gurt'), -2600, -760, 4, y0=-760, z0=[(-2600, 900), (-760, 845)], sy=0.02, sz=0.01, prior=pr('tuerh_oben', 'tuerv_oben'), name='gurt'
    )
    for k, P in O.items():
        print(k)
        print(P[::11].round(1).tolist())
    sichere('laengs3d', O)
