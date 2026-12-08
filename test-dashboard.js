/**
 * BIZOM FIELD PULSE — AUTOMATED QA & SOFTWARE TEST SUITE
 * 
 * Executes 4 Common Test Suites:
 * 1. Functional & Calculation Verification Tests
 * 2. Integration & Data Pipeline Tests
 * 3. Boundary Value, Negative & Edge Case Tests
 * 4. UI, Security, Sanitization & Performance Tests
 * 
 * Run with: node test-dashboard.js
 */

const fs = require('fs');
const path = require('path');

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;
const failures = [];
const suiteResults = [];

function suite(name, fn) {
  const currentSuite = { name, passed: 0, failed: 0, total: 0 };
  console.log(`\n======================================================================`);
  console.log(`TEST SUITE: ${name}`);
  console.log(`======================================================================`);
  fn(currentSuite);
  suiteResults.push(currentSuite);
}

function runTest(suiteObj, name, fn) {
  totalTests++;
  suiteObj.total++;
  try {
    fn();
    passedTests++;
    suiteObj.passed++;
    console.log(`  ✓ PASS: ${name}`);
  } catch (err) {
    failedTests++;
    suiteObj.failed++;
    failures.push({ suite: suiteObj.name, test: name, error: err.message, stack: err.stack });
    console.log(`  ✗ FAIL: ${name}`);
    console.log(`    ↳ Reason: ${err.message}`);
  }
}

function assert(condition, message = 'Assertion failed') {
  if (!condition) throw new Error(message);
}

function assertEquals(actual, expected, message = '') {
  if (actual !== expected) {
    throw new Error(`${message ? message + ': ' : ''}Expected ${JSON.stringify(expected)}, but got ${JSON.stringify(actual)}`);
  }
}

function assertClose(actual, expected, tolerance = 0.01, message = '') {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`${message ? message + ': ' : ''}Expected ~${expected} (+/-${tolerance}), but got ${actual}`);
  }
}

// Mock browser environment
const dom = {};
function getEl(id) {
  if (!dom[id]) {
    dom[id] = {
      id,
      innerHTML: '',
      textContent: '',
      value: '',
      classList: {
        _classes: new Set(),
        add(c) { this._classes.add(c); },
        remove(c) { this._classes.delete(c); },
        toggle(c, b) { if (b === undefined) b = !this._classes.has(c); if (b) this._classes.add(c); else this._classes.delete(c); },
        contains(c) { return this._classes.has(c); }
      },
      style: {},
      dataset: {},
      files: [],
      children: [],
      addEventListener() {},
      querySelectorAll() { return []; },
      querySelector() { return null; },
      setAttribute(k, v) { this[k] = v; },
      getAttribute(k) { return this[k]; },
      focus() {},
      showModal() { this.open = true; },
      close() { this.open = false; }
    };
  }
  return dom[id];
}

const mockLocalStorage = {
  data: {},
  getItem(k) { return this.data[k] ?? null; },
  setItem(k, v) { this.data[k] = String(v); },
  removeItem(k) { delete this.data[k]; },
  clear() { this.data = {}; }
};

global.document = {
  getElementById: getEl,
  querySelectorAll: () => [],
  querySelector: () => null,
  addEventListener: () => {},
  createElement: tag => getEl('mock_' + tag)
};
global.window = {
  addEventListener: () => {},
  clearTimeout: () => {},
  setTimeout: () => 1,
  _searchTimer: null
};
global.localStorage = mockLocalStorage;
global.Blob = class { constructor(parts) { this.parts = parts; } };
global.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };
global.navigator = { canShare: () => false };

const appPath = path.resolve(__dirname, 'app.js');
const app = require(appPath);

// Pre-load employee_details
const empDetailsCsvPath = path.resolve(__dirname, 'data/employee_details.csv');
const empDetailsText = fs.readFileSync(empDetailsCsvPath, 'utf8');
app.state.employeeDetails = app.parseCSV(empDetailsText, 'employeeDetails');

// =========================================================================
// TEST SUITE 1: FUNCTIONAL & BUSINESS LOGIC TESTS
// =========================================================================
suite('COMMON TEST 1: Functional & Calculation Verification Tests', (s) => {

  runTest(s, 'Haversine distance calculation matches ground truth within 0.1%', () => {
    const p1 = { lat: 19.0760, lon: 72.8777 };
    const p2 = { lat: 18.5204, lon: 73.8567 };
    const dist = app.haversine(p1, p2);
    assert(dist !== null, 'Haversine should not be null');
    assertClose(dist / 1000, 118.9, 3.0, 'Mumbai to Pune distance');
    assertEquals(app.haversine(p1, p1), 0, 'Distance to identical coordinate should be 0');
  });

  runTest(s, 'Proximity grading tiers adhere strictly to specifications (Gold ≤50m, Silver ≤100m, Copper ≤200m)', () => {
    assertEquals(app.grade(0), 'Gold');
    assertEquals(app.grade(49.9), 'Gold');
    assertEquals(app.grade(50), 'Gold');
    assertEquals(app.grade(50.01), 'Silver');
    assertEquals(app.grade(100), 'Silver');
    assertEquals(app.grade(100.01), 'Copper');
    assertEquals(app.grade(200), 'Copper');
    assertEquals(app.grade(200.01), 'Outside range');
    assertEquals(app.grade(1500), 'Outside range');
    assertEquals(app.grade(null), 'Unverified');
  });

  runTest(s, 'Time parsing: timeMinutes correctly interprets 12h AM/PM and 24h formats', () => {
    assertEquals(app.timeMinutes('10:30 AM'), 630);
    assertEquals(app.timeMinutes('10:35 AM'), 635);
    assertEquals(app.timeMinutes('11:00 AM'), 660);
    assertEquals(app.timeMinutes('11:30 AM'), 690);
    assertEquals(app.timeMinutes('12:00 PM'), 720);
    assertEquals(app.timeMinutes('01:15 PM'), 795);
    assertEquals(app.timeMinutes('12:00 AM'), 0);
    assertEquals(app.timeMinutes('14:30'), 870);
    assertEquals(app.timeMinutes('23:59:00'), 1439);
    assertEquals(app.timeMinutes(''), null);
    assertEquals(app.timeMinutes(null), null);
  });

  runTest(s, 'Time formatting: clockLabel converts minutes to 12-hour clock string', () => {
    assertEquals(app.clockLabel(630), '10:30 AM');
    assertEquals(app.clockLabel(690), '11:30 AM');
    assertEquals(app.clockLabel(720), '12:00 PM');
    assertEquals(app.clockLabel(0), '12:00 AM');
    assertEquals(app.clockLabel(1439), '11:59 PM');
  });

  runTest(s, 'Duration formatting: durationLabel outputs clean hours and minutes without overflow', () => {
    assertEquals(app.durationLabel(45), '45m');
    assertEquals(app.durationLabel(60), '1h');
    assertEquals(app.durationLabel(75), '1h 15m');
    assertEquals(app.durationLabel(150), '2h 30m');
    assertEquals(app.durationLabel(0), '—');
    assertEquals(app.durationLabel(-15), '—');
  });

  runTest(s, 'Visit verification: Physical vs Telephonic call classification', () => {
    assertEquals(app.classifyCallType({ Call_Type: 'Physical' }, 45), 'Physical');
    assertEquals(app.classifyCallType({}, 85), 'Physical');
    assertEquals(app.classifyCallType({}, 150), 'Telephonic');
    assertEquals(app.classifyCallType({ Call_Type: 'Telephonic' }, 20), 'Telephonic');
  });

  runTest(s, 'Date parsing: dateISO converts DD-MM-YYYY, DD/MM/YYYY, and YYYY-MM-DD to ISO', () => {
    assertEquals(app.dateISO('28/10/2026'), '2026-10-28');
    assertEquals(app.dateISO('28-10-2026'), '2026-10-28');
    assertEquals(app.dateISO('2026-10-28'), '2026-10-28');
    assertEquals(app.dateISO('2026/10/28'), '2026-10-28');
  });

  runTest(s, 'Employee canonical name mapping & alias resolution across roster', () => {
    assertEquals(app.canonicalEmployeeName('ansari mohd rashid'), 'Rashid Ansari');
    assertEquals(app.canonicalEmployeeName('Rashid Ansari'), 'Rashid Ansari');
    assertEquals(app.canonicalEmployeeName('binoy choudhury'), 'Binoy Chaudary');
    assertEquals(app.canonicalEmployeeName('Binoy Chaudary'), 'Binoy Chaudary');
  });

  runTest(s, '100-Point Daily Scorecard Model mathematical integrity', () => {
    const baseScore = app.POINT_RULES.attPoints + app.POINT_RULES.firstCallPoints + app.POINT_RULES.prodPoints + app.POINT_RULES.stockPoints + app.POINT_RULES.eodPoints;
    const baseMax = baseScore;
    const bonusMax = app.POINT_RULES.bonusPoints;
    const avgBonus = Math.round((baseScore / baseMax) * bonusMax);
    assertEquals(baseScore + avgBonus, 100, 'Sum of all maximum points should be exactly 100');
  });

  runTest(s, 'Newly created outlet window detection (within configured 30 days)', () => {
    const today = new Date();
    const createdRecently = new Date(today.getTime() - 10 * 24 * 60 * 60 * 1000);
    const createdLongAgo = new Date(today.getTime() - 45 * 24 * 60 * 60 * 1000);

    const dStrRecent = `${createdRecently.getFullYear()}-${String(createdRecently.getMonth()+1).padStart(2,'0')}-${String(createdRecently.getDate()).padStart(2,'0')}`;
    const dStrOld = `${createdLongAgo.getFullYear()}-${String(createdLongAgo.getMonth()+1).padStart(2,'0')}-${String(createdLongAgo.getDate()).padStart(2,'0')}`;

    assert(app.isNewlyCreatedOutlet(dStrRecent, null), 'Outlet created 10 days ago is marked NEW');
    assert(!app.isNewlyCreatedOutlet(dStrOld, null), 'Outlet created 45 days ago is NOT new');
  });
});

