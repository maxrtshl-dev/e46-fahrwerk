# Kameras der Fotos: Fahrzeugsystem x vorn (0 = Vorderachse), y links, z oben, mm; Bildpunkte wie im Foto
import json, numpy as np, os

try:
    import cv2
except ImportError:
    cv2 = None
from mess import ORT, lade, sichere

S = os.path.dirname(ORT)
_k = json.load(open(ORT + '/kal.json'))
CAM = {}
for n, c in _k.items():
    CAM[n] = dict(f=c['f'], R=np.array(c['R']).reshape(3, 3), C=np.array(c['C'], float), size=c['size'])
_p = ORT + '/kamera_mehr.json'
if os.path.exists(_p):
    for n, c in json.load(open(_p)).items():
        CAM[n] = dict(f=c['f'], R=np.array(c['R']).reshape(3, 3), C=np.array(c['C'], float), size=c['size'])


def proj(n, P):
    c = CAM[n]
    q = (np.asarray(P, float) - c['C']) @ c['R'].T
    return np.stack([q[..., 0] / q[..., 2] * c['f'] + c['size'][0] / 2 - 0.5, q[..., 1] / q[..., 2] * c['f'] + c['size'][1] / 2 - 0.5], -1)


def ray(n, p):
    c = CAM[n]
    p = np.asarray(p, float)
    d = np.stack([(p[..., 0] + 0.5 - c['size'][0] / 2) / c['f'], (p[..., 1] + 0.5 - c['size'][1] / 2) / c['f'], np.ones(p.shape[:-1])], -1) @ c['R']
    return c['C'], d / np.linalg.norm(d, axis=-1, keepdims=True)


def plane(n, p, axis, val):
    C, d = ray(n, p)
    t = (val - C[axis]) / d[..., axis]
    return C + t[..., None] * d


def tri(obs):
    # obs: {name:(u,v)} -> Punkt, Restfehler je Strahl mm
    A = np.zeros((3, 3))
    b = np.zeros(3)
    L = []
    for n, p in obs.items():
        C, d = ray(n, np.array(p, float))
        M = np.eye(3) - np.outer(d, d)
        A += M
        b += M @ C
        L.append((n, C, d))
    X = np.linalg.solve(A, b)
    return X, {n: round(float(np.linalg.norm((np.eye(3) - np.outer(d, d)) @ (X - C))), 1) for n, C, d in L}


def foto(n):
    return cv2.imread(f'{S}/foto/{n}.jpg')


def crop(n, x0, y0, x1, y1, z, out, step=50, gamma=0.75, pts=None, lines=None, small=None):
    im = foto(n)
    X, Y = np.meshgrid((np.arange(int((x1 - x0) * z)) + 0.5) / z + x0 - 0.5, (np.arange(int((y1 - y0) * z)) + 0.5) / z + y0 - 0.5)
    a = cv2.remap(im, X.astype(np.float32), Y.astype(np.float32), cv2.INTER_CUBIC)
    a = np.clip(np.power(a / 255.0, gamma) * 255, 0, 255).astype(np.uint8)
    f = lambda p: (int(round((p[0] - x0 + 0.5) * z)), int(round((p[1] - y0 + 0.5) * z)))
    if step:
        o = a.copy()
        for x in range(-(-x0 // step) * step, x1, step):
            cv2.line(o, f((x, y0)), f((x, y1)), (0, 255, 255), 1)
        for y in range(-(-y0 // step) * step, y1, step):
            cv2.line(o, f((x0, y)), f((x1, y)), (0, 255, 255), 1)
        a = cv2.addWeighted(o, 0.32, a, 0.68, 0)
        for x in range(-(-x0 // step) * step, x1, step):
            cv2.putText(a, str(x), (f((x, y0))[0] + 2, 12), 0, 0.42, (0, 255, 255), 1, cv2.LINE_AA)
        for y in range(-(-y0 // step) * step, y1, step):
            cv2.putText(a, str(y), (2, f((x0, y))[1] - 2), 0, 0.42, (0, 255, 255), 1, cv2.LINE_AA)
    for L, c in lines or []:
        cv2.polylines(a, [np.array([f(p) for p in L], np.int32)], False, c, 1, cv2.LINE_AA)
    for p, c, t in pts or []:
        cv2.circle(a, f(p), 3, c, -1, cv2.LINE_AA)
        cv2.putText(a, t, (f(p)[0] + 4, f(p)[1] - 3), 0, 0.4, c, 1, cv2.LINE_AA)
    cv2.imwrite(out, a)
    return a.shape


def montage(jobs, out, w=380, h=330, cols=4, step=5, gamma=0.8):
    # jobs: (foto,cx,cy,zoom,titel)
    T = []
    for n, cx, cy, z, t in jobs:
        x0 = int(cx - w / z / 2)
        y0 = int(cy - h / z / 2)
        crop(n, x0, y0, x0 + int(w / z) + 1, y0 + int(h / z) + 1, z, S + '/_m.png', step=step if z >= 5 else step * 2, gamma=gamma)
        a = cv2.imread(S + '/_m.png')
        a = a[:h, :w]
        b = np.zeros((h + 18, w + 4, 3), np.uint8)
        b[18 : 18 + a.shape[0], : a.shape[1]] = a
        cv2.putText(b, f'{t} {n}', (3, 13), 0, 0.45, (255, 255, 255), 1, cv2.LINE_AA)
        T.append(b)
    while len(T) % cols:
        T.append(np.zeros_like(T[0]))
    cv2.imwrite(out, np.vstack([np.hstack(T[i : i + cols]) for i in range(0, len(T), cols)]))
