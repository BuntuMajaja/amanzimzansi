// Step 3: merge AI drafts with the human verification layer into the public dataset.
//   node pipeline/build_reports.mjs   ->  site/data/reports.json
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const verified = JSON.parse(await readFile(path.join(here, "verified.json"), "utf8"));
let drafts = { drafts: [] };
try { drafts = JSON.parse(await readFile(path.join(here, "out", "drafts.json"), "utf8")); } catch {}
const byId = Object.fromEntries(drafts.drafts.map((d) => [d.id, d]));

const reports = verified.reports.map((r) => {
  const d = byId[r.id];
  const ai = d?.draft || null;
  return {
    ...r,
    ai: ai && {
      model: d.model,
      seconds: d.seconds,
      type: ai.type ?? null,
      severity: ai.severity ?? null,
      description: ai.description ?? ai.raw ?? null,
      agreed: ai.type === r.type && ai.severity === r.severity,
    },
  };
});

const out = { area: verified.area, generated: new Date().toISOString(), version: "0.2.0", reports };
await writeFile(path.join(here, "..", "site", "data", "reports.json"), JSON.stringify(out, null, 2));
console.log(`wrote ${reports.length} reports, ${reports.filter((r) => r.ai?.agreed).length} AI drafts matched the verifier`);