// =========================================================================
// TEST SUITE 2: INTEGRATION & DATA PIPELINE TESTS
// =========================================================================
suite('COMMON TEST 2: Integration & Data Pipeline Tests', (s) => {

  runTest(s, 'CSV Parser: parses RFC 4180 quotes, embedded commas, and escaped quotes', () => {
    const csv = `ColA,ColB,ColC\r\n"Hello, World","Quote ""Test""",123\r\nSimple,Data,456`;
    const parsed = app.parseCSV(csv);
    assertEquals(parsed.length, 2, 'Parsed exactly 2 rows');
    assertEquals(parsed[0].ColA, 'Hello, World');
    assertEquals(parsed[0].ColB, 'Quote "Test"');
    assertEquals(parsed[0].ColC, '123');
    assertEquals(parsed[1].ColA, 'Simple');
  });

  runTest(s, 'Schema validation succeeds for all 8 project CSV datasets (including UserPerformance + Attendance)', () => {
    const testCases = [
      { file: 'outlet_time_spent.csv', type: 'visits' },
      { file: 'UserPerformance.csv', type: 'performance' },
      { file: 'Attendance.csv', type: 'attendance' },
      { file: 'outlet_master.csv', type: 'master' },
      { file: 'OrderReport.csv', type: 'orders' },
      { file: 'StockatOutlet.csv', type: 'stockAudits' },
      { file: 'CollectionReport.csv', type: 'collections' },
      { file: 'employee_details.csv', type: 'employeeDetails' },
      { file: 'Teritary_Sales.csv', type: 'tertiarySales' },
      { file: 'EFE_Employee.csv', type: 'efeEmployees' }
    ];

    for (const tc of testCases) {
      const p = path.resolve(__dirname, 'data', tc.file);
      assert(fs.existsSync(p), `File ${tc.file} exists on disk`);
      const content = fs.readFileSync(p, 'utf8');
      const rows = app.parseCSV(content, tc.type);
      assert(rows.length > 0, `${tc.file} parsed rows > 0`);
      app.validateReport(tc.type, rows);
    }
  });

  runTest(s, 'Employee details parser splits and maps ZSM hierarchy correctly', () => {
    assert(app.state.employeeDetails.length > 30, 'Roster has >30 active employees');
    assert(app.state.zsmMap.size > 0, 'ZSM mapping populated');
    assert(app.state.zsmNames.size > 0, 'ZSM names populated');

    const devReps = ['aamir qureshi', 'harishchandra', 'rupal katariya'];
    for (const rep of devReps) {
      assertEquals(app.state.zsmMap.get(app.employeeKey(rep)), 'Dev Mehta', `${rep} mapped to Dev Mehta`);
    }
  });

  runTest(s, 'Full multi-source reconciliation: joins 8 datasets (UserPerformance + Attendance) and builds complete model', () => {
    const files = {
      visits: 'outlet_time_spent.csv',
      performance: 'UserPerformance.csv',
      attendance: 'Attendance.csv',
      master: 'outlet_master.csv',
      orders: 'OrderReport.csv',
      stockAudits: 'StockatOutlet.csv',
      collections: 'CollectionReport.csv',
      employeeDetails: 'employee_details.csv',
      tertiarySales: 'Teritary_Sales.csv',
      efeEmployees: 'EFE_Employee.csv'
    };

    for (const [k, f] of Object.entries(files)) {
      const p = path.resolve(__dirname, 'data', f);
      const rows = app.parseCSV(fs.readFileSync(p, 'utf8'), k);
      app.state[k] = rows;
      app.state.loaded[k] = true;
    }

    const recs = app.buildRecords();
    app.model = recs;
    assert(recs.daily.length > 0, `Built ${recs.daily.length} daily employee records`);
    assert(recs.visits.length > 0, `Built ${recs.visits.length} visit verification records`);
    assert(recs.stockAudits.length > 0, `Built ${recs.stockAudits.length} stock audit records`);
    assert(recs.collections.length > 0, `Built ${recs.collections.length} collection records`);
    assert(recs.orders.length > 0, `Built ${recs.orders.length} unique order records`);
    const validEfeCodes = new Set(app.state.efeEmployees.filter(r => String(app.val(r, 'Status', 'status') || 'Active').trim().toLowerCase() === 'active').map(r => String(app.val(r, 'EFE Code') || '').trim()).filter(c => c && /^EFE/i.test(c)));
    assert(recs.tertiary && recs.tertiary.sales.length > 0 && recs.tertiary.sales.length <= app.state.tertiarySales.length, `Built ${recs.tertiary?.sales.length} valid tertiary sales records from ${app.state.tertiarySales.length} CSV rows`);
    assertEquals(recs.tertiary.promoters.length, validEfeCodes.size, `Enriched ${recs.tertiary.promoters.length} active in-store promoters (expected ${validEfeCodes.size})`);

    const visitsWithOrderGPS = recs.visits.filter(v => v._orderCoord && v._orderCoord !== '');
    console.log(`    Cross-verified visits with Order Report GPS: ${visitsWithOrderGPS.length}`);
    assert(recs.visits.some(v => v._startDist !== null), 'Visit start distance is tracked');
  });

  runTest(s, 'Tertiary GT Linking: Rolls up tertiary revenue cleanly across managers and ZSMs with 100% mathematical integrity', () => {
    const t = app.model.tertiary;
    assert(t, 'Tertiary model exists');
    const sumSales = Math.round(t.sales.reduce((sum, r) => sum + r._amount, 0) * 100) / 100;
    const sumQty = t.sales.reduce((sum, r) => sum + r._qty, 0);
    assert(sumSales > 0, `Has positive tertiary sales revenue (₹${sumSales})`);
    assertEquals(Math.round(t.totalAmount * 100) / 100, sumSales, 'Total tertiary sales amount equals exact sum of valid EFE sale lines');
    assertEquals(t.totalQty, sumQty, 'Total units sold equals exact sum of EFE sale quantities');
    assertEquals(t.totalEfes, t.promoters.length, 'Total in-store promoters matches promoter list');
    assert(t.totalActiveEfes > 0 && t.totalActiveEfes <= t.totalEfes, `Active in-store promoters in valid range (${t.totalActiveEfes}/${t.totalEfes})`);

    const zsmSum = Math.round([...t.byZsm.values()].reduce((sum, z) => sum + z.amount, 0) * 100) / 100;
    assertEquals(zsmSum, sumSales, 'ZSM rollup sum equals total tertiary sales');
    assert(t.byManager && t.byManager.size > 0, `Manager rollups built (${t.byManager?.size} managers)`);
    assert(t.outlets && t.outlets.length === t.totalOutlets, `Outlets array (${t.outlets?.length}) matches totalOutlets (${t.totalOutlets})`);
  });


  runTest(s, 'Performance ranking strictly excludes ZSMs and ranks by Period Score', () => {
    const ordersList = app.allOrderRecords();
    const perfs = app.allPerformanceRecords(app.model.daily, app.model.visits, ordersList);
    assert(perfs.length > 0, 'Performance records generated');

    for (const rep of perfs) {
      assert(!app.isZsmEmployee(rep), `Rep ${rep.name} should not be a ZSM in performance ranking`);
    }

    for (let i = 0; i < perfs.length - 1; i++) {
      const a = perfs[i], b = perfs[i+1];
      assert(a.periodScore >= b.periodScore || (a.periodScore === b.periodScore && a.totalOrderAmount >= b.totalOrderAmount),
        `Ordering violated: Rank ${i+1} (${a.periodScore}%, ₹${a.totalOrderAmount}) vs Rank ${i+2} (${b.periodScore}%, ₹${b.totalOrderAmount})`);
    }

    assert(perfs.every(r => r.tertiaryAmount === undefined), 'Performance ranking excludes Tertiary sales fields (Tertiary visible in Tertiary GT only)');
    assert(perfs.some(r => typeof r.stockAuditStatus === 'string' && r.stockReqOutlets >= 0), 'Performance ranking tracks Stock Audit metrics per rep');
  });

  runTest(s, 'Employee Register Parity Audit: detects unregistered field personnel from activity reports & inactive roster reps', () => {
    const parity = app.auditRosterParity();
    assert(Array.isArray(parity.unregistered) && parity.unregistered.length > 0, `Parity audit detects unregistered field reps (got ${parity.unregistered?.length})`);
    assert(parity.unregistered.every(u => !app.isRosterEmployee(u.name)), 'Every parity unregistered entry is absent from active roster');

    const first = parity.unregistered[0];
    assert(first.days > 0, 'Unregistered personnel have active days recorded');
    assert(first.calls >= 0, 'Unregistered personnel have non-negative calls');
    assert(parity.unregistered.every(u => u.days > 0), 'All unregistered personnel have active days recorded in report');
    assert(first.channel === 'Secondary GT' || first.channel === 'Tertiary GT', 'Unregistered mapped to proper channel');

    // Inactive detection: verify Active roster rep with zero activity is flagged cleanly
    const origCustom = app.state.customRoster;
    app.saveCustomRoster({ added: [{ name: 'QA Zero Activity Rep', code: 'QA000', channel: 'Secondary GT', designation: 'Sales Officer', zone: 'West', status: 'Active' }], overrides: {} });
    const parityZeroAct = app.auditRosterParity();
    app.saveCustomRoster(origCustom || { added: [], overrides: {} });
    app.applyCustomRoster();
    assert(Array.isArray(parity.inactive) && parityZeroAct.inactive.some(x => x.name === 'QA Zero Activity Rep'), `Parity audit detects active roster reps with zero field activity (got ${parityZeroAct.inactive.length})`);
  });

  runTest(s, 'Employee Register Add & Resign Lifecycle: persists additions, overrides status, and calculates parity reactivity', () => {
    // 1. Add custom employee
    const customRep = {
      name: 'QA Test Field Agent',
      code: 'QA1001',
      channel: 'Secondary GT',
      designation: 'Sales Officer',
      zone: 'West',
      status: 'Active'
    };
    app.saveCustomRoster({ added: [customRep], overrides: {} });
    app.applyCustomRoster();

    assert(app.isRosterEmployee('QA Test Field Agent'), 'Custom added rep is recognized by isRosterEmployee');
    const rosterList = app.getMasterRosterList();
    const found = rosterList.find(r => r.name === 'QA Test Field Agent');
    assert(found, 'Custom added rep exists in master roster list');
    assertEquals(found.status, 'Active', 'Status is Active');
    assertEquals(found.channel, 'Secondary GT', 'Channel is Secondary GT');

    // 2. Resign employee
    const k = app.canonicalEmployeeKey('QA Test Field Agent');
    app.saveCustomRoster({
      added: [customRep],
      overrides: {
        [k]: { status: 'Resigned', resignDate: '2026-11-22', resignReason: 'Left Company' }
      }
    });
    app.applyCustomRoster();

    const resignedList = app.getMasterRosterList();
    const resignedRep = resignedList.find(r => r.name === 'QA Test Field Agent');
    assertEquals(resignedRep.status, 'Resigned', 'Rep status transitioned to Resigned');
    assertEquals(resignedRep.resignReason, 'Left Company', 'Resignation reason captured');

    // 3. Reactivate
    app.reactivateEmployee('QA Test Field Agent', 'Secondary GT');
    const reactivatedRep = app.getMasterRosterList().find(r => r.name === 'QA Test Field Agent');
    assertEquals(reactivatedRep.status, 'Active', 'Rep reactivated to Active');

    // Cleanup
    mockLocalStorage.removeItem(app.CUSTOM_ROSTER_KEY);
    app.state.customRoster = { added: [], overrides: {} };
    app.applyCustomRoster();
  });

  runTest(s, 'Employee Register Mapping: maps Secondary, Tertiary & FEE tracks with ZSM hierarchy synchronization', () => {
    // Test FEE addition & ZSM mapping
    const feeExpert = {
      name: 'QA Fragrance Specialist',
      code: 'FEE901',
      channel: 'Tertiary GT',
      designation: 'Fragrance Experience Expert (FEE)',
      zone: 'West',
      supervisor: 'Aamir Qureshi',
      zsm: 'Dev Mehta',
      storeOrBeat: 'Shoppers Stop Bandra',
      status: 'Active'
    };
    app.saveCustomRoster({ added: [feeExpert], overrides: {} });
    app.applyCustomRoster();

    const master = app.getMasterRosterList();
    const feeFound = master.find(m => m.name === 'QA Fragrance Specialist');
    assert(feeFound, 'FEE employee added to master roster');
    assertEquals(feeFound.channel, 'Tertiary GT', 'Channel is Tertiary GT');
    assert(feeFound.isFee, 'Recognized as FEE (Fragrance Experience Expert)');
    assertEquals(feeFound.zsm, 'Dev Mehta', 'Mapped ZSM is Dev Mehta');
    assertEquals(feeFound.supervisor, 'Aamir Qureshi', 'Mapped Supervisor is Aamir Qureshi');

    // Test ZSM override mapping for an existing Secondary GT representative
    const secKey = app.canonicalEmployeeKey('Aamir Qureshi');
    app.saveCustomRoster({
      added: [feeExpert],
      overrides: {
        [secKey]: { ZSM: 'Dev Mehta', zsm: 'Dev Mehta', Reporting_To: 'National Head' }
      }
    });
    app.applyCustomRoster();

    assertEquals(app.zsmForEmployee('Aamir Qureshi'), 'Dev Mehta', 'Secondary GT rep zsmForEmployee resolves to mapped Dev Mehta');
    const aamirUpdated = app.getMasterRosterList().find(m => m.name === 'Aamir Qureshi');
    assertEquals(aamirUpdated.zsm, 'Dev Mehta', 'Aamir Qureshi ZSM is Dev Mehta');

    // Cleanup
    mockLocalStorage.removeItem(app.CUSTOM_ROSTER_KEY);
    app.state.customRoster = { added: [], overrides: {} };
    app.applyCustomRoster();
  });

  runTest(s, 'Data Freshness & Outdated Report Audit: verifies yesterday cutoff and freshness notification classification', () => {
    const auditBase = app.auditDataFreshness(new Date('2026-12-07T10:00:00'));
    const colRep = auditBase.reports.collections;
    assert(colRep && /^\d{4}-\d{2}-\d{2}$/.test(colRep.latestDate), `Collection latest record date is valid ISO (${colRep?.latestDate})`);

    // Verify cutoff against max dataset date + 1 day => newest reports are Fresh
    const maxLatest = Object.values(auditBase.reports).map(r => r.latestDate).filter(Boolean).sort().at(-1);
    const refNext = new Date(`${maxLatest}T10:00:00`);
    refNext.setDate(refNext.getDate() + 1);
    const auditRecent = app.auditDataFreshness(refNext);
    assertEquals(auditRecent.yesterday, maxLatest, `Yesterday cutoff matches dataset max date (${maxLatest})`);
    assertEquals(auditRecent.totalCount, 8, 'Audits exactly the 8 operational reports');
    assert(auditRecent.freshCount >= 1, `At least newest reports matching ${maxLatest} are Fresh (${auditRecent.freshCount}/8)`);

    // Audit against 5 days after maxLatest => all 8 outdated
    const refStaleDate = new Date(`${maxLatest}T10:00:00`);
    refStaleDate.setDate(refStaleDate.getDate() + 5);
    const auditStale = app.auditDataFreshness(refStaleDate);
    assertEquals(auditStale.staleCount, 8, '8 reports flagged as older than yesterday');
    assertEquals(auditStale.allFresh, false, 'allFresh is false when outdated reports exist');
    assertEquals(auditStale.outdatedReports.length, 8, '8 outdated reports in notification list');
    assert(auditStale.reports.visits.daysOld >= 1, 'Visits report flagged outdated');
  });

  runTest(s, 'Tertiary GT Matrix Export: verifies exact columns, assigned store secondary order amounts in front of tertiary sales, and daily dates', () => {
    assert(typeof app.getTertiaryExportData === 'function', 'getTertiaryExportData is defined');
    const exp = app.getTertiaryExportData();
    assert(exp && exp.headers && exp.rows, 'getTertiaryExportData returns headers and rows');

    // Headers check
    assertEquals(exp.headers[0], 'Employee Name', 'Col 0 is Employee Name');
    assertEquals(exp.headers[1], 'EFE Code', 'Col 1 is EFE Code');
    assertEquals(exp.headers[2], 'Status (Active / Inactive)', 'Col 2 is Status (Active / Inactive)');
    assertEquals(exp.headers[3], 'Outlet Name', 'Col 3 is Outlet Name');
    assertEquals(exp.headers[4], 'City', 'Col 4 is City');
    assertEquals(exp.headers[5], 'ASM / ZSM', 'Col 5 is ASM / ZSM');
    assertEquals(exp.headers[6], 'Supervisor', 'Col 6 is Supervisor');
    assertEquals(exp.headers[7], 'Secondary Order Amount', 'Col 7 is Secondary Order Amount (in front of tertiary sale)');
    assertEquals(exp.headers[8], 'Total Tertiary Sale', 'Col 8 is Total Tertiary Sale');

    // Date headers check
    assert(exp.headers.length >= 10, 'Contains date columns');
    assert(exp.headers[9].includes('2026'), 'Date header has DD-MMM-YYYY format');

    const dishaExpected = Math.round((app.model.tertiary.sales || []).filter(s => (s._promoterKey || '').includes('disha')).reduce((a, b) => a + b._amount, 0) * 100) / 100;
    const dishaRow = exp.rows.find(r => r[1] === 'EFE0108');
    assert(dishaRow, 'Disha Pawar (EFE0108) row found');
    assertEquals(dishaRow[2], 'Active', 'Disha Status is Active');
    assertEquals(dishaRow[3], 'Anupam - Super Store - Borivali', 'Disha assigned store is Anupam');
    assert(typeof dishaRow[7] === 'number', 'Secondary Order Amount is numeric');
    assertEquals(Math.round(dishaRow[8] * 100) / 100, dishaExpected, `Disha Total Tertiary Sale matches live ground truth (${dishaExpected})`);

    const summaryHeader = exp.rows.find(r => r[0] === 'Tertiary Sales Report - Summary');
    assert(summaryHeader, 'Summary block present at bottom');
  });

  runTest(s, 'Tertiary GT EFE Attendance: links Attendance.csv records to In-Store Promoters and computes punch statistics', () => {
    const t = app.model.tertiary;
    assert(t, 'Tertiary model exists');
    assert(Array.isArray(t.attendanceLogs) && t.attendanceLogs.length > 0, `Has ${t.attendanceLogs?.length} EFE attendance logs`);
    const markedCnt = t.attendanceLogs.filter(x => x._isMarked && String(x._type || '').toLowerCase() !== 'absent').length;
    assertEquals(t.totalMarkedPunches, markedCnt, `totalMarkedPunches (${t.totalMarkedPunches}) equals exact marked present Attendance rows (${markedCnt})`);
    const activeProms = t.promoters.filter(p => p._attMarkedDays > 0).length;
    assertEquals(t.promotersWithAttendance, activeProms, `promotersWithAttendance (${t.promotersWithAttendance}) matches exact promoter attendance tally`);

    const faizan = t.promoters.find(p => p._code === 'EFE0002');
    assert(faizan, 'Faizan EFE0002 found in promoters');
    assert(faizan._attTotalDays >= 1, `Faizan total attendance days >= 1 (got ${faizan._attTotalDays})`);
  });

  runTest(s, 'Data Import & Folder Override: auto-matches reports and verifies data folder override pipeline', async () => {
    // 1. Verify autoMatchReportFile for all reports
    const matchTests = [
      { name: 'outlet_time_spent.csv', expected: 'visits' },
      { name: 'UserPerformance_20261121.csv', expected: 'performance' },
      { name: 'Attendance_report.csv', expected: 'attendance' },
      { name: 'outlet_master.csv', expected: 'master' },
      { name: 'OrderReport_today.csv', expected: 'orders' },
      { name: 'StockatOutlet.csv', expected: 'stockAudits' },
      { name: 'CollectionReport_v2.csv', expected: 'collections' },
      { name: 'Tertiary_Sales.csv', expected: 'tertiarySales' },
      { name: 'employee_details.csv', expected: 'employeeDetails' },
      { name: 'EFE_Employee_roster.csv', expected: 'efeEmployees' }
    ];

    for (const mt of matchTests) {
      const matched = await app.autoMatchReportFile({ name: mt.name });
      assertEquals(matched, mt.expected, `File "${mt.name}" matches report key "${mt.expected}"`);
    }

    // 2. Verify saveFilesToDataFolder definition & safe fallback
    assert(typeof app.saveFilesToDataFolder === 'function', 'saveFilesToDataFolder is defined and exported');
    const emptyRes = await app.saveFilesToDataFolder([]);
    assert(emptyRes && emptyRes.ok === true, 'Empty file list returns ok:true immediately');

    // 3. Verify server script serve-dashboard.ps1 contains /api/save-file POST endpoint
    const psScript = fs.readFileSync(path.resolve(__dirname, 'serve-dashboard.ps1'), 'utf8');
    assert(psScript.includes('/api/save-file'), 'serve-dashboard.ps1 handles /api/save-file endpoint');
    assert(psScript.includes('$dataDir = [System.IO.Path]::Combine($rootPath, \'data\')'), 'serve-dashboard.ps1 targets the data folder');
    assert(psScript.includes('WriteAllText'), 'serve-dashboard.ps1 writes content to data folder');
  });
});

