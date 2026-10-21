// Camera settings: reading messy EXIF, normalising typed values, and display lines.
import { describe, it, expect } from '@jest/globals';
import {
  settingsFromExif, shutterFromSeconds, parseShutter, parseSettingNumber, exposureLine, gearLine,
  isEmptySettings, settingsToRow, settingsFromRow, EMPTY_SETTINGS,
} from '@/lib/photoSettings';

describe('shutterFromSeconds', () => {
  it('shows fractions under a second', () => {
    expect(shutterFromSeconds(0.004)).toBe('1/250');
    expect(shutterFromSeconds(1 / 8000)).toBe('1/8000');
    expect(shutterFromSeconds(0.5)).toBe('1/2');
  });
  it('keeps awkward sub-second values as decimals', () => {
    expect(shutterFromSeconds(0.4)).toBe('0.4');
  });
  it('shows just-under-a-second as 1, not 1/1', () => {
    expect(shutterFromSeconds(0.97)).toBe('1');
  });
  it('shows whole and long exposures in seconds', () => {
    expect(shutterFromSeconds(2)).toBe('2');
    expect(shutterFromSeconds(30)).toBe('30');
    expect(shutterFromSeconds(1.3)).toBe('1.3');
  });
  it('rejects nonsense', () => {
    expect(shutterFromSeconds(0)).toBeNull();
    expect(shutterFromSeconds(-1)).toBeNull();
    expect(shutterFromSeconds(null)).toBeNull();
  });
});

describe('settingsFromExif', () => {
  it('reads iOS-style numeric EXIF', () => {
    expect(settingsFromExif({
      ISOSpeedRatings: [100], ExposureTime: 0.004, FNumber: 8, FocalLength: 24,
      Make: 'Apple', Model: 'iPhone 15 Pro', LensModel: 'iPhone 15 Pro back camera 6.86mm f/1.78', WhiteBalance: 0,
    })).toEqual({
      iso: 100, shutter: '1/250', aperture: 8, focalMm: 24,
      camera: 'Apple iPhone 15 Pro', lens: 'iPhone 15 Pro back camera 6.86mm f/1.78', whiteBalance: 'Auto',
    });
  });
  it('reads Android-style string and rational EXIF', () => {
    const s = settingsFromExif({
      PhotographicSensitivity: '400', ExposureTime: '0.01', FNumber: '1.8', FocalLength: '425/100',
      Make: 'Google', Model: 'Pixel 8', WhiteBalance: '1',
    });
    expect(s).toEqual({ iso: 400, shutter: '1/100', aperture: 1.8, focalMm: 4.3, camera: 'Google Pixel 8', lens: null, whiteBalance: 'Manual' });
  });
  it('reads iOS-style nested {Exif} / {TIFF} dictionaries', () => {
    const s = settingsFromExif({
      '{Exif}': { ISOSpeedRatings: [64], ExposureTime: 0.002, FNumber: 1.78, FocalLength: 6.86, LensModel: 'iPhone 15 Pro back camera' },
      '{TIFF}': { Make: 'Apple', Model: 'iPhone 15 Pro' },
    });
    expect(s).toEqual({ iso: 64, shutter: '1/500', aperture: 1.8, focalMm: 6.9, camera: 'Apple iPhone 15 Pro', lens: 'iPhone 15 Pro back camera', whiteBalance: null });
  });
  it('does not repeat the make when the model already includes it', () => {
    expect(settingsFromExif({ Make: 'Canon', Model: 'Canon EOS R6' }).camera).toBe('Canon EOS R6');
  });
  it('returns empty settings for no EXIF and drops out-of-range values', () => {
    expect(settingsFromExif(null)).toEqual(EMPTY_SETTINGS);
    expect(settingsFromExif({ ISOSpeedRatings: 0, FNumber: 'abc', FocalLength: 99999, ExposureTime: '1/0' })).toEqual(EMPTY_SETTINGS);
  });
});

describe('parseShutter', () => {
  it('accepts the usual ways of writing it', () => {
    expect(parseShutter('1/250')).toBe('1/250');
    expect(parseShutter(' 1 / 250 s ')).toBe('1/250');
    expect(parseShutter('1/250 sec')).toBe('1/250');
    expect(parseShutter('2s')).toBe('2');
    expect(parseShutter('30"')).toBe('30');
    expect(parseShutter('0.5')).toBe('0.5');
  });
  it('accepts a decimal comma', () => {
    expect(parseShutter('0,5')).toBe('0.5');
  });
  it('rejects anything else', () => {
    expect(parseShutter('')).toBeNull();
    expect(parseShutter('fast')).toBeNull();
    expect(parseShutter('1/0')).toBeNull();
    expect(parseShutter('-2')).toBeNull();
  });
});

describe('parseSettingNumber', () => {
  it('reads plain, decorated and comma-decimal numbers', () => {
    expect(parseSettingNumber('2.8', 0.5, 64)).toBe(2.8);
    expect(parseSettingNumber('f/2,8', 0.5, 64)).toBe(2.8);
    expect(parseSettingNumber('24mm', 1, 2000)).toBe(24);
    expect(parseSettingNumber('ISO 400', 1, 409600)).toBe(400);
  });
  it('rejects empty, unreadable and out-of-range values', () => {
    expect(parseSettingNumber('', 1, 10)).toBeNull();
    expect(parseSettingNumber('fast', 1, 10)).toBeNull();
    expect(parseSettingNumber('99', 0.5, 64)).toBeNull();
  });
});

describe('display lines', () => {
  const s = { iso: 100, shutter: '1/250', aperture: 8, focalMm: 24, camera: 'Sony A7 III', lens: 'FE 24-70mm', whiteBalance: 'Daylight' };
  it('formats the exposure, trimming ".0"', () => {
    expect(exposureLine(s)).toBe('ISO 100 · 1/250 s · f/8 · 24 mm');
    expect(exposureLine({ ...s, aperture: 2.8, focalMm: 4.3 })).toBe('ISO 100 · 1/250 s · f/2.8 · 4.3 mm');
  });
  it('formats the gear line', () => {
    expect(gearLine(s)).toBe('Sony A7 III · FE 24-70mm · Daylight');
  });
  it('skips missing parts and is empty when nothing is set', () => {
    expect(exposureLine({ ...EMPTY_SETTINGS, shutter: '2' })).toBe('2 s');
    expect(exposureLine(EMPTY_SETTINGS)).toBe('');
    expect(gearLine(EMPTY_SETTINGS)).toBe('');
  });
});

describe('isEmptySettings / row conversion', () => {
  it('detects empty settings', () => {
    expect(isEmptySettings(EMPTY_SETTINGS)).toBe(true);
    expect(isEmptySettings(null)).toBe(true);
    expect(isEmptySettings({ ...EMPTY_SETTINGS, iso: 200 })).toBe(false);
  });
  it('round-trips through the database columns, including numeric strings', () => {
    const s = { iso: 200, shutter: '1/60', aperture: 4, focalMm: 35, camera: 'Fujifilm X-T5', lens: null, whiteBalance: null };
    const row = settingsToRow(s);
    expect(row).toEqual({ iso: 200, shutter_speed: '1/60', aperture: 4, focal_length_mm: 35, camera: 'Fujifilm X-T5', lens: null, white_balance: null });
    expect(settingsFromRow({ ...row, aperture: '4.0', focal_length_mm: '35.0' })).toEqual(s);
  });
});
