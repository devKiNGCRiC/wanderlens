// Reading where/when a library photo was taken, for Add Spot's suggestions.
import { describe, it, expect } from '@jest/globals';
import { captureHour, gpsFromExif, timeOfDayFor } from '@/lib/exifPlace';

describe('gpsFromExif', () => {
  it('reads iOS nested GPS with refs', () => {
    const g = gpsFromExif({ '{GPS}': { Latitude: 27.55, LatitudeRef: 'N', Longitude: 93.83, LongitudeRef: 'E' } })!;
    expect(g.lat).toBeCloseTo(27.55);
    expect(g.lng).toBeCloseTo(93.83);
  });
  it('reads Android rational DMS strings and applies S / W', () => {
    const g = gpsFromExif({ GPSLatitude: '33/1,51/1,3600/100', GPSLatitudeRef: 'S', GPSLongitude: '151/1,12/1,0/1', GPSLongitudeRef: 'W' })!;
    expect(g.lat).toBeCloseTo(-(33 + 51 / 60 + 36 / 3600), 5);
    expect(g.lng).toBeCloseTo(-(151 + 12 / 60), 5);
  });
  it('reads plain decimal numbers', () => {
    expect(gpsFromExif({ GPSLatitude: 26.14, GPSLongitude: 91.73 })).toEqual({ lat: 26.14, lng: 91.73 });
  });
  it('rejects missing, 0,0 and out-of-range values', () => {
    expect(gpsFromExif(null)).toBeNull();
    expect(gpsFromExif({ ISOSpeedRatings: 100 })).toBeNull();
    expect(gpsFromExif({ GPSLatitude: 0, GPSLongitude: 0 })).toBeNull();
    expect(gpsFromExif({ GPSLatitude: 120, GPSLongitude: 10 })).toBeNull();
    expect(gpsFromExif({ GPSLatitude: 'abc', GPSLongitude: 10 })).toBeNull();
  });
});

describe('captureHour', () => {
  it('reads DateTimeOriginal from iOS or Android shapes', () => {
    expect(captureHour({ '{Exif}': { DateTimeOriginal: '2026:03:12 17:42:10' } })).toBe(17);
    expect(captureHour({ DateTimeOriginal: '2026:03:12 06:05:00' })).toBe(6);
    expect(captureHour({ DateTime: 'nonsense' })).toBeNull();
    expect(captureHour(undefined)).toBeNull();
  });
});

describe('timeOfDayFor', () => {
  it('buckets hours', () => {
    expect([4, 5, 11, 12, 16, 17, 20, 21, 0].map(timeOfDayFor)).toEqual(['Night', 'Morning', 'Morning', 'Afternoon', 'Afternoon', 'Evening', 'Evening', 'Night', 'Night']);
  });
});
