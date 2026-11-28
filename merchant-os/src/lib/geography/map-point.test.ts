import { describe, expect, it } from 'vitest';
import { projectPoint, unprojectPoint } from './map-point';
describe('delivery map projection', () => {
  it.each([{ lat: 24.7136, lng: 46.6753 }, { lat: 15.5007, lng: 32.5599 }, { lat: -33.86, lng: 151.2 }, { lat: 0, lng: -179.9 }])('retains the selected building coordinates at every supported zoom: %o', point => {
    for (const zoom of [3, 11, 16, 18]) {
      const result = unprojectPoint(projectPoint(point, zoom), zoom);
      expect(result.lat).toBeCloseTo(point.lat, 7); expect(result.lng).toBeCloseTo(point.lng, 7);
    }
  });
  it('wraps the date line and clamps map dragging at the poles', () => {
    expect(unprojectPoint({ x: -1, y: -10000 }, 3).lng).toBeGreaterThan(179);
    expect(unprojectPoint({ x: -1, y: -10000 }, 3).lat).toBeCloseTo(85.05112878, 6);
  });
});
