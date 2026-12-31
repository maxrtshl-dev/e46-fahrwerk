# Linien in den Fotos nachziehen: grob vorgegeben, dann auf Tal/Grat/Kante eingerastet (dynamische Programmierung)
from cam import *
from scipy.ndimage import map_coordinates, gaussian_filter

_k = json.load(open(ORT + '/kam.json'))
for n, c in _k.items():
    CAM[n] = dict(f=c['f'], R=np.array(c['R']).reshape(3, 3), C=np.array(c['C'], float), size=c['size'])
_g = {}


def grau(n, s=0.7):
    if (n, s) not in _g:
        _g[(n, s)] = gaussian_filter(cv2.cvtColor(foto(n), cv2.COLOR_BGR2GRAY).astype(float), s)
    return _g[(n, s)]


def dicht(L, step=1.5):
    L = np.asarray(L, float)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(L, axis=0), axis=1))]
    t = np.arange(0, d[-1] + 1e-6, step)
    if len(L) >= 4:
        from scipy.interpolate import PchipInterpolator as PC

        return np.stack([PC(d, L[:, 0])(t), PC(d, L[:, 1])(t)], 1)
    return np.stack([np.interp(t, d, L[:, 0]), np.interp(t, d, L[:, 1])], 1)


def spur(n, L, art='tal', breit=4, glatt=1.0, step=1.5, sig=0.7, mittel=5):
    # art: tal = dunkle Linie, grat = helle Linie, kante+ = hell rechts der Laufrichtung, kante- = dunkel rechts
    A = dicht(L, step)
    T = np.gradient(A, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    N = np.stack([-T[:, 1], T[:, 0]], 1)  # rechts der Laufrichtung (Bild y nach unten)
    o = np.arange(-breit, breit + 0.01, 0.25)
    G = grau(n, sig)
    Q = A[:, None] + N[:, None] * o[None, :, None]
    I = map_coordinates(G, [Q[..., 1], Q[..., 0]], order=3, mode='nearest')
    if art == 'tal':
        k = -(
            I
            - 0.5
            * (
                map_coordinates(G, [(Q + N[:, None] * 2)[..., 1], (Q + N[:, None] * 2)[..., 0]], order=1, mode='nearest')
                + map_coordinates(G, [(Q - N[:, None] * 2)[..., 1], (Q - N[:, None] * 2)[..., 0]], order=1, mode='nearest')
            )
        )
    elif art == 'grat':
        k = I - 0.5 * (
            map_coordinates(G, [(Q + N[:, None] * 2)[..., 1], (Q + N[:, None] * 2)[..., 0]], order=1, mode='nearest')
            + map_coordinates(G, [(Q - N[:, None] * 2)[..., 1], (Q - N[:, None] * 2)[..., 0]], order=1, mode='nearest')
        )
    else:
        k = np.gradient(I, axis=1) * 4 * (1 if art == 'kante+' else -1)
    k = k / (np.percentile(np.abs(k), 95) + 1e-6)
    co = -k + 0.04 * (o / breit) ** 2
    m = len(o)
    D = co[0].copy()
    B = []
    ds = np.abs(np.arange(m)[:, None] - np.arange(m)[None])
    pen = glatt * 0.12 * ds**2
    for i in range(1, len(A)):
        Z = D[None] + pen
        j = Z.argmin(1)
        B.append(j)
        D = co[i] + Z[np.arange(m), j]
    j = int(D.argmin())
    J = [j]
    for b in B[::-1]:
        j = int(b[j])
        J.append(j)
    J = np.array(J[::-1])
    off = o[J]
    if mittel > 1:
        off = np.convolve(np.pad(off, mittel // 2, mode='edge'), np.ones(mittel) / mittel, 'valid')
    return A + N * off[:, None], k[np.arange(len(A)), J]


def zeig(n, x0, y0, x1, y1, z, out, Ls, step=0):
    crop(n, x0, y0, x1, y1, z, out, step=step, gamma=0.75, lines=Ls)


def tri_kurve(A, B, na, nb):
    # Kurve A in Foto na, Kurve B in Foto nb: Epipolarschnitt -> 3D-Punkte
    Ca, da = ray(na, A)
    out = []
    for d in da:
        # Strahl als Linie in nb
        ts = np.linspace(2500, 9000, 200) if na != 'nah' else np.linspace(1500, 7000, 200)
        q = proj(nb, Ca + d * ts[:, None])
        best = None
        # Schnitt der Linienzüge
        P0 = q[:-1]
        P1 = q[1:]
        ql = np.stack([q[0], q[-1]])
        u = ql[1] - ql[0]
        nn = np.array([-u[1], u[0]]) / np.linalg.norm(u)
        s = (B - ql[0]) @ nn
        i = np.where(s[:-1] * s[1:] <= 0)[0]
        if len(i) == 0:
            out.append([np.nan] * 4)
            continue
        i = i[0]
        w = s[i] / (s[i] - s[i + 1] + 1e-12)
        p = B[i] * (1 - w) + B[i + 1] * w
        X, e = tri({na: proj(na, Ca + d * 4000), nb: p})
        ang = abs((B[min(i + 1, len(B) - 1)] - B[max(i, 0)]) @ nn) / np.linalg.norm(B[i + 1] - B[i])
        out.append([*X, ang])
    return np.array(out)
