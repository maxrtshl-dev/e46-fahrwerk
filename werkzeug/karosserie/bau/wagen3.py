# Front: Schuerze, Scheinwerfer, Nieren
from lampen import *
from lampen import _r
from nieren import Nieren, marke
from profil import *
from schuerze import Schuerze


class Wagen3(Lampen, Nieren, Schuerze):
    pass


if __name__ == '__main__':
    import sys
    from ausgabe import schreibe
    import time

    t = time.time()
    w = Wagen3()
    for k in ('seite', 'rahmen', 'dach', 'haube', 'scheiben', 'fenster', 'schuerze', 'nieren', 'plakette', 'scheinwerfer'):
        getattr(w, k)()
        print(k, round(time.time() - t, 1), end=' ')
    schreibe(w.T, (sys.argv + [S + '/roh.bin'])[1])
