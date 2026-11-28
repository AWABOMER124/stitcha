export type MapPoint = { lat: number; lng: number };
export function projectPoint(point: MapPoint, zoom: number) {
  const scale = 256 * 2 ** zoom;
  const lat = Math.max(-85.05112878, Math.min(85.05112878, point.lat)) * Math.PI / 180;
  return { x: (point.lng + 180) / 360 * scale, y: (1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2 * scale };
}
export function unprojectPoint(pixel: { x: number; y: number }, zoom: number): MapPoint {
  const scale = 256 * 2 ** zoom;
  return { lng: ((pixel.x / scale * 360) % 360 + 360) % 360 - 180,
    lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * Math.max(0, Math.min(scale, pixel.y)) / scale))) * 180 / Math.PI };
}
