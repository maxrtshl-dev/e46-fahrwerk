// Felgenkontur J nach ETRTO – Normmaße, keine Fahrzeugdaten.

/** Spezifizierter Felgendurchmesser je Zoll (ETRTO), mm. Nicht Zoll × 25,4! */
const SPECIFIED: Record<number, number> = { 14: 354.8, 15: 380.2, 16: 405.6, 17: 436.6, 18: 462.0, 19: 487.4, 20: 512.8 };

/** Hornhöhe über dem Felgendurchmesser (J-Horn 17,3 mm). */
export const FLANGE_HEIGHT = 17.3;
/** Dicke des Horns je Seite über die Maulweite hinaus. */
export const FLANGE_WIDTH = 12;

export const rimDiameter = (inch: number) => SPECIFIED[Math.round(inch)] ?? inch * 25.4 + 4.8;
/** Halbmesser der äußersten Kante des Felgenhorns. */
export const flangeRadius = (inch: number) => rimDiameter(inch) / 2 + FLANGE_HEIGHT;
