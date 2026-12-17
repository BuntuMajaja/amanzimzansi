const COLORS = { burst: "var(--burst)", stream: "var(--stream)", drip: "var(--drip)" };
const TYPE_COLORS = { hazard: "var(--hazard)", infrastructure: "var(--hazard)", not_water: "var(--none)" };
const STATUS = { verified: "Verified", referred: "Referred to Johannesburg Water", repair_in_progress: "Repair in progress", closed: "Closed" };
const TYPE = { leak: "Leak", hazard: "Hazard", infrastructure: "Exposed infrastructure", not_water: "Not a water fault" };
const FILTERS = [["all", "All"], ["burst", "Burst"], ["stream", "Stream"], ["drip", "Drip"], ["other", "Other faults"], ["not_water", "Screened out"]];

const color = (r) => (r.type === "leak" ? COLORS[r.severity] : TYPE_COLORS[r.type]);
const label = (r) => (r.type === "leak" ? r.severity : TYPE[r.type]);
const fmt = (iso) => new Date(iso).toLocaleString("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

let data, map, markers = {}, filter = "all";

fetch("data/reports.json").then((r) => r.json()).then((d) => { data = d; init(); });

function init() {
  document.getElementById("area").textContent = data.area;
  const R = data.reports, leaks = R.filter((r) => r.type === "leak");
  const ai = R.filter((r) => r.ai), agreed = ai.filter((r) => r.ai.agreed).length;
  const stats = [
    [R.length, "reports captured"],
    [leaks.length, "water leaks verified"],
    [leaks.filter((r) => r.severity === "burst").length, "bursts"],
    [R.filter((r) => r.status === "referred" || r.status === "repair_in_progress").length, "with the utility"],
    [ai.length ? Math.round((agreed / ai.length) * 100) + "%" : "–", "AI drafts confirmed by a person"],
  ];
  document.getElementById("stats").innerHTML = stats.map(([n, l]) => `<div class="stat"><div class="num">${n}</div><div class="lbl">${l}</div></div>`).join("");

  map = L.map("map", { scrollWheelZoom: false });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: '&copy; <a href=\"https://www.openstreetmap.org/copyright\">OpenStreetMap</a> contributors', maxZoom: 19,
  }).addTo(map);
  R.forEach((r) => {
    const icon = L.divIcon({ className: "", html: `<div class="pin" style="background:${color(r)}"></div>`, iconSize: [18, 18] });
    markers[r.id] = L.marker([r.lat, r.lon], { icon }).addTo(map).on("click", () => open(r.id))
      .bindTooltip(`${r.id} · ${esc(label(r))}`);
  });
  map.fitBounds(L.latLngBounds(R.map((r) => [r.lat, r.lon])).pad(0.15));

  document.getElementById("filters").innerHTML = FILTERS.map(([k, l]) => `<button class="chip${k === filter ? " on" : ""}" data-k="${k}">${l}</button>`).join("");
  document.getElementById("filters").onclick = (e) => { if (e.target.dataset.k) { filter = e.target.dataset.k; init.renderFilters(); render(); } };
  init.renderFilters = () => document.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c.dataset.k === filter));
  render();
  document.getElementById("close").onclick = close;
  document.getElementById("drawer").onclick = (e) => { if (e.target.id === "drawer") close(); };
  document.addEventListener("keydown", (e) => e.key === "Escape" && close());
}

function match(r) {
  if (filter === "all") return true;
  if (filter === "other") return r.type === "hazard" || r.type === "infrastructure";
  if (filter === "not_water") return r.type === "not_water";
  return r.type === "leak" && r.severity === filter;
}

function render() {
  const R = data.reports.filter(match).sort((a, b) => b.time.localeCompare(a.time));
  Object.entries(markers).forEach(([id, m]) => m.setOpacity(R.some((r) => r.id === id) ? 1 : 0.15));
  document.getElementById("list").innerHTML = R.map((r) => `
    <li class="item" data-id="${r.id}">
      <img src="photos/${r.photos[0]}" alt="" loading="lazy">
      <div>
        <div class="t">${esc(r.street)}</div>
        <div><span class="badge" style="background:${color(r)}">${esc(label(r))}</span><span class="status">${STATUS[r.status]}</span></div>
        <div class="m">${r.id} · ${fmt(r.time)}</div>
      </div>
    </li>`).join("");
  document.querySelectorAll(".item").forEach((el) => {
    el.onclick = () => open(el.dataset.id);
    el.onmouseenter = () => markers[el.dataset.id].openTooltip();
    el.onmouseleave = () => markers[el.dataset.id].closeTooltip();
  });
}

function timeline(r) {
  const t = new Date(r.time), add = (m) => fmt(new Date(t.getTime() + m * 60000).toISOString());
  const order = ["captured", "verified", "referred", "repair_in_progress", "closed"];
  const reached = r.status === "closed" && r.type === "not_water" ? 2 : order.indexOf(r.status === "verified" ? "verified" : r.status);
  const steps = [
    ["Captured offline", `${r.reporter} · ${fmt(r.time)}`],
    ["Verified by a second reporter", add(42)],
    r.type === "not_water" ? ["Closed, not a water fault", add(45)] : ["Referred to Johannesburg Water and ward councillor", add(95)],
  ];
  if (r.type !== "not_water") steps.push(["Repair confirmed by community", "Awaiting"]);
  return steps.map(([a, b], i) => `<li class="${i <= Math.max(reached, 1) && b !== "Awaiting" ? "done" : ""}"><b>${a}</b><small>${b}</small></li>`).join("");
}

function open(id) {
  const r = data.reports.find((x) => x.id === id);
  map.panTo([r.lat, r.lon]);
  const ai = r.ai ? `<div class="aibox"><h4>Local AI draft · ${esc(r.ai.model)} · ${r.ai.seconds}s on a laptop</h4>
      <div>${esc(r.ai.description || "")}</div>
      <div style="margin-top:6px">Drafted: <b>${esc(TYPE[r.ai.type] || r.ai.type || "?")}</b>, <b>${esc(r.ai.severity || "?")}</b> · ${r.ai.agreed ? "kept by the verifier" : "corrected by the verifier"}</div></div>` : "";
  document.getElementById("detail").innerHTML = `
    <div class="m" style="color:var(--mute)">${r.id}</div>
    <h3 id="d-title" style="margin:2px 0 6px;font-size:22px">${esc(r.street)}</h3>
    <span class="badge" style="background:${color(r)}">${esc(label(r))}</span><span class="status">${STATUS[r.status]}</span>
    <div class="gallery">${r.photos.map((p) => `<img src="photos/${p}" alt="Field photo for ${r.id}">`).join("")}</div>
    <p>${esc(r.note)}</p>
    <dl class="kv"><dt>Type</dt><dd>${TYPE[r.type]}</dd><dt>Severity</dt><dd style="text-transform:capitalize">${r.severity === "none" ? "Not applicable" : r.severity}</dd>
      <dt>Surface</dt><dd>${esc(r.surface)}</dd><dt>Location</dt><dd>${r.lat.toFixed(5)}, ${r.lon.toFixed(5)}</dd></dl>
    ${ai}
    <ul class="timeline">${timeline(r)}</ul>`;
  document.getElementById("drawer").hidden = false;
}
function close() { document.getElementById("drawer").hidden = true; }
