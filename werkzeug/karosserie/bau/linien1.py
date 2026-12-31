from spur import *

G = {
    'seite': {
        'tuer_v1': [(957.5, 1626), (968, 1636), (976, 1650), (982.6, 1668), (986.5, 1690), (988.5, 1715), (989, 1744)],
        'tuer_v2': [(987, 1758), (986, 1780), (982, 1805), (977.5, 1829)],
        'tuer_h1': [(569, 1605), (562, 1612), (556, 1624), (553.4, 1637), (551.5, 1660), (552, 1690), (555, 1718)],
        'tuer_h2': [(557, 1732), (564, 1757), (572, 1782), (579, 1800), (587, 1809)],
    },
    'dreiviertel': {
        'tuer_v1': [(649, 1502), (647, 1522), (645.8, 1542), (644.5, 1580), (643.8, 1620)],
        'tuer_v2': [(641, 1637), (640.5, 1665), (639.5, 1690), (636.5, 1710)],
        'tuer_h1': [(405, 1457), (396, 1464), (389, 1472)],
        'tuer_h1b': [(379, 1500), (376, 1520), (375, 1540), (374.5, 1554)],
        'tuer_h2': [(375, 1568), (376.5, 1585), (380.5, 1605), (386, 1626), (391.5, 1639)],
    },
    'nah': {
        'tuer_v1': [(310, 1290), (313, 1320), (314.5, 1356), (314, 1400), (313.5, 1450), (312.8, 1494)],
        'tuer_v2': [(305.5, 1520), (302, 1560), (297, 1610), (289, 1660)],
    },
}
if __name__ == '__main__':
    R = {}
    for n, D in G.items():
        for k, L in D.items():
            R[(n, k)], q = spur(n, L, 'tal' if (n, k) != ('dreiviertel', 'tuer_h2') else 'grat')
            print(n, k, len(R[(n, k)]), q.mean().round(2))
    zeig('seite', 930, 1610, 1010, 1850, 5, S + '/probe/l1.png', [(R[('seite', k)], (0, 0, 255)) for k in ('tuer_v1', 'tuer_v2')])
    zeig('seite', 530, 1590, 620, 1830, 5, S + '/probe/l2.png', [(R[('seite', k)], (0, 0, 255)) for k in ('tuer_h1', 'tuer_h2')])
    zeig('dreiviertel', 610, 1490, 680, 1730, 5, S + '/probe/l3.png', [(R[('dreiviertel', k)], (0, 0, 255)) for k in ('tuer_v1', 'tuer_v2')])
    zeig(
        'dreiviertel',
        350,
        1440,
        430,
        1660,
        5.4,
        S + '/probe/l4.png',
        [(R[('dreiviertel', k)], (0, 0, 255)) for k in ('tuer_h1', 'tuer_h1b', 'tuer_h2')],
    )
    zeig('nah', 250, 1270, 360, 1700, 2.8, S + '/probe/l5.png', [(R[('nah', k)], (0, 0, 255)) for k in ('tuer_v1', 'tuer_v2')])
    I = [cv2.imread(f'{S}/probe/l{i}.png') for i in range(1, 6)]
    h = 1200
    cv2.imwrite(S + '/probe/l.png', np.hstack([cv2.resize(i, (int(i.shape[1] * h / i.shape[0]), h)) for i in I]))
    for a, b in (('seite', 'dreiviertel'), ('seite', 'nah'), ('dreiviertel', 'nah')):
        for k in ('tuer_v1', 'tuer_v2'):
            X = tri_kurve(R[(a, k)], R[(b, k)], a, b)
            print(a, b, k)
            print(X[:: max(1, len(X) // 9)].round(1))
    for k, kb in (('tuer_h1', 'tuer_h1'), ('tuer_h1', 'tuer_h1b'), ('tuer_h2', 'tuer_h2')):
        X = tri_kurve(R[('seite', k)], R[('dreiviertel', kb)], 'seite', 'dreiviertel')
        X = X[~np.isnan(X[:, 0])]
        print(k, kb)
        print(X[:: max(1, len(X) // 7)].round(1))