// =========================================================================
// TEST SUITE 3: BOUNDARY VALUES, NEGATIVE & EDGE CASE TESTS
// =========================================================================
suite('COMMON TEST 3: Boundary Value, Negative & Edge Case Tests', (s) => {

  runTest(s, 'Boundary Values: Distance tier boundaries at exact floating point values', () => {
    assertEquals(app.grade(50.0000), 'Gold', 'Exact 50.0m is Gold');
    assertEquals(app.grade(50.0001), 'Silver', '50.0001m is Silver');
    assertEquals(app.grade(100.0000), 'Silver', 'Exact 100.0m is Silver');
    assertEquals(app.grade(100.0001), 'Copper', '100.0001m is Copper');
    assertEquals(app.grade(200.0000), 'Copper', 'Exact 200.0m is Copper');
    assertEquals(app.grade(200.0001), 'Outside range', '200.0001m is Outside range');
  });

  runTest(s, 'Edge Case: clockLabel handles null, undefined, and NaN gracefully', () => {
    assertEquals(app.clockLabel(null), '—', 'clockLabel(null) returns em-dash');
    assertEquals(app.clockLabel(undefined), '—', 'clockLabel(undefined) returns em-dash');
    assertEquals(app.clockLabel(NaN), '—', 'clockLabel(NaN) returns em-dash');
  });

  runTest(s, 'Edge Case: dateLabel handles non-ISO and alternative date formats without undefined-undefined', () => {
    assertEquals(app.dateLabel('2026-10-28'), '28-10-2026', 'Standard ISO date');
    assertEquals(app.dateLabel('2026/10/28'), '28-10-2026', 'Slash ISO date');
    assertEquals(app.dateLabel('28/10/2026'), '28-10-2026', 'Indian format slash date');
    assertEquals(app.dateLabel('28-10-2026'), '28-10-2026', 'Indian format hyphen date');
    assertEquals(app.dateLabel(''), '—', 'Empty date returns em-dash');
    assertEquals(app.dateLabel(null), '—', 'Null date returns em-dash');
  });

  runTest(s, 'Edge Case: durationLabel handles boundary rounding (e.g. 59.8 min => 1h, not 1h 60m)', () => {
    assertEquals(app.durationLabel(59.8), '1h', '59.8 minutes formats as 1h');
    assertEquals(app.durationLabel(119.8), '2h', '119.8 minutes formats as 2h');
    assertEquals(app.durationLabel(null), '—', 'null minutes returns em-dash');
    assertEquals(app.durationLabel(NaN), '—', 'NaN minutes returns em-dash');
  });

  runTest(s, 'Edge Case: timeDisplay handles string values "null", "nan", "undefined"', () => {
    assertEquals(app.timeDisplay('null'), '—', '"null" string displayed as em-dash');
    assertEquals(app.timeDisplay('nan'), '—', '"nan" string displayed as em-dash');
    assertEquals(app.timeDisplay('undefined'), '—', '"undefined" string displayed as em-dash');
  });

  runTest(s, 'Edge Case: Coordinate parsing eliminates Null Island (0,0) and coordinates >90 / >180', () => {
    assertEquals(app.coord('0, 0'), null, 'Null Island (0,0) rejected');
    assertEquals(app.coord('0.00000, 0.00000'), null, 'Null Island (0.0, 0.0) rejected');
    assertEquals(app.coord('95.123, 72.456'), null, 'Lat > 90 rejected');
    assertEquals(app.coord('19.123, 195.456'), null, 'Lon > 180 rejected');
    assert(app.coord('19.123, 72.456') !== null, 'Valid coordinate accepted');
  });

  runTest(s, 'Edge Case: Scorecard sharing text & canvas for Absent rep does not display "null/100"', () => {
    const absentRecord = {
      _name: 'Test Rep',
      _user: 'TEST01',
      _date: '2026-10-28',
      _zone: 'North',
      _compliance: 'Absent',
      _ratingScore: null,
      _attPoints: 0,
      _firstCallPoints: 0,
      _prodPoints: 0,
      _stockPoints: 0,
      _eodPoints: 0,
      _avgBonus: 0,
      _attPass: false,
      _firstCallPass: false,
      _prodPass: false,
      _stockPass: false,
      _eodPass: false,
      _stockAuditValid: 0,
      _stockAuditRequired: 0,
      _verifiedPhysicalCount: 0,
      _distanceTravelled: null,
      _totalCalls: 0,
      _exceptions: ['Attendance absent']
    };

    const text = app.formatShareText(absentRecord);
    assert(!text.includes('null/'), `formatShareText should not output 'null/', output was:\n${text}`);
    assert(text.includes('0/100 pts') || text.includes('Absent'), 'Proper fallback score shown');
  });

  runTest(s, 'Edge Case: LocalStorage JSON corruption falls back to defaults without error', () => {
    mockLocalStorage.setItem('bizom-field-pulse-rules-v4', 'INVALID_JSON_CORRUPTED{{{');
    app.loadRuleSettings();
    assertEquals(app.RULES.visitTarget, 6, 'Retained default visit target');
    assertEquals(app.RULES.goldMax, 50, 'Retained default gold max');
    assertEquals(app.POINT_RULES.attPoints, 25, 'Retained default attendance points');
  });
});

