'use client';
/* eslint-disable @next/next/no-img-element -- Map tiles must use their native browser cache and exact pixel positions. */
import { useEffect, useRef, useState } from 'react';
import { projectPoint, unprojectPoint, type MapPoint } from '@/lib/geography/map-point';

export function DeliveryLocationPicker({ value, onChange, country = 'SA', locale = 'ar' }: { value: MapPoint | null; onChange: (point: MapPoint | null) => void; country?: string; locale?: string }) {
  const [open, setOpen] = useState(false), [center, setCenter] = useState<MapPoint>(value ?? (country === 'SA' ? { lat: 24.7136, lng: 46.6753 } : { lat: 15.5007, lng: 32.5599 }));
  const [zoom, setZoom] = useState(value ? 16 : 11), [width, setWidth] = useState(360), [failed, setFailed] = useState(false);
  const [coordinates, setCoordinates] = useState(''), [error, setError] = useState('');
  const view = useRef<HTMLDivElement>(null), drag = useRef<{ x: number; y: number; start: { x: number; y: number }; moved: boolean } | null>(null);
  const ar = locale === 'ar', height = 280;
  useEffect(() => {
    const element = view.current;
    if (!element || !open) return;
    const observer = new ResizeObserver(entries => setWidth(entries[0].contentRect.width));
    observer.observe(element); return () => observer.disconnect();
  }, [open]);
  const origin = projectPoint(center, zoom), pin = value ? projectPoint(value, zoom) : null;
  const left = origin.x - width / 2, top = origin.y - height / 2, count = 2 ** zoom;
  const tiles: { x: number; y: number; left: number; top: number }[] = [];
  if (open) for (let x = Math.floor(left / 256); x <= Math.floor((left + width) / 256); x++) for (let y = Math.floor(top / 256); y <= Math.floor((top + height) / 256); y++) {
    if (y >= 0 && y < count) tiles.push({ x: (x % count + count) % count, y, left: x * 256 - left, top: y * 256 - top });
  }
  function select(point: MapPoint) { onChange({ lat: Number(point.lat.toFixed(7)), lng: Number(point.lng.toFixed(7)) }); setError(''); }
  function pan(x: number, y: number) { setCenter(unprojectPoint({ x: origin.x + x, y: origin.y + y }, zoom)); }
  function applyCoordinates() {
    const pair = coordinates.trim().match(/^(-?\d+(?:\.\d+)?)\s*[,،]\s*(-?\d+(?:\.\d+)?)$/);
    if (!pair || Math.abs(Number(pair[1])) > 85.05112878 || Math.abs(Number(pair[2])) > 180) { setError(ar ? 'أدخل خط العرض ثم خط الطول، مثل 24.7136, 46.6753' : 'Enter latitude, longitude, for example 24.7136, 46.6753'); return; }
    const point = { lat: Number(pair[1]), lng: Number(pair[2]) }; select(point); setCenter(point); setZoom(16);
  }
  return <div className="space-y-3 rounded-xl border border-stone-200 p-3">
    <button type="button" className="min-h-11 w-full text-start text-sm font-bold" aria-expanded={open} onClick={() => { if (value) { setCenter(value); setZoom(16); } setOpen(!open); }}>{ar ? '📍 اختيار نقطة التوصيل على الخريطة' : '📍 Choose the delivery point on the map'}</button>
    {open && <>
      <p className="text-xs leading-6 text-stone-600">{ar ? 'اسحب الخريطة واضغط على مكان المبنى لوضع الدبوس. يمكنك أيضًا إدخال الإحداثيات.' : 'Drag the map and tap your building to place the pin, or enter coordinates.'}</p>
      <div className="flex items-center gap-2"><button type="button" aria-label={ar ? 'تكبير' : 'Zoom in'} disabled={zoom >= 18} onClick={() => setZoom(z => Math.min(18, z + 1))} className="min-h-11 min-w-11 rounded-lg border text-xl">+</button><button type="button" aria-label={ar ? 'تصغير' : 'Zoom out'} disabled={zoom <= 3} onClick={() => setZoom(z => Math.max(3, z - 1))} className="min-h-11 min-w-11 rounded-lg border text-xl">−</button><button type="button" onClick={() => select(center)} className="min-h-11 flex-1 rounded-lg border px-2 text-sm">{ar ? 'اختيار وسط الخريطة' : 'Choose map center'}</button></div>
      <div ref={view} role="application" tabIndex={0} aria-label={ar ? 'خريطة موقع التوصيل؛ الأسهم للتحريك وEnter لاختيار المركز' : 'Delivery map; arrow keys pan and Enter chooses center'} className="relative isolate w-full touch-none overflow-hidden rounded-xl bg-stone-100 outline-offset-2" style={{ height }}
        onKeyDown={event => { const delta: Record<string, [number, number]> = { ArrowLeft: [-80, 0], ArrowRight: [80, 0], ArrowUp: [0, -80], ArrowDown: [0, 80] }; if (delta[event.key]) { event.preventDefault(); pan(...delta[event.key]); } if (event.key === 'Enter') { event.preventDefault(); select(center); } }}
        onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); drag.current = { x: event.clientX, y: event.clientY, start: origin, moved: false }; }}
        onPointerMove={event => { const start = drag.current; if (!start) return; const dx = event.clientX - start.x, dy = event.clientY - start.y; if (Math.hypot(dx, dy) > 6) start.moved = true; if (start.moved) setCenter(unprojectPoint({ x: start.start.x - dx, y: start.start.y - dy }, zoom)); }}
        onPointerCancel={() => { drag.current = null; }}
        onPointerUp={event => { const start = drag.current; drag.current = null; if (!start || start.moved) return; const bounds = event.currentTarget.getBoundingClientRect(); select(unprojectPoint({ x: left + event.clientX - bounds.left, y: top + event.clientY - bounds.top }, zoom)); }}>
        {tiles.map(tile => <img key={`${zoom}-${tile.x}-${tile.y}`} src={(process.env.NEXT_PUBLIC_MAP_TILE_URL ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png').replace('{z}', String(zoom)).replace('{x}', String(tile.x)).replace('{y}', String(tile.y))} alt="" draggable={false} width={256} height={256} referrerPolicy="strict-origin-when-cross-origin" onError={() => setFailed(true)} className="pointer-events-none absolute max-w-none select-none" style={{ left: tile.left, top: tile.top }}/>) }
        <span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-xl text-stone-800">+</span>
        {pin && <span aria-hidden="true" className="pointer-events-none absolute -translate-x-1/2 -translate-y-full text-3xl" style={{ left: pin.x - left, top: pin.y - top }}>📍</span>}
      </div>
      <p className="text-xs text-stone-600" dir="ltr">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">OpenStreetMap contributors</a></p>
      {failed && <p role="status" className="text-xs text-amber-800">{ar ? 'تعذر تحميل بعض أجزاء الخريطة. يمكنك استخدام تحديد موقعي أو إدخال الإحداثيات.' : 'Some map tiles could not load. Use your current location or enter coordinates.'}</p>}
      <label className="block text-sm">{ar ? 'الإحداثيات (خط العرض، خط الطول)' : 'Coordinates (latitude, longitude)'}<input value={coordinates} onChange={e => setCoordinates(e.target.value)} dir="ltr" inputMode="text" placeholder="24.7136, 46.6753" maxLength={80} className="mt-1 min-h-11 w-full rounded-xl border px-3 text-sm"/></label><button type="button" onClick={applyCoordinates} className="min-h-11 w-full rounded-xl border px-3 text-sm">{ar ? 'حفظ الإحداثيات' : 'Save coordinates'}</button>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </>}
    {value && <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><a href={`https://www.google.com/maps?q=${value.lat},${value.lng}`} target="_blank" rel="noopener noreferrer" className="underline">{ar ? 'مراجعة الموقع المحفوظ' : 'Review saved location'}</a><button type="button" onClick={() => onChange(null)} className="min-h-11 text-red-700">{ar ? 'حذف الموقع' : 'Remove location'}</button></div>}
  </div>;
}
