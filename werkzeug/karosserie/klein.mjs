// Vereinfacht das Rohnetz des Generators und packt es für die App.
//   node klein.mjs roh.bin ../../public/modell/e46.bin
//
// Aufbau der Zieldatei: u32 Kopflänge | JSON-Kopf | Punkte (meshopt) | Dreiecke (meshopt)
//   Punkt = 12 Byte: x, y, z als u16 über die Hüllbox | Nahverdeckung u16 | Normale oktaedrisch 2 × i16
//   Dreiecke liegen nach Stoff sortiert, durchsichtige zuletzt.
import { readFileSync, writeFileSync } from "node:fs";
import { MeshoptEncoder } from "meshoptimizer";

const [, , ein, aus, ...rest] = process.argv;
const opt = Object.fromEntries(rest.map((a) => a.split("=")));
await MeshoptEncoder.ready;

const buf = readFileSync(ein);
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const hl = new Uint32Array(ab, 0, 1)[0];
const { teile: kopf, linien } = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 4, hl)));
const o0 = 4 + hl;

const DURCH = ["glas", "linse", "klar"];
/**
 * Zulässige Abweichung je Stoff: Lage in mm, Normale in Grad, Licht (0…1), längste Kante in mm.
 * Geprüft wird an jedem Punkt des Rohnetzes, nicht im Mittel.
 */
const GUETE = {
  lack: [0.25, 1.3, 0.06, 90],
  glas: [0.4, 1.2, 0.09, 110],
  schwarzglas: [0.4, 2, 0.1, 110],
  klar: [0.25, 2.5, 0.12, 60],
  reflektor: [0.3, 5, 0.14, 40],
  nebelspiegel: [0.3, 5, 0.14, 40],
  trichter: [0.3, 4, 0.12, 40],
  fernschale: [0.3, 4, 0.12, 40],
  blinkerglas: [0.35, 4, 0.1, 40],
  gehaeuse: [0.3, 4, 0.12, 60],
  chrom: [0.25, 5, 0.12, 60],
  rueckrot: [0.3, 3, 0.1, 60],
  rueckklar: [0.3, 3, 0.1, 60],
  leder: [1.6, 9, 0.14, 120],
  innen: [1.6, 9, 0.14, 160],
  himmel: [2, 6, 0.14, 160],
  unten: [2, 6, 0.12, 160],
  radhaus: [1.2, 7, 0.1, 90],
  schwarz: [0.4, 6, 0.12, 110],
  gummi: [0.35, 7, 0.14, 110],
  gitter: [0.5, 14, 0.2, 60],
};
const mal = +(opt.mal ?? 1);

const teile = kopf.map((k) => {
  const p = new Float32Array(ab.slice(o0 + k.ab, o0 + k.ab + k.n * 12));
  const n = new Float32Array(ab.slice(o0 + k.ab + k.n * 12, o0 + k.ab + k.n * 24));
  const uv = new Float32Array(ab.slice(o0 + k.ab + k.n * 24, o0 + k.ab + k.n * 32));
  const f = new Uint32Array(ab.slice(o0 + k.ab + k.n * 32, o0 + k.ab + k.n * 32 + k.f * 12));
  return { ...k, p, n, uv, f };
});