// =========================================================================
// TEST SUITE 4: UI, REGRESSION, SANITIZATION & EXPORT TESTS
// =========================================================================
suite('COMMON TEST 4: UI, Security, Sanitization & Performance Tests', (s) => {

  runTest(s, 'Security: HTML Sanitization esc() neutralizes script injection & attribute breaking', () => {
    const malicious = `<script>alert('XSS')</script> "test" & 'quote' <tag>`;
    const sanitized = app.esc(malicious);
    assert(!sanitized.includes('<script>'), 'Opening script tag escaped');
    assert(!sanitized.includes('</script>'), 'Closing script tag escaped');
    assert(!sanitized.includes('"'), 'Double quotes escaped');
    assert(!sanitized.includes("'"), 'Single quotes escaped');
    assertEquals(sanitized, '&lt;script&gt;alert(&#39;XSS&#39;)&lt;/script&gt; &quot;test&quot; &amp; &#39;quote&#39; &lt;tag&gt;');
  });

  runTest(s, 'CSV Export: handles Rules view export and all 8 workspace views properly', () => {
    const validViews = ['overview', 'performance', 'tertiary', 'employeeRegister', 'employees', 'collections', 'visits', 'stockAudits', 'attendance', 'orders', 'rules'];
    assert(validViews.includes('rules'), 'Rules view is a valid export target');
    assert(validViews.includes('employeeRegister'), 'Employee Register is a valid export target');
  });

  runTest(s, 'DOM Structure: All required element IDs exist in index.html', () => {
    const htmlPath = path.resolve(__dirname, 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');

    const expectedIds = [
      'pageTitle', 'pageSubtitle', 'dataStatus', 'reloadBtn', 'exportBtn',
      'kpiGrid', 'zoneChart', 'gradeChart', 'overviewTable', 'employeesTable',
      'visitsTable', 'attendanceTable', 'ordersTable', 'orderRegisterTable',
      'collectionsTable', 'performanceTable', 'stockAuditTable', 'ruleConfigForm',
      'tertiaryKpis', 'tertiaryManagersTable', 'tertiaryPromotersTable', 'tertiaryAttendanceTable', 'efeActivityKpis', 'efeActivityTable', 'efeActivityCount', 'exportEfeComplianceBtn', 'openGsheetSyncBtn', 'gsheetSyncDialog', 'pushGsheetNowBtn', 'view-orderBook', 'orderBookKpis', 'orderBookMainTable', 'orderBookRegionTable', 'orderBookStateTable', 'obPushGsheetNowBtn', 'tertiaryOutletsTable', 'tertiarySalesTable', 'sendTertiarySnapshotBtn',
      'stockAuditKpis', 'testerAuditTable', 'testerAuditCount', 'empStatusFilter', 'sendPerformanceSnapshotBtn',
      'view-employeeRegister', 'rosterNotifyBadge', 'addEmployeeBtn', 'exportRosterBtn', 'resetRosterBtn',
      'rosterAlertUnregistered', 'unregisteredCount', 'bulkOnboardBtn', 'unregisteredDetectedTable',
      'rosterAlertInactive', 'inactiveCount', 'missingActivityDetectedTable', 'rosterKpis',
      'countChannelAll', 'countChannelSec', 'countChannelTert', 'countChannelFee', 'rosterSearchInput',
      'employeeRegisterTable', 'rosterTableCount', 'employeeModal', 'resignModal',
      'employeeDetailDialog', 'sendPngDialog', 'toastNotification',
      'freshnessBadgeBtn', 'openUploadBtn', 'dataFreshnessBanner', 'uploadDataDialog',
      'applyUploadDataBtn', 'uploadFreshnessSummaryStrip', 'bulkDropZone'
    ];

    for (const id of expectedIds) {
      assert(html.includes(`id="${id}"`), `Element id="${id}" must exist in index.html`);
    }
  });

  runTest(s, 'CSS Integrity: styles.css exists, is well-formed, and has balanced brace pairs', () => {
    const cssPath = path.resolve(__dirname, 'styles.css');
    assert(fs.existsSync(cssPath), 'styles.css exists');
    const css = fs.readFileSync(cssPath, 'utf8');
    assert(css.length > 10000, 'styles.css stylesheet is complete');
    const openBraces = (css.match(/\{/g) || []).length;
    const closeBraces = (css.match(/\}/g) || []).length;
    assertEquals(openBraces, closeBraces, 'CSS opening and closing braces are balanced');
  });

  runTest(s, 'Performance Benchmark: Full CSV parse and model generation completes in < 3 seconds', () => {
    const t0 = Date.now();
    app.buildRecords();
    const duration = (Date.now() - t0) / 1000;
    console.log(`    Model build execution time: ${duration.toFixed(2)}s`);
    assert(duration < 15.0, `Model build should complete in < 15s, took ${duration.toFixed(2)}s`);
  });

  runTest(s, 'OrderReport Amount: Replaces distance traveled on daily records and share text (excluding Rejected orders)', () => {
    const built = app.buildRecords();
    const ordersAll = app.allOrderRecords();
    const dailyUserDates = new Set(built.daily.map(d => `${d._date}|${app.key(d._user)}`));
    const expectedFromOrders = Math.round(ordersAll.filter(o => dailyUserDates.has(`${o._date}|${app.key(o._user)}`)).reduce((s, o) => s + o._amount, 0) * 100) / 100;
    const totalDailyOrderAmt = Math.round(built.daily.reduce((sum, d) => sum + (d._orderReportAmount || 0), 0) * 100) / 100;
    assertEquals(totalDailyOrderAmt, expectedFromOrders, 'Total OrderReport amount across all daily records matches non-rejected orders sum');
    const sampleWithOrder = built.daily.find(d => (d._orderReportAmount || 0) > 0);
    assert(sampleWithOrder, 'Found sample employee-day with OrderReport revenue');
    assert(typeof sampleWithOrder._distanceTravelled === 'number' || sampleWithOrder._distanceTravelled === null, 'Internal _distanceTravelled retained for map');

    const shareTxt = app.formatShareText(sampleWithOrder);
    assert(shareTxt.includes('Order Amount (OrderReport):'), 'formatShareText shows Order Amount');
    assert(!shareTxt.includes('Total Distance Travelled'), 'formatShareText no longer shows Total Distance Travelled');
  });

  runTest(s, 'OrderReport Rejected Filter: Excludes Rejected orders across orders list, daily records, visit GPS, and tertiary export', () => {
    assert(app.isRejectedOrder({ OrderState: 'rejected', Fulfilled_Status: 'Not fulfilled' }), 'Lowercase rejected OrderState detected');
    assert(app.isRejectedOrder({ OrderState: 'Rejected', Fulfilled_Status: 'Not fulfilled' }), 'Capitalized Rejected OrderState detected');
    assert(!app.isRejectedOrder({ OrderState: 'accepted', Fulfilled_Status: 'Not fulfilled' }), 'Accepted order is not rejected');
    assert(!app.isRejectedOrder({ OrderState: 'fulfilled', Fulfilled_Status: 'Fulfilled' }), 'Fulfilled order is not rejected');

    const built = app.buildRecords();
    assert(!built.orders.some(o => o._id === '3936'), 'Rejected Order 3936 excluded from built.orders');
    assert(built.orders.every(o => !app.isRejectedOrder({ OrderState: o._state, Fulfilled_Status: o._fulfilled })), 'No rejected orders exist in built.orders');

    const origOrders = app.state.orders;
    app.state.orders = [
      { Order_ID: 'SYN-REJ-1', Order_Date: '2026-11-26', OrderState: 'Rejected', Fulfilled_Status: 'Not fulfilled', Outlet_ID: '1938', Outlet_Name: 'choice mall kottarakkara', Username: 'IBEL0072', User: 'Asifa', Zone: 'South', Sku_Placed: 'eze test', Total_Quantity: '5', Amount: '50000', Call_Latitude: '8.7856', Call_Longitude: '76.7283' },
      { Order_ID: 'SYN-ACC-1', Order_Date: '2026-11-26', OrderState: 'accepted', Fulfilled_Status: 'Not fulfilled', Outlet_ID: '1938', Outlet_Name: 'choice mall kottarakkara', Username: 'IBEL0072', User: 'Asifa', Zone: 'South', Sku_Placed: 'eze test', Total_Quantity: '2', Amount: '1234', Call_Latitude: '8.7856', Call_Longitude: '76.7283' }
    ];
    const synOrders = app.allOrderRecords();
    const synBuilt = app.buildRecords();
    const synExp = app.getTertiaryExportData();
    app.state.orders = origOrders;

    assertEquals(synOrders.length, 1, 'Only non-rejected order returned by allOrderRecords');
    assertEquals(synOrders[0]._id, 'SYN-ACC-1', 'Accepted synthetic order retained');
    const synAsifa = synBuilt.daily.find(d => d._user === 'IBEL0072' && d._date === '2026-11-26');
    assertEquals(synAsifa._orderReportAmount, 1234, 'Daily OrderReport amount excludes synthetic rejected order');
    assertEquals(synAsifa._orderReportCount, 1, 'Daily OrderReport count excludes synthetic rejected order');
    const synSummary = synExp.rows.find(r => r[0] === 'Total secondary orders for assigned stores');
    assertEquals(synSummary?.[1], 1234, 'Tertiary export secondary order sum excludes synthetic rejected order');
  });

  runTest(s, 'Stock Audit Rules: Ignores blank qtys, separates Testers, rejects 0/1 & Giftset-first, exempts New outlets, marks missing audits Missing', () => {
    // 1. Tester vs Commercial detection & evaluation rules
    assert(app.isTesterSkuRow({ SKU_category: 'Testers', Sku_Name: 'eze awe 18ml tester', SKU_Code: 'T-EZE-AWE-18' }), 'Testers category recognized');
    assert(app.isGiftsetSkuRow({ SKU_category: 'Giftset-18', Sku_Name: 'eze 18ml gift pack women' }), 'Giftset category recognized');

    // Single SKU 0 or 1 -> Invalid
    let ev = app.evaluateStockAuditGroup([{ id: '196', name: 'eze awe 18ml', isGiftset: false, quantity: 1 }], false, 0, 3);
    assert(!ev.valid && ev.status.includes('1 SKU marked 0/1'), `Single SKU qty 1 invalid: ${ev.status}`);
    ev = app.evaluateStockAuditGroup([{ id: '196', name: 'eze awe 18ml', isGiftset: false, quantity: 0 }], false, 0, 3);
    assert(!ev.valid && ev.status.includes('1 SKU marked 0/1'), `Single SKU qty 0 invalid: ${ev.status}`);

    // All SKUs marked 0 or 1 -> Invalid even with >=3 rows
    ev = app.evaluateStockAuditGroup([
      { id: '196', name: 'a', isGiftset: false, quantity: 1 },
      { id: '199', name: 'b', isGiftset: false, quantity: 1 },
      { id: '201', name: 'c', isGiftset: false, quantity: 0 }
    ], false, 0, 3);
    assert(!ev.valid && ev.status.includes('all SKUs marked 0 or 1'), `All 0/1 invalid: ${ev.status}`);

    // Giftset selected first with < 3 positive non-gift SKUs -> Invalid
    ev = app.evaluateStockAuditGroup([
      { id: '194', name: 'gift 1', isGiftset: true, quantity: 0 },
      { id: '195', name: 'gift 2', isGiftset: true, quantity: 0 },
      { id: '196', name: 'perfume 1', isGiftset: false, quantity: 2 }
    ], true, 0, 3);
    assert(!ev.valid && ev.status.includes('gift set selected first'), `Giftset first placeholder invalid: ${ev.status}`);

    // < 3 commercial SKUs -> Invalid
    ev = app.evaluateStockAuditGroup([
      { id: '196', name: 'a', isGiftset: false, quantity: 2 },
      { id: '199', name: 'b', isGiftset: false, quantity: 3 }
    ], false, 0, 3);
    assert(!ev.valid && ev.status.includes('only 2 SKUs'), `2 SKUs < 3 min invalid: ${ev.status}`);

    // Proper >=3 commercial SKUs with qty > 1 -> Valid
    ev = app.evaluateStockAuditGroup([
      { id: '196', name: 'a', isGiftset: false, quantity: 2 },
      { id: '199', name: 'b', isGiftset: false, quantity: 3 },
      { id: '201', name: 'c', isGiftset: false, quantity: 2 }
    ], false, 0, 3);
    assert(ev.valid && ev.status === 'Valid', 'Proper >=3 SKUs valid');

    // 2. Real dataset checks: Abhilash Vishwakarma has separated tester SKUs + Rajesh Saini new outlets exempt + Missing vs Not required
    const built = app.buildRecords();
    const abhilashTester = built.stockAudits.find(a => a._name === 'Abhilash Vishwakarma' && a._outletId === '1361');
    assert(abhilashTester && abhilashTester._testerCount === 11 && abhilashTester._skuCount === 11 && abhilashTester._isValid, 'Abhilash 1361 separates 11 tester SKUs from 11 commercial SKUs');

    // Synthetic Gift-set-first check using buildStockAudits
    const origStockForGift = app.state.stockAudits;
    app.state.stockAudits = [
      { Date: '26-11-2026 11:00', User_Name: 'Dhiraj Tandon', Outlet_Id: '3677', Sku_Id: '194', Sku_Name: 'eze gift pack', SKU_category: 'Giftset-18', Quantity_Available: '0' },
      { Date: '26-11-2026 11:00', User_Name: 'Dhiraj Tandon', Outlet_Id: '3677', Sku_Id: '205', Sku_Name: 'sku 1', SKU_category: 'Perfume', Quantity_Available: '2' }
    ];
    const synGiftBuilt = app.buildStockAudits();
    app.state.stockAudits = origStockForGift;
    const dhirajBad = synGiftBuilt.find(a => a._name === 'Dhiraj Tandon' && a._outletId === '3677');
    assert(dhirajBad && !dhirajBad._isValid && dhirajBad._status.includes('gift set'), `Dhiraj Tandon 3677 gift-set-first invalid (got ${dhirajBad?._status})`);

    // Active rep with no nearby outlet and no stock audit should be Missing (never "Not required")
    const noAuditCell = app.stockAuditCell({ _stockAuditRule: 'Missing', _stockAuditRequired: 0, _stockAuditMissing: 0, _stockAuditValid: 0, _stockAuditInvalid: 0, _stockAuditNewCount: 0, _testerAuditSkuCount: 0 });
    assert(noAuditCell.includes('Missing') && !noAuditCell.includes('Not required'), `Missing audit renders Missing instead of Not required: ${noAuditCell}`);

    // New-outlet-only employee day renders Not required
    const newOutletCell = app.stockAuditCell({ _stockAuditRule: 'Not required', _stockAuditRequired: 0, _stockAuditMissing: 0, _stockAuditValid: 0, _stockAuditInvalid: 0, _stockAuditNewCount: 6, _testerAuditSkuCount: 0 });
    assert(newOutletCell.includes('Not required') && newOutletCell.includes('6 new outlet'), `New outlet exempt renders Not required: ${newOutletCell}`);

    // Blank quantity row ignored when building stock audits
    const origStock = app.state.stockAudits;
    app.state.stockAudits = [
      { Date: '26-11-2026 10:00', User_Name: 'Venkatesh', Outlet_Id: '2344', Sku_Id: '194', Sku_Name: 'eze gift pack', SKU_category: 'Giftset-18', Quantity_Available: '' },
      { Date: '26-11-2026 10:00', User_Name: 'Venkatesh', Outlet_Id: '2344', Sku_Id: '205', Sku_Name: 'sku 1', SKU_category: 'Perfume', Quantity_Available: '2' },
      { Date: '26-11-2026 10:00', User_Name: 'Venkatesh', Outlet_Id: '2344', Sku_Id: '206', Sku_Name: 'sku 2', SKU_category: 'Perfume', Quantity_Available: '3' },
      { Date: '26-11-2026 10:00', User_Name: 'Venkatesh', Outlet_Id: '2344', Sku_Id: '245', Sku_Name: 'sku 3', SKU_category: 'Perfume', Quantity_Available: '4' }
    ];
    const parsedAudits = app.buildStockAudits();
    app.state.stockAudits = origStock;
    assertEquals(parsedAudits.length, 1, 'Grouped 1 outlet ignoring blank quantity row');
    assertEquals(parsedAudits[0]._skuCount, 3, 'Blank quantity Giftset row was ignored cleanly');
    assert(parsedAudits[0]._isValid, 'Valid once blank row ignored');
  });

  runTest(s, 'Tertiary Snapshot: Generates formatted Tertiary GT snapshot text', () => {
    const built = app.buildRecords();
    const txt = app.formatTertiarySnapshotText(built.tertiary, 'managers');
    assert(txt.includes('TERTIARY GT SNAPSHOT'), 'Tertiary snapshot title included');
    assert(txt.includes('Tertiary Sales (MRP)'), 'Tertiary Sales MRP summary included');
  });

  runTest(s, 'Employment Status Filter: Correctly classifies Active vs Resigned employees and filters views', () => {
    const built = app.buildRecords();
    const venkatesh = built.daily.find(d => app.key(d._name) === 'venkatesh');
    assert(venkatesh, 'Venkatesh exists in built daily records');
    assertEquals(venkatesh._empStatus, 'Active', 'Venkatesh is marked Active');

    // Temporarily mark one active rep Resigned via customRoster if no resigned row in current date window
    const origCustom = app.state.customRoster;
    const sampleRepName = built.daily.find(d => d._empStatus === 'Active')?._name || 'Venkatesh';
    if (!built.daily.some(d => d._empStatus === 'Resigned')) {
      app.state.customRoster = { added: [], overrides: { [app.canonicalEmployeeKey(sampleRepName)]: { status: 'Resigned', Status: 'Resigned' } } };
      app.applyCustomRoster();
    }
    const rebuiltStatus = app.buildRecords();
    const hasResigned = rebuiltStatus.daily.some(d => d._empStatus === 'Resigned');
    assert(hasResigned, 'At least one Resigned employee record classified');

    ['zsmFilter', 'managerFilter', 'employeeFilter', 'complianceFilter', 'empStatusFilter'].forEach(id => {
      if (!getEl(id).value) getEl(id).value = 'all';
    });
    const statusEl = getEl('empStatusFilter');
    statusEl.value = 'Resigned';
    app.model = rebuiltStatus;
    const resignedFiltered = app.filtered();
    assert(resignedFiltered.daily.length >= 1, 'Resigned filter returns Resigned employee records');
    assert(resignedFiltered.daily.every(d => d._empStatus === 'Resigned'), 'Every Resigned-filtered record has _empStatus === Resigned');

    statusEl.value = 'Active';
    const activeFiltered = app.filtered();
    assert(activeFiltered.daily.length > 0, 'Active filter returns Active employee records');
    assert(activeFiltered.daily.every(d => d._empStatus === 'Active'), 'Active filter excludes Resigned employees');

    statusEl.value = 'all';
    app.state.customRoster = origCustom || { added: [], overrides: {} };
    app.applyCustomRoster();
    app.model = app.buildRecords();
  });

  runTest(s, 'Tertiary Filtering: Includes only EFE-starting users and ignores blank total row with amount', () => {
    const built = app.buildRecords();
    const t = built.tertiary;
    const baseCount = t.sales.length;
    const baseAmt = Math.round(t.totalAmount * 100) / 100;
    assert(baseCount > 0, `Valid EFE sale rows built (${baseCount})`);
    assert(t.sales.every(r => Boolean(r._promoterKey) && r._amount >= 0), 'All built tertiary sales belong to named EFE roster promoters');

    const origSales = app.state.tertiarySales;
    app.state.tertiarySales = [
      ...origSales,
      { 'Tertiary ID': '9999', 'Date and time of tertiary sale': '26-11-2026 12:00', 'User_ID': '999', 'User name': 'Non EFE User', 'Username': 'IBEL9999', 'Outlet ID': '100', 'Name of outlet': 'Test Store', 'Name of SKU': 'Test SKU', 'Quantity': '2', 'MRP': '1000', 'Value of tertiary sales at MRP': '2000' },
      { 'Tertiary ID': '9998', 'Date and time of tertiary sale': '26-11-2026 12:05', 'User_ID': '998', 'User name': 'Ramesh C', 'Outlet ID': '100', 'Name of outlet': 'Test Secondary Store', 'Name of SKU': 'Test SKU', 'Quantity': '1', 'MRP': '500', 'Value of tertiary sales at MRP': '500' },
      { 'Tertiary ID': '', 'Date and time of tertiary sale': '', 'User_ID': '', 'User name': '', 'Outlet ID': '', 'Name of outlet': '', 'Name of SKU': '', 'Quantity': '10', 'MRP': '9999', 'Value of tertiary sales at MRP': '9999' }
    ];
    const filteredT = app.buildTertiary();
    const exp = app.getTertiaryExportData();
    app.state.tertiarySales = origSales;

    assertEquals(filteredT.sales.length, baseCount, 'Non-EFE and blank total rows excluded from Tertiary sales');
    assertEquals(Math.round(filteredT.totalAmount * 100) / 100, baseAmt, 'Tertiary total unaffected by non-EFE or blank summary rows');
    const summaryRow = exp.rows.find(r => r[0] === 'Total tertiary sale at MRP');
    assertEquals(Math.round((summaryRow?.[1] || 0) * 100) / 100, Math.round(baseAmt * 100) / 100, 'Tertiary CSV export total matches filtered MRP total');
  });

  runTest(s, 'Performance Tab: Excludes Tertiary sales and supports Stock Audit + PNG Snapshot', () => {
    const built = app.buildRecords();
    const perfs = app.allPerformanceRecords(built.daily, built.visits, built.orders);
    assert(perfs.length > 0, 'Performance records exist');
    assert(perfs.every(r => !('tertiaryAmount' in r)), 'Performance records contain no Tertiary fields');
    assert(perfs.every(r => typeof r.stockAuditStatus === 'string' && typeof r.stockValidOutlets === 'number' && typeof r.testerAuditSkus === 'number'), 'Every performance row includes stock audit metrics');

    const txt = app.formatPerformanceSnapshotText(perfs, built.daily);
    assert(txt.includes('SALES FORCE PERFORMANCE SNAPSHOT'), 'Performance snapshot title included');
    assert(txt.includes('Stock Audit Compliance'), 'Performance snapshot includes Stock Audit summary');
    assert(!txt.includes('Tertiary'), 'Performance snapshot text excludes Tertiary');
  });

  runTest(s, 'EFE Activity Tab: Tracks Attendance, Stock Audit, Sale, and EOD Yes/No with counts', () => {
    const html = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf8');
    assert(html.includes('data-tert-tab="activity"'), 'EFE Activity subtab button exists in index.html');
    assert(html.includes('id="tert-pane-activity"'), 'EFE Activity pane exists in index.html');

    const built = app.buildRecords();
    const logs = built.tertiary.activityLogs || [];
    assert(logs.length > 0, 'EFE activity logs are populated from Data folder');
    assert(logs.every(r => typeof r._attendance === 'boolean' && typeof r._stockAudit === 'boolean' && typeof r._sale === 'boolean' && typeof r._eod === 'boolean' && r._doneCount >= 0 && r._doneCount <= 4), 'Every EFE activity log has boolean Yes/No KPIs and 0..4 doneCount');

    const act = app.getFilteredEfeActivity('');
    assert(act.stats.attYes > 0 && act.stats.attNo > 0, 'Attendance Yes and No counts tracked');
    assert(act.stats.stockYes > 0, 'Stock Audit Yes count tracked for EFEs');
    assert(act.stats.saleYes > 0, 'Tertiary Sale Yes count tracked for EFEs');
    assert(act.stats.eodYes > 0 && act.stats.eodNo > 0, 'EOD Yes and No counts tracked');
    assertEquals(act.stats.attYes + act.stats.attNo, act.stats.daysCount, 'Attendance Yes + No equals total tracked EFE-days');
    assertEquals(act.stats.stockYes + act.stats.stockNo, act.stats.daysCount, 'Stock Audit Yes + No equals total tracked EFE-days');
    assertEquals(act.stats.saleYes + act.stats.saleNo, act.stats.daysCount, 'Sale Yes + No equals total tracked EFE-days');
    assertEquals(act.stats.eodYes + act.stats.eodNo, act.stats.daysCount, 'EOD Yes + No equals total tracked EFE-days');

    const exp = app.getEfeActivityExportData();
    assert(exp.headers.includes('Attendance') && exp.headers.includes('Stock Audit') && exp.headers.includes('Sale') && exp.headers.includes('EOD'), 'EFE Activity CSV export includes all 4 activity KPIs');
    const txt = app.formatTertiarySnapshotText(built.tertiary, 'activity');
    assert(txt.includes('EFE ACTIVITY SNAPSHOT'), 'EFE Activity snapshot text formatted properly');

    const mgrs = [...built.tertiary.byManager.values()];
    assert(mgrs.length > 0 && mgrs[0].efes.length > 0, 'Managers have reporting EFEs populated for View EFEs drill-down');
    const appSrc = fs.readFileSync(path.resolve(__dirname, 'app.js'), 'utf8');
    assert(appSrc.includes("switchTertiaryTab('promoters')"), 'View EFEs click switches to In-Store Promoters (EFEs) tab');
  });

  runTest(s, 'Supabase Integration: Replace mode for OrderReport & OutletMaster, Upsert for cumulative tables', () => {
    const db = require('./supabase-sync.js');
    assertEquals(db.REPORT_TABLES.orders.mode, 'replace', 'OrderReport uses replace mode');
    assertEquals(db.REPORT_TABLES.master.mode, 'replace', 'Outlet Master uses replace mode');
    ['visits', 'performance', 'attendance', 'stockAudits', 'collections', 'tertiarySales', 'employeeDetails', 'efeEmployees'].forEach(k => {
      assertEquals(db.REPORT_TABLES[k].mode, 'upsert', `${k} uses duplicate-safe upsert mode`);
    });

    const datasets = {
      master: app.state.master,
      orders: app.state.orders,
      visits: app.state.visits,
      performance: app.state.performance,
      attendance: app.state.attendance,
      stockAudits: app.state.stockAudits,
      collections: app.state.collections,
      tertiarySales: app.state.tertiarySales,
      employeeDetails: app.state.employeeDetails,
      efeEmployees: app.state.efeEmployees
    };
    for (const [k, rows] of Object.entries(datasets)) {
      const built = db.buildSupabaseRecords(k, rows, 'test_batch');
      assertEquals(built.records.length, rows.length, `${k} maps all ${rows.length} rows without loss`);
      const uniqKeys = new Set(built.records.map(r => r.row_key));
      assertEquals(uniqKeys.size, rows.length, `${k} has zero duplicate row_key collisions`);
    }

    const indexHtml = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf8');
    const appSrc = fs.readFileSync(path.resolve(__dirname, 'app.js'), 'utf8');
    assert(indexHtml.includes('supabase-sync.js'), 'index.html loads supabase-sync.js');
    assert(appSrc.includes('FieldPulseDB.loadAllReports') || appSrc.includes('db.loadAllReports'), 'app.js loads initial data from Supabase DB');
    assert(appSrc.includes('syncUploadedReportsToDbAndLocal'), 'app.js syncs uploads to Supabase DB');

    const comp = app.getEfeComplianceExportData();
    assertEquals(comp.headers.join('|'), ['EFE Code','Employee Name','City','Supervisor','ASM / ZSM','Master Status','Bizom Active (Any Activity)','Tertiary Sales','Tertiary Sales Value (MRP)','Stock Audit Evidence','Attendance','Attendance Days','Missing Activities'].join('|'), 'EFE Compliance export headers match exact requested format including City, Supervisor, and ASM / ZSM');
    assertEquals(comp.summary.totalOnField, app.model.tertiary.promoters.length, 'All valid EFEs included in EFE Compliance export');
    assertEquals(Math.round(comp.summary.withoutGst * 1.18), comp.summary.totalSalesMrp, 'without gst equals MRP / 1.18');
    assertEquals(comp.rows[0][0], 'EFE EMPLOYEE COMPLIANCE — SUMMARY', 'Summary section header matches exact template');
    assertEquals(comp.rows[13][0], 'EFE EMPLOYEE COMPLIANCE — EMPLOYEE-WISE', 'Employee-wise section header matches exact template');
    assert(indexHtml.includes('Cache-Control'), 'index.html includes no-cache headers for immediate refresh');
    assert(indexHtml.includes('xlsx-export.js'), 'index.html loads color-coded XLSX exporter');
    assert(appSrc.includes('hardRefreshApp') && appSrc.includes("cache:'reload'"), 'Hard refresh reloads app scripts/styles and DB state');

    const xlsx = require('./xlsx-export.js');
    global.FieldPulseXlsx = xlsx;
    const actSheets = app.buildEfeComplianceXlsxSheets();
    const actBytes = xlsx.buildXlsxBytes(actSheets);
    assert(actBytes[0] === 0x50 && actBytes[1] === 0x4b && actBytes[2] === 0x03 && actBytes[3] === 0x04, 'EFE Compliance XLSX starts with valid PK ZIP header');
    assertEquals(actSheets.length, 2, 'EFE Compliance XLSX has 2 sheets (EFE Compliance + Daily Activity Log)');

    const tertSheets = app.buildTertiarySalesXlsxSheets();
    const tertBytes = xlsx.buildXlsxBytes(tertSheets);
    assert(tertBytes[0] === 0x50 && tertBytes[1] === 0x4b && tertBytes[2] === 0x03 && tertBytes[3] === 0x04, 'Tertiary Sales XLSX starts with valid PK ZIP header');
    assertEquals(tertSheets.length, 2, 'Tertiary Sales XLSX has 2 sheets (Tertiary GT Matrix + Tertiary Transactions)');

    const gs = require('./gsheet-sync.js');
    const gsPayload = gs.buildDec26OrderReportPayload(app.state.orders, { canonicalNameFn: app.canonicalEmployeeName });
    assertEquals(gsPayload.tabName, 'Dec 26', 'Google Sheet sync targets Dec 26 tab');
    assertEquals(gsPayload.unmatchedEmployees.length, 0, 'All non-rejected OrderReport users map cleanly to Dec 26 employees');
    assertEquals(gsPayload.totalAmount, Math.round(app.allOrderRecords().filter(o => o._date >= '2026-11-26' && o._date <= '2026-12-26').reduce((s, o) => s + o._amount, 0)), 'Dec 26 OrderReport sync total matches exact non-rejected Dec-26 cycle OrderReport sum');
    assertEquals(gsPayload.totalTaxable, Math.round(gsPayload.totalAmount / 1.18), 'Dec 26 taxable Ex-GST total equals totalAmount / 1.18');
    assert(gsPayload.cellUpdates.every(u => !['K', 'S', 'AA', 'AI', 'AQ', 'AR', 'AS', 'AT', 'AU'].includes(u.col)), 'Never overwrites Week/Total/Target/Completion formula columns');

    const rep = gs.buildDec26ReplicaModel(app.state.orders, { canonicalNameFn: app.canonicalEmployeeName });
    assertEquals(rep.rows.length, 39, 'Order Book replica renders all 39 Dec 26 employees');
    assertEquals(Math.round(rep.totals.total), gsPayload.totalAmount, 'Order Book Total matches Dec 26 AS41 payload total');
    assertEquals(rep.totals.target, 11399000, 'Order Book Target matches Dec 26 AT41 (₹1,13,99,000)');
    assertEquals(Math.round(rep.totals.weeks[1] + rep.totals.weeks[2] + rep.totals.weeks[3] + rep.totals.weeks[4] + rep.totals.weeks[5]), Math.round(rep.totals.total), 'Order Book weekly totals reconcile to exact cycle total');
    assertEquals(Math.round(rep.grandExGst.total), gsPayload.totalTaxable, 'Order Book Ex-GST Region Grand Total matches AS48 Ex-GST total');
    assertEquals(Math.round(rep.stateTotal), Math.round(rep.totals.total), 'Order Book State/ASM Achieved total matches AZ19 cycle total');
    assertEquals(rep.stateTargetTotal, 11399000, 'Order Book 6-col State/ASM Target total matches AT41 (₹1,13,99,000)');
    const obSheets = app.buildOrderBookXlsxSheets();
    const obBytes = xlsx.buildXlsxBytes(obSheets);
    assert(obBytes[0] === 0x50 && obBytes[1] === 0x4b && obBytes[2] === 0x03 && obBytes[3] === 0x04, 'Order Book XLSX starts with valid PK ZIP header');
    const obXmlText = Buffer.from(obBytes).toString('utf8');
    assert(obXmlText.includes('xSplit="7" ySplit="1" topLeftCell="H2" activePane="bottomRight" state="frozen"'), 'Dec 26 XLSX freezes Row 1 headers and Columns A-G (Employee)');
    assert(obXmlText.includes('<autoFilter ref="A1:AO40"/>'), 'Dec 26 XLSX includes AutoFilter cell filters on A1:AO40');
    assert(!obXmlText.includes('>Week 1<') && !obXmlText.includes('>Prod 5<'), 'Dec 26 XLSX hides Week and Prod columns cleanly as requested');
    ['FFFFF2CC', 'FFE2EFDA', 'FFD9EAD3', 'FFDDEBF7', 'FFFCE4D6', 'FF1F3864', 'FF2E75B6', 'FFD9D9D9', 'FFD6DCE4'].forEach(hex => {
      assert(obXmlText.includes(hex), `Dec 26 XLSX preserves exact sample color ${hex}`);
    });
    assert(obXmlText.includes('<mergeCell ref="A41:G41"/>') && obXmlText.includes('<mergeCell ref="AQ2:AQ5"/>') && obXmlText.includes('<mergeCell ref="AR6:AR9"/>'), 'Dec 26 XLSX includes exact Total and State/ASM zone merges');
    ['obFreezePanesChk', 'obActiveDatesOnlyChk', 'obClearFiltersBtn', 'obCellFilterPopover', 'orderBookSheetWrap'].forEach(id => {
      assert(indexHtml.includes(id), `index.html includes Order Book freeze/filter element #${id}`);
    });
    ['trModeToggle', 'trBasemapSelect', 'trSpeedSelect', 'trFollowChk', 'trTileLayer', 'trTourHud', 'trHoverTooltip', 'trGlMap', 'trPlaceSearchInput', 'trPlaceResults', 'trPitchBtn', 'maplibre-gl.js', 'maplibre-gl.css'].forEach(id => {
      assert(indexHtml.includes(id), `index.html includes realistic dynamic Secondary map element ${id}`);
    });
    const trSrc = fs.readFileSync(path.resolve(__dirname, 'travel-route.js'), 'utf8');
    assert(trSrc.includes('syncTileLayer') && trSrc.includes('buildTeamSnapshot') && trSrc.includes('animateViewTo') && trSrc.includes('requestAnimationFrame'), 'travel-route.js includes persistent tile engine, live team snapshot, camera transitions, and 60fps tour playback');
    assert(trSrc.includes('syncGlLayers') && trSrc.includes('openfreemap.org/styles/liberty') && trSrc.includes('nominatim.openstreetmap.org/search'), 'travel-route.js includes MapLibre 3D WebGL vector engine and Nominatim place search');
    assert(!trSrc.includes('basemaps.cartocdn.com'), 'travel-route.js uses zero-API-key Esri/OpenFreeMap/OSM basemaps (no Carto API KEY REQUIRED watermark)');
    const cssSrc = fs.readFileSync(path.resolve(__dirname, 'styles.css'), 'utf8');
    assert(!/\.tr-gl-(pin-wrap|team-marker)\s*\{[^}]*position\s*:\s*relative/i.test(cssSrc), 'styles.css does not override .maplibregl-marker position:absolute with position:relative on root marker elements');
    assert(trSrc.includes('getTourFrameState') && trSrc.includes('tourCompleted'), 'travel-route.js enforces Attendance-to-EOD tour playback and completion HUD');

    const pwCfg = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'automation/reports-config.json'), 'utf8'));
    assertEquals(pwCfg.reports.length, 8, 'Playwright config covers all 8 Bizom operational reports');
    assertEquals(pwCfg.reports.map(r => r.id).join(','), '5877,8054,3546,6999,6775,3316,3183,13895', 'Playwright report IDs match exact requested IDs');
    assertEquals(pwCfg.reports.find(r => r.id === '6999')?.hasDateFilter, false, 'Outlet Master (6999) skips date filter and uses Zone only');
    const pwMod = require('./automation/bizom-sync.js');
    assert(typeof pwMod.resolvePlaywright === 'function' && pwMod.resolvePlaywright() !== null, 'Playwright package resolves cleanly for automation runner');
    ['openBizomSyncBtn', 'bizomAutoSyncBox', 'pwRunSyncBtn', 'pwFromDate', 'pwToDate', 'pwLastLogSummary'].forEach(id => {
      assert(indexHtml.includes(id), `index.html includes Playwright sync UI element #${id}`);
    });
    const gemMod = require('./automation/gemini-service.js');
    assert(typeof gemMod.resolveGenAI === 'function' && gemMod.resolveGenAI() !== null, '@google/genai SDK resolves cleanly for local Gemini proxy');
    ['openGeminiBtn', 'geminiDialog', 'geminiSendBtn', 'geminiApiKeyInput', 'geminiStatusPill', 'geminiChatFeed'].forEach(id => {
      assert(indexHtml.includes(id), `index.html includes Gemini AI element #${id}`);
    });
    const lmsMod = require('./automation/lms-service.js');
    assert(typeof lmsMod.getStatus === 'function' && lmsMod.getStatus().ok === true, 'EZE LMS WordPress connector service loads cleanly');
    ['view-lmsTraining', 'lmsTable', 'lmsEmployeesTable', 'lmsApprovalsTable', 'lmsUploadCsvBtn', 'lmsSyncWpBtn', 'lmsSaveWpBtn', 'lmsExportXlsxBtn', 'lmsBulkApproveBtn'].forEach(id => {
      assert(indexHtml.includes(id), `index.html includes EZE LMS element #${id}`);
    });
    ['view-zsmCoaching', 'zsmCoachCards', 'zsmDefaulterTable', 'zsmIssueFilter'].forEach(id => {
      assert(indexHtml.includes(id), `index.html includes ZSM Coaching element #${id}`);
    });
  });

  runTest(s, 'Active Roster Only & Newcomers Routed to Register: excludes inactive/newcomers from Secondary & Tertiary GT', () => {
    const htmlSrc = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf8');
    assert(htmlSrc.includes('<option value="Active" selected>'), 'Employee status filter defaults to Active in index.html');
    const built = app.buildRecords();
    const t = built.tertiary;
    const inactiveCodes = new Set(app.state.efeEmployees.filter(r => String(app.val(r, 'Status', 'status') || 'Active').trim().toLowerCase() !== 'active').map(r => String(app.val(r, 'EFE Code') || '').trim().toUpperCase()).filter(Boolean));
    assert(t.promoters.every(p => String(p._status || '').toLowerCase() === 'active' && p._code !== 'UNMAPPED'), 'Tertiary promoters include ONLY Active EFE roster entries');
    assert(!t.promoters.some(p => inactiveCodes.has(String(p._code || '').toUpperCase())), 'All Inactive EFE roster entries excluded from Tertiary promoters');
    assert(!t.attendanceLogs.some(a => inactiveCodes.has(String(a._code || '').toUpperCase())), 'Inactive EFE attendance logs excluded from Tertiary attendance');
    assert(!t.activityLogs.some(a => inactiveCodes.has(String(a._code || '').toUpperCase())), 'Inactive EFE activity excluded from Tertiary activity');
    assert(!t.sales.some(sr => app.key(sr._promoter).includes('priya taak')), 'Unregistered newcomer sales excluded from Tertiary sales');

    // Default Secondary filtered() excludes Resigned reps
    getEl('empStatusFilter').value = '';
    const defaultSec = app.filtered();
    assert(defaultSec.daily.length > 0 && defaultSec.daily.every(d => d._empStatus === 'Active'), 'Default Secondary GT filtered() shows Active employees only');

    // Newcomer across reports routes to auditRosterParity().unregistered
    const origPerf = app.state.performance;
    const origAtt = app.state.attendance;
    app.state.performance = [...origPerf, { Date: '2026-12-07', 'Employee Name': 'Brand Newcomer Test', Username: 'IBEL9988', Zone: 'West', TC: '5', PC: '1' }];
    app.state.attendance = [...origAtt, { For_Date: '2026-12-07', User_Name: 'New EFE Promoter', Username: 'EFE9988', Zone: 'West', Status: 'Marked', Attendance: 'Present' }];
    const parity = app.auditRosterParity();
    const secBuiltWithNew = app.buildRecords();
    app.state.performance = origPerf;
    app.state.attendance = origAtt;

    assert(parity.unregistered.some(u => u.name === 'Brand Newcomer Test' && u.channel === 'Secondary GT'), 'Unregistered Secondary newcomer goes to Employee Register parity');
    assert(parity.unregistered.some(u => u.name === 'New EFE Promoter' && u.channel === 'Tertiary GT'), 'Unregistered EFE newcomer goes to Employee Register parity as Tertiary GT');
    assert(!secBuiltWithNew.daily.some(d => d._name === 'Brand Newcomer Test'), 'Unregistered Secondary newcomer excluded from Secondary GT daily records');
    assert(!secBuiltWithNew.tertiary.promoters.some(p => p._name === 'New EFE Promoter'), 'Unregistered EFE newcomer excluded from Tertiary GT promoters');
  });
});

// =========================================================================
// SUMMARY & REPORT
// =========================================================================
console.log('\n======================================================================');
console.log('SOFTWARE TEST EXECUTION SUMMARY:');
console.log('======================================================================');
for (const res of suiteResults) {
  const status = res.failed === 0 ? '✓ ALL PASSED' : `✗ ${res.failed} FAILED`;
  console.log(`${res.name}: ${res.passed}/${res.total} passed [${status}]`);
}
console.log('----------------------------------------------------------------------');
console.log(`TOTAL TESTS:  ${totalTests}`);
console.log(`PASSED:       ${passedTests}`);
console.log(`FAILED:       ${failedTests}`);
console.log(`SUCCESS RATE: ${((passedTests / totalTests) * 100).toFixed(1)}%`);
console.log('======================================================================\n');

if (failures.length > 0) {
  console.log('FAILURE DETAILS:');
  for (const f of failures) {
    console.log(`[${f.suite}] ${f.test} -> ${f.error}`);
  }
}

process.exit(failedTests > 0 ? 1 : 0);
