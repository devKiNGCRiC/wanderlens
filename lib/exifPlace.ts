/**
 * lib/exifPlace.ts: where and when a library photo was taken, from its EXIF.
 *
 * Used by Add Spot to cut typing: if a picked photo carries GPS, the form
 * *offers* "Use where this photo was taken" (location is sensitive, so it is
 * never applied silently), and the capture time pre-selects Time of day when
 * that's still empty.
 *
 * expo-image-picker returns EXIF in platform-specific shapes:
 * - iOS: nested, e.g. { "{GPS}": { Latitude, LatitudeRef, Longitude, LongitudeRef }, "{Exif}": { DateTimeOriginal } }
 * - Android: flat tags, e.g. GPSLatitude as a decimal number or a rational
 *   "26/1,30/1,1234/100" string, plus GPSLatitudeRef, DateTimeOriginal.
 * Both are handled; anything unparseable gives null rather than a wrong pin.
 */
type Raw = Record<string, unknown> | null | undefined;

/** "26/1,30/1,1234/100", [26, 30, 12.34], 26.5 or "26.5" → decimal degrees (unsigned). */
function toDegrees(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.abs(v) : null;
  const parts: unknown[] = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [];
  if (parts.length === 1) {
    const n = Number(parts[0]);
    return Number.isFinite(n) ? Math.abs(n) : null;
  }
  if (parts.length !== 3) return null;
  const nums = parts.map((p) => {
    if (typeof p === 'number') return p;
    const [a, b] = String(p).trim().split('/');
    const n = Number(a) / (b === undefined ? 1 : Number(b));
    return n;
  });
  if (nums.some((n) => !Number.isFinite(n))) return null;
  return nums[0] + nums[1] / 60 + nums[2] / 3600;
}

/** The GPS block (iOS) merged over the flat tags (Android). */
function gpsBlock(raw: NonNullable<Raw>): Record<string, unknown> {
  const nested = (raw['{GPS}'] ?? raw.GPS) as Record<string, unknown> | undefined;
  return { ...raw, ...(nested ?? {}) };
}

/** The photo's coordinates, or null when it has none (or they look wrong, like 0,0). */
export function gpsFromExif(raw: Raw): { lat: number; lng: number } | null {
  if (!raw) return null;
  const g = gpsBlock(raw);
  const lat = toDegrees(g.Latitude ?? g.GPSLatitude);
  const lng = toDegrees(g.Longitude ?? g.GPSLongitude);
  if (lat == null || lng == null || lat > 90 || lng > 180) return null;
  // A literal 0,0 is a camera with no fix, not a photo taken in the Gulf of Guinea.
  if (lat === 0 && lng === 0) return null;
  const latRef = String(g.LatitudeRef ?? g.GPSLatitudeRef ?? 'N').toUpperCase();
  const lngRef = String(g.LongitudeRef ?? g.GPSLongitudeRef ?? 'E').toUpperCase();
  return { lat: latRef.startsWith('S') ? -lat : lat, lng: lngRef.startsWith('W') ? -lng : lng };
}

/** The local hour the photo was taken (0–23), from DateTimeOriginal "YYYY:MM:DD HH:MM:SS". */
export function captureHour(raw: Raw): number | null {
  if (!raw) return null;
  const exif = (raw['{Exif}'] ?? {}) as Record<string, unknown>;
  const value = exif.DateTimeOriginal ?? raw.DateTimeOriginal ?? raw.DateTime;
  if (typeof value !== 'string') return null;
  const m = value.match(/^\d{4}[:-]\d{2}[:-]\d{2}[ T](\d{2}):\d{2}/);
  if (!m) return null;
  const h = Number(m[1]);
  return h >= 0 && h <= 23 ? h : null;
}

/** Add Spot's Time of day bucket for an hour: Morning 5–11, Afternoon 12–16, Evening 17–20, Night otherwise. */
export function timeOfDayFor(hour: number): 'Morning' | 'Afternoon' | 'Evening' | 'Night' {
  if (hour >= 5 && hour < 12) return 'Morning';
  if (hour >= 12 && hour < 17) return 'Afternoon';
  if (hour >= 17 && hour < 21) return 'Evening';
  return 'Night';
}