/** Gleiche Punkte (Ort, Normale, Verdeckung) zusammenlegen, damit der Vereinfacher Nachbarn erkennt. */
function verschweissen(t) {
  const map = new Map();
  const nach = new Uint32Array(t.n.length / 3);
  const P = [];
  const N = [];
  const A = [];
  const L = [];
  for (let i = 0; i < nach.length; i++) {
    const k = [0, 1, 2].map((c) => Math.round(t.p[i * 3 + c] * 100)).join() + "|" + [0, 1, 2].map((c) => Math.round(t.n[i * 3 + c] * 200)).join();
    let j = map.get(k);
    if (j === undefined) {
      j = P.length / 3;
      map.set(k, j);
      P.push(t.p[i * 3], t.p[i * 3 + 1], t.p[i * 3 + 2]);
      const l = Math.hypot(t.n[i * 3], t.n[i * 3 + 1], t.n[i * 3 + 2]) || 1;
      N.push(t.n[i * 3] / l, t.n[i * 3 + 1] / l, t.n[i * 3 + 2] / l);
      A.push(t.uv[i * 2]);
      L.push(t.uv[i * 2 + 1]);
    }
    nach[i] = j;
  }
  const F = [];
  for (let i = 0; i < t.f.length; i += 3) {
    const [a, b, c] = [nach[t.f[i]], nach[t.f[i + 1]], nach[t.f[i + 2]]];
    if (a !== b && b !== c && a !== c) F.push(a, b, c);
  }
  return { ...t, p: new Float32Array(P), n: new Float32Array(N), ao: new Float32Array(A), li: new Float32Array(L), f: new Uint32Array(F) };
}

/**
 * Kantenkollaps mit Prüfung an allen weggefallenen Punkten: Jeder Punkt des Rohnetzes merkt sich,
 * auf welchem Dreieck er liegt. Ein Punkt darf nur verschwinden, wenn danach alle betroffenen
 * Punkte in Lage, Normale und Licht noch innerhalb der Grenzen liegen. So entstehen keine
 * dunklen Keile neben den Fugen und keine Dellen in der Spiegelung.
 */
