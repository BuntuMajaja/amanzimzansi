# AmanziMzansi v0.1.0

First water prototype (built June 2026 on Polsia, source recovered 16 Dec 2026). An information **aggregator**: it ingests Johannesburg water-fault data (Johannesburg Water portal scraper and City of Johannesburg OpenData feed, every 4 hours), water news and municipal tariffs, and shows ward and municipality pages with estimated losses. No field capture yet.

**Versioning:** semver. v0.1.0 = the aggregator as recovered. The next minor version (v0.2.0) adds the field-reporting layer (trained youth capture photos and voice notes) from Field Reporter.


Not deployed from this repo. To run it you need Node 20+ and a PostgreSQL `DATABASE_URL`; then `npm install`, `npm run migrate`, `npm start`.
