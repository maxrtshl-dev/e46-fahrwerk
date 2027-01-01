"""Fuge zwischen Haube und Stoßfänger als Raumkurve, aus Front- und Dreiviertelfoto.

Die Fuge läuft in jedem Foto fast waagerecht, ein Foto allein lässt ihre Tiefe deshalb offen. Das
Dreiviertelfoto sieht aber beide Hälften unter verschiedenen Winkeln; weil der Wagen symmetrisch ist,
legt das x und z fest. Ab der Haubenecke geht es nach außen mit der Fuge unter der Scheinwerferblende
weiter; dort steht für jedes Laufmaß u eine Tiefe und eine Höhe aus beiden Fotos.
Ergebnis: `mess/haubenfuge.json`, `fuge` von der Haubenecke (rechts) zur Mitte, `blende` von der Ecke nach außen.
"""

from cam import lade, np, proj, sichere
from rahmen import ort
from lampenrand import zug
from scipy.interpolate import BSpline
from scipy.optimize import least_squares

MM = {'front': 2.42, 'dreiviertel': 2.45}


def rechne():
    K = lade('linien13')
    n = 11
    g = np.linspace(0, 1, 160)
    t = np.r_[[0] * 3, np.linspace(0, 1, n - 2), [1] * 3]
    B = BSpline.design_matrix(np.clip(g, 0, 1 - 1e-9), t, 3).toarray()
    # Vorwissen: die Tiefe folgt der Stossfaengerkante in der Draufsicht
    F = lade('front3d')['fuge_c']
    F = F[F[:, 1] <= 0]
    F = F[np.argsort(-F[:, 1])]

    def kurve(v):
        y = -v[-1] * g
        return np.c_[B @ v[:n], y, B @ v[n : 2 * n]]

    def rest(v, teile=False):
        P = kurve(v)
        ganz = np.r_[P[::-1], (P * [1, -1, 1])[1:]]
        e = {
            'front': zug(K[('haubenfuge', 'front')], proj('front', P)).ravel() * MM['front'],
            'dreiviertel': zug(K[('haubenfuge', 'dreiviertel')], proj('dreiviertel', ganz)).ravel() * MM['dreiviertel'],
        }
        for f in MM:
            e['ecke ' + f] = (proj(f, P[-1:]) - K[('haubenecke', f)]).ravel() * MM[f] * 2
        c, d = v[:n], v[n : 2 * n]
        e['glatt'] = np.r_[np.diff(c, 3) * 0.25, np.diff(d, 3) * 0.12, (c[1] - c[0]) * 2, (d[1] - d[0]) * 2]
        e['vor'] = (P[::16, 0] - np.interp(-P[::16, 1], -F[:, 1], F[:, 0])) * 0.05
        return e if teile else np.concatenate(list(e.values()))

    v0 = np.r_[np.interp(np.linspace(0, 290, n), -F[:, 1], F[:, 0]), np.interp(np.linspace(0, 290, n), -F[:, 1], F[:, 2]), 290.0]
    v = least_squares(rest, v0, loss='soft_l1', f_scale=2.0).x
    print({k: round(float(np.sqrt((x**2).mean())), 2) for k, x in rest(v, True).items()}, 'mm')
    return kurve(v)[::-1]


def rechne_blende(ecke, aussen=730.0):
    K = lade('linien13')
    n = 9
    g = np.linspace(318.5, 930, 120)
    t = np.r_[[0] * 3, np.linspace(0, 1, n - 2), [1] * 3]
    B = BSpline.design_matrix(np.clip((g - g[0]) / (g[-1] - g[0]), 0, 1 - 1e-9), t, 3).toarray()
    h0 = np.interp(g, [300, 400, 500, 600, 700, 800, 880, 930], [-70, -80, -72, -76, -78, -66, -50, -44])
    z0 = np.interp(g, [300, 400, 500, 700, 930], [477, 477, 479, 480, 481])

    def rest(v, teile=False):
        P = ort(g, B @ v[:n], B @ v[n:])
        e = {f: zug(K[('blendenfuge', f)], proj(f, P)).ravel() * mm for f, mm in MM.items()}
        e['ecke'] = P[0] - ecke
        e['glatt'] = np.r_[np.diff(v[:n], 3) * 0.15, np.diff(v[n:], 3) * 0.3]
        e['vor'] = (B @ v[:n] - h0)[::12] * 0.05
        return e if teile else np.concatenate(list(e.values()))

    v = least_squares(rest, np.r_[np.linalg.lstsq(B, h0, rcond=None)[0], np.linalg.lstsq(B, z0, rcond=None)[0]], loss='soft_l1', f_scale=2.0).x
    print({k: round(float(np.sqrt((x**2).mean())), 2) for k, x in rest(v, True).items()}, 'mm')
    # weiter aussen laufen die Linien beider Fotos gleich, dort ist die Tiefe offen
    return ort(g, B @ v[:n], B @ v[n:])[g < aussen]


if __name__ == '__main__':
    P = rechne()
    print(P[::16].round(1))
    sichere('haubenfuge', {'fuge': P, 'blende': rechne_blende(P[0])})
