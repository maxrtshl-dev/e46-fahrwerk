"""Radlaufkanten vorn und hinten als Raumkurven.

Gemessen ist in jedem Foto der Übergang vom schwarzen Radhaus zum Blech (`mess/linien12.json`). Halbmesser
und Querlage laufen als glatte Kurven über den Winkel um die Radmitte (0° = vorn, 90° = oben). Vorn kommt
der Umriss aus dem Frontfoto dazu: Er sieht die Querlage direkt, die anderen Fotos nur über die Perspektive.
"""

from cam import CAM, lade, np, proj, sichere
from lampenrand import zug
from scipy.interpolate import BSpline
from scipy.optimize import least_squares

# mm je Bildpunkt in der Entfernung des Rades
MM = {
    'bogen_v': {'seite': 3.2, 'nah': 1.6, 'dreiviertel': 2.6},
    'bogen_h': {'seite': 3.2, 'dreiviertel': 3.6, 'seite2': 3.8},
}


def kante(name, cx, cz, umriss=None, knoten=(10, 7)):
    K = lade('linien12')
    alt = lade('bogen3d')[name]
    a = np.degrees(np.arctan2(alt[:, 2] - cz, alt[:, 0] - cx))
    a = np.where(a < -90, a + 360, a)
    i = np.argsort(a)
    a, alt = a[i], alt[i]
    g = np.linspace(a[0], a[-1], 160)

    def basis(k):
        t = np.r_[[a[0]] * 3, np.linspace(a[0], a[-1], k - 2), [a[-1]] * 3]
        return BSpline.design_matrix(np.clip(g, a[0], a[-1] - 1e-9), t, 3).toarray()

    R, Y = basis(knoten[0]), basis(knoten[1])
    n = R.shape[1]
    anfang = [
        np.linalg.lstsq(R, np.interp(g, a, np.hypot(alt[:, 0] - cx, alt[:, 2] - cz)), rcond=None)[0],
        np.linalg.lstsq(Y, np.interp(g, a, alt[:, 1]), rcond=None)[0],
    ]

    def kurve(v):
        r = R @ v[:n]
        return np.c_[cx + r * np.cos(np.radians(g)), Y @ v[n:], cz + r * np.sin(np.radians(g))]

    def rest(v, teile=False):
        P = kurve(v)
        e = {f: zug(K[(name, f)], proj(f, P)).ravel() * mm for f, mm in MM[name].items()}
        if umriss:
            U = K[(umriss, 'front')]
            q = proj('front', P[g < 98])
            j = np.argsort(q[:, 1])
            e['umriss'] = (np.interp(U[:, 1], q[j, 1], q[j, 0]) - U[:, 0]) * 2.1
        e['glatt'] = np.r_[np.diff(v[:n], 3), np.diff(v[n:], 3)] * 0.5
        return e if teile else np.concatenate(list(e.values()))

    v = least_squares(rest, np.concatenate(anfang), loss='soft_l1', f_scale=2.0).x
    print(name, {k: round(float(np.sqrt((x**2).mean())), 2) for k, x in rest(v, True).items()}, 'mm')
    return kurve(v)


if __name__ == '__main__':
    sichere('bogen3d', {'bogen_v': kante('bogen_v', 0, 304, 'umriss_v'), 'bogen_h': kante('bogen_h', -2725, 301)})
