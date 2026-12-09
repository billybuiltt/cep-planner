// Test runner for the CEP planner parser. No dependencies: run with `node tests/run.mjs`.
// It pulls the inline <script> out of index.html (so tests always check the real app code),
// stubs the browser/CDN pieces, and checks extract() and loadUnresolved() against FAKE fixtures.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const fx = (f) => join(here, "fixtures", f);

// ---- load app code from index.html ----
const html = readFileSync(join(root, "index.html"), "utf8");
const m = html.match(/<script>([\s\S]*?)<\/script>/);
if (!m) throw new Error("Inline <script> not found in index.html");
const appCode = m[1].split(/\$\("pr"\)\.onclick/)[0]; // stop before DOM wiring

// Minimal SheetJS stand-in: fixtures are JSON {SheetName: [[header...],[row...]]}.
const XLSX = {
  read: (buf) => {
    const book = JSON.parse(Buffer.from(buf).toString("utf8"));
    const names = Object.keys(book).filter((k) => !k.startsWith("_"));
    return { SheetNames: names, Sheets: Object.fromEntries(names.map((n) => [n, book[n]])) };
  },
  utils: { sheet_to_json: (rows) => rows.map((r) => r.slice()) },
  SSF: { format: (_f, v) => String(v) },
};
const ctx = vm.createContext({
  pdfjsLib: { GlobalWorkerOptions: {} },
  XLSX,
  document: { getElementById: () => ({}) },
  console,
});
const app = vm.runInContext(appCode + "\n;({extract, loadUnresolved, pad9})", ctx);

// ---- fixture helpers ----
function prelistPages(file) {
  const lines = readFileSync(fx(file), "utf8").split("\n").filter((l) => !l.startsWith("#"));
  return lines.join("\n").split(/^=== PAGE ===$/m).slice(1).map((p) => p.trim());
}
const fakeFile = (file) => ({ arrayBuffer: async () => readFileSync(fx(file)) });

// ---- tiny assert kit ----
let pass = 0, fail = 0;
function eq(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log("  PASS " + name); }
  else { fail++; console.log(`  FAIL ${name}\n       got:  ${g}\n       want: ${w}`); }
}
const pick = (rows) => rows.map((r) => [r.shop, r.customer, r.detail]);

// ---- tests ----
console.log("extract(): route summary");
const { stats, rec, acct } = app.extract(prelistPages("prelist-sample.txt"));
eq("summary stats", JSON.parse(JSON.stringify(stats)), {
  Stops: "3", Customers: "6", "Active RA": "4", "Active EC": "3",
  "Needs count": "4", "Needs value": "1,234.50",
  "On Order count": "2", "On Order value": "389.99",
  "Quotes count": "3", "Quotes value": "4,500.00",
});

console.log("extract(): items per customer");
eq("Needs", pick(rec["Needs"]), [
  ["FAKE SHOP ONE", "JOHN TESTER", "1/2 DR IMPACT WRENCH CT9075, 14.4V BATTERY CTB8185"],
  ["FAKE SHOP ONE", "JANE SAMPLE", "TORQUE WRENCH QD3R250"],
  ["FAKE SHOP TWO", "BOB EXAMPLE", "FLASHLIGHT ECLPF052"],
]);
eq("On Order", pick(rec["On Order"]), [
  ["FAKE SHOP ONE", "JOHN TESTER", "3/8 RATCHET FR80"],
  ["FAKE SHOP TWO", "MARY PLACEHOLDER", "PLIERS SET PL300K"],
]);
eq("Quotes", pick(rec["Quotes"]), [
  ["FAKE SHOP ONE", "JANE SAMPLE", "TOOLBOX KRL1022 4,200.00"],
  ["FAKE SHOP TWO", "BOB EXAMPLE", "SCANNER ZEEMS300"],
  ["FAKE SHOP TWO", "MARY PLACEHOLDER", "CREEPER JCW60"],
]);
eq("'Needs history' header line is not an item", rec["Needs"].some((r) => /history/i.test(r.detail)), false);

console.log("extract(): EC/SUB accounts");
eq("accounts", JSON.parse(JSON.stringify(acct)), {
  "012345678": { type: "EC", bal: "1,250.00", agreed: "40.00", cust: "JOHN TESTER", shop: "FAKE SHOP ONE" },
  "987654321": { type: "SUB", bal: "500.00", agreed: "25.00", cust: "BOB EXAMPLE", shop: "FAKE SHOP TWO" },
  "555666777": { type: "EC", bal: null, agreed: null, cust: "MARY PLACEHOLDER", shop: "FAKE SHOP TWO" },
});

console.log("loadUnresolved(): good report");
const good = await app.loadUnresolved(fakeFile("unresolved-sample.json"));
eq("no problems reported", good.missing, []);
eq("accounts padded to 9 digits", Object.keys(good.data).sort(), ["012345678", "111222333", "987654321"]);
eq("sheet tagged", [good.data["012345678"]?._sheet, good.data["987654321"]?._sheet], ["List", "PPD"]);
const onRoute = Object.keys(acct).sort();
eq("route accounts matched", onRoute.filter((a) => good.data[a]), ["012345678", "987654321"]);
eq("route accounts not matched", onRoute.filter((a) => !good.data[a]), ["555666777"]);

console.log("loadUnresolved(): broken report");
const bad = await app.loadUnresolved(fakeFile("unresolved-broken.json"));
eq("problems reported", bad.missing, [
  'Sheet "List" is missing column: COL MTD',
  'Sheet "PPD" not found',
]);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
