"""Nahverdeckung je Punkt: wie viel Himmel sieht der Punkt, wenn nur Bauteile im Umkreis zählen?

Große Schatten rechnet die App zur Laufzeit. Fugen, Lampeninneres und Gitter sind dafür zu klein,
deshalb steht ihr Anteil fest in der Datei (1. Zusatzwert). Der 2. Zusatzwert ist das ungefähre
Gesamtlicht mit Rädern und Boden; er steuert nur, wo der Vereinfacher Punkte behalten muss.
"""

import json
import sys

import numpy as np
import trimesh
from trimesh.ray.ray_pyembree import RayMeshIntersector

DURCHSICHTIG = {"glas", "klar", "linse"}
# Blanke Schalen werfen sich das Licht gegenseitig zu: ihre Tiefe macht sie kaum dunkler
BLANK = {"reflektor", "trichter", "fernschale", "blinkerglas", "nebelspiegel"}
# Gitterstaebe stehen frei vor einem dunklen Loch; die Zierfuge liegt als Streifen auf dem Blech und wirft nichts
FREI = {"gitter": 0.55}
FLACH = {"nut"}
REICHWEITE = 90.0
STRAHLEN = 256


def lies(pfad):
    b = open(pfad, "rb").read()
    n = int(np.frombuffer(b, "<u4", 1)[0])
    return json.loads(b[4 : 4 + n]), bytearray(b[4 + n :]), b[: 4 + n]


def richtungen(n):
    i = np.arange(n) + 0.5
    r = np.sqrt(i / n)
    a = i * np.pi * (3 - np.sqrt(5))
    return np.c_[r * np.cos(a), r * np.sin(a), np.sqrt(1 - r * r)]


def raeder(P, F):
    """Vier Walzen anstelle der Räder: ihr Schatten im Radhaus und am Boden zählt mit"""
    for x, z, b, y in ((0, 304, 225, 737), (-2725, 301, 245, 742)):
        for s in (-1, 1):
            w = trimesh.creation.cylinder(radius=316, height=b, sections=48)
            w.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, [1, 0, 0]))
            w.apply_translation([x, s * y, z])
            F = np.vstack([F, w.faces + len(P)])
            P = np.vstack([P, w.vertices])
    return P, F


def main(pfad):
    kopf, daten, vorn = lies(pfad)
    kopf = kopf["teile"]
    P, N, F, o = [], [], [], 0
    for k in kopf:
        p = np.frombuffer(daten, "<f4", k["n"] * 3, k["ab"]).reshape(-1, 3)
        n = np.frombuffer(daten, "<f4", k["n"] * 3, k["ab"] + k["n"] * 12).reshape(-1, 3)
        P.append(p)
        N.append(n)
        if k["stoff"] not in DURCHSICHTIG and k["name"] not in FLACH:
            F.append(np.frombuffer(daten, "<u4", k["f"] * 3, k["ab"] + k["n"] * 32).reshape(-1, 3).astype(np.int64) + o)
        o += k["n"]
    P = np.vstack(P).astype(float)
    N = np.vstack(N).astype(float)
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
    netz = RayMeshIntersector(trimesh.Trimesh(P, np.vstack(F), process=False))
    ganz = RayMeshIntersector(trimesh.Trimesh(*raeder(P, np.vstack(F)), process=False))
    h = np.where(np.abs(N[:, :1]) > 0.8, [[0.0, 1, 0]], [[1.0, 0, 0]])
    T = np.cross(N, h)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    B = np.cross(N, T)
    offen = np.zeros(len(P))
    licht = np.zeros(len(P))
    start = P + N * 0.35
    # Alle Punkte nehmen dieselben Richtungen: Nachbarn rauschen dann nicht gegeneinander
    for x, y, z in richtungen(STRAHLEN):
        D = T * x + B * y + N * z
        # Die Strahlenbibliothek rechnet in einem eigenen Massstab, erst die Teilung ergibt Millimeter
        t = netz._scene.run(start.astype(np.float32), D.astype(np.float32), query="DISTANCE") / netz._scale
        offen += np.clip(t / REICHWEITE, 0, 1) ** 0.75
        t = ganz._scene.run((start + N * 1.5).astype(np.float32), D.astype(np.float32), query="DISTANCE")
        frei = t > 5000
        licht += frei * np.where(D[:, 2] > 0, 0.55 + 0.45 * D[:, 2], 0.3)
    offen /= STRAHLEN
    licht /= STRAHLEN
    o = 0
    for k in kopf:
        uv = np.zeros((k["n"], 2), "<f4")
        m = 0.55 if k["stoff"] in BLANK else FREI.get(k["stoff"], 0.0)
        uv[:, 0] = m + (1 - m) * offen[o : o + k["n"]]
        uv[:, 1] = licht[o : o + k["n"]]
        a = k["ab"] + k["n"] * 24
        daten[a : a + k["n"] * 8] = uv.tobytes()
        o += k["n"]
    open(pfad, "wb").write(vorn + bytes(daten))
    print(
        "Nahverdeckung",
        len(P),
        "Punkte, Mittel",
        round(float(offen.mean()), 3),
        "Quantile",
        np.quantile(offen, [0.02, 0.1, 0.5, 0.9]).round(2).tolist(),
    )


if __name__ == "__main__":
    main(sys.argv[1])
