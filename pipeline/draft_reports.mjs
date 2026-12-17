// Step 2 of the pipeline: a local vision model drafts a leak report for each photo.
// Runs fully offline against Ollama on the reporter's laptop. No cloud call, no API key.
//
//   ollama pull lfm3-vl:2b
//   node pipeline/draft_reports.mjs            # writes pipeline/out/drafts.json
//
// Env: OLLAMA_HOST (default http://127.0.0.1:11434), AMANZI_MODEL (default lfm3-vl:2b)
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
// OLLAMA_HOST is often a bind address like "0.0.0.0:11434"; turn it into a URL we can call.
let host = process.env.OLLAMA_HOST || "127.0.0.1:11434";
if (!/^https?:\/\//.test(host)) host = "http://" + host;
host = host.replace("0.0.0.0", "127.0.0.1");
const model = process.env.AMANZI_MODEL || "lfm3-vl:2b";

const PROMPT = `You are helping a community water reporter in Johannesburg.
Look at the photo and return JSON only, with these keys:
"type": one of "leak", "hazard", "infrastructure", "not_water"
"severity": one of "drip", "stream", "burst", "none"
"surface": short phrase, e.g. "pavement", "road", "verge"
"description": one plain sentence about what is visible
"missing": list of things the reporter should add (e.g. "close-up of source", "street name")
Rules: judge severity only from what is visible. Never estimate litres or flow rate.`;

const verified = JSON.parse(await readFile(path.join(here, "verified.json"), "utf8"));
const drafts = [];
for (const r of verified.reports) {
  const img = await readFile(path.join(here, "..", "site", "photos", r.photos[0]));
  const t0 = Date.now();
  const res = await fetch(`${host}/api/generate`, {
    method: "POST",
    body: JSON.stringify({ model, prompt: PROMPT, images: [img.toString("base64")], format: "json", stream: false, options: { temperature: 0 } }),
  });
  const body = await res.json();
  let draft;
  try { draft = JSON.parse(body.response); } catch { draft = { raw: body.response }; }
  drafts.push({ id: r.id, model, seconds: +((Date.now() - t0) / 1000).toFixed(1), draft });
  console.log(r.id, drafts.at(-1).seconds + "s", JSON.stringify(draft).slice(0, 120));
}
await mkdir(path.join(here, "out"), { recursive: true });
await writeFile(path.join(here, "out", "drafts.json"), JSON.stringify({ model, generated: new Date().toISOString(), drafts }, null, 2));
