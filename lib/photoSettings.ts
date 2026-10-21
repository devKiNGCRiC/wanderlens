/**
 * lib/photoSettings.ts: a photo's camera settings, from EXIF to display.
 *
 * Add Spot reads the picked photo's EXIF (expo-image-picker / expo-camera
 * with `exif: true`) and prefills these, the photographer checks or edits
 * them, and Spot Detail shows them under each photo:
 *   "ISO 100 · 1/250 s · f/8 · 24 mm" and "Sony A7 III · FE 24-70mm · Daylight".
 *
 * EXIF arrives untyped and varies by platform and device: values can be
 * numbers, numeric strings, rationals like "28/10", or one-item arrays. Every
 * parser here is defensive and returns null rather than guessing.
 * Pure functions, no React; see __tests__/photoSettings-test.ts.
 */

export type PhotoSettings = {
  iso: number | null;
  // Stored as shown: "1/250" or "2" (seconds); the " s" is added on display.
  shutter: string | null;
  aperture: number | null;
  focalMm: number | null;
  camera: string | null;
  lens: string | null;
  whiteBalance: string | null;
};

export const EMPTY_SETTINGS: PhotoSettings = {
  iso: null, shutter: null, aperture: null, focalMm: null, camera: null, lens: null, whiteBalance: null,
};

/** A number from a number, a numeric string, a rational "a/b", or a one-item array of those. */
function toNumber(value: unknown): number | null {
  const v = Array.isArray(value) ? value[0] : value;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.trim();
  const rational = /^(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(t);
  if (rational) {
    const den = Number(rational[2]);
    return den === 0 ? null : Number(rational[1]) / den;
  }
  const n = Number(t);
  return t !== '' && Number.isFinite(n) ? n : null;
}

function toText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const t = value.replace(/\0/g, '').trim();
  return t ? t.slice(0, max) : null;
}

/** Exposure time in seconds as "1/250" (under a second) or "2" / "0.5"-style seconds. */
export function shutterFromSeconds(seconds: number | null): string | null {
  if (seconds == null || !(seconds > 0) || seconds > 3600) return null;
  if (seconds < 1) {
    const den = Math.round(1 / seconds);
    // Just under a second (0.95–0.99): "1", not "1/1".
    if (den <= 1) return '1';
    // Use a fraction only when it's close (within 10%): 0.004 -> "1/250",
    // but 0.4 s is "0.4", not "1/3".
    return Math.abs(1 / den - seconds) / seconds > 0.1 ? String(Number(seconds.toFixed(1))) : `1/${den}`;
  }
  return String(Number(seconds.toFixed(1)));
}

/** "Canon" + "Canon EOS R6" -> "Canon EOS R6"; "SONY" + "ILCE-7M3" -> "SONY ILCE-7M3". */
function cameraName(make: string | null, model: string | null): string | null {
  if (!model) return make;
  if (!make || model.toLowerCase().startsWith(make.toLowerCase())) return model;
  return `${make} ${model}`;
}

/**
 * One flat tag map. Android returns flat tags; iOS can nest them in
 * "{Exif}" / "{TIFF}" dictionaries (Make and Model live in TIFF), so those
 * are merged in, top-level values winning.
 */
function flattenExif(exif: Record<string, unknown>): Record<string, unknown> {
  const nested = ['{Exif}', '{TIFF}', 'Exif', 'TIFF']
    .map((k) => exif[k])
    .filter((v): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v));
  return Object.assign({}, ...nested, exif);
}

