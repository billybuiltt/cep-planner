// Headless runner: builds the brief with the REAL app code from index.html (no browser clicks).
// Usage: node tools/headless/run_app.mjs <work.json> <out.html>
// work.json = {pages:[...prelist page text...], unresolved:{List:[[...]],PPD:[[...]]}|null,
//              orders:{name:"YYYY-MM-DD_...xlsx", sheets:{Tab:[[...]]}}|null, pulledAt:"..."}
// Made by tools/headless/build_brief.py. Excel dates arrive as Excel serial numbers, as SheetJS gives them.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";
const [, , workPath, outPath] = process.argv;
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const html = readFileSync(join(root, "index.html"), "utf8");
const code = html.match(/<script>([\s\S]*?)<\/script>/)[1].split(/\$\("pr"\)\.onclick/)[0];
const style = html.match(/<style>[\s\S]*?<\/style>/)[0];
const work = JSON.parse(readFileSync(workPath, "utf8"));
const ssf = (f, v) => { const u = new Date(Date.UTC(1899, 11, 30) + Math.round(v * 864e5)); const p = (n) => String(n).padStart(2, "0");
  return f === "mm/dd" ? `${p(u.getUTCMonth() + 1)}/${p(u.getUTCDate())}` : `${u.getUTCFullYear()}-${p(u.getUTCMonth() + 1)}-${p(u.getUTCDate())}`; };
const XLSX = { read: (b) => { const j = JSON.parse(Buffer.from(b).toString()); return { SheetNames: Object.keys(j), Sheets: j }; },
  utils: { sheet_to_json: (r) => r.map((x) => x.slice()) }, SSF: { format: ssf } };
const el = {};
const app = vm.runInContext(code + "\n;({extract,render,loadUnresolved,loadOrders,matchOrders})",
  vm.createContext({ pdfjsLib: { GlobalWorkerOptions: {} }, XLSX, console, document: { getElementById: (id) => (el[id] ??= {}) } }));
const file = (obj, name = "") => ({ name, arrayBuffer: async () => Buffer.from(JSON.stringify(obj)) });
const { stats, rec, acct, ra, o2b, printed } = app.extract(work.pages);
let un = {}, missing = ["Weekly Unresolved report not found: EC matching skipped"];
if (work.unresolved) ({ data: un, missing } = await app.loadUnresolved(file(work.unresolved)));
let orders = null;
if (work.orders) { orders = await app.loadOrders(file(work.orders.sheets, work.orders.name)); app.matchOrders(rec["On Order"], orders.lines, orders.ref || printed); }
const keys = Object.keys(acct).sort();
app.render(stats, rec, keys.filter((a) => un[a]).map((a) => un[a]), acct, keys.filter((a) => !un[a]), missing, ra, orders, o2b);
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const banner = (work.notes || []).map((n) => `<div class="alert">${esc(n)}</div>`).join("");
writeFileSync(outPath, `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Route Brief</title>${style}</head><body>${banner}${el.out.innerHTML}<div class="tiny">Built ${esc(work.pulledAt || "")} by the scheduled task. Internal — do not leave at a stop.</div></body></html>`);
console.log(JSON.stringify({ customers: stats.Customers, ecAccounts: keys.length, matched: keys.filter((a) => un[a]).length, raRows: ra.length, orderLines: orders ? orders.lines.length : 0, problems: missing }));
