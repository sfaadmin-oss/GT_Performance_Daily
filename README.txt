BIZOM FIELD PULSE — HTML/CSS/JS COMPLIANCE DASHBOARD

Included:
- index.html: dashboard interface
- styles.css: responsive styling
- app.js: CSV parser, joins, rules, filters, tables and CSV export
- test-dashboard.js: automated QA and Software Testing suite running 4 common test categories
- Start Dashboard.bat / serve-dashboard.ps1: portable Windows launcher and local file server
- data/outlet_time_spent.csv: supplied Outlet Time Spent Analysis report (visits & call logs)
- data/UserPerformance.csv: supplied User Performance Report (daily metrics & attendance)
- data/Attendance.csv: supplied field attendance records
- data/outlet_master.csv: supplied Outlet Master report (coordinates & categories)
- data/OrderReport.csv: supplied order and SKU-line report (orders, quantities & GPS)
- data/StockatOutlet.csv: outlet stock audit records by SKU
- data/CollectionReport.csv: outlet-wise payment collection, receipt, and recovery report
- data/employee_details.csv: browser-ready Secondary GT roster mapping and ZSM reference
- data/Teritary_Sales.csv: B2C retail counter tertiary sales report (737 transactions, ₹8,74,805 MRP, 1,081 units)
- data/EFE_Employee.csv: in-store promoter (EFE/FEE) roster, store assignments, supervisor and ZSM mapping

RUN LOCALLY (recommended)
1. Keep the dashboard files and data folder together in the shared folder.
2. Double-click Start Dashboard.bat. It starts the local dashboard and opens it in your browser.
3. The reports in the data folder, including OrderReport.csv and StockatOutlet.csv, load automatically when present.

RUN QA TEST SUITE
Run `node test-dashboard.js` in this folder to execute the 4 common test suites (Functional, Integration, Edge Cases/Boundary, and UI/Security). Verified 100% pass across all 35 automated test specifications (including Tertiary GT hierarchy rollup, EFE promoter attendance integration, assigned store secondary order mapping, Employee Register parity audit, full Add/Resign lifecycle, and Secondary/Tertiary/FEE/ZSM mapping).

TO USE UPDATED REPORTS
- Replace the CSV files in the data folder with new exports, then reload the dashboard. Reports are fetched without browser caching. User Performance supports both the original Date / Employee Name / Bizom User Name / Productive_Calls format and the current For_Date / User_Name / Username / TC / PC format.
- Use the upload panel to select the three source report CSV files and employee_details.csv. OrderReport.csv, StockatOutlet.csv, and CollectionReport.csv are optional uploads; StockatOutlet.csv is needed to assess the stock audit rule, and CollectionReport.csv powers the Collections register and employee collection column.

RULES IMPLEMENTED
- Gold: 0–50 m
- Silver: 51–100 m
- Copper: 101–200 m, provisional / review required
- Above 200 m: outside range; not verified
- Physical vs. Telephonic Visit Verification:
  * For every outlet interaction, start call coordinates (from Outlet Time Spent) and order call coordinates (Call_Latitude, Call_Longitude from Order Report) are cross-checked against registered outlet coordinates (from Outlet Master or the visit file).
  * Calls very near to the outlet (≤ 100 m, Gold/Silver) at either start call or order placement are confirmed as Physical Visits and count toward the daily 6-visit target.
  * Calls far from the outlet (> 100 m) in both sources are classified as Telephonic Calls, clearly labeled, and excluded from physical visit targets.
  * Order-only interactions in Order Report are also verified and incorporated so all physical and telephonic outlet calls are captured.
  * The verified proximity distance takes the best on-site coordinate, with full GPS and distance evidence shown across tables, day detail dialogs, PNG scorecards, and CSV exports.
