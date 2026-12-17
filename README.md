# AmanziMzansi

Open, offline-first tools that let trained local youth report water leaks, have every report checked by a person, and keep a public record of whether the pipe got fixed.

**Live demo:** https://amanzi.vula-ai.africa (illustrative data from a demo walk in Parkhurst, Parktown North and Rosebank, Johannesburg)

Source: https://github.com/BuntuMajaja/amanzimzansi · Version **0.2.0** · Apache-2.0 · built by [VULA AI](https://vula-ai.africa)

---

## Why

Johannesburg loses close to half the water it buys. The mayor told council about 45% in December 2026, and Johannesburg Water reported about 46% non-revenue water in 2023/24, roughly a quarter of it physical leaks. Residents see the leaks every day. Most reporting tools still assume one passer-by with data, English and the patience to report once and wait. Nobody tracks the leak to a confirmed repair, and the record belongs to the platform.

AmanziMzansi takes a different route. Paid, trained young people from the community capture leaks on cheap phones, offline. A small model running on the device drafts the report. A second reporter verifies it. Verified reports go to the utility and the ward councillor, and the community keeps the record.

## What is in this repo

| Folder | What it is |
|---|---|
| `site/` | The public dashboard: map, report list, report detail with photos, the AI draft, the verifier's decision and a status timeline. Static files, no server, no database. |
| `pipeline/` | The local pipeline that produces the dashboard data from field photos. |
| `aggregator/` | v0.1.0, the June 2026 prototype. It pulled Johannesburg Water fault data and City of Johannesburg open data into ward pages. Kept for history; not deployed from here. |

### The pipeline

```
raw photos ──► prepare_photos.py ──► draft_reports.mjs ──► verified.json ──► build_reports.mjs ──► site/data/reports.json
               crop out plates,      local vision model      a person         merge AI draft
               people and fingers;   (Ollama) drafts type,   confirms or      and verified
               strip all metadata    severity, what's        corrects each    record
                                     missing                 draft
```

1. **Clean.** `python pipeline/prepare_photos.py <raw folder>` applies the privacy crops in `pipeline/photos.json`, resizes, and writes fresh JPEGs with no EXIF, GPS or maker data. Raw files never enter the repo.
2. **Draft locally.** `node pipeline/draft_reports.mjs` sends each photo to a small vision model in [Ollama](https://ollama.com) on the same laptop (default `lfm3-vl:2b`, about 1.5 GB). No cloud call, no API key, no data cost. The model returns type, severity class and what the reporter should add.
3. **Verify.** A second reporter reviews each draft. Their decision lives in `pipeline/verified.json` and is what gets published.
4. **Build.** `node pipeline/build_reports.mjs` merges both into `site/data/reports.json`. The dashboard shows how often the AI draft was kept as-is.

Run the dashboard locally with any static server, for example `npx serve site`.

### What the toolkit will not claim

- Severity is a visual class only: drip, stream or burst. It never estimates litres or flow from a photo.
- Any loss figure is an indicative range and labelled as an estimate.
- Transcripts help; the original audio is the record.
- A person verifies every report before it is referred.

## The fellowship plan (2027 to 2028)

A twelve-month build with the **Westbury Youth Centre** in Westbury, Johannesburg, which sits next to a school and has access to the local community radio station.

| Quarter | What gets done |
|---|---|
| Q1 | Co-design at the centre: the reporting form, severity labels and safety rules, shaped by the first cohort, who are paid for that time. Community data agreement. Baseline of leaks and repair times. First 25 trained. |
| Q2 | Offline prototype live on phones. Paid cohort reporting. First open dataset release, if the steward group approves. |
| Q3 | Feedback loop with the utility and repair tracking. 60 trained. |
| Q4 | Evaluation and a published model card. Playbook. 100 trained. A second city or organisation forks the kit. |

**Year-one measures:** youth trained and paid, reports captured and verified, reports referred with tracking, repairs confirmed by a revisit photo, median days from report to repair, severity accuracy on a held-out test set (target at least 80% on three classes), offline sync success (target at least 95%).

## Draft community charter

This is a starting draft. The first cohort and the steward group will rewrite it in Q1.

1. **The steward group holds the power.** Youth reporters and the youth centre hold most of the seats. The group decides what is collected, what is published and who gets access. It meets monthly and its minutes are public.
2. **Data is held in trust for the community.** VULA AI operates the tools and does not own the data. The data agreement follows a guardianship model, adapted to Westbury.
3. **Consent comes first.** Reporters photograph the leak, not people. Residents can refuse capture or ask for deletion. Faces and number plates are blurred before anything leaves the phone. Locations are kept to the street, not the household.
4. **The steward group can block any release.** No dataset goes public without its approval.
5. **Reporters are paid directly.** Stipends go straight to reporters, with no middle contractor, and totals are published.
6. **The city receives; it does not control.** Johannesburg Water and the ward councillor receive verified reports. The community keeps the record of what was fixed.
7. **Safety over speed.** Reporters work in pairs, in daylight. They never enter private property, trenches or roadworks, and they do not confront officials or contractors.
8. **Lights-out pledge.** If VULA AI stops, the code, documentation, data agreement and any approved dataset stay public, and the keys pass to the steward group.

## Openness

- Code: Apache-2.0, public from month one.
- Documentation, curriculum and playbook: CC BY 4.0.
- Dataset: under a community-governed licence, once the steward group approves.
- Model: the on-device classifier and its model card, with accuracy and failure cases.
- Everything here works without buying anything from VULA AI.

## Roadmap

| Version | Scope |
|---|---|
| 0.1.0 | Aggregator of Johannesburg water-fault feeds (June 2026). |
| **0.2.0** | **Field layer demo: photo cleaning, local AI drafting, human verification, public dashboard.** |
| 0.3.0 | Voice notes in the pipeline, with local transcription in isiZulu, Sesotho, Afrikaans and English. |
| 0.4.0 | Offline capture app for Android, with blurring on the device and sync when there is signal. |
| 0.5.0 | Referral to the utility, plus repair confirmation by revisit photo. |
| 1.0.0 | Fellowship pilot release with the Westbury cohort. |

## Change log

### 0.2.0 (17 Dec 2026)
- New standalone repo, separate from VULA Field Reporter. No shared code or services.
- Photo cleaning script with privacy crops and metadata stripping.
- Local vision-model drafting through Ollama.
- Human verification layer and data build step.
- Static public dashboard with map, filters, report detail and status timeline.
- Draft community charter and fellowship plan.

### 0.1.0 (June 2026, recovered 16 Dec 2026)
- Express and Postgres aggregator of Johannesburg Water and City of Johannesburg fault data, with ward and municipality pages.

## Versioning

Semantic versioning (MAJOR.MINOR.PATCH). Roadmap items name their target version. Every release adds an entry to the change log above.

## Licence

Apache License 2.0. See [LICENSE](LICENSE).
