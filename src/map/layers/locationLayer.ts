import Feature from 'ol/Feature';
import type OlMap from 'ol/Map';
import Circle from 'ol/geom/Circle';
import Point from 'ol/geom/Point';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { Fill, RegularShape, Stroke, Style, Circle as CircleStyle } from 'ol/style';
import { setFollowing, useLocation, type LocationState } from '../../field/geolocation';
import { mapTheme, withAlpha } from '../theme';

const LOC = mapTheme().location;
// The white ring keeps the dot visible on dark and aerial backgrounds alike.
const RING = mapTheme().label;

const accuracyStyle = new Style({
  fill: new Fill({ color: withAlpha(LOC, 0.14) }),
  stroke: new Stroke({ color: withAlpha(LOC, 0.6), width: 1 }),
});
const dotStyle = new Style({
  image: new CircleStyle({ radius: 8, fill: new Fill({ color: LOC }), stroke: new Stroke({ color: RING, width: 3 }) }),
  zIndex: 2,
});
const headingStyle = (degrees: number) =>
  new Style({
    image: new RegularShape({
      points: 3,
      radius: 7,
      fill: new Fill({ color: LOC }),
      stroke: new Stroke({ color: RING, width: 1.5 }),
      rotation: (degrees * Math.PI) / 180,
      displacement: [Math.sin((degrees * Math.PI) / 180) * 15, Math.cos((degrees * Math.PI) / 180) * 15],
    }),
    zIndex: 1,
  });

/** Closest zoom the view jumps to for the first fix: about 25 cm per pixel. */
const FOLLOW_RESOLUTION = 0.25;

/**
 * The device position on the map: dot, accuracy circle and, while moving, the direction.
 * "Mir folgen" keeps it centred until the map is dragged.
 */
export function attachLocationLayer(map: OlMap): () => void {
  const source = new VectorSource();
  const layer = new VectorLayer({ source, properties: { id: 'location' }, zIndex: 100 });
  map.addLayer(layer);
  const view = map.getView();

  let centredOnce = false;
  const update = (s: LocationState, prev?: LocationState) => {
    source.clear();
    if (!s.position) {
      centredOnce = false;
      return;
    }
    const accuracy = new Feature(new Circle(s.position, s.accuracy ?? 0));
    accuracy.setStyle(accuracyStyle);
    const dot = new Feature(new Point(s.position));
    dot.setStyle(s.heading === null ? dotStyle : [dotStyle, headingStyle(s.heading)]);
    source.addFeatures([accuracy, dot]);
    const moved = !prev?.position || prev.position[0] !== s.position[0] || prev.position[1] !== s.position[1];
    if (s.following && (moved || !prev?.following)) {
      const resolution = view.getResolution() ?? 1;
      view.animate({
        center: s.position,
        resolution: centredOnce ? resolution : Math.min(resolution, FOLLOW_RESOLUTION),
        duration: 300,
      });
      centredOnce = true;
    }
  };
  update(useLocation.getState());
  const unsubscribe = useLocation.subscribe((s, prev) => update(s, prev));
  // Moving the map by hand ends "Mir folgen".
  const onDrag = () => {
    if (useLocation.getState().following) setFollowing(false);
  };
  map.on('pointerdrag', onDrag);

  return () => {
    unsubscribe();
    map.un('pointerdrag', onDrag);
    map.removeLayer(layer);
  };
}