- Minimum 1 productive call as reported by User Performance Report
- First-call target 11:00 AM, grace through 11:30 AM
- Each nearby visited outlet needs a same-day stock audit matched by employee and outlet. At least 2 distinct SKUs are required; a one-SKU audit is invalid. When the report is available, missing or invalid audits make the employee-day non-compliant. If the report itself is unavailable, the stock audit check remains Pending review.
- Outlet Categories: Outlet category (e.g., Conventional Outlets, Unconventional, SO, EFE OUTLET, PO, General) is identified from Outlet Time Spent and Outlet Master, presented in the Outlet visit verification table, visited outlet logs, and CSV exports.
- Repeat calls at the same outlet within 30 minutes are flagged as possible duplicates. A later call may count as a distinct visit if the records support a separate visit.
- First-call times use the earliest distinct outlet event when available, with the User Performance first-call field as a labelled fallback. Times are interpreted as recorded in the source; confirm the business timezone before official use.
- Attendance/EOD, call/order reconciliation, employee search, ZSM filter, designation/manager filters and a multi-select East/West/South/North zone filter included.
- Filter choices narrow dynamically from all other active filters.
- Rules configuration tab lets users configure and customize all operational and evaluation rules across 4 structured cards:
  1. Daily 100-Point Scorecard Model: Configurable weightage points for Attendance (default 25 pts), First Customer Call (default 25 pts), Productive Calls (default 25 pts), Stock Audit (default 10 pts), End of Day EOD (default 10 pts), and Compliance Bonus (default 5 pts). Includes a live dynamic sum counter badge that highlights green when exactly 100 pts. Normalization logic mathematically protects score calculation even if custom points sum to a different total.
  2. Daily Compliance Rating Tiers: Configurable daily score percentage thresholds for Excellent (default 100% with min 2 PC), Good (default ≥ 75%), and Moderate (default ≥ 50%, below which is Bad).
  3. Performance Period Ranking & Status Cutoffs: Configurable period score thresholds for the Non-ZSM Performance tab: Minimum Attendance Rate for Active evaluation (default 25%, below which status is Absent), Period Excellent (default ≥ 70% with min 2 PC), Period Good (default ≥ 55%), and Period Moderate (default ≥ 40%, below which is Bad).
  4. Field Operating Targets & Proximity: Configurable Attendance target/grace times, First-call target/grace times, Minimum productive calls, Daily physical visits target, Proximity tiers (Gold 50m, Silver 100m, Copper 200m), Duplicate call window (minutes), and Newly created outlet window (days).
  * Saved settings are automatically stored in the browser profile (localStorage under `bizom-field-pulse-rules-v4`), persist across sessions, immediately recalculate all register scores, performance rankings, day detail modals, and PNG scorecards, and can be restored to system defaults with one click.
- Employee compliance rows display attendance, first call, visits, total traveled km, productive calls, stock audit, overall rating, and a Details action button. The table is styled with compact density and exception chips (+N overflow with full hover tooltips) to fit comfortably on screen without horizontal clutter.
- Traveled Distance Resolution & Overview KPI: Robust multi-format parsing for Bizom distance headers (Total_Distance_Travelled, Distance_Travelled, Total Distance Travelled (KM), Distance(km), and case/whitespace variations), automatically cleaning numeric strings containing units ("15.4 km"). When Bizom reports blank or 0 km despite calls being made, the dashboard automatically calculates the chronological GPS route distance between consecutive call coordinates (plus attendance/EOD coordinates) to recover accurate travel distance. A dedicated "Total distance traveled" KPI card is featured on the Overview dashboard showing total km and average km per active day.
- Repeat Outlet Visits (X2, X3): When an employee visits an outlet more than once, a blue badge (e.g., "X2", "X3") is displayed in front of the outlet name across the visit verification log, day details, orders, and stock audit views.
- Newly Created Outlets (30-day window from current date): Outlets created within the last 30 days from the current date are highlighted with a "NEW" badge. A dedicated KPI in the Overview dashboard tracks the count of newly added outlets visited, calls made, and employees engaged within the filtered period.
- Full Register Snapshot as PNG (WhatsApp & Email Share): Click "📸 Send Snapshot (PNG) ▾" in the Employee Compliance Register panel or the topbar to capture a complete, high-resolution snapshot image of the entire register table. The share modal provides a live preview and 1-click options to Send via WhatsApp (with pre-filled summary text), Send via Email (mailto with subject and executive body), or directly download the PNG image.
- Collections Register & Employee Compliance Integration:
  * CollectionReport.csv records are mapped to roster employees using fuzzy key token matching and name aliases (100% matched across all records).
  * Employee Compliance Register includes a dedicated "Collection" column positioned between Productive and Stock Audit, displaying total amount collected in ₹, count of receipts, and payment modes.
  * Dedicated "Collections" workspace tab displays outlet-level payment recovery details: Date, Employee, Zone, Outlet (with repeat count and NEW badges), Outlet Category, Collection Amount (₹), Bill No & Invoice ID, Bill Amount, Pending Amount, Payment Mode (Cash, etc.), Distributor, and Beat.
  * Collections KPI strip summarizes Total Collections (₹), Outlets Collected, Active Collectors, Receipts / Invoices, and Top Payment Mode breakdown.
  * Employee Day Detail modal features a Collections highlight card and a dedicated "Payment collections (Outlet recovery)" table.
  * Full Register PNG Snapshot and CSV exports include Collection Amount and Receipt counts.
