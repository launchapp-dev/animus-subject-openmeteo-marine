import { describe, expect, it } from "vitest";
import {
  dateToIso,
  descriptionFromRecord,
  labelsFromRecord,
  listLimit,
  marineSubjectId,
  matchesConfiguredFilters,
  matchesFilters,
  parseMarineSubjectId,
  priorityFromRecord,
  recordsFromResponse,
  seaState,
  statusFromRecord,
  subjectFromRecord,
  titleFromRecord,
} from "./index";

const config = {
  apiUrl: "https://marine-api.open-meteo.com/v1",
  latitude: 37.75,
  longitude: -122.5,
  locationLabel: "San Francisco Offshore",
  timezone: "auto",
  forecastDays: 3,
  limit: 3,
};

const response = {
  latitude: 37.791664,
  longitude: -122.54166,
  timezone: "America/Los_Angeles",
  timezone_abbreviation: "PDT",
  current_units: {
    time: "iso8601",
    interval: "seconds",
    wave_height: "m",
    wave_direction: "deg",
    wave_period: "s",
  },
  current: {
    time: "2026-05-30T05:30",
    interval: 900,
    wave_height: 1.46,
    wave_direction: 282,
    wave_period: 9.25,
  },
  daily_units: {
    time: "iso8601",
    wave_height_max: "m",
    wave_direction_dominant: "deg",
    wave_period_max: "s",
  },
  daily: {
    time: ["2026-05-30", "2026-05-31"],
    wave_height_max: [1.96, 1.88],
    wave_direction_dominant: [285, 285],
    wave_period_max: [10.15, 9.7],
    wind_wave_height_max: [1.26, 0.7],
    wind_wave_direction_dominant: [291, 286],
    wind_wave_period_max: [4.2, 3.8],
    wind_wave_peak_period_max: [4.8, 4.1],
    swell_wave_height_max: [1.7, 1.66],
    swell_wave_direction_dominant: [280, 283],
    swell_wave_period_max: [10.15, 9.7],
    swell_wave_peak_period_max: [12.2, 11.8],
  },
};

const record = recordsFromResponse(response)[0]!;

describe("Open-Meteo marine helpers", () => {
  it("builds ids and records", () => {
    expect(recordsFromResponse(response)).toHaveLength(2);
    expect(marineSubjectId("2026-05-30")).toBe("openmeteo.marine:2026-05-30");
    expect(parseMarineSubjectId("openmeteo.marine:2026-05-30")).toBe("2026-05-30");
    expect(parseMarineSubjectId("2026-05-30")).toBe("2026-05-30");
    expect(() => parseMarineSubjectId("openmeteo.marine:not-a-date")).toThrow(/expected id/);
  });

  it("maps records to subjects", () => {
    const subject = subjectFromRecord(config, record, "2026-05-30T08:00:00Z");
    expect(subject.id).toBe("openmeteo.marine:2026-05-30");
    expect(subject.kind).toBe("openmeteo.marine");
    expect(subject.title).toBe("2026-05-30 marine forecast for San Francisco Offshore");
    expect(subject.status).toBe("in-progress");
    expect(subject.native_status).toBe("moderate");
    expect(subject.assignee).toBe("America/Los_Angeles");
    expect(subject.priority).toBe(3);
    expect(subject.custom?.wave_height_max).toBe(1.96);
    expect(subject.custom?.wave_direction_dominant).toBe(285);
    expect(subject.custom?.swell_wave_height_max).toBe(1.7);
    expect(subject.custom?.sea_state).toBe("moderate");
  });

  it("classifies marine conditions", () => {
    expect(titleFromRecord(config, record)).toBe("2026-05-30 marine forecast for San Francisco Offshore");
    expect(descriptionFromRecord(record)).toBe("moderate seas | wave:1.96m | direction:285deg | period:10.15s | swell:1.7m | wind_wave:1.26m");
    expect(seaState(record)).toBe("moderate");
    expect(seaState({ ...record, waveHeightMax: 0.7 })).toBe("calm");
    expect(seaState({ ...record, waveHeightMax: 3.2 })).toBe("rough");
    expect(seaState({ ...record, waveHeightMax: 5.1 })).toBe("hazardous");
    expect(statusFromRecord({ ...record, waveHeightMax: 5.1 })).toBe("blocked");
    expect(priorityFromRecord({ ...record, waveHeightMax: 3.2 })).toBe(2);
    expect(priorityFromRecord({ ...record, waveHeightMax: 0 })).toBe(4);
  });

  it("labels and filters marine records", () => {
    expect(labelsFromRecord(config, record)).toEqual([
      "openmeteo",
      "marine",
      "waves",
      "moderate",
      "date:2026-05-30",
      "timezone:America/Los_Angeles",
      "location:San Francisco Offshore",
    ]);
    expect(matchesConfiguredFilters({ ...config, localQuery: "moderate" }, record)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, localQuery: "1.96" }, record)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, localQuery: "does-not-match" }, record)).toBe(false);
    expect(matchesFilters(config, record, { labels_all: ["openmeteo", "marine"] })).toBe(true);
  });

  it("normalizes dates and limits", () => {
    expect(dateToIso("2026-05-30")).toBe("2026-05-30T00:00:00.000Z");
    expect(listLimit({ limit: 2 }, 3)).toBe(2);
    expect(listLimit({ limit: 200 }, 3)).toBe(3);
    expect(listLimit({}, 3)).toBe(3);
  });
});
