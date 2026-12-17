# AmanziMzansi

Open, offline-first tools for community water-leak reporting. Trained local reporters capture leaks on a phone, a small model on the device drafts the report, and a person verifies it before it goes anywhere.

**Live demo:** https://amanzi.vula-ai.africa (illustrative data)

Version **0.2.0** · Apache-2.0 · built by [VULA AI](https://vula-ai.africa)

---

## What is in this repo

| Folder | What it is |
|---|---|
| `site/` | The public dashboard: map, report list and report detail. Static files, no server, no database. |
| `pipeline/` | The local pipeline that turns field photos into dashboard data. |
| `aggregator/` | v0.1.0, an earlier prototype that gathered public water-fault data. Kept for history; not deployed. |

## How the pipeline works

```
photos ──► prepare_photos.py ──► draft_reports.mjs ──► verified.json ──► build_reports.mjs ──► site/data/reports.json
           privacy crops,        local vision model     a person          merge draft and
           strip metadata        drafts each report     checks each one   verified record
```

1. **Clean.** `python pipeline/prepare_photos.py <photo folder>` crops out people and number plates, resizes, and strips all metadata. Original photos never enter the repo.
2. **Draft locally.** `node pipeline/draft_reports.mjs` sends each photo to a small vision model running in [Ollama](https://ollama.com) on the same machine (default `lfm3-vl:2b`). No cloud call and no API key.
3. **Verify.** A person confirms or corrects each draft in `pipeline/verified.json`.
4. **Build.** `node pipeline/build_reports.mjs` writes `site/data/reports.json`.

To view the dashboard locally, serve the `site/` folder with any static server, for example `npx serve site`.

## Principles

- Severity is a visual class only: drip, stream or burst. The tools never estimate flow or volume from a photo.
- A person verifies every report before it is shared.
- Photograph the fault, not people. Faces and number plates are removed before publishing.
- The community that collects the data decides what is published.

## Roadmap

| Version | Scope |
|---|---|
| 0.1.0 | Aggregator of public water-fault data. |
| **0.2.0** | **Photo cleaning, local AI drafting, human verification, public dashboard.** |
| 0.3.0 | Voice notes with local transcription in South African languages. |
| 0.4.0 | Offline capture app for Android. |
| 0.5.0 | Referral tracking and repair confirmation. |

## Change log

### 0.2.0 (17 Dec 2026)
- Standalone repo.
- Photo cleaning with privacy crops and metadata stripping.
- Local vision-model drafting through Ollama.
- Human verification step and data build.
- Static dashboard with map, filters and report detail.

### 0.1.0 (June 2026)
- Aggregator of public water-fault data with ward pages.

## Versioning

Semantic versioning (MAJOR.MINOR.PATCH). Every release adds a change-log entry.

## Licence

Apache License 2.0. See [LICENSE](LICENSE).
