# Freie Raumkurve P(t) aus Linienzügen mehrerer Fotos. Abstand Messpunkt -> projizierte Kurve, dadurch deckt die Kurve alle Messungen ab.
from k3 import *

M = np.array([1, -1, 1.0])


def naechst(p, q):
    P0 = q[:-1]
    d = q[1:] - P0
    l2 = (d**2).sum(1) + 1e-12
    t = np.clip(((p[:, None] - P0[None]) * d[None]).sum(-1) / l2, 0, 1)
    f = P0[None] + t[..., None] * d[None]
    e = p[:, None] - f
    D = (e**2).sum(-1)
    i = D.argmin(1)
    return e[np.arange(len(p)), i]


def frei(obs, start, K=8, N=120, glatt=0.02, name='', prior=None, verb=True, laenge=0.0004, J=36, start_auto=None, **kw):
    if start_auto:
        a, b = start_auto
        X = tri_kurve(obs[a], obs[b], a, b)[:, :3]
        X = X[~np.isnan(X[:, 0])]
        start = X
    st = np.array(start, float)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(st, axis=0), axis=1))]
    d /= d[-1]
    t = np.linspace(0, 1, N)
    B, kn = basis(t, 0, 1, K)
    n = B.shape[1]
    X0 = np.stack([np.interp(t, d, st[:, i]) for i in range(3)], 1)
    c0 = np.linalg.lstsq(np.r_[B, np.diff(np.eye(n), 2, axis=0) * 0.3], np.r_[X0, np.zeros((n - 2, 3))], rcond=None)[0]
    D2 = np.diff(np.eye(n), 2, axis=0)
    S_ = {m: L[np.linspace(0, len(L) - 1, J).round().astype(int)] for m, L in obs.items()}

    def f(v, full=False):
        c = v.reshape(-1, 3)
        P = B @ c
        r = []
        info = {}
        for m, L in S_.items():
            q = proj('front' if m == 'frontL' else m, P * M if m == 'frontL' else P)
            e = naechst(L, q)
            info[m] = np.linalg.norm(e, axis=1)
            r.append(e.ravel() * np.sqrt(12 / J) * 2)
        r.append((D2 @ c).ravel() * glatt)
        seg = np.linalg.norm(np.diff(P, axis=0), axis=1)
        r.append((seg - seg.mean()) * 0.02)
        r.append(seg * laenge * np.sqrt(N))
        for i, p, s in prior or []:
            r.append((P[i] - np.array(p)) / s)
        return (P, info) if full else np.concatenate(r)

    s = least_squares(f, c0.ravel(), loss='soft_l1', max_nfev=120)
    P, info = f(s.x, True)
    if verb:
        print(
            f'{name:10s}',
            {m: round(float(np.sqrt((e**2).mean())), 2) for m, e in info.items()},
            'Laenge',
            round(float(np.linalg.norm(np.diff(P, axis=0), axis=1).sum())),
        )
    return P


def lauf(jobs):
    from concurrent.futures import ProcessPoolExecutor

    with ProcessPoolExecutor(4) as ex:
        return dict(ex.map(_eins, jobs))


def _eins(j):
    k, obs, start, K, kw = j
    return k, frei(obs, start, K, name=k, **kw)


if __name__ == '__main__':
    R = lade('linien3')
    R.update(lade('linien4'))
    p = json.load(open(ORT + '/punkte3d.json'))['punkte']
    ob = lambda k, ohne=(): {n: R[(kk, n)] for (kk, n) in R if kk == k and n not in ohne}

    def zus(*ks):
        o = {}
        for k in ks:
            for n, L in ob(k).items():
                o[n] = np.r_[o[n], L] if n in o else L
        return o

    J = [
        ('haube', ob('haube'), [p['haube_hinten'], (-300, -760, 800), (100, -740, 740), p['haube_licht']], 8, {}),
        ('licht_o', ob('licht_o'), [p['haube_licht'], p['blinker_oben'], (600, -450, 615), (630, -370, 580), p['licht_innen']], 9, {}),
        ('licht_a', ob('licht_a'), [p['haube_licht'], (460, -730, 620), (440, -750, 570), (430, -755, 540)], 6, {}),
        (
            'licht_u',
            ob('licht_u'),
            [p['licht_innen'], (625, -420, 530), (600, -500, 535), (560, -580, 520), (500, -680, 520), (440, -745, 530)],
            16,
            dict(glatt=0.003, J=60),
        ),
        ('fuge', zus('fuge_a', 'fuge_b'), [p['stoss_ecke'], (360, -810, 480), p['streif_u'], (540, -640, 480), p['haube_stoss']], 10, {}),
        ('fuge_c', ob('fuge_c'), [p['haube_stoss'], (700, -150, 475), (715, 0, 473), (700, 150, 475), np.array(p['haube_stoss']) * M], 8, {}),
        ('nut', ob('nut'), [(340, -850, 440), (480, -760, 440), (620, -590, 440), (700, -400, 440), (735, -250, 440)], 8, {}),
        (
            'nebel_o',
            ob('nebel_o'),
            [(655, -440, 250), (650, -480, 320), (600, -600, 335), (560, -690, 310), (545, -720, 270)],
            12,
            dict(glatt=0.004, J=50),
        ),
        ('lippe', ob('lippe'), [(570, -720, 215), (640, -620, 200), (690, -480, 195), (730, -300, 195), (760, -100, 195), (765, 0, 195)], 9, {}),
        ('splitter', ob('splitter'), [(500, -790, 150), (580, -690, 150), (640, -560, 150), (660, -480, 150)], 5, {}),
        ('split_e', ob('split_e'), [(660, -440, 145), (655, -440, 185)], 2, dict(glatt=0.1)),
        ('seitkante', ob('seitkante'), [(320, -850, 230), (430, -830, 230), (520, -780, 230)], 4, {}),
        ('bogen_st', ob('bogen_st'), [(380, -850, 130), (360, -850, 250), (300, -850, 460)], 5, {}),
        ('gitter_o', ob('gitter_o'), [(730, -300, 335), (715, -390, 335), (710, -410, 300)], 6, {}),
        ('gitter_s', ob('gitter_s'), [(710, -410, 310), (720, -380, 240), (735, -340, 215)], 5, {}),
    ]
    O = lauf(J)
    for k, P in O.items():
        print(k)
        print(P[::13].round(0).astype(int).tolist())
    sichere('front3d', O)
