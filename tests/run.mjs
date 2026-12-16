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
const app = vm.runInContext(appCode + "\n;({extract, loadUnresolved, pad9, histSum, loadOrders, matchOrders, nameKeys, noteNames, bigTicket})", ctx);

// ---- fixture helpers ----
function prelistPages(file) {
  const lines = readFileSync(fx(file), "utf8").split("\n").filter((l) => !l.startsWith("#"));
  return lines.join("\n").split(/^=== PAGE ===$/m).slice(1).map((p) => p.trim());
}
const fakeFile = (file, name = file) => ({ name, arrayBuffer: async () => readFileSync(fx(file)) });

// ---- tiny assert kit ----
let pass = 0, fail = 0;
function eq(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log("  PASS " + name); }
  else { fail++; console.log(`  FAIL ${name}\n       got:  ${g}\n       want: ${w}`); }
}
const pick = (rows) => rows.map((r) => [r.shop, r.customer, r.detail]);

// ---- tests ----
console.log("index.html: security hashes");
{
  const { createHash } = await import("node:crypto");
  const h = (t) => "sha256-" + createHash("sha256").update(t).digest("base64");
  const style = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  eq("script hash in CSP matches inline script (run tests/tools/update_csp_hashes.py index.html write)", html.includes(`'${h(m[1])}'`), true);
  eq("style hash in CSP matches inline style", html.includes(`'${h(style)}'`), true);
}

console.log("extract(): route summary");
const { stats, rec, acct, ra } = app.extract(prelistPages("prelist-sample.txt"));
eq("summary stats", JSON.parse(JSON.stringify(stats)), {
  Stops: "2", Customers: "6", "Active RA": "4", "Active EC": "2",
  "Needs count": "2", "Needs value": "1,234.50",
  "On Order count": "3", "On Order value": "389.99",
  "Quotes count": "1", "Quotes value": "4,200.00", printed: "12/05",
});
eq("route day from the prelist footer", rec.routeDay, "Monday");

console.log("extract(): items per customer");
eq("Needs (incl. item list wrapped onto a second line)", pick(rec["Needs"]), [
  ["FAKE SHOP ONE", "JOHN TESTER", "1/2 DR IMPACT WRENCH CT9075, 14.4V BATTERY CTB8185, QUICK DRIVER QD4"],
  ["FAKE SHOP TWO", "BOB EXAMPLE", "FLASHLIGHT ECLPF052"],
  ["FAKE SHOP TWO", "MARY PLACEHOLDER", "ROLL CART KRSC46"],
]);
eq("On Order (incl. shop-level order)", pick(rec["On Order"]), [
  ["FAKE SHOP ONE", "(shop account)", "FAKEPART1"],
  ["FAKE SHOP ONE", "JOHN TESTER", "3/8 RATCHET FR80"],
  ["FAKE SHOP TWO", "MARY PLACEHOLDER", "PLIERS SET PL300K"],
]);
eq("Quotes", pick(rec["Quotes"]), [["FAKE SHOP ONE", "JANE SAMPLE", "10/05/26: 4,200.00"]]);

console.log("extract(): EC/SUB accounts");
eq("accounts (number below amounts; SUB with $0 balance; wrapped x/y pair)", JSON.parse(JSON.stringify(acct, (k, v) => (k === "hist" ? undefined : v))), {
  "012345678": { type: "EC", bal: "1,250.00", agreed: "40.00", pair: "31.16/9.40", cust: "JOHN TESTER", shop: "FAKE SHOP ONE" },
  "987654321": { type: "SUB", bal: "0.00", agreed: "101.97", pair: "0.00/85.58", cust: "BOB EXAMPLE", shop: "FAKE SHOP TWO" },
  "555666777": { type: "EC", bal: "3,593.51", agreed: "28.93", pair: "-477.13/-428.96", cust: "MARY PLACEHOLDER", shop: "FAKE SHOP TWO" },
});

