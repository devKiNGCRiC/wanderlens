/**
 * lib/spotLinks.ts: the route object for opening a spot.
 *
 * Passing the photo the user tapped as `cover` lets Spot detail show it
 * instantly while the rest loads (it's already in expo-image's cache), so
 * the photo carries over into the next screen. `cover` is left out entirely
 * when there's no photo, rather than sent as an empty or "undefined" string.
 */
export function spotHref(id: string, cover?: string | null) {
  return {
    pathname: '/spot/[id]' as const,
    params: cover ? { id, cover } : { id },
  };
}
