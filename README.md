# animus-subject-openmeteo-marine

Open-Meteo marine forecasts subject backend plugin for Animus.

This plugin uses the public Open-Meteo Marine Weather API to expose daily marine conditions as Animus subjects, including wave height, dominant wave direction, wave period, wind-wave metrics, swell metrics, and current wave observations for a configured coordinate.

## Usage

```sh
animus plugin install launchapp-dev/animus-subject-openmeteo-marine
```

Optional environment:

- `OPENMETEO_MARINE_LATITUDE`: latitude, default `37.75`
- `OPENMETEO_MARINE_LONGITUDE`: longitude, default `-122.5`
- `OPENMETEO_MARINE_LOCATION_LABEL`: human-readable marine location label
- `OPENMETEO_MARINE_TIMEZONE`: timezone, default `auto`
- `OPENMETEO_MARINE_FORECAST_DAYS`: forecast days from 1 to 16, default `3`
- `OPENMETEO_MARINE_API_URL`: API base URL, default `https://marine-api.open-meteo.com/v1`
- `OPENMETEO_MARINE_LOCAL_QUERY`: local post-fetch text filter
- `OPENMETEO_MARINE_LIMIT`: max marine forecast records from 1 to 16, default forecast days

## Development

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run manifest
```
