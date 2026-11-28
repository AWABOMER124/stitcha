import regions from './saudi-regions.json';
import { normalizePlace } from './place-normalization';
export type SaudiRegion = { id: string; name: string; sourceRegionId?: number; cities: { id: string; name: string; nameEn?: string; sourceCityIds?: number[] }[] };
export const SAUDI_REGIONS: SaudiRegion[] = regions;
export function canonicalSaudiRegion(value: string | null | undefined) {
  const name = normalizePlace(value).replace(/^منطقة\s+/, '');
  return regions.find(region => normalizePlace(region.name) === name)?.name ?? null;
}
export function saudiRegionsForCity(city: string | null | undefined) {
  return regions.filter(region => region.cities.some(item => normalizePlace(item.name) === normalizePlace(city))).map(region => region.name);
}
export function saudiRegionForCity(city: string | null | undefined) {
  const matches = saudiRegionsForCity(city);
  return matches.length === 1 ? matches[0] : null;
}
