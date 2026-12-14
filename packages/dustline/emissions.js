// How much PM10 a job gives off, in grams per second, from published emission factors.
// Every factor was read at its source. They are averages from the United States, so an
// individual site can easily be half or double.

const KG_PER_SHORT_TON = 907.185;
const KG_PER_POUND = 0.453592;
// CARB's factors assume work five days a week, 8 am to 4 pm: 173 hours a month.
const HOURS_PER_MONTH = (5 * 8 * 52) / 12;

const CARB = {
  name: "California Air Resources Board, section 7.7, Building Construction Dust (2002)",
  url: "https://ww2.arb.ca.gov/sites/default/files/EI-AREASRC/onehtm/one7-7.htm",
};
const AP42_CONCRETE = {
  name: "US EPA AP-42, section 11.12, Concrete Batching, table 11.12-2 (2006)",
  url: "https://www.epa.gov/sites/default/files/2020-10/documents/c11s12.pdf",
};

const perAcreMonth = (tons) => (tons * KG_PER_SHORT_TON * 1000) / (HOURS_PER_MONTH * 3600);
const perTonneHour = (poundsPerTon) => (poundsPerTon * KG_PER_POUND * 1000) / 0.907185 / 3600;

/**
 * The jobs a diary can list. `per` names the size the job is measured in. `gps` is grams
 * per second for one unit of that size, and `damped` the same with dust control running.
 */
export const JOBS = {
  earthworks: {
    label: "Digging and moving earth", per: "acres",
    gps: perAcreMonth(0.42), damped: perAcreMonth(0.42) / 2,
    control: "Water sprayed on the ground and haul road", source: CARB,
    note: "CARB's figure for large earthmoving. Damping is taken as 50%, the effect CARB assumes for watering.",
  },
  building: {
    label: "General building work", per: "acres",
    gps: perAcreMonth(0.22), damped: perAcreMonth(0.11),
    control: "Water sprayed on the ground and stockpiles", source: CARB,
    note: "CARB's average is 0.11 tons per acre per month with watering, and double that without.",
  },
  batching: {
    label: "Loading concrete trucks", per: "tonnes of cement an hour",
    gps: perTonneHour(0.31), damped: perTonneHour(0.0263),
    control: "Dust collector and enclosed loading chute", source: AP42_CONCRETE,
    note: "Truck-mix loading: 0.310 pounds of PM10 per ton of cement uncontrolled, 0.0263 controlled.",
  },
};

/** Grams of PM10 per second for one job: {kind, size, damped}. */
export function emissionRate({ kind, size, damped = false }) {
  const job = JOBS[kind];
  if (!job) throw new Error(`Unknown kind of job: ${kind}.`);
  if (!(size >= 0)) throw new Error("A job needs a size.");
  return size * (damped ? job.damped : job.gps);
}
