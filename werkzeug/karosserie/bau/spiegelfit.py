# Spiegelgehaeuse aus den Umrissen in drei Fotos
from daten import *
from scipy.optimize import least_squares

UM = dict(
    seite=[
        (864.3, 1601),
        (865, 1592),
        (867.5, 1587),
        (871, 1582.5),
        (876, 1580),
        (884, 1579),
        (894, 1579),
        (903, 1581),
        (911, 1585),
        (917, 1590),
        (921, 1595),
        (923.5, 1600),
        (920, 1605),
        (913, 1609.5),
        (905, 1613),
        (896, 1615.5),
        (885, 1616.5),
        (874, 1615.5),
        (867, 1611),
        (864.5, 1606),
    ],
    dreiviertel=[
        (534.5, 1465),
        (536, 1459),
        (541, 1453),
        (548, 1449),
        (557, 1446.5),
        (567, 1445.5),
        (578, 1446),
        (588, 1449),
        (596, 1453),
        (601, 1458),
        (604.5, 1464),
        (605, 1470),
        (598, 1481),
        (588, 1484),
        (575, 1484.5),
        (562, 1484),
        (550, 1481.5),
        (542, 1477),
        (536.5, 1471),
    ],
    front=[
        (403.3, 1284),
        (404, 1279),
        (408, 1274),
        (414, 1270.5),
        (423, 1268),
        (434, 1267),
        (444, 1267.8),
        (452, 1271),
        (457, 1276),
        (459, 1281),
        (458.5, 1286),
        (440, 1301.5),
        (430, 1301.8),
        (420, 1299.5),
        (411, 1295),
        (405.5, 1290),
    ],
    frontL=[
        (928, 1281),
        (931, 1275),
        (937, 1270),
        (945, 1267),
        (954, 1266),
        (965, 1267.5),
        (974, 1271),
        (981, 1276),
        (985, 1281),
        (986, 1285),
        (984, 1290),
        (978, 1295),
        (969, 1298.5),
        (957, 1300.3),
        (947, 1300.5),
    ],
)


def normalen(L):
    L = np.array(L, float)
    m = L.mean(0)
    t = np.roll(L, -1, 0) - np.roll(L, 1, 0)
    n = np.stack([t[:, 1], -t[:, 0]], 1)
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    return L, n * np.sign(((L - m) * n).sum(1))[:, None]


O_ = {k: normalen(v) for k, v in UM.items()}
TH = np.linspace(0, 2 * np.pi, 49)[:-1]
RH = np.r_[np.linspace(0, 1, 15)[1:]]


def form(p, th=TH, rh=RH, spitze=True):
    xr, yc, zc, ky, kz, L, yn, zn, ex, px = p[:10]
    a = p[10:17]
    c_, s_ = np.cos(th), np.sin(th)
    q = 2 / a[2]
    pw = lambda v: np.sign(v) * np.abs(v) ** q
    ey = pw(c_) * np.where(c_ > 0, a[0], a[3])
    ez = pw(s_) * np.where(s_ > 0, a[1], a[4])
    ez = ez + a[5] * ey / 60 + a[6] * (ey / 90) ** 2
    R = rh[:, None]
    f = np.power(np.clip(1 - R**px, 0, 1), 1 / ex)
    y = yc + ey * R + (yn) * f
    z = zc + ez * R + (zn) * f
    x = xr + ky * (y - yc) * (1 - f) + kz * (z - zc) * (1 - f) + L * f
    return np.stack([x, y, z], -1)


def rest(p):
    P = form(p).reshape(-1, 3)
    o = []
    for k, (L, n) in O_.items():
        q = proj('front' if k == 'frontL' else k, P * ([1, -1, 1] if k == 'frontL' else [1, 1, 1]))
        s = (q @ n.T).max(0)
        o.append((s - (L * n).sum(1)) * (0.4 if k == 'frontL' else 1.0))
    q = np.array(p)
    q0 = P0
    g = np.r_[
        (q[3] - KY) * 200,
        q[4] * 20,
        (q[6] - q0[6]) * 0.02,
        (q[7] - q0[7]) * 0.02,
        (q[8] - 2) * 4,
        (q[9] - 2.2) * 4,
        (q[12] - 2.3) * 4,
        q[15:17] * 0.06,
        (q[1] - q0[1]) * 0.02,
    ]
    return np.r_[np.concatenate(o), g]


# Das Glas schaut nach hinten und leicht zum Fahrer: aussen liegt der Rand weiter hinten.
# Aus den Umrissen allein ist das nicht zu sehen, im Seitenfoto ist vom Glas nichts zu erkennen.
KY = 0.17
P0 = np.array([-975.0, -885, 935, KY, 0, 140, 0, 0, 2, 2.2, 88, 52, 2.3, 95, 52, 0, 0], float)


def form_lade():
    return lade('spiegel')


if __name__ == '__main__':
    r = least_squares(rest, P0, x_scale=np.r_[20, 20, 20, 0.1, 0.1, 20, 20, 20, 0.3, 0.3, np.full(7, 10.0)], loss='soft_l1', f_scale=1.0)
    p = r.x
    e = rest(p)
    i = 0
    for k, (L, n) in O_.items():
        print(k, np.abs(e[i : i + len(L)]).mean().round(2), e[i : i + len(L)].round(1).tolist())
        i += len(L)
    print(p.round(2).tolist())
    P = form(p)
    print(
        'x',
        P[..., 0].min().round(),
        P[..., 0].max().round(),
        'y',
        P[..., 1].min().round(),
        P[..., 1].max().round(),
        'z',
        P[..., 2].min().round(),
        P[..., 2].max().round(),
    )
    sichere('spiegel', p)
    # Fuss und Dreieck
    print(
        'Fuss vorn',
        [tri({'front': a, 'dreiviertel': b}) for a, b in (((459, 1291), (604, 1469)), ((460, 1311), (604, 1488)), ((447, 1290), (603, 1476)))],
    )
    for q in ((887, 1573), (946, 1618), (921, 1600), (905, 1618), (897, 1580)):
        X = plane('seite', np.array([q], float), 1, -705.0)[0]
        print('Dreieck', q, X.round())
    for n, q in (
        ('seite', (563, 1637)),
        ('seite', (637, 1642)),
        ('seite', (585, 1636)),
        ('seite', (619, 1639)),
        ('seite', (600, 1624)),
        ('seite', (600, 1654)),
        ('seite', (568, 1629)),
        ('seite', (568, 1645)),
    ):
        print('Griff', q, plane(n, np.array([q], float), 1, -852.0)[0].round())
