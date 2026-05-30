import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-openmeteo-marine";
const VERSION = "0.1.0";
const SUBJECT_KIND = "openmeteo.marine";
const DEFAULT_API_URL = "https://marine-api.open-meteo.com/v1";
const DEFAULT_LATITUDE = 37.75;
const DEFAULT_LONGITUDE = -122.5;
const DEFAULT_TIMEZONE = "auto";

interface Config {
  apiUrl: string;
  latitude: number;
  longitude: number;
  locationLabel?: string;
  timezone: string;
  forecastDays: number;
  localQuery?: string;
  limit: number;
}

interface OpenMeteoMarineResponse {
  latitude?: number;
  longitude?: number;
  generationtime_ms?: number;
  utc_offset_seconds?: number;
  timezone?: string;
  timezone_abbreviation?: string;
  current?: Record<string, unknown>;
  current_units?: Record<string, string>;
  daily?: {
    time?: string[];
    wave_height_max?: number[];
    wave_direction_dominant?: number[];
    wave_period_max?: number[];
    wind_wave_height_max?: number[];
    wind_wave_direction_dominant?: number[];
    wind_wave_period_max?: number[];
    wind_wave_peak_period_max?: number[];
    swell_wave_height_max?: number[];
    swell_wave_direction_dominant?: number[];
    swell_wave_period_max?: number[];
    swell_wave_peak_period_max?: number[];
  };
  daily_units?: Record<string, string>;
}

interface MarineRecord {
  date: string;
  waveHeightMax?: number;
  waveDirectionDominant?: number;
  wavePeriodMax?: number;
  windWaveHeightMax?: number;
  windWaveDirectionDominant?: number;
  windWavePeriodMax?: number;
  windWavePeakPeriodMax?: number;
  swellWaveHeightMax?: number;
  swellWaveDirectionDominant?: number;
  swellWavePeriodMax?: number;
  swellWavePeakPeriodMax?: number;
  source: OpenMeteoMarineResponse;
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  return (raw ?? fallback).replace(/\/+$/, "");
}

function readNumber(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? value : fallback;
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function readConfig(): Config {
  const forecastDays = readPositiveInt(optionalEnv("OPENMETEO_MARINE_FORECAST_DAYS"), 3, 16);
  return {
    apiUrl: normalizeBaseUrl(optionalEnv("OPENMETEO_MARINE_API_URL"), DEFAULT_API_URL),
    latitude: readNumber(optionalEnv("OPENMETEO_MARINE_LATITUDE"), DEFAULT_LATITUDE),
    longitude: readNumber(optionalEnv("OPENMETEO_MARINE_LONGITUDE"), DEFAULT_LONGITUDE),
    locationLabel: optionalEnv("OPENMETEO_MARINE_LOCATION_LABEL"),
    timezone: optionalEnv("OPENMETEO_MARINE_TIMEZONE") ?? DEFAULT_TIMEZONE,
    forecastDays,
    localQuery: optionalEnv("OPENMETEO_MARINE_LOCAL_QUERY"),
    limit: readPositiveInt(optionalEnv("OPENMETEO_MARINE_LIMIT"), forecastDays, 16),
  };
}

function encodePart(value: string): string {
  return encodeURIComponent(value);
}

function decodePart(value: string): string {
  return decodeURIComponent(value);
}

function marineSubjectId(date: string): string {
  return `${SUBJECT_KIND}:${encodePart(date)}`;
}

function parseMarineSubjectId(id: string): string {
  const raw = id.startsWith(`${SUBJECT_KIND}:`) ? id.slice(`${SUBJECT_KIND}:`.length) : id;
  const date = decodePart(raw).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`expected id '${SUBJECT_KIND}:<yyyy-mm-dd>', got '${id}'`);
  return date;
}

function seaState(record: MarineRecord): string {
  const height = record.waveHeightMax ?? record.swellWaveHeightMax ?? 0;
  if (height >= 5) return "hazardous";
  if (height >= 3) return "rough";
  if (height >= 1.5) return "moderate";
  if (height > 0) return "calm";
  return "unknown";
}

function statusFromRecord(record: MarineRecord): SubjectStatus {
  const state = seaState(record);
  if (state === "hazardous") return "blocked";
  if (state === "rough" || state === "moderate") return "in-progress";
  return "ready";
}

function priorityFromRecord(record: MarineRecord): number {
  const height = record.waveHeightMax ?? 0;
  const period = record.wavePeriodMax ?? 0;
  if (height >= 5 || period >= 18) return 1;
  if (height >= 3 || period >= 14) return 2;
  if (height > 0) return 3;
  return 4;
}

function locationLabel(config: Config): string {
  return config.locationLabel ?? `${config.latitude},${config.longitude}`;
}

function titleFromRecord(config: Config, record: MarineRecord): string {
  return `${record.date} marine forecast for ${locationLabel(config)}`;
}