function verkleinern(t0) {
  const t = verschweissen(t0);
  const [em, eg, el, lang] = (GUETE[t.stoff] ?? [0.4, 4, 0.12, 110]).map((v) => v * mal);
  const en = (eg * Math.PI) / 180;
  const n = t.p.length / 3;
  const { p, n: nor, ao, li } = t;
  const F = Array.from({ length: t.f.length / 3 }, (_, i) => [t.f[i * 3], t.f[i * 3 + 1], t.f[i * 3 + 2]]);
  const an = Array.from({ length: n }, () => []); // Dreiecke je Punkt
  F.forEach((f, i) => f.forEach((v) => an[v].push(i)));
  const drauf = F.map(() => []); // weggefallene Punkte je Dreieck
  const weg = new Uint8Array(n);
  // Randpunkte: Kanten mit nur einem Dreieck
  const rand = new Uint8Array(n);
  const kanten = new Map();
  for (const [a, b, c] of F) for (const [x, y] of [[a, b], [b, c], [c, a]]) { const k = x < y ? x * n + y : y * n + x; kanten.set(k, (kanten.get(k) ?? 0) + 1); }
  for (const [k, m] of kanten) if (m === 1) { rand[Math.floor(k / n)] = 1; rand[k % n] = 1; } else if (m > 2) { rand[Math.floor(k / n)] = 2; rand[k % n] = 2; }
  const nachbarn = (u) => { const s = new Set(); for (const f of an[u]) for (const v of F[f]) if (v !== u) s.add(v); return s; };
  const istRand = (a, b) => { let m = 0; for (const f of an[a]) if (F[f].includes(b)) m++; return m === 1; };
  const kreuz = (a, b, c) => {
    const [ux, uy, uz] = [p[b * 3] - p[a * 3], p[b * 3 + 1] - p[a * 3 + 1], p[b * 3 + 2] - p[a * 3 + 2]];
    const [vx, vy, vz] = [p[c * 3] - p[a * 3], p[c * 3 + 1] - p[a * 3 + 1], p[c * 3 + 2] - p[a * 3 + 2]];
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  };
  const len2 = (a, b) => (p[a * 3] - p[b * 3]) ** 2 + (p[a * 3 + 1] - p[b * 3 + 1]) ** 2 + (p[a * 3 + 2] - p[b * 3 + 2]) ** 2;
  const bary = [0, 0, 0];
  /** nächster Punkt auf dem Dreieck; Gewichte in bary, liefert Abstand² */
  function nah(q, a, b, c) {
    const A = a * 3, B = b * 3, C = c * 3, Q = q * 3;
    const abx = p[B] - p[A], aby = p[B + 1] - p[A + 1], abz = p[B + 2] - p[A + 2];
    const acx = p[C] - p[A], acy = p[C + 1] - p[A + 1], acz = p[C + 2] - p[A + 2];
    const apx = p[Q] - p[A], apy = p[Q + 1] - p[A + 1], apz = p[Q + 2] - p[A + 2];
    const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
    let v, w;
    const g = abx * abx + aby * aby + abz * abz, h = acx * acx + acy * acy + acz * acz, m = abx * acx + aby * acy + abz * acz;
    const det = g * h - m * m || 1e-12;
    v = (h * d1 - m * d2) / det; w = (g * d2 - m * d1) / det;
    if (v < 0 || w < 0 || v + w > 1) {
      // auf die Kanten klemmen
      let best = Infinity, bv = 0, bw = 0;
      const pruef = (v1, w1) => { const x = apx - abx * v1 - acx * w1, y = apy - aby * v1 - acy * w1, z = apz - abz * v1 - acz * w1, d = x * x + y * y + z * z; if (d < best) { best = d; bv = v1; bw = w1; } };
      const k = (x) => Math.min(1, Math.max(0, x));
      pruef(k(d1 / (g || 1e-12)), 0); pruef(0, k(d2 / (h || 1e-12)));
      const s = k((d2 - d1 + g - m) / (g + h - 2 * m || 1e-12)); pruef(1 - s, s);
      v = bv; w = bw; bary[0] = 1 - v - w; bary[1] = v; bary[2] = w; return best;
    }
    const x = apx - abx * v - acx * w, y = apy - aby * v - acy * w, z = apz - abz * v - acz * w;
    bary[0] = 1 - v - w; bary[1] = v; bary[2] = w; return x * x + y * y + z * z;
  }
  /** Größte Abweichung (1 = Grenze) von Punkt q auf den Dreiecken fs; merkt sich das passende. */
  let wo = -1;
  function abweichung(q, fs, limit) {
    let best = Infinity; wo = -1;
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < fs.length; i++) {
      const [a, b, c] = fs[i]; const d = nah(q, a, b, c);
      if (d < best - 1e-9) { best = d; wo = i; b0 = bary[0]; b1 = bary[1]; b2 = bary[2]; }
    }
    let e = Math.sqrt(best) / em;
    if (e > limit) return e;
    const [a, b, c] = fs[wo];
    let x = nor[a * 3] * b0 + nor[b * 3] * b1 + nor[c * 3] * b2, y = nor[a * 3 + 1] * b0 + nor[b * 3 + 1] * b1 + nor[c * 3 + 1] * b2, z = nor[a * 3 + 2] * b0 + nor[b * 3 + 2] * b1 + nor[c * 3 + 2] * b2;
    const l = Math.hypot(x, y, z) || 1;
    x = x / l - nor[q * 3]; y = y / l - nor[q * 3 + 1]; z = z / l - nor[q * 3 + 2];
    e = Math.max(e, Math.hypot(x, y, z) / en);
    if (e > limit) return e;
    e = Math.max(e, Math.abs(ao[a] * b0 + ao[b] * b1 + ao[c] * b2 - ao[q]) / el);
    return Math.max(e, Math.abs(li[a] * b0 + li[b] * b1 + li[c] * b2 - li[q]) / el);
  }
  /** Punkt u auf v ziehen. Liefert Kosten, bei commit auch die Ausführung. */
  function kollaps(u, v, limit) {
    const neu = [], alt = [];
    for (const f of an[u]) {
      alt.push(f);
      if (F[f].includes(v)) continue;
      const g = F[f].map((x) => (x === u ? v : x));
      const [a, b, c] = F[f]; const k0 = kreuz(a, b, c), k1 = kreuz(...g);
      const l0 = Math.hypot(...k0), l1 = Math.hypot(...k1);
      if (l1 < 1e-6) return null;
      if ((k0[0] * k1[0] + k0[1] * k1[1] + k0[2] * k1[2]) < 0.35 * l0 * l1) return null;
      const m = Math.max(len2(g[0], g[1]), len2(g[1], g[2]), len2(g[2], g[0]));
      if (m > lang * lang) return null;
      // Splitter meiden: Höhe gegen längste Kante
      if (l1 / m < 0.045 && l1 / m < 0.7 * (l0 / Math.max(len2(a, b), len2(b, c), len2(c, a)))) return null;
      neu.push(g);
    }
    if (!neu.length) return null;
    let e = abweichung(u, neu, limit);
    if (e > limit) return null;
    const orte = [[u, wo]];
    for (const f of alt) for (const q of drauf[f]) {
      const d = abweichung(q, neu, limit);
      if (d > limit) return null;
      if (d > e) e = d;
      orte.push([q, wo]);
    }
    return { e, neu, alt, orte };
  }
  for (const limit of [0.12, 0.3, 0.55, 0.8, 1, 1]) {
    let viel = 0;
    for (let runde = 0; runde < 4; runde++) {
      let hier = 0;
      for (let u = 0; u < n; u++) {
        if (weg[u] || rand[u] === 2 || !an[u].length) continue;
        let best = null, ziel = -1;
        for (const v of nachbarn(u)) {
          // Randpunkte wandern nur am Rand entlang
          if (rand[u] === 1 && !(rand[v] && istRand(u, v))) continue;
          const k = kollaps(u, v, best ? Math.min(limit, best.e) : limit);
          if (k && (!best || k.e < best.e)) { best = k; ziel = v; }
        }
        if (!best) continue;
        // gemeinsame Nachbarn: sonst entstehen doppelte Dreiecke
        const nu = nachbarn(u); let gem = 0; for (const x of nachbarn(ziel)) if (nu.has(x)) gem++;
        if (gem > (rand[u] === 1 && istRand(u, ziel) ? 1 : 2)) continue;
        for (const f of best.alt) { for (const x of F[f]) if (x !== u) an[x] = an[x].filter((g) => g !== f); F[f] = null; drauf[f] = []; }
        const id = best.neu.map((g) => { const i = F.length; F.push(g); drauf.push([]); for (const x of g) an[x].push(i); return i; });
        for (const [q, w] of best.orte) drauf[id[w]].push(q);
        an[u] = []; weg[u] = 1; hier++;
      }
      viel += hier;
      if (hier < n * 0.004) break;
    }
  }
  return { ...t, f: Uint32Array.from(F.filter(Boolean).flat()) };
}

