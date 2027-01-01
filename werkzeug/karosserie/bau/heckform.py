# Heck: gemeinsame Flaeche von Seitenteil, Heckblech, Klappe und Leuchten und die Linien darauf.
# Masse aus Heckfoto und beiden Seitenfotos (mess/heck3d.json), links und rechts gemittelt
import json

from seite import *
from netzbau import *
from reihen import kurve
from scipy.ndimage import gaussian_filter1d

SP = 2.7  # halbe Fugenbreite einschl. Rundung
MASS = {k: np.array(v, float) if isinstance(v, list) else v for k, v in json.load(open(ORT + '/heck3d.json')).items()}


def hs_(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


class Heckform:
    def __init__(s, se):
        s.se = se
        s.c = kurve([560, 600, 640, 700, 760, 820, 880, 930], [-88, -87, -85, -82, -80, -79, -78, -77.0])
        b = MASS['bogen_uz'][::-1]
        s.ub = lambda z: np.interp(z, b[:, 1], b[:, 0])
        # An der Stossfaengerfuge ist die Ecke voller als die Flaeche, die nur aus der Seitenansicht stammt
        u = MASS['u']
        d = MASS['fuge_h'] - s._grund(u, MASS['fuge_z'])
        d[u < 4780] = 0
        s.dk = kurve(u, d, 35)
        # Bogenkante vom Schnitt mit der Schulterlinie (M) bis zur Klappenfuge (K)
        q = np.linspace(4985, 5110, 400)
        zq = np.interp(q, b[:, 0], b[:, 1])
        i = int(np.argmin(np.abs(zq - se.zo(q))))
        s.uM = float(q[i])
        s.zM = float(se.zo(s.uM))

    def wand(s, u, z, ring=True):
        """Seitenwand. Unter der Sicke springt sie ueber die Hoehe des Absatzes zurueck; ab der Leuchte laeuft der Absatz weich aus"""
        u, z = np.broadcast_arrays(np.asarray(u, float), np.asarray(z, float))
        e = s.se.zs(u) - z
        t = hs_((u - 4862) / 30)
        q = np.clip(1 - e / (STUFE + 86 * t), 0, 1)
        q = q * (1 - t) + hs_(q) * t
        return h_voll(s.se, u, z, ring=ring) + np.where(e >= 0, q, 0) * s.se.absatz(u)

    def _grund(s, u, z, ring=True):
        u, z = np.broadcast_arrays(np.asarray(u, float), np.asarray(z, float))
        w = hs_((u - 5010) / 200)
        return s.wand(np.minimum(u, 5225), z, ring) * (1 - w) + s.c(np.clip(z, 560, 930)) * w

    def falte(s, u, z):
        """Ueber der Leuchte knickt das Seitenteil entlang eines Bogens ins Heckblech: beide Seiten weichen vom Grat zurueck"""
        d = u - s.ub(z)
        return 0.17 * hs_((z - 822) / 60) * (np.sqrt(d * d + 16) - 4) * np.exp(-((d / 45) ** 2))

    def h(s, u, z, ring=True):
        """Abstand der Aussenhaut von der Leitkurve"""
        u, z = np.broadcast_arrays(np.asarray(u, float), np.asarray(z, float))
        v = s._grund(u, z, ring)
        return np.where(u > 4700, v + s.dk(np.clip(u, 4450, UE)) * hs_((665 - z) / 75) - s.falte(u, z), v)

    def p(s, u, z, d=0.0):
        return ort(u, s.h(u, z) + d, z)

    def u_y(s, y, z):
        """Laufmass u der Flaechenpunkte mit Abstand y von der Wagenmitte"""
        y, z = np.broadcast_arrays(np.asarray(y, float), np.asarray(z, float))
        a, b = np.full(y.shape, 4700.0), np.full(y.shape, UE)
        for _ in range(22):
            m = (a + b) / 2
            k = -s.p(m, z)[..., 1] > y
            a, b = np.where(k, m, a), np.where(k, b, m)
        return (a + b) / 2

    def y_klappe(s, z):
        """Mitte der seitlichen Klappenfuge: y zur Hoehe z, ohne die runde Ecke unten"""
        k = MASS['klappe_yz'][::-1]
        z = np.asarray(z, float)
        st = (k[1, 0] - k[0, 0]) / (k[1, 1] - k[0, 1])
        return np.where(z < k[0, 1], k[0, 0] + st * (z - k[0, 1]), np.interp(np.minimum(z, 917), k[:, 1], k[:, 0]) + np.maximum(z - 917, 0) * 0.45)

    def klappenfuge(s, d=0.0):
        """Klappenfuge (y, z) vom Knick oben um die Ecke bis zur Wagenmitte; d versetzt sie nach aussen"""
        zu, r = MASS['klappe_unten'], MASS['klappe_rund']
        c = np.array([float(s.y_klappe(zu)), zu])
        d1 = np.array([float(s.y_klappe(650)) - c[0], 650 - zu])
        d1 /= np.linalg.norm(d1)
        d2 = np.array([-1.0, 0])
        w = np.arccos(d1 @ d2) / 2
        t = r / np.tan(w)
        m = c + (d1 + d2) / np.linalg.norm(d1 + d2) * r / np.sin(w)
        a, b = (np.arctan2(*(c + q * t - m)[::-1]) for q in (d1, d2))
        g = np.linspace(a, b if b < a else b - 2 * np.pi, 24)
        oben = np.linspace(921, (c + d1 * t)[1], 60)[:-1]
        y = np.linspace((c + d2 * t)[0], 0, 40)[1:]
        L = np.r_[np.c_[s.y_klappe(oben), oben], m + r * np.c_[np.cos(g), np.sin(g)], np.c_[y, np.full(39, zu)]]
        if d:
            e = np.gradient(L, axis=0)
            e /= np.linalg.norm(e, axis=1, keepdims=True)
            L = L + np.c_[-e[:, 1], e[:, 0]] * d
            L[-1, 0] = 0
        return L

    def bogen(s, n=60):
        """Bogenkante als Punkte (u, z) von der Schulter bis an die Klappenfuge"""
        b = MASS['bogen_uz'][::-1]
        u = np.linspace(s.uM, 5110, 300)
        f = glaetten(np.c_[u, np.interp(u, b[:, 0], b[:, 1])], 12)
        y = -s.p(f[:, 0], f[:, 1])[:, 1]
        k = s.klappenfuge(SP)[:50][::-1]
        e = y - np.interp(f[:, 1], k[:, 1], k[:, 0])
        i = int(np.argmax(e < 0))
        f = np.r_[f[:i], [f[i - 1] + (f[i] - f[i - 1]) * e[i - 1] / (e[i - 1] - e[i])]]
        t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(f, axis=0), axis=1))]
        q = np.linspace(0, t[-1], n)
        return np.c_[np.interp(q, t, f[:, 0]), np.interp(q, t, f[:, 1])]

    def zfuge(s, u):
        """Mitte der Fuge zum Stossfaenger"""
        return np.interp(u, np.r_[4275, 4360, MASS['u']], np.r_[570, 570, MASS['fuge_z']])

    def leuchte(s, y=None):
        """Umriss der aeusseren Leuchte (u, z), zur Klappe hin ueber die Fuge hinaus"""
        zu = MASS['leuchte_unten_z']
        v = [(4877, 799), (4858, 785), (4841, 768), (4827, 750), (4814, 730), (4803, 709), (4797, 687), (4798, 671), (4806, 660), (4820, 654), (4840, 651)]
        o = MASS['leuchte_oben_uz']
        L = glaetten(dicht(np.r_[o, v, [(4870, zu), (5300, zu)]], 3), 2.5)
        return np.r_[L, [(5300, o[0, 1])]]


def glaetten(L, s):
    """Linienzug glaetten, Enden fest"""
    a = np.linspace(0, 1, len(L))[:, None]
    g = L[0] * (1 - a) + L[-1] * a
    q = L - g
    q = np.r_[-q[:0:-1], q, -q[-2::-1]]
    return gaussian_filter1d(q, s, axis=0)[len(L) - 1 : 2 * len(L) - 1] + g


if __name__ == '__main__':
    se = baue(False)
    h = Heckform(se)
    print('M', round(h.uM), round(h.zM), h.p(h.uM, h.zM).round(1))
    b = h.bogen()
    print('K', b[-1].round(1), h.p(*b[-1]).round(1))
    k = h.klappenfuge()
    print('Klappe', k[::12].round(0).tolist())
    u = h.u_y(k[:, 0], k[:, 1])
    print('u', u[::12].round(0).tolist())
    for z in (620, 700, 800, 870, 900):
        q = np.array([4850, 4900, 4950, 5000, 5050, 5100, 5150, 5250, 5400, 5716.0])
        print(z, h.h(q, z).round(1).tolist())
