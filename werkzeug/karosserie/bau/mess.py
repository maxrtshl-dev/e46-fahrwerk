"""Messdaten lesen und schreiben (JSON statt pickle, damit man hineinsehen kann)."""

import json
import os

import numpy as np

ORT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "mess"))


def _auf(o):
    if isinstance(o, list):
        return [_auf(v) for v in o]
    if isinstance(o, dict):
        if "feld" in o:
            art = {None: float, "i": int, "b": bool, "u": int}[o.get("art")]
            w = [np.nan if v is None else v for v in o["w"]] if art is float else o["w"]
            return np.array(w, art).reshape(o["feld"])
        if "paare" in o:
            return {_auf(k): _auf(v) for k, v in o["paare"]}
        if "tupel" in o:
            return tuple(_auf(v) for v in o["tupel"])
        return {k: _auf(v) for k, v in o.items()}
    return o


def _zu(o):
    if isinstance(o, np.ndarray):
        if o.dtype.kind == "f":
            return {"feld": list(o.shape), "w": [None if not np.isfinite(v) else round(float(v), 9) for v in o.ravel()]}
        return {"feld": list(o.shape), "w": o.ravel().tolist(), "art": o.dtype.kind}
    if isinstance(o, dict):
        return {"paare": [[_zu(k), _zu(v)] for k, v in o.items()]}
    if isinstance(o, tuple):
        return {"tupel": [_zu(v) for v in o]}
    if isinstance(o, list):
        return [_zu(v) for v in o]
    return o.item() if isinstance(o, np.generic) else o


def lade(name):
    with open(f"{ORT}/{name}.json", encoding="utf-8") as f:
        return _auf(json.load(f))


def sichere(name, o):
    with open(f"{ORT}/{name}.json", "w", encoding="utf-8") as f:
        json.dump(_zu(o), f, separators=(",", ":"))