const klein = teile.map(verkleinern);
const rang = (s) => (DURCH.includes(s) ? 100 + DURCH.indexOf(s) : s === "lack" ? 0 : 1);
klein.sort((a, b) => rang(a.stoff) - rang(b.stoff) || a.stoff.localeCompare(b.stoff));

// Ein gemeinsamer Punktpuffer; je Stoff ein zusammenhängender Dreiecksbereich
const gruppen = [];
const P = [];
const N = [];
const A = [];
const F = [];
for (const t of klein) {
  const nach = new Map();
  let g = gruppen.at(-1);
  if (!g || g.stoff !== t.stoff) gruppen.push((g = { stoff: t.stoff, ab: F.length, n: 0, teile: [] }));
  for (const v of t.f) {
    let j = nach.get(v);
    if (j === undefined) {
      j = P.length / 3;
      nach.set(v, j);
      P.push(t.p[v * 3], t.p[v * 3 + 1], t.p[v * 3 + 2]);
      N.push(t.n[v * 3], t.n[v * 3 + 1], t.n[v * 3 + 2]);
      A.push(t.ao[v]);
    }
    F.push(j);
  }
  g.n = F.length - g.ab;
  g.teile.push([t.name, t.f.length / 3]);
}
// Je Stoff für den Punktzwischenspeicher ordnen, dann Punkte in Reihenfolge der Benutzung
const idx = new Uint32Array(F);
for (const g of gruppen) {
  const teil = idx.slice(g.ab, g.ab + g.n);
  const eigen = new Map();
  const lokal = teil.map((v) => {
    let j = eigen.get(v);
    if (j === undefined) eigen.set(v, (j = eigen.size));
    return j;
  });
  const zurueck = new Uint32Array(eigen.size);
  for (const [v, j] of eigen) zurueck[j] = v;
  const f = Uint32Array.from(lokal);
  const [remap, unique] = MeshoptEncoder.reorderMesh(f, true, false);
  const alt = new Uint32Array(unique);
  for (let j = 0; j < remap.length; j++) if (remap[j] !== 0xffffffff) alt[remap[j]] = zurueck[j];
  g.alt = alt;
  g.f = f;
}
const nP = gruppen.reduce((a, g) => a + g.alt.length, 0);
const min = [0, 1, 2].map((c) => Math.floor(P.filter((_, i) => i % 3 === c).reduce((a, v) => Math.min(a, v), Infinity)));
const max = [0, 1, 2].map((c) => Math.ceil(P.filter((_, i) => i % 3 === c).reduce((a, v) => Math.max(a, v), -Infinity)));
const weite = Math.max(...max.map((v, c) => v - min[c]));
const vb = new Uint8Array(nP * 12);
const dv = new DataView(vb.buffer);
const okta = (x, y, z) => {
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z);
  let u = x / s;
  let v = y / s;
  if (z < 0) [u, v] = [(1 - Math.abs(v)) * (u >= 0 ? 1 : -1), (1 - Math.abs(u)) * (v >= 0 ? 1 : -1)];
  return [u, v];
};
const ib = new Uint32Array(idx.length);
let v0 = 0;
let i0 = 0;
for (const g of gruppen) {
  g.punkte = [v0, g.alt.length];
  g.alt.forEach((v, j) => {
    const o = (v0 + j) * 12;
    for (let c = 0; c < 3; c++) dv.setUint16(o + c * 2, Math.round(((P[v * 3 + c] - min[c]) / weite) * 65535), true);
    dv.setUint16(o + 6, Math.round(Math.min(1, Math.max(0, A[v])) * 255) * 257, true);
    const [a, b] = okta(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]);
    // 12 Bit reichen (0,04°); die unteren Bits bleiben leer und lassen sich gut packen
    dv.setInt16(o + 8, Math.round(a * 2047) * 16, true);
    dv.setInt16(o + 10, Math.round(b * 2047) * 16, true);
  });
  g.f.forEach((j, k) => (ib[i0 + k] = v0 + j));
  g.ab = i0;
  i0 += g.f.length;
  v0 += g.alt.length;
}
const vp = MeshoptEncoder.encodeVertexBuffer(vb, nP, 12);
const ip = MeshoptEncoder.encodeIndexBuffer(new Uint8Array(ib.buffer), ib.length, 4);
const jk = JSON.stringify({
  fassung: 1,
  punkte: nP,
  indizes: ib.length,
  min,
  weite,
  bytes: [vp.length, ip.length],
  gruppen: gruppen.map((g) => ({ stoff: g.stoff, ab: g.ab, n: g.n, punkte: g.punkte })),
  radlauf: linien.radlauf,
});
const jb = new TextEncoder().encode(jk + " ".repeat((4 - (jk.length % 4)) % 4));
writeFileSync(aus, Buffer.concat([Buffer.from(new Uint32Array([jb.length]).buffer), jb, vp, ip]));
const vorher = teile.reduce((a, t) => a + t.f.length / 3, 0);
console.log(`${vorher} → ${ib.length / 3} Dreiecke, ${nP} Punkte, ${((4 + jb.length + vp.length + ip.length) / 1e6).toFixed(2)} MB`);
if (opt.liste) for (const g of gruppen) console.log(g.stoff.padEnd(12), String(g.n / 3).padStart(6), g.teile.map(([n, f]) => `${n} ${f}`).join(", "));
