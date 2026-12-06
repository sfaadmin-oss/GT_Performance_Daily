/* Google Sheet Sync Module for Secondary GT ('Dec 26' Tab from OrderReport)
 * Sheet: Secondary Sales New 2026/27 (1-N7P30kgMfyKTBIM5yw6f_bJCGsmn2tAVR57Rq6RRrA)
 * Populates daily Secondary Order amounts (non-rejected Amount with GST) into
 * daily date columns (H..J, L..R, T..Z, AB..AH, AJ..AP) without overwriting formula columns.
 */
(function (root) {
  'use strict';

  const DEFAULT_CONFIG = {
    spreadsheetId: '1-N7P30kgMfyKTBIM5yw6f_bJCGsmn2tAVR57Rq6RRrA',
    sheetUrl: 'https://docs.google.com/spreadsheets/d/1-N7P30kgMfyKTBIM5yw6f_bJCGsmn2tAVR57Rq6RRrA/edit?usp=sharing',
    tabName: 'Dec 26',
    webAppUrl: '',
    autoSyncOnOrderUpload: true
  };
  const STORAGE_KEY = 'bizom-field-pulse-gsheet-v1';

  // Exact G2:G40 Secondary employees + targets (AT2:AT40) from 'Dec 26' sheet
  const DEC26_ROSTER = [
    { row: 2, zone: 'West', state: 'Maharashtra', city: 'Mumbai', sr: 1, status: 'Active', desig: 'ZSM', name: 'Rashid Ansari', target: 0 },
    { row: 3, zone: 'West', state: 'Maharashtra', city: 'Mumbai', sr: 2, status: 'Active', desig: 'ASM', name: 'Aamir Qureshi', target: 500000 },
    { row: 4, zone: 'West', state: 'Maharashtra', city: 'Mumbai', sr: 3, status: 'Active', desig: 'SO', name: 'Harishchandra Shinde', target: 400000 },
    { row: 5, zone: 'West', state: 'Maharashtra', city: 'Mumbai', sr: 4, status: 'Active', desig: 'ASE', name: 'Alok Shukla', target: 400000 },
    { row: 6, zone: 'West', state: 'Maharashtra', city: 'Pune', sr: 5, status: 'Active', desig: 'ASE', name: 'Rajesh Satpute', target: 250000 },
    { row: 7, zone: 'West', state: 'Maharashtra', city: 'Aurangabad', sr: 6, status: 'Active', desig: 'ASE', name: 'Mohammad Khalid', target: 300000 },
    { row: 8, zone: 'West', state: 'Maharashtra', city: 'Sangli/Kolhapur', sr: 7, status: 'Active', desig: 'ASE', name: 'Umesh bhosale', target: 400000 },
    { row: 9, zone: 'West', state: 'Gujarat', city: 'Ahmedabad', sr: 8, status: 'Active', desig: 'BPS', name: 'Rupal Katariya', target: 400000 },
    { row: 10, zone: 'West', state: 'Gujarat', city: 'Ahmedabad/Vadodara', sr: 9, status: 'Active', desig: 'ASE', name: 'Sardar Vasant Kour', target: 600000 },
    { row: 11, zone: 'West', state: 'Maharashtra', city: 'Mumbai', sr: 10, status: 'Inactive', desig: 'ASE', name: 'Sanjay Shivgan', target: 0 },
    { row: 12, zone: 'East', state: 'Madhya Pradesh', city: 'Multiple', sr: 11, status: 'Active', desig: 'ZSM', name: 'Vinay Rao', target: 0 },
    { row: 13, zone: 'East', state: 'Madhya Pradesh', city: 'Indore', sr: 12, status: 'Active', desig: 'ASE', name: 'Sandeep Mishra', target: 400000 },
    { row: 14, zone: 'East', state: 'Madhya Pradesh', city: 'Ujjain', sr: 13, status: 'Active', desig: 'SO', name: 'Pravesh Yadav', target: 300000 },
    { row: 15, zone: 'East', state: 'Madhya Pradesh', city: 'Bhopal', sr: 14, status: 'Active', desig: 'SO', name: 'Rajesh Saini', target: 400000 },
    { row: 16, zone: 'East', state: 'Madhya Pradesh', city: 'Gwalior', sr: 15, status: 'Active', desig: 'SO', name: 'Shailendra Dalvi', target: 300000 },
    { row: 17, zone: 'East', state: 'Madhya Pradesh', city: 'Jabalpur', sr: 16, status: 'Active', desig: 'SO', name: 'Lalit Lakhera', target: 300000 },
    { row: 18, zone: 'East', state: 'Madhya Pradesh', city: 'Sagar', sr: 17, status: 'Active', desig: 'SO', name: 'Arvindra Prajapati', target: 200000 },
    { row: 19, zone: 'East', state: 'Chhattisgarh', city: 'Raipur', sr: 18, status: 'Active', desig: 'SO', name: 'Abhilash Vishwakarma', target: 400000 },
    { row: 20, zone: 'East', state: 'West Bengal', city: 'Kolkata', sr: 19, status: 'Active', desig: 'SO', name: 'Pradip Das', target: 250000 },
    { row: 21, zone: 'East', state: 'Assam', city: 'Guwahati', sr: 20, status: 'Active', desig: 'ASE', name: 'Anamika Sutradhar', target: 300000 },
    { row: 22, zone: 'East', state: 'Assam', city: 'Guwahati', sr: 21, status: 'Active', desig: 'SO', name: 'Binoy Chaudary', target: 200000 },
    { row: 23, zone: 'East', state: 'Nagaland', city: 'Dimapur', sr: 22, status: 'Active', desig: 'SO', name: 'Ganesh Gupta', target: 300000 },
    { row: 24, zone: 'East', state: 'Delhi', city: 'CPC Canteen Delhi', sr: 23, status: 'Active', desig: 'SO', name: 'Shobha Thakur', target: 300000 },
    { row: 25, zone: 'East', state: 'Uttar Pradesh', city: 'Lucknow', sr: 24, status: 'Active', desig: 'SO', name: 'Dheeraj Tandon', target: 300000 },
    { row: 26, zone: 'South', state: 'Karnataka', city: 'Bangalore', sr: 25, status: 'Active', desig: 'ZSM', name: 'Arun Kumar', target: 400000 },
    { row: 27, zone: 'South', state: 'Tamil Nadu', city: 'Chennai', sr: 26, status: 'Active', desig: 'ASM', name: 'C Ramesh', target: 0 },
    { row: 28, zone: 'South', state: 'Tamil Nadu', city: 'Salem', sr: 27, status: 'Active', desig: 'SO', name: 'Suryakumar Madheswaran', target: 233000 },
    { row: 29, zone: 'South', state: 'Tamil Nadu', city: 'Chennai', sr: 28, status: 'Active', desig: 'SO', name: 'Venkatesh', target: 233000 },
    { row: 30, zone: 'South', state: 'Tamil Nadu', city: 'Chennai', sr: 29, status: 'Active', desig: 'SO', name: 'V Tamizh Azhagan', target: 233000 },
    { row: 31, zone: 'South', state: 'Andhra Pradesh', city: 'Visakhapatnam', sr: 30, status: 'Active', desig: 'ASM', name: 'Murali Krishna', target: 200000 },
    { row: 32, zone: 'South', state: 'Telangana', city: 'Hyderabad', sr: 31, status: 'Active', desig: 'ASM', name: 'Akbaruddin shaikh', target: 450000 },
    { row: 33, zone: 'South', state: 'Kerala', city: 'Kochi', sr: 32, status: 'Active', desig: 'ASE', name: 'Pravish jose', target: 200000 },
    { row: 34, zone: 'South', state: 'Kerala', city: 'Calicut, North Kerala', sr: 33, status: 'Active', desig: 'BPS', name: 'Shani', target: 150000 },
    { row: 35, zone: 'South', state: 'Kerala', city: 'Kollam', sr: 34, status: 'Active', desig: 'BPS', name: 'Asifa', target: 200000 },
    { row: 36, zone: 'North', state: 'Punjab', city: 'Multiple', sr: 35, status: 'Active', desig: 'ASM', name: 'Himmat Rawat', target: 600000 },
    { row: 37, zone: 'North', state: 'Delhi', city: 'Delhi(Faridabad)', sr: 36, status: 'Active', desig: 'ZSM', name: 'Piyush Bansal', target: 0 },
    { row: 38, zone: 'North', state: 'Delhi', city: 'Greater Noida', sr: 37, status: 'Active', desig: 'SO', name: 'Girish Kumar', target: 300000 },
    { row: 39, zone: 'North', state: 'Delhi', city: 'West Delhi', sr: 38, status: 'Active', desig: 'ASE', name: 'Vijay Kumar', target: 300000 },
    { row: 40, zone: 'North', state: 'Rajasthan', city: 'Jaipur', sr: 39, status: 'Active', desig: 'ASM', name: 'Jairaj Rathore', target: 700000 }
  ];

  const DEC26_REGION_GROUPS = [
    { zone: 'West Zone', startRow: 2, endRow: 11 },
    { zone: 'East Zone', startRow: 12, endRow: 25 },
    { zone: 'South Zone', startRow: 26, endRow: 35 },
    { zone: 'North Zone', startRow: 36, endRow: 40 }
  ];

  const DEC26_STATE_SUMMARY = [
    { zone: 'West Zone', asm: 'Aamir Qureshi', state: 'Maharashtra (Mumbai)', rows: [2, 3, 4, 5] },
    { zone: '', asm: 'Rashid Ansari', state: 'Maha (Nashik/Pune/Nagpur/Aurangabad)', rows: [6, 7] },
    { zone: '', asm: 'Rashid Ansari', state: 'Sangli / Kolhapur', rows: [8] },
    { zone: '', asm: 'Dev', state: 'Gujarat', rows: [9, 10] },
    { zone: 'East Zone', asm: 'Vinay Rao', state: 'Madhya Pradesh', rows: [12, 13, 14, 15, 16, 17, 18] },
    { zone: '', asm: '', state: 'Chhattisgarh', rows: [19] },
    { zone: '', asm: '', state: 'Uttar Pradesh', rows: [24, 25] },
    { zone: '', asm: '', state: 'Kolkata', rows: [20] },
    { zone: '', asm: 'Anamika Sutradhar', state: 'Assam', rows: [21, 22, 23] },
    { zone: 'South Zone', asm: 'Arun Kumar', state: 'Karnataka', rows: [26] },
    { zone: '', asm: 'C Ramesh', state: 'Tamil Nadu', rows: [27, 28, 29, 30] },
    { zone: '', asm: 'Murali Krishna', state: 'Andhra Pradesh', rows: [31] },
    { zone: '', asm: 'Pravish Jose', state: 'Kerala', rows: [33, 34, 35] },
    { zone: '', asm: 'Akbaruddin Shaikh', state: 'Telangana', rows: [32] },
    { zone: 'North Zone', asm: 'Himmat Rawat', state: 'Punjab', rows: [36] },
    { zone: '', asm: 'Piyush Bansal', state: 'Delhi', rows: [37, 38, 39] },
    { zone: '', asm: 'Jairaj Rathore', state: 'Rajasthan', rows: [40] }
  ];

  // Exact daily date column slots on 'Dec 26' (Week formula cols K, S, AA, AI, AQ excluded)
  const DEC26_DATE_COLUMNS = [
    { iso: '2026-11-26', label: '26-Nov', col: 'H', week: 1 },
    { iso: '2026-11-27', label: '27-Nov', col: 'I', week: 1 },
    { iso: '2026-11-28', label: '28-Nov', col: 'J', week: 1 },
    { iso: '2026-11-29', label: '29-Nov', col: 'L', week: 2 },
    { iso: '2026-11-30', label: '30-Nov', col: 'M', week: 2 },
    { iso: '2026-12-01', label: '1-Dec', col: 'N', week: 2 },
    { iso: '2026-12-02', label: '2-Dec', col: 'O', week: 2 },
    { iso: '2026-12-03', label: '3-Dec', col: 'P', week: 2 },
    { iso: '2026-12-04', label: '4-Dec', col: 'Q', week: 2 },
    { iso: '2026-12-05', label: '5-Dec', col: 'R', week: 2 },
    { iso: '2026-12-06', label: '6-Dec', col: 'T', week: 3 },
    { iso: '2026-12-07', label: '7-Dec', col: 'U', week: 3 },
    { iso: '2026-12-08', label: '8-Dec', col: 'V', week: 3 },
    { iso: '2026-12-09', label: '9-Dec', col: 'W', week: 3 },
    { iso: '2026-12-10', label: '10-Dec', col: 'X', week: 3 },
    { iso: '2026-12-11', label: '11-Dec', col: 'Y', week: 3 },
    { iso: '2026-12-12', label: '12-Dec', col: 'Z', week: 3 },
    { iso: '2026-12-13', label: '13-Dec', col: 'AB', week: 4 },
    { iso: '2026-12-14', label: '14-Dec', col: 'AC', week: 4 },
    { iso: '2026-12-15', label: '15-Dec', col: 'AD', week: 4 },
    { iso: '2026-12-16', label: '16-Dec', col: 'AE', week: 4 },
    { iso: '2026-12-17', label: '17-Dec', col: 'AF', week: 4 },
    { iso: '2026-12-18', label: '18-Dec', col: 'AG', week: 4 },
    { iso: '2026-12-19', label: '19-Dec', col: 'AH', week: 4 },
    { iso: '2026-12-20', label: '20-Dec', col: 'AJ', week: 5 },
    { iso: '2026-12-21', label: '21-Dec', col: 'AK', week: 5 },
    { iso: '2026-12-22', label: '22-Dec', col: 'AL', week: 5 },
    { iso: '2026-12-23', label: '23-Dec', col: 'AM', week: 5 },
    { iso: '2026-12-24', label: '24-Dec', col: 'AN', week: 5 },
    { iso: '2026-12-25', label: '25-Dec', col: 'AO', week: 5 },
    { iso: '2026-12-26', label: '26-Dec', col: 'AP', week: 5 }
  ];

  const EXTRA_ALIASES = {
    'surya kumar': 'suryakumar madheswaran',
    'm suryakumar': 'suryakumar madheswaran',
    'suryakumar madheswaran': 'suryakumar madheswaran',
    'madheswaran suryakumar': 'suryakumar madheswaran',
    'harishchandra': 'harishchandra shinde',
    'harishchandra shinde': 'harishchandra shinde',
    'akbaruddin shaikh': 'akbaruddin shaikh',
    'akbaruddin': 'akbaruddin shaikh',
    'pravish jose': 'pravish jose',
    'umesh bhosale': 'umesh bhosale',
    'dhiraj tandon': 'dheeraj tandon',
    'dheeraj tandon': 'dheeraj tandon',
    'v tamizh azhagan': 'v tamizh azhagan'
  };

  function normName(s) {
    return String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' ');
  }

  function resolveSheetEmployee(rawName, canonicalFn) {
    const k1 = normName(rawName);
    if (!k1) return null;
    const canon = typeof canonicalFn === 'function' ? normName(canonicalFn(rawName)) : k1;
    const mapped = EXTRA_ALIASES[k1] || EXTRA_ALIASES[canon] || canon;
    const exactMap = new Map(DEC26_ROSTER.map(r => [normName(r.name), r]));
    if (exactMap.has(k1)) return exactMap.get(k1);
    if (exactMap.has(canon)) return exactMap.get(canon);
    if (exactMap.has(mapped)) return exactMap.get(mapped);
    // Token-set fallback (handles "First Last" vs "Last First")
    const tokKey = s => normName(s).split(' ').filter(Boolean).sort().join(' ');
    const tk1 = tokKey(k1), tk2 = tokKey(canon);
    for (const r of DEC26_ROSTER) {
      const tr = tokKey(r.name);
      if (tr === tk1 || tr === tk2) return r;
    }
    return null;
  }

  function isoDate(raw) {
    const s = String(raw == null ? '' : raw).trim().split(/[T\s]+/)[0];
    let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return '';
  }

  function buildDec26OrderReportPayload(orderRows, opts = {}) {
    const fromFilter = opts.fromDate || '';
    const toFilter = opts.toDate || '';
    const canonicalFn = opts.canonicalNameFn || null;
    const validCols = new Set(DEC26_DATE_COLUMNS.map(d => d.iso));
    const dateColByIso = new Map(DEC26_DATE_COLUMNS.map(d => [d.iso, d]));

    const matrix = new Map(); // rowNum -> Map(iso -> sum)
    DEC26_ROSTER.forEach(r => matrix.set(r.row, new Map()));
    const datesWithOrders = new Set();
    const unmatched = new Map();
    let totalAmount = 0;
    let totalTaxable = 0;
    let includedRows = 0;
    let skippedRejected = 0;
    let outOfCycleRows = 0;

    for (const r of (orderRows || [])) {
      const stateStr = String(r.OrderState || '');
      const fulfStr = String(r.Fulfilled_Status || '');
      if (/reject/i.test(stateStr) || /reject/i.test(fulfStr)) {
        skippedRejected++;
        continue;
      }
      const dIso = isoDate(r.Order_Date || r.Order_Created_Date);
      if (!dIso || !validCols.has(dIso)) {
        if (dIso) outOfCycleRows++;
        continue;
      }
      if ((fromFilter && dIso < fromFilter) || (toFilter && dIso > toFilter)) continue;

      const amt = Number(String(r.Amount ?? '').replace(/,/g, '')) || 0;
      const tax = Number(String(r.Total_Taxable_amount ?? '').replace(/,/g, '')) || 0;
      const rawUser = String(r.User || r.Original_User || '').trim();
      const matched = resolveSheetEmployee(rawUser, canonicalFn);
      if (!matched) {
        unmatched.set(rawUser, (unmatched.get(rawUser) || 0) + amt);
        continue;
      }
      includedRows++;
      totalAmount += amt;
      totalTaxable += tax;
      datesWithOrders.add(dIso);
      const empMap = matrix.get(matched.row);
      empMap.set(dIso, (empMap.get(dIso) || 0) + amt);
    }

    const activeDates = [...datesWithOrders].sort();
    const minActive = activeDates[0] || '';
    const maxActive = activeDates.at(-1) || '';
    const scopeDateCols = activeDates.length
      ? DEC26_DATE_COLUMNS.filter(dc => (!fromFilter || dc.iso >= fromFilter) && (!toFilter || dc.iso <= toFilter) && dc.iso >= minActive && dc.iso <= maxActive)
      : [];

    const employeeSummaries = [];
    const cellUpdates = [];
    const scriptRows = [];

    for (const emp of DEC26_ROSTER) {
      const dMap = matrix.get(emp.row);
      let empTotal = 0;
      const valuesByIso = {};
      for (const dc of scopeDateCols) {
        const rawVal = dMap.get(dc.iso) || 0;
        const valRounded = Math.round(rawVal * 100) / 100;
        empTotal += valRounded;
        valuesByIso[dc.iso] = valRounded;
        cellUpdates.push({
          row: emp.row,
          col: dc.col,
          cell: `${dc.col}${emp.row}`,
          date: dc.iso,
          label: dc.label,
          employee: emp.name,
          value: valRounded > 0 ? Math.round(valRounded) : ''
        });
      }
      if (empTotal > 0 || dMap.size > 0) {
        employeeSummaries.push({
          row: emp.row,
          name: emp.name,
          zone: emp.zone,
          desig: emp.desig,
          activeDays: [...dMap.values()].filter(v => v > 0).length,
          totalAmount: Math.round(empTotal),
          valuesByIso
        });
      }
      scriptRows.push({
        row: emp.row,
        employee: emp.name,
        values: Object.fromEntries(scopeDateCols.map(dc => [dc.iso, valuesByIso[dc.iso] > 0 ? Math.round(valuesByIso[dc.iso]) : '']))
      });
    }

    // Build Week-by-Week TSV blocks for 1-click Copy & Paste into H2, L2, T2, AB2, AJ2
    const weekTsvBlocks = {};
    for (let w = 1; w <= 5; w++) {
      const wCols = DEC26_DATE_COLUMNS.filter(d => d.week === w);
      const startCol = wCols[0].col;
      const endCol = wCols[wCols.length - 1].col;
      const tsv = DEC26_ROSTER.map(emp => {
        const dMap = matrix.get(emp.row);
        return wCols.map(dc => {
          const v = Math.round(dMap.get(dc.iso) || 0);
          return v > 0 ? String(v) : '';
        }).join('\t');
      }).join('\n');
      weekTsvBlocks[`W${w}`] = {
        week: w,
        range: `${startCol}2:${endCol}40`,
        dates: `${wCols[0].label} – ${wCols[wCols.length - 1].label}`,
        hasData: wCols.some(dc => datesWithOrders.has(dc.iso)),
        tsv
      };
    }

    return {
      tabName: 'Dec 26',
      spreadsheetId: DEFAULT_CONFIG.spreadsheetId,
      includedRows,
      skippedRejected,
      outOfCycleRows,
      totalAmount: Math.round(totalAmount),
      totalTaxable: Math.round(totalTaxable),
      activeDates,
      scopeDateCols,
      dateColByIso,
      employeeSummaries: employeeSummaries.sort((a, b) => b.totalAmount - a.totalAmount),
      unmatchedEmployees: [...unmatched.entries()].map(([name, amount]) => ({ name, amount: Math.round(amount) })),
      cellUpdates,
      scriptRows,
      weekTsvBlocks,
      matrix
    };
  }

  // Exact replica of 'Dec 26' sheet: rows 2..40, row 41 Total, Region Ex-GST summary (rows 44..48), and State/ASM summary (AW1:AZ19)
  function buildDec26ReplicaModel(orderRows, opts = {}) {
    const payload = buildDec26OrderReportPayload(orderRows, opts);
    const matrix = payload.matrix;
    const prod5Dates = ['2026-12-24', '2026-12-25', '2026-12-26'];
    const rowByNum = new Map();

    const rows = DEC26_ROSTER.map(emp => {
      const dMap = matrix.get(emp.row) || new Map();
      const days = {};
      const weeks = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
      for (const dc of DEC26_DATE_COLUMNS) {
        const val = dMap.get(dc.iso) || 0;
        days[dc.iso] = val;
        weeks[dc.week] += val;
      }
      const prod5 = prod5Dates.filter(iso => (days[iso] || 0) > 0).length;
      const total = weeks[1] + weeks[2] + weeks[3] + weeks[4] + weeks[5];
      const target = emp.target || 0;
      const pct = target > 0 ? (total / target) * 100 : 0;
      const rec = { ...emp, days, weeks, prod5, total, target, pct };
      rowByNum.set(emp.row, rec);
      return rec;
    });

    // Row 41 Totals (With GST)
    const totals = {
      days: {},
      weeks: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
      prod5: 0,
      total: 0,
      target: 0
    };
    for (const dc of DEC26_DATE_COLUMNS) {
      totals.days[dc.iso] = rows.reduce((s, r) => s + (r.days[dc.iso] || 0), 0);
    }
    for (let w = 1; w <= 5; w++) totals.weeks[w] = rows.reduce((s, r) => s + r.weeks[w], 0);
    totals.prod5 = rows.reduce((s, r) => s + r.prod5, 0);
    totals.total = rows.reduce((s, r) => s + r.total, 0);
    totals.target = rows.reduce((s, r) => s + r.target, 0);
    totals.pct = totals.target > 0 ? (totals.total / totals.target) * 100 : 0;

    // Rows 45..49 Region Ex-GST summary (=SUM(...)/1.18 matching 'Dec 26')
    const regionRows = DEC26_REGION_GROUPS.map(rg => {
      const subset = rows.filter(r => r.row >= rg.startRow && r.row <= rg.endRow);
      const days = {};
      const weeks = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
      for (const dc of DEC26_DATE_COLUMNS) {
        days[dc.iso] = subset.reduce((s, r) => s + (r.days[dc.iso] || 0), 0) / 1.18;
      }
      for (let w = 1; w <= 5; w++) weeks[w] = subset.reduce((s, r) => s + r.weeks[w], 0) / 1.18;
      const prod5 = subset.reduce((s, r) => s + r.prod5, 0);
      const total = (weeks[1] + weeks[2] + weeks[3] + weeks[4] + weeks[5]);
      const target = subset.reduce((s, r) => s + (r.target || 0), 0) / 1.18;
      const pct = target > 0 ? (total / target) * 100 : 0;
      return { zone: rg.zone, days, weeks, prod5, total, target, pct };
    });

    const grandExGst = {
      zone: 'GRAND TOTAL',
      days: {},
      weeks: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
      prod5: regionRows.reduce((s, r) => s + r.prod5, 0),
      total: regionRows.reduce((s, r) => s + r.total, 0),
      target: regionRows.reduce((s, r) => s + r.target, 0)
    };
    for (const dc of DEC26_DATE_COLUMNS) {
      grandExGst.days[dc.iso] = regionRows.reduce((s, r) => s + (r.days[dc.iso] || 0), 0);
    }
    for (let w = 1; w <= 5; w++) grandExGst.weeks[w] = regionRows.reduce((s, r) => s + r.weeks[w], 0);
    grandExGst.pct = grandExGst.target > 0 ? (grandExGst.total / grandExGst.target) * 100 : 0;

    // Right-side State / ASM summary (AW1:BB19) matching sample 6-column structure
    const stateSummary = DEC26_STATE_SUMMARY.map(sg => {
      const achieved = sg.rows.reduce((s, rNum) => s + (rowByNum.get(rNum)?.total || 0), 0);
      const target = sg.rows.reduce((s, rNum) => s + (rowByNum.get(rNum)?.target || 0), 0);
      const pct = target > 0 ? (achieved / target) * 100 : null;
      return {
        zone: sg.zone,
        asm: sg.asm,
        state: sg.state,
        rows: sg.rows,
        achieved,
        target,
        pct
      };
    });
    const stateTotal = stateSummary.reduce((s, x) => s + x.achieved, 0);
    const stateTargetTotal = stateSummary.reduce((s, x) => s + x.target, 0);
    const statePctTotal = stateTargetTotal > 0 ? (stateTotal / stateTargetTotal) * 100 : null;

    return {
      payload,
      rows,
      totals,
      regionRows,
      grandExGst,
      stateSummary,
      stateTotal,
      stateTargetTotal,
      statePctTotal
    };
  }

  const APPS_SCRIPT_CODE = `// Paste into Google Sheet -> Extensions -> Apps Script -> Deploy -> New deployment -> Web app (Anyone)
function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
    var ss = req.spreadsheetId ? SpreadsheetApp.openById(req.spreadsheetId) : SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(req.tabName || 'Dec 26');
    if (!sheet) throw new Error('Tab not found: ' + (req.tabName || 'Dec 26'));

    var tz = ss.getSpreadsheetTimeZone() || 'Asia/Kolkata';
    var lastCol = sheet.getLastColumn();
    var headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    var dateToCol = {};
    for (var c = 0; c < headerRow.length; c++) {
      var h = headerRow[c];
      if (h instanceof Date) {
        dateToCol[Utilities.formatDate(h, tz, 'yyyy-MM-dd')] = c + 1;
      }
    }

    var empMap = {};
    var gVals = sheet.getRange(2, 7, 39, 1).getValues();
    for (var r = 0; r < gVals.length; r++) {
      var nm = String(gVals[r][0] || '').trim().toLowerCase().replace(/\\s+/g, ' ');
      if (nm) empMap[nm] = r + 2;
    }

    var updatedCells = 0;
    var activeDates = req.activeDates || [];
    var rows = req.rows || [];
    for (var i = 0; i < rows.length; i++) {
      var item = rows[i];
      var normNm = String(item.employee || '').trim().toLowerCase().replace(/\\s+/g, ' ');
      var rowNum = empMap[normNm] || item.row;
      if (!rowNum || rowNum < 2 || rowNum > 40) continue;
      for (var j = 0; j < activeDates.length; j++) {
        var iso = activeDates[j];
        var colNum = dateToCol[iso];
        if (!colNum) continue;
        var val = (item.values && item.values[iso] !== undefined) ? item.values[iso] : '';
        sheet.getRange(rowNum, colNum).setValue(val === 0 ? '' : val);
        updatedCells++;
      }
    }

    return ContentService
      .createTextOutput(JSON.stringify({ ok: true, tab: sheet.getName(), updatedCells: updatedCells, dates: activeDates.length }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: err.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`;

  function loadConfig() {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
      if (!raw) return Object.assign({}, DEFAULT_CONFIG);
      const parsed = JSON.parse(raw);
      return Object.assign({}, DEFAULT_CONFIG, parsed || {});
    } catch (_) {
      return Object.assign({}, DEFAULT_CONFIG);
    }
  }

  function saveConfig(partial) {
    const next = Object.assign({}, loadConfig(), partial || {});
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (_) { /* ignore storage errors */ }
    return next;
  }

  function extractSpreadsheetId(input) {
    const s = String(input || '').trim();
    const m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
    if (m) return m[1];
    return s || DEFAULT_CONFIG.spreadsheetId;
  }

  async function pushToGoogleSheet(webAppUrl, payload) {
    const url = String(webAppUrl || '').trim();
    if (!url) throw new Error('Enter your Google Apps Script Web App URL first.');
    const body = JSON.stringify({
      spreadsheetId: payload.spreadsheetId || DEFAULT_CONFIG.spreadsheetId,
      tabName: payload.tabName || DEFAULT_CONFIG.tabName,
      activeDates: (payload.scopeDateCols || []).map(c => c.iso),
      rows: payload.scriptRows || []
    });
    // Use text/plain so browser skips CORS preflight for Google Apps Script Web App
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from Google Apps Script`);
    const data = await res.json();
    if (!data || !data.ok) throw new Error((data && data.error) || 'Apps Script rejected update');
    return data;
  }

  const api = {
    DEFAULT_CONFIG,
    DEC26_ROSTER,
    DEC26_DATE_COLUMNS,
    DEC26_REGION_GROUPS,
    DEC26_STATE_SUMMARY,
    APPS_SCRIPT_CODE,
    loadConfig,
    saveConfig,
    extractSpreadsheetId,
    resolveSheetEmployee,
    buildDec26OrderReportPayload,
    buildDec26ReplicaModel,
    pushToGoogleSheet
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FieldPulseGSheet = api;
})(typeof window !== 'undefined' ? window : globalThis);
