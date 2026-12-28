# The Two Currents

A 3D life sim set in the Amazon around 1300. Walk the basin as Yara or Kauê, and find the other before the solstice flood crests.

![Two conversations on a phone screen](screenshots/talking.jpg)

![Houses and objects, before and after they were rebuilt](screenshots/buildings.jpg)

## Run it

Needs Node 22 or newer.

```
npm install
npm run dev            # play in a browser while editing
npm test               # unit tests
npm run build          # web version, in dist/
npm run build:single   # the same game as one HTML file, in dist-single/
npm run size           # checks both against the size limits
```

## How changes go live

1. Push to `main`.
2. GitHub runs the tests and both builds (`.github/workflows/check.yml`). The single-file version can be downloaded from the run's page.
3. Cloudflare builds and publishes the web version at https://two-currents.rcw24n6svr.workers.dev. The setup is in HANDOFF.md, "Hosting".

## Where things are

- HANDOFF.md: how it is built and how to extend it
- PERF.md: speed, measured on a phone
- PHASE2.md: the design that playing together was built from
- CREDITS.md: where the models, textures and animations come from. All of it is CC0.
- tools/README.md: how the people are made