function dateToIso(date: string): string {
  return `${date}T00:00:00.000Z`;
}

function labelsFromRecord(config: Config, record: MarineRecord): string[] {
  const labels = new Set<string>(["openmeteo", "marine", "waves", seaState(record), `date:${record.date}`, `timezone:${record.source.timezone ?? config.timezone}`]);
  if (config.locationLabel) labels.add(`location:${config.locationLabel}`);
  if ((record.waveHeightMax ?? 0) >= 3) labels.add("high-waves");
  if ((record.swellWaveHeightMax ?? 0) >= 2) labels.add("swell");
  if ((record.wavePeriodMax ?? 0) >= 14) labels.add("long-period");
  return [...labels];
}

function descriptionFromRecord(record: MarineRecord): string {
  const waveUnit = record.source.daily_units?.wave_height_max ?? "m";
  const periodUnit = record.source.daily_units?.wave_period_max ?? "s";
  const directionUnit = record.source.daily_units?.wave_direction_dominant ?? "deg";
  return [
    `${seaState(record)} seas`,
    record.waveHeightMax !== undefined ? `wave:${record.waveHeightMax}${waveUnit}` : undefined,
    record.waveDirectionDominant !== undefined ? `direction:${record.waveDirectionDominant}${directionUnit}` : undefined,
    record.wavePeriodMax !== undefined ? `period:${record.wavePeriodMax}${periodUnit}` : undefined,
    record.swellWaveHeightMax !== undefined ? `swell:${record.swellWaveHeightMax}${waveUnit}` : undefined,
    record.windWaveHeightMax !== undefined ? `wind_wave:${record.windWaveHeightMax}${waveUnit}` : undefined,
  ].filter(Boolean).join(" | ");
}

function subjectFromRecord(config: Config, record: MarineRecord, fetchedAt = new Date().toISOString()): Subject {
  return {
    id: marineSubjectId(record.date),
    kind: SUBJECT_KIND,
    title: titleFromRecord(config, record),
    description: descriptionFromRecord(record),
    status: statusFromRecord(record),
    created_at: dateToIso(record.date),
    updated_at: fetchedAt,
    labels: labelsFromRecord(config, record),
    assignee: record.source.timezone ?? config.timezone,
    url: "https://open-meteo.com/en/docs/marine-weather-api",
    native_status: seaState(record),
    priority: priorityFromRecord(record),
    custom: {
      date: record.date,
      location_label: config.locationLabel,
      latitude: record.source.latitude ?? config.latitude,
      longitude: record.source.longitude ?? config.longitude,
      timezone: record.source.timezone,
      timezone_abbreviation: record.source.timezone_abbreviation,
      wave_height_max: record.waveHeightMax,
      wave_direction_dominant: record.waveDirectionDominant,
      wave_period_max: record.wavePeriodMax,
      wind_wave_height_max: record.windWaveHeightMax,
      wind_wave_direction_dominant: record.windWaveDirectionDominant,
      wind_wave_period_max: record.windWavePeriodMax,
      wind_wave_peak_period_max: record.windWavePeakPeriodMax,
      swell_wave_height_max: record.swellWaveHeightMax,
      swell_wave_direction_dominant: record.swellWaveDirectionDominant,
      swell_wave_period_max: record.swellWavePeriodMax,
      swell_wave_peak_period_max: record.swellWavePeakPeriodMax,
      sea_state: seaState(record),
      daily_units: record.source.daily_units,
      current: record.source.current,
      current_units: record.source.current_units,
      raw: record.source,
    },
  };
}

function recordsFromResponse(response: OpenMeteoMarineResponse): MarineRecord[] {
  const dates = response.daily?.time ?? [];
  return dates.map((date, index) => ({
    date,
    waveHeightMax: response.daily?.wave_height_max?.[index],
    waveDirectionDominant: response.daily?.wave_direction_dominant?.[index],
    wavePeriodMax: response.daily?.wave_period_max?.[index],
    windWaveHeightMax: response.daily?.wind_wave_height_max?.[index],
    windWaveDirectionDominant: response.daily?.wind_wave_direction_dominant?.[index],
    windWavePeriodMax: response.daily?.wind_wave_period_max?.[index],
    windWavePeakPeriodMax: response.daily?.wind_wave_peak_period_max?.[index],
    swellWaveHeightMax: response.daily?.swell_wave_height_max?.[index],
    swellWaveDirectionDominant: response.daily?.swell_wave_direction_dominant?.[index],
    swellWavePeriodMax: response.daily?.swell_wave_period_max?.[index],
    swellWavePeakPeriodMax: response.daily?.swell_wave_peak_period_max?.[index],
    source: response,
  }));
}

