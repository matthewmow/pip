// weather.js — the weather where Pip is, from Open-Meteo (free, no key), located by Cloudflare's
// guess at the connection's position. Cached at Cloudflare's edge for 30 minutes.

// WMO weather codes → a few kinds Pip can dress for.
export function kindFor(code) {
  if (code === 0 || code === 1) return 'clear';
  if (code === 2 || code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'storm';
  return 'cloudy';
}
const LABELS = { clear: 'clear', cloudy: 'cloudy', fog: 'foggy', rain: 'raining', snow: 'snowing', storm: 'stormy' };

export function describe(w) {
  if (!w) return '';
  return `${Math.round(w.temp)}°${w.unit} and ${LABELS[w.kind] || w.kind}${w.place ? ` near ${w.place}` : ''}`;
}

// cf: request.cf. Returns { temp, unit, code, kind, isDay, hot, cold, place, wind (mph), windy } or null.
export async function getWeather(cf = {}, fetchFn = fetch) {
  const lat = Number(cf?.latitude), lon = Number(cf?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const fahrenheit = (cf.country || 'US') === 'US';
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(1)}&longitude=${lon.toFixed(1)}` +
    `&current=temperature_2m,weather_code,is_day,wind_speed_10m&wind_speed_unit=mph&temperature_unit=${fahrenheit ? 'fahrenheit' : 'celsius'}`;
  try {
    const res = await fetchFn(url, { cf: { cacheTtl: 1800, cacheEverything: true }, signal: AbortSignal.timeout?.(2500) });
    if (!res.ok) return null;
    const c = (await res.json())?.current;
    if (!c || !Number.isFinite(c.temperature_2m)) return null;
    const temp = c.temperature_2m, f = fahrenheit ? temp : temp * 9 / 5 + 32;
    return {
      temp, unit: fahrenheit ? 'F' : 'C', code: c.weather_code, kind: kindFor(c.weather_code), isDay: c.is_day === 1,
      hot: f >= 88, cold: f <= 40, place: cf.city || '',
      wind: Number.isFinite(c.wind_speed_10m) ? Math.round(c.wind_speed_10m) : null, windy: c.wind_speed_10m >= 20, // mph
    };
  } catch { return null; }
}
