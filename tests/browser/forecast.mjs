// Answers the page's forecast requests with the saved day, so tests need no network.
import { readFileSync } from "node:fs";

const saved = JSON.parse(readFileSync(new URL("../../sites/downwind/site/data/saved-day.json", import.meta.url), "utf8"));

export async function fakeForecast(context) {
  const weather = {
    utc_offset_seconds: 19_800,
    hourly: {
      wind_speed_10m: saved.hours.map((hour) => hour.speed), wind_direction_10m: saved.hours.map((hour) => hour.from),
      shortwave_radiation: saved.hours.map((hour) => hour.sun), cloud_cover: saved.hours.map((hour) => hour.cloud),
    },
  };
  const air = { utc_offset_seconds: 19_800, hourly: { pm10: saved.background } };
  const asked = [];
  await context.route(/https:\/\/(api|air-quality-api)\.open-meteo\.com\//, (route) => {
    asked.push(route.request().url());
    route.fulfill({ json: route.request().url().includes("air-quality") ? air : weather, headers: { "Access-Control-Allow-Origin": "*" } });
  });
  return asked;
}
