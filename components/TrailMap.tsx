/**
 * TrailMap, an AI photo-trail drawn on a map.
 *
 * Purpose: a trail is a route, so it should look like one. Shows numbered
 * gold stops joined by a gold line in visiting order, plus (when known) the
 * user's position with a dashed line to the first stop. The camera fits the
 * whole trail on open.
 *
 * Lines are straight between stops: there is no routing service (free-tier
 * only), and the plan text under the map says distances are estimates.
 *
 * Stops are drawn with ViewAnnotation children that contain no images, which
 * avoids the async-image snapshot quirk the Map tab's photo pins work around.
 */
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Camera, GeoJSONSource, Layer, Map, ViewAnnotation, type LngLatBounds } from '@maplibre/maplibre-react-native';
import { theme } from '@/constants/theme';
import { OPENFREEMAP_STYLE } from '@/constants/map';
import type { LatLng } from '@/lib/trailPlan';

type Stop = LatLng & { id: string; title: string };
type Props = { stops: Stop[]; from?: LatLng | null; height?: number };

/** Smallest box around all points, padded a little so a one-stop trail isn't zoomed to street level. */
function boundsOf(points: LatLng[]): LngLatBounds {
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const pad = 0.004;
  return [Math.min(...lngs) - pad, Math.min(...lats) - pad, Math.max(...lngs) + pad, Math.max(...lats) + pad];
}

export function TrailMap({ stops, from, height = 240 }: Props) {
  const geojson = useMemo<GeoJSON.FeatureCollection>(() => {
    const features: GeoJSON.Feature[] = [];
    if (stops.length > 1) {
      features.push({
        type: 'Feature',
        properties: { kind: 'route' },
        geometry: { type: 'LineString', coordinates: stops.map((s) => [s.lng, s.lat]) },
      });
    }
    if (from && stops.length > 0) {
      features.push({
        type: 'Feature',
        properties: { kind: 'approach' },
        geometry: { type: 'LineString', coordinates: [[from.lng, from.lat], [stops[0].lng, stops[0].lat]] },
      });
    }
    return { type: 'FeatureCollection', features };
  }, [stops, from]);

  const bounds = useMemo(() => boundsOf(from ? [from, ...stops] : stops), [stops, from]);

  if (stops.length === 0) return null;

  return (
    <View
      style={[styles.frame, { height }]}
      accessible
      accessibilityLabel={`Map of the trail: ${stops.map((s, i) => `stop ${i + 1}, ${s.title}`).join('; ')}`}
    >
      <Map style={styles.map} mapStyle={OPENFREEMAP_STYLE} logo={false} compass={false}>
        <Camera initialViewState={{ bounds, padding: { top: 40, right: 40, bottom: 40, left: 40 } }} />
        <GeoJSONSource id="trail" data={geojson}>
          {/* Layers use the MapLibre style-spec `paint` / `layout` props (the
              older camelCase `style` prop is deprecated and goes in v12).
              A wide, faint underlay gives the route a soft golden glow. */}
          <Layer
            id="trail-glow"
            type="line"
            filter={['==', ['get', 'kind'], 'route']}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': theme.color.gold, 'line-width': 9, 'line-opacity': 0.18 }}
          />
          <Layer
            id="trail-route"
            type="line"
            filter={['==', ['get', 'kind'], 'route']}
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': theme.color.gold, 'line-width': 3 }}
          />
          <Layer
            id="trail-approach"
            type="line"
            filter={['==', ['get', 'kind'], 'approach']}
            paint={{ 'line-color': theme.color.cream, 'line-width': 2, 'line-opacity': 0.7, 'line-dasharray': [1.5, 2] }}
          />
        </GeoJSONSource>

        {from && (
          <ViewAnnotation id="trail-you" lngLat={[from.lng, from.lat]}>
            <View style={styles.you}><View style={styles.youCore} /></View>
          </ViewAnnotation>
        )}
        {stops.map((s, i) => (
          <ViewAnnotation key={s.id} id={`trail-stop-${s.id}`} lngLat={[s.lng, s.lat]}>
            <View style={styles.pin}>
              <Text style={styles.pinText}>{i + 1}</Text>
            </View>
          </ViewAnnotation>
        ))}
      </Map>
      {/* Viewfinder corners: the app's framing motif around a "shot" of the route. */}
      <View style={[styles.corner, styles.tl]} pointerEvents="none" />
      <View style={[styles.corner, styles.br]} pointerEvents="none" />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: theme.radius.md, overflow: 'hidden', backgroundColor: theme.color.surface, borderWidth: 1, borderColor: theme.color.surface2 },
  map: { flex: 1 },
  pin: {
    width: 28, height: 28, borderRadius: theme.radius.pill, backgroundColor: theme.color.gold,
    alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: theme.color.dusk,
    shadowColor: theme.color.shadow, shadowOpacity: 0.4, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 4,
  },
  pinText: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.dusk },
  you: { width: 20, height: 20, borderRadius: theme.radius.pill, backgroundColor: theme.color.glassStrong, alignItems: 'center', justifyContent: 'center' },
  youCore: { width: 10, height: 10, borderRadius: theme.radius.pill, backgroundColor: theme.color.cream, borderWidth: 2, borderColor: theme.color.dusk },
  corner: { position: 'absolute', width: 14, height: 14, borderColor: theme.color.gold },
  tl: { top: 8, left: 8, borderTopWidth: 1.5, borderLeftWidth: 1.5 },
  br: { bottom: 8, right: 8, borderBottomWidth: 1.5, borderRightWidth: 1.5 },
});
