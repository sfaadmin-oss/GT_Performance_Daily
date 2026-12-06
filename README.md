# Bizom Field Pulse — Secondary GT & Tertiary GT Compliance Dashboard

A portable, zero-build Windows & browser executive workspace for auditing **Secondary GT (Field Force)** daily compliance, **MapLibre 3D GPS Travel Routes**, **Order Book (`.xlsx` & `Dec 26` Google Sheet sync)**, **Tertiary GT (EFE Promoters & Counters)**, **Supabase DB persistence**, and **Playwright automated report downloads** from `reports.bizom.in`.

---

## Quick Start

1. Double-click **`Start Dashboard.bat`** inside this folder.
   - Starts the local PowerShell HTTP server (`serve-dashboard.ps1`) on `127.0.0.1` (random free port) and opens Chrome/Edge automatically.
2. Reports load automatically from **Supabase DB** (with local fallback/override from `data/*.csv`).
3. To fetch fresh reports directly from Bizom:
   - Click **`🤖 Auto-Run Bizom Sync`** in the top-right header bar (or inside **`📁 Upload Data`**), pick **From/To Dates** and **Zones**, and click **`🚀 Ask & Run Playwright Sync`**, **or**
   - Double-click **`Sync Bizom Reports.bat`** to run interactively from the terminal.

> **Important:** Leave the black `Start Dashboard.bat` terminal window open while using the dashboard. After pulling updates, restart `Start Dashboard.bat` and press **`Ctrl+F5`** (or **`🔄 Refresh`**) in the browser.

---

## Project Structure

| File / Folder | Purpose |
| :--- | :--- |
| `index.html` | Single-page application shell, workspace navigation tabs, modals (`Upload Data`, `Google Sheet Sync`, `PNG Snapshot`, `Employee Details`) |
| `styles.css` | Responsive UI layout, tables, badges, compliance pills, MapLibre map & Order Book formatting styles |
| `app.js` | RFC 4180 CSV parser, multi-source reconciliation engine, 100-point scorecard, global dynamic filters, Order Book matrix, CSV exports, and UI wiring |
| `travel-route.js` | Interactive **MapLibre GL JS v4.7.1** vector/hybrid/terrain/dark/offline travel map, Nominatim city/area search, OSRM road snapping, drag-to-reroute, strict `Attendance → Outlets → EOD` tour playback |
| `india-map-data.js` | Offline India states/UTs vector boundaries, districts, cities, highways, rivers, and India locator mini-map data |
| `xlsx-export.js` | Zero-dependency OOXML `.xlsx` workbook builder with cell styling, freeze panes, auto-filters, color coding, and multi-sheet support (Order Book & Tertiary exports) |
| `gsheet-sync.js` | `Dec 26` Google Sheet (`Secondary Sales New 2026/27`) roster mapping and Apps Script Web App writer (updates daily columns only, preserving weekly & formula columns) |
| `supabase-sync.js` | Supabase Data API client supporting `replace` mode (`outlet_master`, `order_report`) and duplicate-safe `upsert` mode for cumulative tables |
| `serve-dashboard.ps1` | Local HTTP static + API server (`/api/save-file`, `/api/automation-logs`, `/api/run-bizom-sync`) |
| `Start Dashboard.bat` | One-click Windows launcher for `serve-dashboard.ps1` |
| `Sync Bizom Reports.bat` | Standalone Playwright runner launcher (`node automation\bizom-sync.js`) |
| `automation/` | Playwright Bizom automation script (`bizom-sync.js`), report ID registry (`reports-config.json`), optional DOM overrides (`selectors.json`), and `package.json` |
| `test-dashboard.js` | Automated Node.js test suite (4 test categories covering Functional, Integration, Edge/Boundary, UI/Security/Supabase) |
| `data/` *(git-ignored)* | Local CSV working folder synced with Bizom & Supabase DB |

---

## Workspace Views

### Secondary GT (Field Force)
- **Overview**: KPI summary cards, Compliance by Zone bar chart, Visit Verification Mix, Daily Compliance Register, and live Data Freshness banner/pill.
- **Performance**: Non-ZSM field representative Period Score ranking, Working Window span (first-to-last call), Productivity Strike Rate, New Outlets onboarded, Collections recovered, and high-res PNG Snapshot.
- **Employee compliance**: Daily rep compliance register with Collection amounts, Stock Audit validation, inline exception chips, Day Detail modal, and WhatsApp/Email PNG Scorecard generator.
- **Travel Route**: Interactive **MapLibre GL JS** map (`Liberty`, `Bright`, `Hybrid Satellite`, `Terrain`, `Dark`, and `Offline India`) with Nominatim city/area search bar, optional 3D tilt, SVG pin-tip alignment, multi-zone Team Overview, OSRM street-following routes, and chronological `Attendance → Outlets → EOD` **Play Tour** playback.
- **Collections / Outlet visit audit / Outlet stock audit / Attendance & EOD / Calls & orders**: Drill-down operational audit registers across every GPS call, stock SKU audit, collection receipt, and order line.
- **Order Book**: Live **Dec 26** matrix table with styled OOXML **`.xlsx` export** (preserving color coding, freeze panes, and cell auto-filters) and **Google Sheet Push** integration.

