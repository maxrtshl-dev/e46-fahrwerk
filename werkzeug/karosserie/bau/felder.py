# Blechfelder der Seite in (u,z): Fugen, Oeffnungen, Felder
from rahmen import *
from netzbau import *

n_ = lambda L, m, a=0, b=1: L[np.linspace(a * (len(L) - 1), b * (len(L) - 1), m).round().astype(int)]


def lin(L):
    return LineString(np.asarray(L, float))


def verl(L, a=0, b=0):
    L = np.asarray(L, float)
    if a:
        d = L[0] - L[min(3, len(L) - 1)]
        L = np.r_[[L[0] + d / np.linalg.norm(d) * a], L]
    if b:
        d = L[-1] - L[-min(4, len(L))]
        L = np.r_[L, [L[-1] + d / np.linalg.norm(d) * b]]
    return L


class Felder:
    def __init__(s, se):
        s.se = se
        F = lad('front3d')
        R7 = lad('linien7')
        T3 = lad('tuer3d')
        hf = lambda u, z: h_voll(se, u, z)
        s.hf = hf
        s.f = lambda u, z: ort(u, hf(u, z), z)
        uz = lambda X: np.c_[uh(X)[0], np.asarray(X)[:, 2]]
        auf = lambda n, p: (lambda X, u: np.c_[u, X[:, 2]])(*auf_h(n, p, hf))
        # Tuerfuge vorn: aus Tabelle beider Fotopaare geglaettet
        V = np.array(
            [
                (-718, -758, 837),
                (-697, -782, 824),
                (-676, -805, 794),
                (-660, -821, 760),
                (-650, -831, 722),
                (-643, -839, 684),
                (-639, -844, 645),
                (-636, -846, 606),
                (-634, -847, 566),
                (-633, -848, 526),
                (-636, -851, 450),
                (-638, -849, 427),
                (-640, -847, 405),
                (-642, -844, 382),
                (-645, -841, 359),
                (-648, -837, 337),
                (-652, -834, 314),
                (-656, -832, 292),
                (-660, -834, 270),
                (-663, -829, 247),
            ],
            float,
        )
        H = np.array(
            [
                (-1915, -788, 878),
                (-1928, -794, 865),
                (-1936, -805, 852),
                (-1943, -813, 837),
                (-1946, -818, 829),
                (-1956, -835, 782),
                (-1958, -847, 722),
                (-1956, -853, 678),
                (-1951, -855, 633),
                (-1945, -859, 590),
                (-1941, -858, 567),
                (-1924, -869, 495),
                (-1916, -870, 465),
                (-1907, -867, 435),
                (-1897, -865, 405),
                (-1887, -860, 375),
                (-1875, -856, 345),
                (-1863, -850, 315),
                (-1845, -853, 291),
            ],
            float,
        )
        s.tv = glattlinie(uz(V), 80, 2)
        s.th = glattlinie(uz(H), 80, 2)
        s.haube = uz(np.r_[[(-611, -731, 855)], F['haube'][F['haube'][:, 0] > -560]])
        s.haube = glattlinie(s.haube, 120, 3)
        # Scheinwerfer aussen: vom Haubenende um die Ecke nach unten
        s.licht = uz(
            np.array(
                [
                    (480, -680, 641),
                    (463, -723, 640),
                    (436, -745, 624),
                    (415, -762, 606),
                    (402, -776, 580),
                    (394, -785, 556),
                    (392, -790, 540),
                    (397, -790, 528),
                    (410, -782, 518),
                    (424, -772, 512),
                ],
                float,
            )
        )
        fg = F['fuge']
        fg = fg[fg[:, 0] < 425]
        s.fug = glattlinie(
            np.r_[
                uz(fg[-1:]),
                np.c_[
                    np.linspace(uz(fg[-1:])[0, 0], ux(296), 20)[1:],
                    np.interp(np.linspace(uz(fg[-1:])[0, 0], ux(296), 20)[1:], [850, 960, 1010, 1060, 1130], [479.5, 480, 476, 467, 452]),
                ],
            ],
            60,
            2,
        )
        s.zo = se.zo
        s.zu = se.zu

        def bog(b, a0, a1, n=90, dr=0):
            a = np.linspace(a0, a1, n)
            r = b.r(np.clip(a, b.a0, b.a1)) + dr
            x = b.cx + r * np.cos(np.radians(a))
            z = b.cz + r * np.sin(np.radians(a))
            return np.c_[ux(x), z]

        s.bv = bog(se.bv, 20, 188)
        s.bh = bog(se.bh, -20, 186)
        s.heckfuge = glattlinie(auf('seite', n_(R7[('fuge_h', 'seite')], 20)), 80, 3)
        s.lv = glattlinie(auf('seite', n_(R7[('leuchte_v', 'seite')], 24)), 60, 2)
        s.lu = auf('seite', n_(R7[('leuchte_u', 'seite')], 10))
        s.tank = auf('seite', n_(R7[('tank', 'seite')], 60)[:-1])
        s.dlo = None


if __name__ == '__main__':
    se = baue(False)
    f = Felder(se)
    r = lambda a: np.round(a).astype(int).tolist()
    for k in ('tv', 'th', 'haube', 'licht', 'fug', 'heckfuge', 'lv', 'lu'):
        print(k, r(n_(getattr(f, k), 9)))
    print('tank', r(n_(f.tank, 8)))
    import matplotlib

    matplotlib.use('Agg')
    import matplotlib.pyplot as plt

    fig, ax = plt.subplots(figsize=(19, 5))
    u = np.linspace(ux(480), 5230, 300)
    ax.plot(u, f.zo(u), 'k')
    ax.plot(u, f.zu(u), 'k')
    ax.plot(u, se.zs(u), 'b', lw=0.6)
    for k in ('tv', 'th', 'haube', 'licht', 'fug', 'bv', 'bh', 'heckfuge', 'lv', 'lu', 'tank'):
        L = getattr(f, k)
        ax.plot(L[:, 0], L[:, 1], label=k, lw=1)
    ax.set_aspect('equal')
    ax.legend(ncol=6)
    ax.grid(alpha=0.3)
    plt.tight_layout()
    plt.savefig(S + '/probe/felder.png', dpi=80)
