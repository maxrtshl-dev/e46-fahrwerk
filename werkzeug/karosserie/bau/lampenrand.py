"""Scheinwerferrand (Mitte der schwarzen Dichtung) als eine geschlossene Raumkurve.

Kotflügel, Haube, Blende und Leuchtenglas hängen an derselben Linie. Sie liegt so, dass sie in drei Fotos
auf die nachgezogenen Kanten fällt. Wo eine Kante fast waagerecht läuft und die Fotos die Tiefe offen lassen,
geben Haubenfläche und Oberkante des Stoßfängers sie vor.
"""

from nase import *
from scipy.interpolate import CubicSpline
from scipy.optimize import least_squares

MM = {'front': 4400 / 1774.2, 'dreiviertel': 4400 / 1767.5, 'seite': 5700 / 1768}
# Punkte, die sich in zwei oder drei Fotos wiederfinden: Ort und Gewicht
FEST = {
    'haube': ((482.2, -680.7, 639.2), 3),
    'aussen': ((390, -775.8, 547.4), 0.5),
    'unten': ((423, -767.5, 510), 1.5),
    'trennung': ((539, -634, 515), 0.4),
    'duese_l': ((580, -546, 510), 0.4),
    'duese_r': ((609, -458, 503), 0.4),
    'welle': ((632, -379, 526), 0.6),
    'innen': ((648, -322, 528), 1.5),
}
START = [
    (482, -681, 639),
    (437, -729, 625),
    (403, -754, 595),
    (391, -774, 551),
    (398, -775, 521),
    (423, -767, 511),
    (470, -722, 507),
    (510, -674, 506),
    (539, -634, 506),
    (562, -587, 506),
    (578, -550, 511),
    (592, -512, 510),
    (604, -474, 501),
    (612, -440, 500),
    (622, -410, 510),
    (633, -378, 526),
    (648, -322, 527),
]


def zug(p, L):
    """Vektor von jedem Punkt zum nächsten Ort auf dem Kantenzug"""
    a, b = L[:-1][None], L[1:][None]
    d = b - a
    t = np.clip(((p[:, None] - a) * d).sum(-1) / np.maximum((d * d).sum(-1), 1e-9), 0, 1)
    e = p[:, None] - a - t[..., None] * d
    return e[np.arange(len(p)), np.linalg.norm(e, axis=-1).argmin(1)]


def rechne_rand():
    K = {n: lade('linien11')[('rand', n)] for n in ('front', 'dreiviertel', 'seite')}
    F3 = lade('front3d')
    N = Nase(lade('nase'))
    q0 = np.array(START + [tuple(F3['licht_o'][i]) for i in (108, 98, 88, 76, 64, 52, 40, 30, 20, 12)], float)
    t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(np.r_[q0, q0[:1]], axis=0), axis=1))]
    tt = np.linspace(0, t[-1], 361)[:-1]
    sp = lambda q: CubicSpline(t, np.r_[q, q[:1]], bc_type='periodic')
    X0 = sp(q0)(tt)
    idx = {k: int(np.argmin(np.linalg.norm(X0 - np.array(p), axis=1))) for k, (p, _) in FEST.items()}
    # Oberkante des Stoßfängers; die Blende wächst nach innen davor hinaus
    fu = F3['fuge'][F3['fuge'][:, 0] > 400]
    fu = fu[np.argsort(fu[:, 1])]
    vorn = lambda y: np.interp(y, fu[:, 1], fu[:, 0]) + np.interp(y, [-767, -700, -650, -550, -458, -379, -322], [-2, -2, 0, 1, 4, 16, 29])
    aussen = tt < 175
    oben = tt > t[-1] * 0.55
    unten = tt > 225

    def res(v, teile=False):
        q = v.reshape(-1, 3)
        s = sp(q)
        X = s(tt)
        r = {n: (zug(proj(n, X[aussen] if n == 'seite' else X), L) * MM[n]).ravel() for n, L in K.items()}
        d2 = s(tt, 2)
        r['rund'] = (np.diff(np.r_[d2, d2[:1]], axis=0) * 25).ravel()
        r['fest'] = np.concatenate([(X[idx[k]] - np.array(p)) * g for k, (p, g) in FEST.items()])
        r['haube'] = np.where(oben & (X[:, 2] > 520) & (X[:, 1] > -675), (N.f(X) + 3) * 0.35, 0)
        r['tiefe'] = np.where(unten & (X[:, 2] < 535) & (X[:, 1] < -318) & (X[:, 1] > -766), (X[:, 0] - vorn(X[:, 1])) * 0.5, 0)
        T = s(t[:-1], 1)
        r['halt'] = ((q - q0) * T).sum(1) / np.linalg.norm(T, axis=1) * 0.4
        return r if teile else np.concatenate(list(r.values()))

    s = least_squares(res, q0.ravel(), loss='soft_l1', f_scale=3, max_nfev=60)
    X = sp(s.x.reshape(-1, 3))(tt)
    for n in K:
        print(n, 'Abweichung px', round(float(np.sqrt((res(s.x, True)[n] ** 2).reshape(-1, 2).sum(1).mean()) / MM[n]), 2))
    return dict(rand=X, **idx)


if __name__ == '__main__':
    sichere('lampe3d', rechne_rand())
