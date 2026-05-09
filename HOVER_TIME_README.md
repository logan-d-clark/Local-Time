# Real-time local time from cursor coordinates — how it works

This documents the technique behind the "show local time wherever your cursor is" feature. The entire thing runs client-side with no API calls after the initial page load. There is no backend.

---

## The two libraries

### `tz-lookup`
**What it does:** given a latitude and longitude, returns an IANA timezone identifier string (e.g. `America/Chicago`, `Asia/Kathmandu`, `Etc/GMT+5`).

**How it works internally:** the library ships with a bundled dataset (`packed.json`) of world timezone polygons derived from the [timezone-boundary-builder](https://github.com/evansiroky/timezone-boundary-builder) project. On a lookup call it does a two-stage search: a coarse grid lookup to find candidate polygons, then a point-in-polygon ray-casting test against those candidates. For most land locations there are 1–3 candidate polygons; ocean areas resolve immediately. The whole operation runs in under 5 microseconds on modern hardware.

**Package:** [`tz-lookup`](https://www.npmjs.com/package/tz-lookup) (~30 KB including polygon data)

### `moment-timezone` (10-year-range build)
**What it does:** given an IANA timezone identifier, computes the current local time in that zone — including the correct UTC offset, DST status, and abbreviated zone name.

**How it works internally:** the library ships with a bundled copy of the IANA Time Zone Database covering a 10-year window. This database encodes every country's historical and future DST transition rules. `moment.tz(zoneId)` looks up the zone's rule set, applies the correct offset for the current moment, and exposes standard formatting methods.

The `moment-timezone-with-data-10-year-range` build is used specifically because it bundles its own tzdb copy rather than delegating to the host OS or browser's `Intl` API. This makes the output consistent across all browsers and OS versions regardless of how current their system timezone data is.

**Packages:** [`moment`](https://www.npmjs.com/package/moment) + [`moment-timezone`](https://www.npmjs.com/package/moment-timezone) (~35 KB for the 10-year-range data build)

---

## The lookup chain

On every cursor move (throttled to a configurable Hz):

```
Mouse position (pixel x,y)
        ↓  Leaflet converts to
Geographic coordinates (lat, lng)
        ↓  tz-lookup(lat, lng)
IANA timezone ID  →  e.g. "America/Chicago"
        ↓  moment.tz(zoneId).format('HH:mm:ss')
Local time string  →  e.g. "14:23:07"
```

In code, the whole chain is two function calls:

```js
const zoneId = tzlookup(lat, lng);           // polygon lookup, ~5µs
const time   = moment.tz(zoneId).format('HH:mm:ss');  // tzdb lookup + format
```

---

## Why there are no API calls

Both libraries bundle their entire datasets as part of the JavaScript payload that downloads once on first load:

- `tz-lookup` bundles `packed.json` — the full world timezone polygon dataset
- `moment-timezone` bundles the IANA tzdb rules for the selected year range

After that initial download (~65 KB total for both), all lookups run against in-memory data structures. Moving the cursor at 60 Hz produces 60 lookups/second and zero network requests.

---

## Serving `tz-lookup` in a browser

`tz-lookup` is published as a CommonJS module. Its main file uses `require('./packed.json')`, which doesn't work in a browser script tag directly. Two approaches to get around this:

**Option A — esm.sh (used here):** import from `https://esm.sh/tz-lookup@6.1.25`. The esm.sh CDN converts CommonJS packages to ESM at build time and inlines all `require()` calls (including `packed.json`) into a single self-contained module. The browser imports it as a standard ES module — one download, no follow-up requests.

```js
import tzlookup from 'https://esm.sh/tz-lookup@6.1.25';
```

**Option B — bundle it yourself:** run `tz-lookup` through any bundler (esbuild, rollup, webpack) to produce a UMD or ESM file with `packed.json` inlined. Drop the output in your project. Appropriate for production where you control the build pipeline.

`moment` and `moment-timezone` are already published with UMD browser builds, so they load normally as script tags.

---

## Performance

At 60 Hz continuous cursor tracking:

| Operation | Cost per call | Cost per second |
|---|---|---|
| `tzlookup(lat, lng)` | ~5 µs | ~300 µs |
| `moment.tz(zoneId)` + format | ~10 µs | ~600 µs |
| Total | ~15 µs | ~0.9 ms |

This is roughly **0.09% of one CPU core** at 60 Hz — negligible alongside anything else a map or GIS app is doing. The lookup rate can be throttled further (30/15/10 Hz) with proportionally less cost if needed.

---

## Reuse in other contexts

The chain has no dependency on Leaflet or any map library. The only inputs are a latitude and longitude as plain numbers. It works anywhere JavaScript runs:

```js
// Node.js, a bundled React app, a vanilla script — all the same
import tzlookup from 'tz-lookup';
import moment from 'moment-timezone';

function localTimeAt(lat, lng) {
  return moment.tz(tzlookup(lat, lng)).format('HH:mm:ss z');
}

localTimeAt(48.85, 2.35);   // → "14:23:07 CEST"  (Paris)
localTimeAt(35.68, 139.69); // → "21:23:07 JST"   (Tokyo)
localTimeAt(40.71, -74.01); // → "08:23:07 EDT"   (New York)
```

---

## Maintenance note

The `moment-timezone-with-data-10-year-range` build covers a rolling 10-year window of IANA tzdb data. Redeploy every ~2 years to pick up a refreshed build and stay current with new DST rule changes (countries occasionally change their rules — Morocco, Samoa, and Russia have all done so in the past decade).
