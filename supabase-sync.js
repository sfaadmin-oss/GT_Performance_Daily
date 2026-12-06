/* Supabase Data API client & sync module for Bizom Field Pulse
 * - Replace-on-upload reports: outlet_master ('master'), order_report ('orders')
 * - Cumulative duplicate-safe upsert reports: visits, performance, attendance,
 *   stockAudits, collections, tertiarySales, employeeDetails, efeEmployees
 */
(function (root) {
  'use strict';

  const SUPABASE_URL = 'https://vxbehuiapnlopqolvbmz.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_dplMsaBBS7M0TNf7DfJY6Q_4HZPQM18';

  const REPORT_TABLES = {
    master: { table: 'outlet_master', mode: 'replace', label: 'Outlet Master' },
    orders: { table: 'order_report', mode: 'replace', label: 'Order Report' },
    visits: { table: 'outlet_time_spent', mode: 'upsert', label: 'Outlet Visits' },
    performance: { table: 'user_performance', mode: 'upsert', label: 'User Performance' },
    attendance: { table: 'attendance_logs', mode: 'upsert', label: 'Attendance' },
    stockAudits: { table: 'stock_at_outlet', mode: 'upsert', label: 'Stock Audit' },
    collections: { table: 'collection_report', mode: 'upsert', label: 'Collection Report' },
    tertiarySales: { table: 'tertiary_sales', mode: 'upsert', label: 'Tertiary Sales' },
    employeeDetails: { table: 'employee_details', mode: 'upsert', label: 'Employee Zone Map' },
    efeEmployees: { table: 'efe_employees', mode: 'upsert', label: 'EFE Promoters' }
  };

  function norm(v) {
    return String(v == null ? '' : v).trim();
  }

  function normLower(v) {
    return norm(v).toLowerCase().replace(/\s+/g, ' ');
  }

  function pick(row, ...keys) {
    if (!row) return '';
    for (const k of keys) {
      if (row[k] != null && String(row[k]).trim() !== '') return String(row[k]).trim();
    }
    return '';
  }

  function parseIsoDate(raw) {
    const s = norm(raw);
    if (!s || /^(null|nan|undefined|0000-00-00)$/i.test(s)) return null;
    const part = s.split(/[T\s]+/)[0];
    let m = part.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (m) {
      const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
      if (y >= 1990 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
      return null;
    }
    m = part.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (m) {
      const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
      if (y >= 1990 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
      return null;
    }
    return null;
  }

  function toNum(raw) {
    const s = norm(raw).replace(/,/g, '');
    if (!s || /^(null|nan|undefined)$/i.test(s)) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  function baseKeyForRow(reportKey, r, index) {
    switch (reportKey) {
      case 'master': {
        return pick(r, 'OutletId', 'Outlet_ID', 'Outlet ID') || `master_${index}`;
      }
      case 'orders': {
        return [
          pick(r, 'Order_ID'),
          pick(r, 'Sku_ID', 'Sku_Code', 'Sku_Placed'),
          pick(r, 'Outlet_ID'),
          pick(r, 'Call_ID'),
          pick(r, 'Total_Quantity'),
          pick(r, 'Amount')
        ].join('|');
      }
      case 'visits': {
        return [
          parseIsoDate(pick(r, 'Date')) || pick(r, 'Date'),
          pick(r, 'Login_ID', 'Username'),
          pick(r, 'Outlet_ID', 'OutletId'),
          pick(r, 'Start_Time'),
          pick(r, 'End_Time'),
          pick(r, 'Order_Amount'),
          pick(r, 'Sale_Amount')
        ].join('|');
      }
      case 'performance': {
        return [
          parseIsoDate(pick(r, 'Date', 'For_Date')) || pick(r, 'Date', 'For_Date'),
          pick(r, 'Username', 'Bizom User Name', 'User_id', 'User_Name', 'Employee Name')
        ].join('|');
      }
      case 'attendance': {
        return [
          parseIsoDate(pick(r, 'For_Date', 'Date')) || pick(r, 'For_Date', 'Date'),
          pick(r, 'Username', 'Emp_Id', 'User_Name', 'Employee Name')
        ].join('|');
      }
      case 'stockAudits': {
        return [
          pick(r, 'Date', 'For_Date'),
          pick(r, 'User_Name', 'User Name', 'Employee Name'),
          pick(r, 'Outlet_Id', 'Outlet_ID', 'Outlet ID'),
          pick(r, 'Sku_Id', 'SKU_Id', 'SKU_ID', 'SKU_Code', 'Sku_Name', 'Product Descriptions'),
          pick(r, 'Placement ID')
        ].join('|');
      }
      case 'collections': {
        const cid = pick(r, 'Collection_ID');
        if (cid) return cid;
        return [
          parseIsoDate(pick(r, 'Date', 'Collection_Date', 'For_Date')) || pick(r, 'Date'),
          pick(r, 'Outlet_ID', 'OutletId'),
          pick(r, 'User_Name', 'Employee Name'),
          pick(r, 'Bill_No', 'Bill No'),
          pick(r, 'Invoice_ID', 'Invoice ID'),
          pick(r, 'Collection_Amount', 'Amount')
        ].join('|');
      }
      case 'tertiarySales': {
        return [
          pick(r, 'Tertiary ID', 'ID'),
          pick(r, 'Date and time of tertiary sale', 'Date'),
          pick(r, 'User_ID', 'User name', 'User Name'),
          pick(r, 'Outlet ID', 'OutletId'),
          pick(r, 'SKU_ID'),
          pick(r, 'Name of SKU', 'SKU'),
          pick(r, 'Quantity'),
          pick(r, 'Value of tertiary sales at MRP', 'Amount')
        ].join('|');
      }
      case 'employeeDetails': {
        return [
          pick(r, 'Employee'),
          pick(r, 'Zone'),
          pick(r, 'Designation'),
          pick(r, 'Status'),
          pick(r, 'State'),
          pick(r, 'City')
        ].map(normLower).join('|');
      }
      case 'efeEmployees': {
        return [
          pick(r, 'EFE Code', 'EFE_Code', 'Code').toUpperCase(),
          normLower(pick(r, 'Name of the Employee', 'Employee', 'Name'))
        ].join('|');
      }
      default:
        return `${reportKey}_${index}`;
    }
  }

  function buildSupabaseRecords(reportKey, rows, batchId) {
    const occCounts = new Map();
    let maxDate = '';
    const records = [];

    for (let i = 0; i < (rows || []).length; i++) {
      const r = rows[i];
      if (!r || typeof r !== 'object') continue;
      const base = baseKeyForRow(reportKey, r, i);
      const occ = (occCounts.get(base) || 0) + 1;
      occCounts.set(base, occ);
      const rowKey = occ === 1 ? base : `${base}#${occ}`;

      let isoDate = null;
      if (reportKey === 'master') isoDate = parseIsoDate(pick(r, 'Created Date', 'Created_Date'));
      else if (reportKey === 'orders') isoDate = parseIsoDate(pick(r, 'Order_Date', 'Order_Created_Date'));
      else if (reportKey === 'visits') isoDate = parseIsoDate(pick(r, 'Date'));
      else if (reportKey === 'performance') isoDate = parseIsoDate(pick(r, 'Date', 'For_Date'));
      else if (reportKey === 'attendance') isoDate = parseIsoDate(pick(r, 'For_Date', 'Date'));
      else if (reportKey === 'stockAudits') isoDate = parseIsoDate(pick(r, 'Date', 'For_Date'));
      else if (reportKey === 'collections') isoDate = parseIsoDate(pick(r, 'Date', 'Collection_Date', 'For_Date'));
      else if (reportKey === 'tertiarySales') isoDate = parseIsoDate(pick(r, 'Date and time of tertiary sale', 'Date'));

      if (isoDate && (!maxDate || isoDate > maxDate)) maxDate = isoDate;

      const rec = { row_key: rowKey, row_data: r };
      if (reportKey === 'master') {
        rec.outlet_id = pick(r, 'OutletId', 'Outlet_ID', 'Outlet ID') || null;
        rec.outlet_name = pick(r, 'Outlet Name', 'Outlet_Name') || null;
        rec.zone = pick(r, 'ZONE', 'Zone') || null;
        rec.city = pick(r, 'City_Name', 'District_Name') || null;
        rec.created_date = isoDate;
        rec.batch_id = batchId || '';
      } else if (reportKey === 'orders') {
        rec.order_id = pick(r, 'Order_ID') || null;
        rec.report_date = isoDate;
        rec.username = pick(r, 'Username', 'User_ID') || null;
        rec.outlet_id = pick(r, 'Outlet_ID') || null;
        rec.amount = toNum(pick(r, 'Amount', 'Order_Amount'));
        rec.batch_id = batchId || '';
      } else if (reportKey === 'visits') {
        rec.report_date = isoDate;
        rec.login_id = pick(r, 'Login_ID', 'Username') || null;
        rec.outlet_id = pick(r, 'Outlet_ID', 'OutletId') || null;
      } else if (reportKey === 'performance') {
        rec.report_date = isoDate;
        rec.username = pick(r, 'Username', 'Bizom User Name') || null;
        rec.user_id = pick(r, 'User_id', 'Bizom_User_ID', 'User_ID') || null;
      } else if (reportKey === 'attendance') {
        rec.report_date = isoDate;
        rec.username = pick(r, 'Username') || null;
        rec.status = pick(r, 'Status', 'Attendance') || null;
      } else if (reportKey === 'stockAudits') {
        rec.report_date = isoDate;
        rec.user_name = pick(r, 'User_Name', 'User Name') || null;
        rec.outlet_id = pick(r, 'Outlet_Id', 'Outlet_ID') || null;
        rec.sku_id = pick(r, 'Sku_Id', 'SKU_Id', 'SKU_ID', 'SKU_Code') || null;
      } else if (reportKey === 'collections') {
        rec.report_date = isoDate;
        rec.collection_id = pick(r, 'Collection_ID') || null;
        rec.outlet_id = pick(r, 'Outlet_ID', 'OutletId') || null;
        rec.user_name = pick(r, 'User_Name', 'Employee Name') || null;
        rec.amount = toNum(pick(r, 'Collection_Amount', 'Amount'));
      } else if (reportKey === 'tertiarySales') {
        rec.report_date = isoDate;
        rec.tertiary_id = pick(r, 'Tertiary ID', 'ID') || null;
        rec.user_name = pick(r, 'User name', 'User Name') || null;
        rec.outlet_id = pick(r, 'Outlet ID', 'OutletId') || null;
        rec.amount = toNum(pick(r, 'Value of tertiary sales at MRP', 'Amount'));
      } else if (reportKey === 'employeeDetails') {
        rec.employee_name = pick(r, 'Employee') || null;
        rec.zone = pick(r, 'Zone') || null;
        rec.designation = pick(r, 'Designation') || null;
        rec.status = pick(r, 'Status') || null;
      } else if (reportKey === 'efeEmployees') {
        rec.efe_code = pick(r, 'EFE Code', 'EFE_Code', 'Code') || null;
        rec.employee_name = pick(r, 'Name of the Employee', 'Employee', 'Name') || null;
        rec.status = pick(r, 'Status') || null;
      }
      records.push(rec);
    }
    return { records, maxDate };
  }

  function headers(extra = {}) {
    return Object.assign({
      apikey: SUPABASE_PUBLISHABLE_KEY,
      'Content-Type': 'application/json'
    }, extra);
  }

  async function fetchJson(url, opts = {}) {
    const res = await fetch(url, Object.assign({ cache: 'no-store' }, opts));
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Supabase HTTP ${res.status}: ${txt.slice(0, 260)}`);
    }
    return res;
  }

  async function fetchTableRows(tableName) {
    const pageSize = 1000;
    let offset = 0;
    const out = [];
    while (true) {
      const url = `${SUPABASE_URL}/rest/v1/${encodeURIComponent(tableName)}?select=row_data&order=row_key.asc`;
      const res = await fetchJson(url, {
        method: 'GET',
        headers: headers({
          Range: `${offset}-${offset + pageSize - 1}`,
          'Range-Unit': 'items'
        })
      });
      const chunk = await res.json();
      if (!Array.isArray(chunk) || chunk.length === 0) break;
      for (let i = 0; i < chunk.length; i++) {
        if (chunk[i] && chunk[i].row_data) out.push(chunk[i].row_data);
      }
      if (chunk.length < pageSize) break;
      offset += pageSize;
    }
    return out;
  }

  async function getSyncMetadata() {
    const url = `${SUPABASE_URL}/rest/v1/sync_metadata?select=*&order=report_key.asc`;
    const res = await fetchJson(url, { method: 'GET', headers: headers() });
    return await res.json();
  }

  async function loadAllReports() {
    const entries = Object.entries(REPORT_TABLES);
    const settled = await Promise.all(entries.map(async ([k, meta]) => {
      try {
        const rows = await fetchTableRows(meta.table);
        return { k, ok: true, rows };
      } catch (e) {
        return { k, ok: false, err: e.message || String(e), rows: [] };
      }
    }));
    const data = {};
    const errors = [];
    for (const s of settled) {
      if (s.ok) data[s.k] = s.rows;
      else {
        data[s.k] = [];
        errors.push(`${s.k}: ${s.err}`);
      }
    }
    let meta = [];
    try { meta = await getSyncMetadata(); } catch (_) { /* optional */ }
    return { ok: errors.length === 0, data, errors, meta };
  }

  async function upsertBatch(tableName, batch) {
    const url = `${SUPABASE_URL}/rest/v1/${encodeURIComponent(tableName)}?on_conflict=row_key`;
    await fetchJson(url, {
      method: 'POST',
      headers: headers({
        Prefer: 'resolution=merge-duplicates,return=minimal'
      }),
      body: JSON.stringify(batch)
    });
  }

  async function callRpc(fnName, payload) {
    const url = `${SUPABASE_URL}/rest/v1/rpc/${encodeURIComponent(fnName)}`;
    const res = await fetchJson(url, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(payload)
    });
    return await res.json();
  }

  async function syncReport(reportKey, rows, onProgress) {
    const meta = REPORT_TABLES[reportKey];
    if (!meta) throw new Error(`Unknown reportKey: ${reportKey}`);
    const batchId = `b_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const { records, maxDate } = buildSupabaseRecords(reportKey, rows, batchId);
    const chunkSize = 400;

    for (let i = 0; i < records.length; i += chunkSize) {
      const chunk = records.slice(i, i + chunkSize);
      await upsertBatch(meta.table, chunk);
      if (typeof onProgress === 'function') {
        onProgress({ reportKey, sent: Math.min(i + chunk.length, records.length), total: records.length });
      }
    }

    let dbCount = records.length;
    if (meta.mode === 'replace') {
      dbCount = await callRpc('finalize_replace_report', {
        p_report_key: reportKey,
        p_batch_id: batchId,
        p_latest_date: maxDate || null
      });
    } else {
      dbCount = await callRpc('touch_upsert_metadata', {
        p_report_key: reportKey,
        p_latest_date: maxDate || null
      });
    }

    return { reportKey, table: meta.table, mode: meta.mode, uploaded: records.length, dbCount, maxDate };
  }

  const api = {
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY,
    REPORT_TABLES,
    buildSupabaseRecords,
    fetchTableRows,
    getSyncMetadata,
    loadAllReports,
    syncReport
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.FieldPulseDB = api;

  // CLI seed support: node "User Perfromance/supabase-sync.js" --seed
  if (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module && process.argv.includes('--seed')) {
    (async () => {
      const fs = require('fs');
      const path = require('path');
      global.document = {
        getElementById: () => ({ addEventListener: () => {}, classList: { add: () => {}, remove: () => {}, toggle: () => {} }, value: '', querySelectorAll: () => [] }),
        querySelectorAll: () => [],
        addEventListener: () => {}
      };
      global.window = { addEventListener: () => {} };
      global.localStorage = { getItem: () => null, setItem: () => {} };
      const app = require(path.join(__dirname, 'app.js'));
      const files = {
        master: 'outlet_master.csv',
        orders: 'OrderReport.csv',
        visits: 'outlet_time_spent.csv',
        performance: 'UserPerformance.csv',
        attendance: 'Attendance.csv',
        stockAudits: 'StockatOutlet.csv',
        collections: 'CollectionReport.csv',
        tertiarySales: 'Teritary_Sales.csv',
        employeeDetails: 'employee_details.csv',
        efeEmployees: 'EFE_Employee.csv'
      };
      const dataDir = path.join(__dirname, 'data');
      for (const [rk, fname] of Object.entries(files)) {
        const fpath = path.join(dataDir, fname);
        if (!fs.existsSync(fpath)) { console.log(`[SKIP] missing ${fname}`); continue; }
        const text = fs.readFileSync(fpath, 'utf8');
        const rows = app.parseCSV(text, rk);
        const res = await syncReport(rk, rows);
        console.log(`[SYNC] ${rk} (${res.mode}) -> ${res.table}: uploaded=${res.uploaded}, dbCount=${res.dbCount}, latest=${res.maxDate || 'n/a'}`);
      }
      console.log('Seed complete.');
    })().catch(err => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
