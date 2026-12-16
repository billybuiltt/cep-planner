# CLAUDE.md — Snap-on CEP Planner

Read this before any work in this repo. These rules come from the owner (Billy McKee, Billy Built Tools LLC, Snap-on franchise, North Tampa). They override your own defaults.

## What this is
A browser-only web app that turns the daily Snap-on CEP **prelist PDF** plus the weekly/monthly **unresolved-items Excel** into a short, printable daily **Route Brief** (formerly "TRUCK A: MY DAY"). Users drop their files into the page; the app parses them in the browser and renders the brief (screen + print/PDF).

Users: the owner first, then his team, then possibly other franchisees. **The app must work with no AI involved.** An agent may feed it files, but a person must be able to do everything by hand.

## Repo layout
- `index.html` — the whole app (HTML + CSS + JS in one file). Key functions: `pdfPages()` reads prelist text by row, `extract()` parses stops/customers/needs/on order/quotes/EC-SUB accounts, `loadUnresolved()` reads the `List` and `PPD` sheets of the unresolved Excel, `render()` builds the brief.
- Keep it single-file until it gets hard to work in; splitting into `js/` and `css/` needs its own issue.
- `tests/` — fixtures and test page (see issue #1).

## Hard constraints
- **Hosting: GitHub Pages, $0/month** (served from `main`). Static files only. No server, no Firebase, no Cloud Run, no Render, no paid APIs. The old Python desktop tool and Flask/Cloud Run versions are retired; don't bring them back.
- **Customer data never enters the repo.** No real PDFs, Excel files, names, account numbers, balances or screenshots in commits, issues, PR text, test fixtures or logs. Real files go in `private/` (git-ignored). Tests use scrubbed or synthetic fixtures with fake names.
- **All parsing happens client-side.** No uploading files anywhere. No analytics or third-party trackers.
- **No Chrome Express Plus login in the app.** Chrome+ data comes in only as exported files the user drops in, the same way as the prelist.
- Libraries load from cdnjs or jsdelivr with pinned versions (e.g. pdf.js, SheetJS). No build step unless one is agreed in an issue first.

## Data rules
- **Confirmed vs inferred vs unknown are always visibly different.** Examples: "Last payment 12/01 $40" (confirmed from source) vs "No payment seen in last 5 weeks (inferred from prelist history)" vs "Autopay: unknown". Never fill a missing field with a guess.
- Separate shops/accounts stay separate. Never merge two customers because names look alike.
- Unresolved-report items go into that day's plan for the matching customer.
- Glossary: **RA** = revolving account, **EC** = extended credit, **O2B** = open to buy (available credit), **COL MTD** = collected month to date, **Arrears/WM** = the prelist arrears column.
- Payment patterns to respect: many customers pay on the 10th and 25th; some weekly on truck day; some set to Friday. Autopay status, card-run dates and failed card runs exist **only in Chrome+ (Scheduled Payments tab)**, never in the prelist.
- RA accounts have no printed account number in the prelist; match them carefully and flag uncertain matches.
- **Agreed Pmt is a weekly amount, but it is not reliable for math**: it only changes when the owner approves a recalculation, which sometimes happens by mistake. Never compute "paid less than agreed" or expected totals from it. **CEP's Arrears is the only "behind" signal.**
- **Collect** (prelist CTW) = Agreed Pmt + Arrears, capped at the balance. Verified on a real prelist.
- Most customers pay on the 10th/25th; a few pay weekly (on truck day or Fridays). Shop truck days and usual pay pattern live in the `SHOPS` table in `index.html` (route setup; another franchisee edits it for their route).
- EC/SUB payments made direct to Snap-on don't appear in prelist history, so never flag an EC/SUB account as missed from history alone.
- EC/SUB **x/y** pair on the prelist: **y = COL MTD** (matched the unresolved report on all 25 accounts checked). **x is unknown** (by header position possibly the amount due this week; not confirmed) and is shown as printed.
- Unknown prelist field: **WM** (owner doesn't use it; parsed, not shown).
- Unresolved Excel layout: `List` has MM, `Last Pay Dt Format`, `Last Pmt Amt` (no Open to Buy); `PPD` has `Last Pay Dt`, `Last Pay Amt`, Open to Buy (no MM). Required columns: Account, Aging, Balance, COL MTD, and a last-pay date. Its last pay includes payments made direct to Snap-on, so it is the **confirmed** last payment for EC accounts.
- **Sales Order Status report** (optional third upload, Excel): open Snap-on orders, one tab per delivery window (past due/this week, 2-4, 5-8, 9-12, 13+ weeks), columns incl. Item, Qty, Planned Dlv Date, LineText. The owner's LineText usually names the customer by first name, short form or nickname plus day/shop; `ts`/`TS` = truck stock. A prelist On Order item gets the ETA of the order whose note names that customer, else of any open order for that part (marked †), else no date. The report date comes from the file name (`YYYY-MM-DD_...`). Past planned date = PAST DUE (orange; red is reserved for money).
- **O2B** (Snap-on Credit open to buy) is printed on each prelist customer line ("NAME phone O2B: 5,000.00"); it matches the unresolved report's Open to Buy. **Blank O2B = no open to buy** (maxed out or not approved).
- **Big-Ticket Focus**: 1–2 customers a day to pitch a toolbox (O2B ≥ $5,000) or a roll cart (O2B $1,500–$4,999, cart under $3,000). Ineligible: blank O2B, RA arrears > 0 or MISSED, EC past due on the unresolved List sheet, or an unresolved **Promo ID** containing STRETCH/STRCH or OVERTURN/OVRTURN/OVT (e.g. PLATSTRETCH, PLATOVERTURN, PLATOVTSTRCH). Rank: box/cart already in Quotes/Needs, then EC paid ahead (PPD), then highest O2B. Thresholds live in `BIG` / `BIG_BAD_PROMO` in `index.html`.
- **Never put real customer names anywhere in the repo, including code comments, test examples and PR text.** The repo is public. Use invented names (Fakename etc.) when an example needs a name.

## Output: "Route Brief"
Compact and printable. Long or cluttered output is a bug.
1. Header: "Route Brief – <route weekday>" (from the prelist footer "<Weekday> DST:") + prelist printed date.
2. Summary cards: collect today ($ and customer count), EC due, items to give/deliver, items to pitch, customers/stops.
3. Banners only when a source file is missing (e.g. receiving, back order, future-dated orders).
4. Numbered daily priorities.
5. **COLLECT TODAY**: top collection accounts, promised payments due, arrangements needing follow-up.
6. Stop-by-stop table: collect-from names + amounts, EC due, give count, pitch count.
7. Per-stop detail, per customer: status badge (COLLECT $, ON AUTOPAY, NO BALANCE, AUTOPAY NOT WORKING), RA/EC balance, arrears, agreed payment, O2B, next card run, notes, GIVE / ON ORDER / PITCH items with price.
8. EC page: current day only, with weekly agreed-payment column.
9. Missed-payment alert on visit day: EC and RA balance, agreed payment, COL MTD, one-line summary of how they missed. Re-check missed payers 2 days before the visit and say whether they're caught up.
10. Legend + footer "Internal — do not leave at a stop."

**Remove empty sections entirely**; no "None" placeholders.

Colors: **red** = payment due/collect · **orange** = important customer need · **green** = good sales prospect · **blue** = order/delivery.

## How to work
- One GitHub issue per change; one PR per issue; small diffs. The owner merges; never push to `main`.
- Every parser change ships with a test against a scrubbed fixture in `tests/fixtures/`.
- If a source column's meaning is unclear (e.g. whether a history date is payment date or posting week), say so in the PR and label the output as inferred; don't guess.
- Before opening a PR: run the tests, open the page with the fixtures, check the printed brief fits and has no empty sections.
- PR description: what changed, how it was tested, anything still unknown.

## Build status (update as issues close)
| Piece | Source | Status |
|---|---|---|
| Stops, customers, needs, on order, quotes | Prelist PDF | Built |
| Items per customer | Prelist PDF | Built |
| EC match, agreed payment, balance, O2B | Prelist + unresolved Excel | Built (EC/SUB only) |
| Arrears / collect-from amounts | Prelist RA row | Built (RA). EC x unknown; EC y = COL MTD |
| Recent payments | Prelist RA/RA2/EC/SUB history lines | Built, inferred (about 5 weeks, no payment type) |
| Pay pattern + missed last pay date | Prelist history + `SHOPS` table | Built, inferred. MISSED only when RA arrears > 0 |
| Last payment date/amount | Unresolved Excel (List/PPD) | Built, confirmed (EC/SUB accounts on that report) |
| Autopay status, failed runs, next card date | Chrome+ export | Not built; export format unknown |
| On Order ETAs / back orders | Sales Order Status report | Built (optional upload) |
| Big-Ticket Focus (toolbox / roll cart) | Prelist O2B + unresolved Promo ID/Aging | Built |
| Items on hand, receiving | Chrome+ exports | Not built; export format unknown |
