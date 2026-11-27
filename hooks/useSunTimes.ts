/**
 * useSunTimes: today's and tomorrow's sun times for any coordinate, plus a
 * `now` that ticks once a minute so countdowns stay live.
 *
 * Used by the Spot detail light card (the spot's coordinates) and the trail
 * planner (the user's coordinates). Both days are fetched together because
 * the "next window" rolls over to tomorrow after dusk; lib/sunTimes.ts never
 * throws, so a failure surfaces as status 'error'.
 */
import { useCallback, useEffect, useState } from 'react';
import { getSunTimes, type SunTimes } from '@/lib/sunTimes';

export type SunTimesState = {
  today: SunTimes | null;
  tomorrow: SunTimes | null;
  now: Date;
  status: 'idle' | 'loading' | 'ready' | 'error';
  retry: () => void;
};

export function useSunTimes(lat: number | null | undefined, lng: number | null | undefined): SunTimesState {
  const [today, setToday] = useState<SunTimes | null>(null);
  const [tomorrow, setTomorrow] = useState<SunTimes | null>(null);
  const [status, setStatus] = useState<SunTimesState['status']>('idle');
  const [now, setNow] = useState(() => new Date());
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (lat == null || lng == null) return;
    let cancelled = false;
    setStatus('loading');
    Promise.all([getSunTimes(lat, lng, 'today'), getSunTimes(lat, lng, 'tomorrow')]).then(([t, tm]) => {
      if (cancelled) return;
      setToday(t);
      setTomorrow(tm);
      setNow(new Date());
      setStatus(t ? 'ready' : 'error');
    });
    return () => { cancelled = true; };
  }, [lat, lng, attempt]);

  // Keep countdowns current without refetching.
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(id);
  }, []);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  return { today, tomorrow, now, status, retry };
}
