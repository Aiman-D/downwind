// One day of hourly wind and background dust, saved or live.
//
// Weather is from Open-Meteo.com (CC BY 4.0). Background PM10 is the CAMS global forecast,
// also through Open-Meteo.

const HOURS = 24;

/** The saved real day that ships with the site. */
export async function savedDay() {
  const day = await (await fetch(new URL("data/saved-day.json", import.meta.url))).json();
  return { ...day, live: false };
}

/** A date at the place, `days` from now, as YYYY-MM-DD. */
export function localDate(utcOffset, days = 0, now = Date.now()) {
  return new Date(now + utcOffset * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);
}

async function read(url, names) {
  const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error("The forecast service did not answer.");
  const { hourly, utc_offset_seconds: offset } = await response.json();
  for (const name of names) {
    if (hourly?.[name]?.length !== HOURS) throw new Error("The forecast for that day is incomplete.");
  }
  return { hourly, offset };
}

/**
 * The live forecast for one date. The place is rounded to about a kilometre before it is
 * sent, which is finer than the forecast itself.
 */
export async function liveDay({ lat, lon, date }) {
  const where = new URLSearchParams({ latitude: lat.toFixed(2), longitude: lon.toFixed(2), timezone: "auto", start_date: date, end_date: date });
  const wind = ["wind_speed_10m", "wind_direction_10m", "shortwave_radiation", "cloud_cover"];
  const [weather, air] = await Promise.all([
    read(`https://api.open-meteo.com/v1/forecast?${where}&wind_speed_unit=ms&hourly=${wind.join(",")}`, wind),
    read(`https://air-quality-api.open-meteo.com/v1/air-quality?${where}&hourly=pm10`, ["pm10"]),
  ]);
  const { hourly } = weather;
  if (wind.some((name) => hourly[name].includes(null)) || air.hourly.pm10.includes(null)) throw new Error("The forecast for that day is incomplete.");
  return {
    date, lat, lon, live: true, utcOffset: weather.offset / 3600,
    hours: hourly.wind_speed_10m.map((speed, hour) => ({ speed, from: hourly.wind_direction_10m[hour], sun: hourly.shortwave_radiation[hour], cloud: hourly.cloud_cover[hour] })),
    background: air.hourly.pm10,
  };
}
