// Bewertungsschwellen aus der SPEC (keine Fahrzeugdaten – die stehen in e46_data.json).

/** SPEC 7.5: Freigang-Ampel. */
export const CLEARANCE_GREEN_ABOVE = 10; // mm
export const CLEARANCE_RED_BELOW = 3; // mm

/**
 * So viel federt ein Rad auf schlechter Straße üblicherweise ein, mm. Annahme, gilt nur, solange der
 * eigene Weg bis zum Anschlagpuffer nicht gemessen ist.
 */
export const BUMP_USUAL = 60; // mm

/** SPEC 7.6: Abstand zur Mindesthöhe unter diesem Wert = gelb. */
export const LEGAL_MARGIN_WARN = 3; // mm

/** SPEC 7.1: statischer Radius ohne Messung ≈ r − 13 mm. */
export const TIRE_DEFLECTION_DEFAULT = 13; // mm

/** SPEC 7.1: Hornbreite je Seite. J-Kontur nach ISO/ETRTO mindestens 11,0 mm (USTMA TISB 51 No. 1). */
export const HORN_WIDTH_DEFAULT = 11; // mm