console.log("extract(): RA rows / collect today");
eq("RA rows", JSON.parse(JSON.stringify(ra)).map((r) => [r.cust, r.bal, r.agreed, r.arrears, r.wm, r.collect]), [
  ["(shop account)", 0, 0, null, null, 0],
  ["JOHN TESTER", 824.66, 100, 300, 0, 400],
  ["JANE SAMPLE", 276.04, 154.8, 276.04, 0, 276.04],
  ["(shop account)", 0, 0, null, null, 0],
  ["BOB EXAMPLE", 77.67, 15.54, 15.54, 1, 31.08],
  ["MARY PLACEHOLDER", 463.08, 0, 0, 0, 0],
  ["PAUL CREDIT", -31.24, 0, null, null, -31.24],
]);
eq("collect = agreed + arrears, capped at balance (every full row)",
  ra.filter((r) => r.arrears != null).every((r) => Math.abs(Math.min(r.agreed + r.arrears, r.bal) - r.collect) < 0.005), true);
const col = ra.filter((r) => r.collect > 0 && r.bal > 0);
eq("collect-today list: count and total", [col.length, +col.reduce((t, r) => t + r.collect, 0).toFixed(2)], [3, 707.12]);

console.log("extract(): payment history (inferred)");
const H = (r) => r.hist && [r.hist.n, r.hist.total, r.hist.last && r.hist.last.date, r.hist.neg.length];
eq("RA history per customer", ra.map((r) => [r.cust, H(r)]), [
  ["(shop account)", [0, 0, null, 0]],
  ["JOHN TESTER", [2, 200, "11/25", 0]],
  ["JANE SAMPLE", [5, 235, "11/25", 0]],
  ["(shop account)", [0, 0, null, 0]],
  ["BOB EXAMPLE", [0, 0, null, 0]],
  ["MARY PLACEHOLDER", [0, 0, null, 0]],
  ["PAUL CREDIT", [0, 0, null, 1]],
]);
eq("history wrapped around its label keeps every entry (Jane)", ra[2].hist.from + "–" + ra[2].hist.to, "11/02–11/30");
eq("negative entry kept (Paul)", ra[6].hist.neg, [{ date: "11/30", amt: -31.24 }]);
eq("EC/SUB history", ["012345678", "987654321", "555666777"].map((k) => H(acct[k])), [
  [2, 130, "11/25", 0], [5, 125, "12/04", 0], [0, 0, null, 0],
]);

console.log("histSum(): pay pattern and missed pay date (inferred)");
{
  const E = (str) => str.trim().split(/\s+/).map((t) => { const [amt, md] = t.split("@"); const [mm, dd] = md.split("/"); return { amt: +amt, mm: +mm, dd: +dd }; });
  const P = new Date(2026, 11, 5); // printed Sat Dec 05 2026
  const hs = (e, shop, behind, p = P) => { const h = app.histSum(E(e), p, shop, behind); return [h.pays, h.assumed, h.missed]; };
  eq("10th/25th from history", hs("100@11/25 0@11/16 100@11/10", "FAKE SHOP", false), ["10/25", false, null]);
  eq("weekly, two payments on one day count once", hs("50@11/16 25@11/23 25@11/23 50@11/30", "FAKE SHOP", false), ["weekly", false, null]);
  eq("Fridays", hs("75@11/20 75@11/27 75@12/04", "FAKE SHOP", false), ["fri", false, null]);
  eq("thin history: shop default, behind, nothing near 11/25 -> MISSED", hs("0@11/30 0@11/23 0@11/16", "BMW OF TAMPA", true), ["10/25", true, "11/25"]);
  eq("not behind in CEP -> never MISSED", hs("0@11/30 0@11/23", "BMW OF TAMPA", false), ["10/25", true, null]);
  eq("paid a day early -> not missed", hs("40@11/24", "AUDI OF TAMPA", true), ["10/25", true, null]);
  eq("shop not in route setup -> unknown", hs("0@11/30", "SOME OTHER SHOP", true), [null, false, null]);
  eq("Friday shop default (Toyota)", hs("0@11/30", "TOYOTA OF TAMPA BAY", true), ["10/25", true, "11/25"]);
  eq("year rollover (printed Jan 5, December entries)", hs("50@12/14 50@12/21 50@12/28", "FAKE SHOP", true, new Date(2027, 0, 5)), ["weekly", false, null]);
}

console.log("loadUnresolved(): good report");
const good = await app.loadUnresolved(fakeFile("unresolved-sample.json"));
eq("no problems reported", good.missing, []);
eq("accounts padded to 9 digits", Object.keys(good.data).sort(), ["012345678", "111222333", "987654321"]);
eq("sheet tagged", [good.data["012345678"]?._sheet, good.data["987654321"]?._sheet], ["List", "PPD"]);
const onRoute = Object.keys(acct).sort();
eq("route accounts matched", onRoute.filter((a) => good.data[a]), ["012345678", "987654321"]);
eq("route accounts not matched", onRoute.filter((a) => !good.data[a]), ["555666777"]);