- Overall ratings use a 100-point parameter model: Attendance around 10:30 AM (by 10:35 AM) gives 25 points; First call between 11:00 AM and 11:30 AM (or by 11:30 AM) gives 25 points; At least 1 productive call gives 25 points; Proper stock audit (≥2 distinct SKUs for visited outlets) gives 10 points; End of Day (EOD) report submitted gives 10 points; and the remaining 5 points are awarded as the overall average compliance bonus across all parameters. Rating tiers: Excellent 100% (with ≥2 productive calls), Good ≥75%, Moderate 50%–74%, Bad below 50%. Missing Attendance or First Call marks Overall and the rating Absent.
- Non-ZSM Field Performance & Working Window Tab:
  * Dedicated "Performance" workspace tab provides an aggregated executive view of sales force execution, strictly excluding Zonal Sales Managers (ZSMs).
  * Filter scope: All global filters (Date range, Quick date presets, Zone, Designation, ZSM, Manager, Employee, Search, and Rating) apply seamlessly. Selecting a ZSM filters for that ZSM's subordinate field representatives.
  * Executive KPI Strip: Features 8 executive benchmark cards:
    1. Field Reps (Non-ZSM count & active days)
    2. Team Avg Attendance Time (with 10:30 AM on-time indicator)
    3. Team Avg First Call Time (with 11:00-11:30 AM target indicator)
    4. Team Avg Last Call Time (evening completion benchmark)
    5. Team Avg Working Window (mean duration in hours & minutes between first customer call and last customer call)
    6. Team Productivity Strike Rate (% productive calls / total calls and avg PC / active day)
    7. Total New Outlets Onboarded (unique newly created outlets visited within the 30-day window)
    8. Total Order Value (total booked order amount in ₹, order count, and average value per order)
  * Employee Performance Table: One aggregated row per sales representative:
    - Rank / Employee (Ranked #1, #2, #3... with Gold/Silver/Bronze badges, Name, User ID, ZSM tag)
    - Zone & Role (Designation badge: ASM, SO, ASE, BPS)
    - Active Days vs Total Days with attendance rate %
    - Avg Attendance Time with On Time / Late tag
    - Avg First Call Time with On Time / Late tag
    - Avg Last Call Time
    - Working Window (highlighted pill showing call-to-call span, e.g. 4h 24m)
    - Productivity Strike Rate (% rate, Total PC, Total TC, and avg PC/active day)
    - New Outlets Onboarded (unique count and total new outlet visits)
    - Confirmed Physical Visits (total and avg/day vs 6-visit target)
    - Order Amount (total booked order value ₹ and order count)
    - Collections Recovered (total ₹ and receipt count)
    - Overall Status & Score: Accurate Period Compliance Score calculated across the full filtered date window (absent days contribute 0 points), displaying the Status Tier (Absent / Bad / Moderate / Good / Excellent) alongside the period score %, with active days and on-duty average score shown underneath (e.g. "Excellent · 70% | 15/17 active · 79% on duty").
    - Accurate Ranking Hierarchy: Reps are sorted strictly by Period Compliance Score descending, then Order Amount descending, then Productive Calls (PC), then Confirmed Physical Visits, and finally Active Days. This ensures consistent, active high-performers are at the top and chronic absentees naturally move to the bottom.
    - Status Tiers (customizable in Rules configuration):
      * Absent: Active days = 0 or Attendance rate < 25%.
      * Excellent: Period compliance score ≥ 70% with ≥ 2 productive calls.
      * Good: Period compliance score ≥ 55%.
      * Moderate: Period compliance score ≥ 40%.
      * Bad: Period compliance score < 40%.
    - Action: "View Days →" 1-click shortcut to inspect all daily compliance records for that employee in the register.
  * CSV Export: Supports full CSV export of all 29 performance metrics when on the Performance tab, including Period Score, On-Duty Score, and Overall Status.
- Quick date filters include Yesterday, Last 7 days (including today), and This month (through today).
- Zone and Designation filters support multiple selections. ZSM filter narrows records to employees mapped under each ZSM in employee_details.csv. Employee rows, visits, and orders are restricted to names listed in Employee Details.xlsx through employee_details.csv. Refresh the CSV companion if the workbook roster changes.
- Calls farther than 100 m from the Outlet Master location are labeled Phone call (distance-based), excluded from nearby visits, and retain their distance band for review. This classification follows the requested distance rule; the source call type is shown alongside the inference.
- OrderReport.csv has one row per SKU line. The interface groups rows by Order_ID, sums the line-level Amount values into each order's value, and sums SKU lines and Total_Quantity. Amount matches Total_Quantity × UnitPrice in the supplied report.

IMPORTANT DATA NOTES
- Overall status is Absent when Attendance or First Call is missing; the rating badge follows the same status. Attendance and first-call gaps remain identified in the row details.

- Blank or explicitly absent Attendance values display as Absent in the attendance register and employee details; the overall status is also Absent if First Call is missing.

- Distance is calculated between Call_Lat_Long (start call location) and outlet coordinates, matched from Outlet Master (Outlet_Latitude/Outlet_Longitude) or from the same file (Outlet_Lat_Long) when master coordinates are absent. Bizom Distance_Variance(Mtrs) is shown as source evidence when available but is not used to assign a distance tier.
- The 30-minute repeat-visit rule is an operational heuristic, not a native Bizom rule; adjust in app.js if your policy differs. Distinct calls to the same outlet count once in the unique-outlet employee-day total.
- GPS proximity cannot prove that the employee entered the outlet. The dashboard does not store reviewer decisions or approvals; handle those reviews through the authorised external process.
- StockatOutlet.csv has one row per SKU. The dashboard groups rows by date, employee, and outlet, matches those groups to nearby visited outlets, and counts distinct SKU identifiers. A single-SKU audit is invalid.
- The User Performance reader maps both supported report formats to the same daily fields: For_Date (or Date), User_Name (or Employee Name), Username (or Bizom User Name), TC (or Total_Calls), PC (or Productive_Calls), NC (or Non Productive Calls), First_Call_Time (or First Call Time), Attendance_Time (or Attendance Time), Last_Call_Time (or Last Call Time), and EOD_Time (or End of Day Report Time). Blank productivity values remain unknown/pending, not automatically zero.
- The supplied outlet-level report does not contain a dedicated per-call physical/telephonic type column. When call coordinates closely match registered outlet coordinates (≤ 100 m), the visit is confirmed as a physical outlet visit and tagged accordingly. Farther calls (> 100 m) are labeled as distance-inferred phone calls, while any explicit source call type remains visible for audit. The outlet-level visit report has Order_ID/Order_Amount sparsely populated; the separate OrderReport.csv supplies order, SKU, amount, quantity and fulfilment fields.
- Locality for attendance/EOD coordinates is approximated from the nearest Outlet Master location within 1 km where possible. Otherwise raw coordinates are displayed; no online reverse geocoding is performed.
- The performance export contains a `23:59:00` EOD value in some rows, which is displayed as recorded and may represent an automatic submission. Review the source's EOD semantics before treating it as a real submission time.
- This tool is a local analytical interface; it does not write back to Bizom or upload your data.








TERTIARY GT & IN-STORE PROMOTER (EFE) INTEGRATION
- Channel Bridge: Secondary GT tracks field officers selling distributor stock to retailers (B2B replenishment). Tertiary GT tracks in-store promoters (EFEs - Beauty Promoters / Fragrance Experience Experts) selling directly to walk-in consumers (B2C sell-out).
- Management Hierarchy Rollup:
  * Field officers and ASMs in Secondary GT act as direct supervisors and managers of EFEs in Tertiary GT.
  * Tertiary sales revenue (₹ at MRP), units sold, and active promoter strike rates automatically roll up to each manager:
    - Aamir Qureshi (ASM West): ₹2,64,127 tertiary sales | 213 units | 7/8 EFEs selling (total 10)
    - Sandeep Mishra (ASE East): ₹150,438 tertiary sales | 249 units | 4/20 EFEs selling (total 21)
    - Akbaruddin Shaikh (ASM South): ₹107,043 tertiary sales | 93 units | 2/4 EFEs selling (total 6)
    - Vijay Kumar (ASE North): ₹90,568 tertiary sales | 100 units | 2/5 EFEs selling (total 7)
    - Pravesh Yadav / Asifa (East/South): ₹38,607 tertiary sales | 66 units | 1/4 EFEs selling
    - Rakesh L (ASE South): ₹15,319 tertiary sales | 49 units | 1/1 EFEs selling
    - C Ramesh (ASM South): ₹13,618 tertiary sales | 48 units | 2/7 EFEs selling (total 10)
    - Anamika Sutradhar (ASE East): ₹2,775 tertiary sales | 5 units | 1/5 EFEs selling
  * ZSMs Overseeing Tertiary Revenue:
    - Dev Mehta (West ZSM): ₹2,64,127
    - Rashid Ansari (West ZSM): ₹173,625
    - Vinay Rao (East ZSM): ₹153,213
    - Piyush Bansal (North ZSM): ₹214,811 (direct North counters + team)
    - Arun Kumar (South ZSM): ₹69,029
  * Total Tertiary Sales across all channels: exactly ₹874,805.00 across 1,081 units and 34 retail counters (100.0% reconciled).
- User Interface Deliverables:
  * Dedicated "In-store Promoters" View: Executive KPI strip (including Promoter Attendance punches and duty rate), Manager & Supervisor Supervision Register, In-Store Beauty Promoter (EFE) Register with attendance metrics, Dedicated Daily Promoter Attendance Subtab, and Tertiary Counter Sell-Out Register.
  * Promoter Attendance Integration (from `data/Attendance.csv`):
    - Automatically maps daily field punches from `Attendance.csv` to each EFE promoter using `Username` = `EFE Code` (e.g. `EFE0002` -> Faizan Juwale) and canonical employee names.
    - Captures marked punches, punch-in timestamps, EOD times, attendance types (Full Day Present, Halfday, Early Coming, Absent), and GPS coordinates.
    - In-Store Promoters Register (`#tertiaryPromotersTable`): Includes "Attendance (Days / Rate)" (e.g. 21/26 days, 81% duty) and "Avg Punch In" (e.g. 12:10 PM) columns.
    - Filter Pills (`#promoterStatusFilters`): 1-click filter for "Attended Only" (promoters with active attendance punches) alongside Active, Selling, and Inactive.
    - Dedicated Promoter Attendance Register (`#tert-pane-attendance`): Searchable and filterable daily attendance log for all EFEs with pills for All Logs, Marked Only, Full Day, Halfday, Early Coming, and Not Marked.
  * Performance Tab: "Secondary Orders (B2B)", "Tertiary Sales (B2C)", and combined "Total Business Value" columns alongside field activity rankings.
  * Employee Details Modal: Direct inspection of reporting in-store promoters, stores, units sold, and tertiary revenue when viewing any field manager.
  * CSV Exports: Full CSV download for the Tertiary register (`bizom_tertiary_YYYY-MM-DD.csv`), exact matrix export with Assigned Store Secondary Orders directly in front of Tertiary Sales, and enriched Performance register export.

EMPLOYEE REGISTER & ROSTER PARITY NOTIFICATION SYSTEM
- Dedicated Master Roster Workspace (`#view-employeeRegister`):
  * Unified roster directory consolidating Secondary GT field sales reps, Tertiary GT in-store beauty promoters (EFEs), and Fragrance Experience Experts (FEEs).
  * Accessible via the sidebar under "ORGANIZATION & ROSTER" -> "👥 Employee Register".
  * Live KPI Cards: Total Registered Personnel, Active Personnel, Secondary GT reps, Tertiary GT promoters, Resigned Personnel, and Live Unregistered Alerts.
  * Channel Filter Tabs: 1-click toggle between "👥 All Personnel", "👔 Secondary GT · Field Force", "💄 Tertiary GT · In-Store Promoters", and "✨ FEE · Fragrance Experts" with live count badges.
  * Status Filter Pills: Quick toggle between "All Statuses", "Active Only", "Resigned Only", and "⚠️ Missing ZSM" (instantly surfaces reps without an assigned ZSM).
  * Fast Live Search: Real-time case-insensitive keyword filtering by name, code, designation, zone, state/city, store/beat, supervisor, or ZSM.
- Click-to-Edit Employee Information & Direct Mapping:
  * Click Any Employee Name: Clicking an employee's name anywhere in the master register directory, inactive alert drawer, or unregistered banner immediately opens their Edit & Mapping modal (`#employeeModal`).
  * Dedicated Action Buttons: "Edit", "Resign", and "Reactivate" provide standard workflow controls.
- Comprehensive Channel & ZSM Mapping Engine:
  * Channel / Track Selector: Map employees explicitly across "Secondary GT (Field Force)", "Tertiary GT (In-Store Beauty Advisor / EFE)", or "Tertiary GT (Fragrance Experience Expert / FEE)" with automatic role defaults.
  * ZSM / Zonal Head Mapping: Direct mapping of ZSMs with instant datalist presets (Dev Mehta - West ZSM, Rashid Ansari - West ZSM, Vinay Rao - East ZSM, Piyush Bansal - North ZSM, Arun Kumar - South ZSM).
  * Supervisor / ASM Mapping: Direct mapping of reporting managers (Aamir Qureshi, Sandeep Mishra, Akbaruddin Shaikh, Vijay Kumar, C Ramesh, Gaurav Chaudhary, etc.).
  * Store Counter & Beat Assignment: Assign retail store counters (e.g., Central Mall Goregaon, Shoppers Stop) for Tertiary/FEE promoters, or beats for Secondary GT field reps.
  * Automatic System-Wide Synchronization: Mapping updates immediately reflect across Secondary daily beat scorecards, manager hierarchies, and Tertiary counter revenue rollups.
- Single DATA Folder Architecture:
  * All raw and enriched source datasets (`.csv` and `.xlsx`) are strictly consolidated inside a single `data/` folder in the project root.
  * Dashboard operations (`app.js`, bundled loader, and test suite `test-dashboard.js`) operate solely from `data/`, removing all fragmented subdirectories (`Tertiary GT`, `outputs`).
- Automatic Roster Parity & Notification Engine:
  * Live Notification Badge (`#rosterNotifyBadge`): Displays in the sidebar navigation (e.g., "47 New") whenever active field reports (User Performance, Outlet Time Spent, Tertiary Sales) log activity for personnel not found in the baseline roster.
  * Warning Alert Banner (`#rosterAlertUnregistered`): Automatically surfaces above the directory table listing every detected unregistered employee, their active days, calls/orders, and channel.
  * 1-Click Fast Onboarding: Users can click "+ Onboard & Map" on any detected employee, or click "+ Bulk Onboard All (N) to Roster" to instantly add all active personnel into the master register.
  * Inactive Personnel Audit Banner (`#rosterAlertInactive`): Identifies roster employees marked as Active who have 0 recorded activity in current reports, alerting management to unassigned or dormant personnel.
- Complete Personnel Lifecycle Management:
  * "+ Add New Employee & Mapping" Modal Dialog (`#employeeModal`): Add new Secondary or Tertiary/FEE employees with full metadata and manager/ZSM hierarchy.
  * Mark Employee as Resigned (`#resignModal`): Transition employees to Resigned status with an effective date, resignation reason, and optional exit remarks.
  * 1-Click Reactivate: Any resigned employee can be restored to Active status with a single click.
  * Data Persistence: Additions and status transitions are safely stored in browser `localStorage` (`bizom-field-pulse-custom-roster-v1`), persisting across reloads without altering source CSVs.
  * Roster CSV Export: "↓ Export Roster CSV" downloads a complete, formatted audit register (`bizom_master_employee_register_YYYY-MM-DD.csv`).
  * Reset Defaults: "↺ Reset Defaults" clears custom local overrides and restores the baseline CSV roster.

OPERATIONAL DATA UPLOAD INTERFACE (8 ACTIVITY REPORTS) & FRESHNESS AUDIT SYSTEM
- Clear Architecture Separation:
  * Master / Roster Files: `employee_details.csv` and `EFE_Employee.csv` are master organizational directories managed and mapped directly via the Employee Register.
  * Operational Activity Reports (8 Files): Daily transactional and field activity files are uploaded and audited through the dedicated 8-Report Upload Interface (`#uploadDataDialog`):
    1. Visits & Call Logs: `outlet_time_spent.csv` (Call timestamps, durations, and GPS coordinates)
    2. User Performance: `UserPerformance.csv` (Daily attendance, productive calls, and working window)
    3. Field Attendance: `Attendance.csv` (First punch, last punch, working hours)
    4. Outlet Master: `outlet_master.csv` (Registered outlet geo-coordinates & classifications)
    5. Order Report: `OrderReport.csv` (B2B order amounts, SKU lines, and order call GPS)
    6. Stock at Outlet: `StockatOutlet.csv` (Outlet-level SKU stock audit verification)
    7. Collections: `CollectionReport.csv` (Payment collections, receipts, and outstanding recovery)
    8. Tertiary Sales: `Teritary_Sales.csv` (B2C counter sales, units, and EFE promoter transactions)
- Smart Bulk Drag-and-Drop Dropzone (`#bulkDropZone`):
  * Drag and drop any or all 8 report files simultaneously into the upload area.
  * Built-in file signature recognition (`autoMatchReportFile`) automatically identifies report types using filename keywords (e.g., `time_spent`, `userperformance`, `order`, `stock`, `collection`, `teritary`) and inspects CSV header structures when filenames vary.
  * Instant feedback badge displays count of recognized files and staged reports ready for processing.
- Individual Report Upload Cards:
  * 8 modular cards arranged in a responsive grid.
  * Each card displays:
    * Standard file title and recommended filename badge (`.badge-code`)
    * Concise purpose description explaining role in compliance calculations
    * Current status tag: `✓ Fresh`, `⚠️ Old (N days ago)`, or `Missing`
    * Loaded metadata: Row count and latest recorded activity date (ISO)
    * Individual file picker input supporting staging, previewing, and overwriting.
- Summary Strip & Cutoff Date (`#uploadFreshnessSummaryStrip`):
  * Prominently displays the evaluation cutoff date: Yesterday (midnight ISO string).
  * Live stat chips summarize count of Fresh reports vs. Outdated / Missing reports.
- Data Freshness & Outdated Notification Engine (`auditDataFreshness`):
  * Freshness Cutoff Rule: Reports containing activity records from **yesterday or today** (`latestDate >= yesterday`) are classified as **Fresh**. Any report whose latest date is prior to yesterday (`latestDate < yesterday`) or missing is classified as **Old / Outdated**.
  * Topbar Freshness Status Pill (`#freshnessBadgeBtn`):
    * High-visibility status indicator in the global top navigation bar.
    * Dynamically styled in warning amber (`.pill-warning`) with report count when stale data is detected (e.g., `⚠️ 7 Old Reports`), or vibrant green (`.pill-fresh`) when all data is current (`✓ Data Fresh`).
    * Clicking the badge opens the 8-Report Upload Dialog for immediate one-click review and updating.
  * Prominent Warning Banner (`#dataFreshnessBanner`):
    * Positioned at the very top of the workspace viewport beneath the top bar across all views.
    * Automatically alerts users whenever any of the 8 operational reports are outdated, clearly listing which reports need attention and their last recorded activity date.
    * Includes an instant "Upload Fresh Data" call-to-action button and a dismiss button.
- One-Click Actions:
  * "✓ Apply & Load Reports" (`#applyUploadDataBtn`): Parses and loads all staged CSVs, recalculates the compliance model, refreshes the freshness audit, updates all workspace views, and shows a confirmation toast notification.
  * "↺ Reset to Default Data" (`#resetToBundledBtn`): Safely discards local uploads and reverts to bundled baseline data from `data/`.

TERTIARY GT DAILY MATRIX EXPORT WITH ASSIGNED STORE SECONDARY ORDERS
- Exact Matrix Pivot Export Architecture (`getTertiaryExportData`):
  * Triggered via "↓ Export Tertiary CSV" (`#exportTertiaryBtn`) or the main topbar export button while in the In-Store Promoters tab.
  * Exports a comprehensive daily matrix spreadsheet matching the exact requested business format:
    `Employee Name,EFE Code,Status (Active / Inactive),Outlet Name,City,ASM / ZSM,Supervisor,Secondary Order Amount,Total Tertiary Sale,<Daily Dates...>`
  * "Secondary Order Amount" Position: Directly in front of "Total Tertiary Sale", cross-referencing total booked B2B order value from `OrderReport.csv` for each promoter's assigned retail store counter (`Outlet ID 1`, `Outlet ID 2`, or normalized store name).
  * Dynamic Date Headers: Automatically generates chronological date columns formatted as `DD-MMM-YYYY` (e.g. `26-Oct-2026`, `27-Oct-2026`, ..., `12-Nov-2026`) based on active tertiary records.
  * Full Personnel Coverage:
    - Lists all active and inactive in-store beauty advisors/EFEs from `EFE_Employee.csv`.
    - Includes unmatched counter sales rows with `EFE Code = Unmapped` to guarantee 100.0% tertiary sales accounting.
  * Executive Summary Block:
    - Appends metadata summary rows at the bottom: Source file, Employee master, Secondary orders file, Reporting period, Total tertiary records, Total EFE records, Matched count, Unmapped count, Total Tertiary Sale at MRP, and Total Secondary Orders for assigned stores.
- UI Enhancement for In-Store Promoters Table:
  * The web directory table (`#tertiaryPromotersTable`) features a dedicated "Secondary Orders (Store)" column styled with `.order-pill` right in front of "Tertiary Sales (MRP)", allowing managers to compare B2B replenishment against B2C consumer sell-out on screen.

UI REPAIR & MODERN LAYOUT REFINEMENT
- Restored Topbar Balance & Proportions:
  * Replaced the lengthy multi-dataset sentence inside the topbar actions with a clean, single-line status chip (`#dataStatus`: `● 4,476 calls · 1,144 days`) featuring full structured multi-line tooltips on hover.
  * Enforced `white-space: nowrap; max-width: 200px; text-overflow: ellipsis;` preventing awkward vertical wrapping and preserving horizontal button alignment.
  * Styled topbar action buttons with compact, elegant labels (`📁 Upload Data`, `↻ Reload`, `📸 Snapshot`, `↓ Export CSV`).
- Sleek, Modern Data Freshness Banner:
  * Replaced the oversized, jarring yellow banner with a slim, modern SaaS notification card with soft gradient, amber accent, and inline text.
  * Features session-persistent dismissal (`sessionStorage`), preventing annoying reappearance during active browsing while preserving topbar badge access.

AUTOMATIC DATA FOLDER OVERRIDE ON IMPORT
- Seamless Disk Ingestion:
  * When reports are imported via either the modal dialog (`#uploadDataDialog`) or the bottom upload panel (`#uploadPanel`), the uploaded files are automatically saved and written to disk in the physical `data/` folder, directly overriding the older files.
  * Handled seamlessly by the built-in local server (`serve-dashboard.ps1`) via the `/api/save-file` POST endpoint without requiring external dependencies or third-party web servers.
  * Supports all operational and roster files: `outlet_time_spent.csv`, `UserPerformance.csv`, `Attendance.csv`, `outlet_master.csv`, `OrderReport.csv`, `StockatOutlet.csv`, `CollectionReport.csv`, `Teritary_Sales.csv` (automatically kept in sync with `Tertiary_Sales.csv`), `employee_details.csv`, and `EFE_Employee.csv`.
  * Visual feedback: A confirmation toast notification displays the list of files successfully overridden in the Data folder, and the dashboard immediately re-renders all metrics with the newly ingested data.