### Tertiary GT & Organization
- **Tertiary GT**: In-store promoter (`EFE` / `FEE`) B2C sell-out analytics, manager/ZSM rollups, attendance punch tracking, and styled multi-sheet Excel exports.
- **Employee Register**: Parity audit flagging unregistered field reps detected in CSVs, plus Add / Resign lifecycle management.
- **Rules configuration**: Configurable 100-point daily weights, proximity tiers, timing grace windows, and rating cutoffs stored in `localStorage`.

---

## Automated Bizom Report Sync (Playwright)

`automation/bizom-sync.js` first opens `https://incredibleindriya.bizom.in/users/ajaxuserindex`, waits for you to sign in if needed, activates Reports SSO via `https://incredibleindriya.bizom.in/users/apiReportsLogin`, and then navigates to `https://reports.bizom.in/reports/view/<id>` using the persistent Chrome/Edge profile. It prompts for confirmation + **Date Range** + **Zones** (`East`, `North`, `South`, `West`), downloads all 8 reports, saves them to `data/`, syncs them to **Supabase**, and writes run logs (`automation/logs/bizom_sync_<timestamp>.log` and `latest_run.json`).

### Configured Reports (`automation/reports-config.json`)

| Report ID | Name | Target File | Filters Applied | Supabase Mode |
| :--- | :--- | :--- | :--- | :--- |
| `5877` | Outlet Time Spent | `data/outlet_time_spent.csv` | Zones + Date Range | `upsert` |
| `8054` | User Performance | `data/UserPerformance.csv` | Zones + Date Range | `upsert` |
| `3546` | Attendance & EOD | `data/Attendance.csv` | Zones + Date Range | `upsert` |
| `6999` | Outlet Master | `data/outlet_master.csv` | **Zone only** (`hasDateFilter: false`) | `replace` |
| `6775` | Order Report | `data/OrderReport.csv` | Zones + Date Range | `replace` |
| `3316` | Stock at Outlet | `data/StockatOutlet.csv` | Zones + Date Range | `upsert` |
| `3183` | Collection Report | `data/CollectionReport.csv` | Zones + Date Range | `upsert` |
| `13895` | Tertiary Sales | `data/Teritary_Sales.csv` | Zones + Date Range | `upsert` |

### CLI Usage & Options

```powershell
# Interactive prompt (asks Date Range, Zones, Confirmation)
node "automation\bizom-sync.js"

# Dry run without launching browser or touching data/
node "automation\bizom-sync.js" --from 2026-12-04 --to 2026-12-05 --yes --dry-run

# Explicit non-interactive run for specific reports
node "automation\bizom-sync.js" --from 2026-12-04 --to 2026-12-05 --zones East,North,South,West --reports 6775,6999 --yes

# Attach to an already-open Chrome session started with --remote-debugging-port=9222
node "automation\bizom-sync.js" --cdp http://127.0.0.1:9222
```

### Installing Playwright on Windows (Google Drive Note)
Because Shared Drive virtual filesystems (`G:\Shared drives\...`) block POSIX symlinks during `npm install`, Playwright is resolved from `%LOCALAPPDATA%\BizomFieldPulsePlaywright` (`resolvePlaywright()` in `automation/bizom-sync.js`) and uses your existing Chrome or Edge installation:

```powershell
mkdir "$env:LOCALAPPDATA\BizomFieldPulsePlaywright" -Force
cd "$env:LOCALAPPDATA\BizomFieldPulsePlaywright"
$env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD="1"
npm install playwright
```

---

## Core Compliance Rules Summary

- **100-Point Daily Scorecard** (customizable in **Rules configuration**):
  - **Attendance** (`25 pts`): Marked on/before target grace (`10:35 AM`)
  - **First Call** (`25 pts`): Earliest customer interaction on/before grace (`11:30 AM`)
  - **Productive Calls** (`25 pts`): At least 1 productive call
  - **Stock Audit** (`10 pts`): Valid non-tester SKU audit (`≥ 3` SKUs with non-blank valid counts on visited existing outlets; newly created outlets within 30 days exempt)
  - **EOD Report** (`10 pts`): End-of-day submission present
  - **Consistency Bonus** (`5 pts`): Proportional average compliance bonus
- **GPS Proximity Tiers**: `Gold ≤ 50 m`, `Silver ≤ 100 m` (counts as Confirmed Physical Visit), `Copper ≤ 200 m` (review), `> 200 m` (telephonic/unverified).
- **Rejected Orders**: Excluded from Order Amount totals, Order Book sync, and GPS verification.

---

## Data & Git Policy

- Operational CSV files under `data/` (and Playwright runtime profiles/logs/downloads under `automation/.pw-profile/`, `automation/logs/`, `automation/downloads/`) are intentionally excluded in `.gitignore`.
- Canonical operational data is persisted in **Supabase** (`supabase-sync.js`) across the 10 mapped tables (`outlet_master`, `order_report`, `outlet_time_spent`, `user_performance`, `attendance_logs`, `stock_at_outlet`, `collection_report`, `tertiary_sales`, `employee_details`, `efe_employees`).

---

## Running Automated Tests

```powershell
node "test-dashboard.js"
```

Runs 45 automated checks across:
1. Functional & Calculation Verification
2. Integration & Data Pipeline
3. Boundary Value, Negative & Edge Cases
4. UI Structure, CSS Integrity, Security (`esc()`), Performance, Order Report, Stock Audit Rules, Supabase Integration, and Playwright UI/Module Checks

> Note: Some integration assertions in Category 2/4 benchmark against the original `2026-11-26` baseline CSV counts and will report expected deltas once `data/*.csv` has newer dates loaded.