console.log("loadUnresolved(): real column layout");
eq("last pay date/amount from both sheet layouts", [good.data["012345678"], good.data["987654321"]].map((o) => [o._lastDt, o._lastAmt]), [[46351, 65], [46360, 25]]);
eq("prelist x/y second number = COL MTD", ["012345678", "987654321"].map((k) => +acct[k].pair.split("/")[1] === good.data[k]["COL MTD"]), [true, true]);

console.log("loadUnresolved(): broken report");
const bad = await app.loadUnresolved(fakeFile("unresolved-broken.json"));
eq("problems reported", bad.missing, [
  'Sheet "List" is missing column: COL MTD',
  'Sheet "PPD" not found',
]);

console.log("Big-ticket focus: O2B room for a toolbox or roll cart");
{
  eq("O2B read from each customer line (blank = none)", rec.custs.map((c) => [c.cust, c.o2b]), [
    ["JOHN TESTER", 5000], ["JANE SAMPLE", null], ["BOB EXAMPLE", 2400], ["MARY PLACEHOLDER", 3200], ["PAUL CREDIT", 8000],
  ]);
  const bt = app.bigTicket(rec, ra, acct, good.data);
  eq("picks: interest in a cart first, then highest O2B", bt.picks.map((p) => [p.cust, p.tier]), [
    ["MARY PLACEHOLDER", "Roll cart (up to $3,000.00)"], ["PAUL CREDIT", "Toolbox ($5,000+)"],
  ]);
  eq("skipped: stretch promo (John), behind (Bob)", JSON.parse(JSON.stringify(bt.skipped)), { behind: 1, promo: 1, low: 0 });
  eq("why: Needs item + unknown promo shown", bt.picks[0].why, ["Needs: ROLL CART KRSC46", "RA current", "EC not on unresolved report: promo unknown"]);
  eq("RA-only customer: promo none on file", bt.picks[1].why.includes("no EC account: promo none on file"), true);
}

console.log("Sales Order Status: ETAs for On Order items");
{
  const orders = await app.loadOrders(fakeFile("orders-sample.json", "2026-12-07_1016-100000001-Sales_Order_Status_Report_1.xlsx"));
  eq("reads every sheet with Item + Planned Dlv Date", [orders.lines.length, orders.problem], [4, null]);
  eq("report date from the file name", orders.ref.toDateString(), "Mon Dec 07 2026");
  const { rec: r2 } = app.extract(prelistPages("prelist-sample.txt"));
  app.matchOrders(r2["On Order"], orders.lines, orders.ref);
  const E = (x) => x.items.map((i) => [i.label, i.eta && [i.eta.status, i.eta.date, i.eta.tag, i.eta.n]]);
  eq("shop item with no open order -> no date", E(r2["On Order"][0]), [["FAKEPART1", null]]);
  eq("note names the customer, due within a week", E(r2["On Order"][1]), [["3/8 RATCHET FR80", ["week", "12/10", "named", 1]]]);
  eq("customer's own order wins over another open order for the same part", E(r2["On Order"][2]), [["PLIERS SET PL300K", ["past", "11/30", "named", 1]]]);
  const lone = [{ customer: "PAT NOBODY", detail: "FLASHLIGHT ECLPF052, NOPART1," }];
  app.matchOrders(lone, orders.lines, orders.ref);
  eq("only an untagged order for the part -> shown as 'part' (†), later", E(lone[0]), [["FLASHLIGHT ECLPF052", ["later", "01/05", "part", 1]], ["NOPART1", null]]);
  eq("nicknames in quotes/parentheses count", app.nameKeys('Bartholomew "BJ" Fakename (Bart)'), ["BARTHOLOMEW", "BJ", "BART"]);
  eq("short form of a first name matches (FRED = Frederick)", app.noteNames("mon. shop. fred", app.nameKeys("Frederick Fakename")), true);
  eq("someone else's note doesn't match", app.noteNames("MONDAY GUSTAVO / TS", app.nameKeys("Herbert Fakename")), false);
  eq("day/shop words never count as names", app.noteNames("MON. BMW", app.nameKeys("Monica Fake")), false);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