function matchesConfiguredFilters(config: Config, record: MarineRecord): boolean {
  if (!config.localQuery) return true;
  const needle = config.localQuery.toLowerCase();
  const haystack = [
    record.date,
    seaState(record),
    config.locationLabel,
    record.source.timezone,
    record.waveHeightMax,
    record.waveDirectionDominant,
    record.wavePeriodMax,
    record.windWaveHeightMax,
    record.swellWaveHeightMax,
  ].join(" ").toLowerCase();
  return haystack.includes(needle);
}

function matchesFilters(config: Config, record: MarineRecord, params: SubjectListParams): boolean {
  if (!record.date || !matchesConfiguredFilters(config, record)) return false;
  const subject = subjectFromRecord(config, record);
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((label) => labels.has(label))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((label) => labels.has(label))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

function listLimit(params: SubjectListParams, fallback: number): number {
  const value = params.limit;
  if (value === undefined || !Number.isFinite(value) || value < 1) return fallback;
  return Math.min(Math.trunc(value), fallback);
}

class OpenMeteoMarineClient {
  constructor(private readonly config: Config) {}

  async requestJson<T>(path: string, query: Record<string, string | number | undefined> = {}): Promise<T> {
    const url = new URL(`${this.config.apiUrl}${path}`);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME}; mailto:opensource@launchapp.dev)`,
      },
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Open-Meteo Marine API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    return JSON.parse(text) as T;
  }

  async list(): Promise<MarineRecord[]> {
    const response = await this.requestJson<OpenMeteoMarineResponse>("/marine", {
      latitude: this.config.latitude,
      longitude: this.config.longitude,
      current: "wave_height,wave_direction,wave_period",
      daily: "wave_height_max,wave_direction_dominant,wave_period_max,wind_wave_height_max,wind_wave_direction_dominant,wind_wave_period_max,wind_wave_peak_period_max,swell_wave_height_max,swell_wave_direction_dominant,swell_wave_period_max,swell_wave_peak_period_max",
      forecast_days: this.config.forecastDays,
      timezone: this.config.timezone,
    });
    return recordsFromResponse(response).slice(0, this.config.limit);
  }

  async get(date: string): Promise<MarineRecord> {
    const record = (await this.list()).find((candidate) => candidate.date === date);
    if (!record) throw new Error(`Open-Meteo marine forecast not found: ${date}`);
    return record;
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: OpenMeteoMarineClient; config: Config } | null = null;
  const runtime = (): { client: OpenMeteoMarineClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new OpenMeteoMarineClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const records = (await client.list()).slice(0, listLimit(params, config.limit));
      return {
        subjects: records.filter((record) => matchesFilters(config, record, params)).map((record) => subjectFromRecord(config, record)),
        next_cursor: null,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { client, config } = runtime();
      return subjectFromRecord(config, await client.get(parseMarineSubjectId(params.id)));
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: false,
        native_status_values: ["calm", "moderate", "rough", "hazardous", "unknown"],
        status_dispatch_hints: [
          { native_status: "hazardous", status: "blocked" },
          { native_status: "rough", status: "in-progress" },
          { native_status: "calm", status: "ready" },
        ],
        custom_fields: ["date", "location_label", "latitude", "longitude", "timezone", "timezone_abbreviation", "wave_height_max", "wave_direction_dominant", "wave_period_max", "wind_wave_height_max", "wind_wave_direction_dominant", "wind_wave_period_max", "wind_wave_peak_period_max", "swell_wave_height_max", "swell_wave_direction_dominant", "swell_wave_period_max", "swell_wave_peak_period_max", "sea_state", "daily_units", "current", "current_units", "raw"],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        await client.list();
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export {
  OpenMeteoMarineClient,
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
};

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "Open-Meteo marine forecasts subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "OPENMETEO_MARINE_LATITUDE", description: `Optional latitude. Defaults to ${DEFAULT_LATITUDE}.`, required: false },
    { name: "OPENMETEO_MARINE_LONGITUDE", description: `Optional longitude. Defaults to ${DEFAULT_LONGITUDE}.`, required: false },
    { name: "OPENMETEO_MARINE_LOCATION_LABEL", description: "Optional human-readable marine location label.", required: false },
    { name: "OPENMETEO_MARINE_TIMEZONE", description: `Optional timezone. Defaults to ${DEFAULT_TIMEZONE}.`, required: false },
    { name: "OPENMETEO_MARINE_FORECAST_DAYS", description: "Optional marine forecast days from 1 to 16. Defaults to 3.", required: false },
    { name: "OPENMETEO_MARINE_API_URL", description: `Optional Open-Meteo Marine API base URL. Defaults to ${DEFAULT_API_URL}.`, required: false },
    { name: "OPENMETEO_MARINE_LOCAL_QUERY", description: "Optional local text query applied to marine forecasts after fetch.", required: false },
    { name: "OPENMETEO_MARINE_LIMIT", description: "Optional maximum marine forecast count from 1 to 16. Defaults to forecast days.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