/** Prefill from a photo's EXIF object; anything missing or unreadable is null. */
export function settingsFromExif(raw: Record<string, unknown> | null | undefined): PhotoSettings {
  if (!raw || typeof raw !== 'object') return EMPTY_SETTINGS;
  const exif = flattenExif(raw);
  const iso = toNumber(exif.ISOSpeedRatings ?? exif.PhotographicSensitivity ?? exif.ISO);
  const aperture = toNumber(exif.FNumber ?? exif.ApertureValue_FNumber);
  const focal = toNumber(exif.FocalLength);
  const wb = toNumber(exif.WhiteBalance);
  return {
    iso: iso != null && iso >= 1 && iso <= 409600 ? Math.round(iso) : null,
    shutter: shutterFromSeconds(toNumber(exif.ExposureTime)),
    aperture: aperture != null && aperture >= 0.5 && aperture <= 64 ? Math.round(aperture * 10) / 10 : null,
    focalMm: focal != null && focal >= 1 && focal <= 2000 ? Math.round(focal * 10) / 10 : null,
    camera: cameraName(toText(exif.Make, 30), toText(exif.Model, 60))?.slice(0, 60) ?? null,
    lens: toText(exif.LensModel, 80),
    // EXIF only says auto or manual, not the kelvin value; the user can refine it.
    whiteBalance: wb === 0 ? 'Auto' : wb === 1 ? 'Manual' : null,
  };
}

/**
 * Normalises a typed shutter speed: "1/250", "1/250s", "1/250 sec", "2", "2s", "0.5".
 * @returns The stored form ("1/250", "2"), or null if it isn't a shutter speed.
 */
export function parseShutter(input: string): string | null {
  const t = input.trim().toLowerCase().replace(/\s*(s|sec|secs|seconds?|")$/, '').trim();
  if (!t) return null;
  const frac = /^1\s*\/\s*(\d{1,5})$/.exec(t);
  if (frac) return Number(frac[1]) > 0 ? `1/${Number(frac[1])}` : null;
  // A decimal comma ("0,5") is how some keyboards type it.
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= 3600 ? String(n) : null;
}

/**
 * A number in [min, max] from typed text, or null. Accepts a decimal comma
 * ("2,8") and the usual decorations ("f/2.8", "24mm", "ISO 100").
 */
export function parseSettingNumber(text: string, min: number, max: number): number | null {
  const t = text.trim().replace(/^iso\s*/i, '').replace(/^f\s*\//i, '').replace(/\s*mm$/i, '').replace(',', '.');
  const n = Number(t);
  return t !== '' && Number.isFinite(n) && n >= min && n <= max ? n : null;
}

/** True when no setting is filled in. */
export function isEmptySettings(s: PhotoSettings | null | undefined): boolean {
  return !s || Object.values(s).every((v) => v == null || v === '');
}

/** Removes the trailing ".0" so 8 shows as "8", 2.8 as "2.8". */
function trimNumber(n: number): string {
  return String(Number(n.toFixed(1)));
}

/** "ISO 100 · 1/250 s · f/8 · 24 mm", or '' if none of those are set. */
export function exposureLine(s: PhotoSettings): string {
  return [
    s.iso != null ? `ISO ${s.iso}` : null,
    s.shutter ? `${s.shutter} s` : null,
    s.aperture != null ? `f/${trimNumber(s.aperture)}` : null,
    s.focalMm != null ? `${trimNumber(s.focalMm)} mm` : null,
  ].filter(Boolean).join(' · ');
}

/** "Sony A7 III · FE 24-70mm · Daylight", or '' if none of those are set. */
export function gearLine(s: PhotoSettings): string {
  return [s.camera, s.lens, s.whiteBalance].filter(Boolean).join(' · ');
}

/** The spot_photos columns for these settings (the shape save_spot_edit and inserts expect). */
export function settingsToRow(s: PhotoSettings | null | undefined) {
  const v = s ?? EMPTY_SETTINGS;
  return {
    iso: v.iso, shutter_speed: v.shutter, aperture: v.aperture, focal_length_mm: v.focalMm,
    camera: v.camera, lens: v.lens, white_balance: v.whiteBalance,
  };
}

/** Settings from a spot_photos row (numeric columns can arrive as strings). */
export function settingsFromRow(r: {
  iso?: number | string | null; shutter_speed?: string | null; aperture?: number | string | null;
  focal_length_mm?: number | string | null; camera?: string | null; lens?: string | null; white_balance?: string | null;
}): PhotoSettings {
  return {
    iso: toNumber(r.iso),
    shutter: r.shutter_speed ?? null,
    aperture: toNumber(r.aperture),
    focalMm: toNumber(r.focal_length_mm),
    camera: r.camera ?? null,
    lens: r.lens ?? null,
    whiteBalance: r.white_balance ?? null,
  };
}
