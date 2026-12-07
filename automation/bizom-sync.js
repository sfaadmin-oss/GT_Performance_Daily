#!/usr/bin/env node
/* Bizom Field Pulse — Automated 8-Report Playwright Sync & Loader
 * Authenticates via https://incredibleindriya.bizom.in/users/ajaxuserindex,
 * activates Reports SSO via https://incredibleindriya.bizom.in/users/apiReportsLogin,
 * then visits https://reports.bizom.in/reports/view/<id> for:
 *   5877 (Outlet Time Spent), 8054 (User Performance), 3546 (Attendance & EOD),
 *   6999 (Outlet Master - Zone only), 6775 (Order Report), 3316 (Stock at Outlet),
 *   3183 (Collection Report), 13895 (Tertiary Sales)
 * Applies Zone (East, North, South, West) + Date filters, downloads CSVs, saves to data/,
 * syncs to Supabase DB, and writes detailed audit logs.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { execFileSync } = require('child_process');

const AUTO_DIR = __dirname;
const APP_DIR = path.resolve(AUTO_DIR, '..');
const DATA_DIR = path.join(APP_DIR, 'data');
const DOWNLOAD_DIR = path.join(AUTO_DIR, 'downloads');
const LOG_DIR = path.join(AUTO_DIR, 'logs');
const CONFIG_PATH = path.join(AUTO_DIR, 'reports-config.json');
const SELECTORS_PATH = path.join(AUTO_DIR, 'selectors.json');
const LOCAL_PW_ROOT = path.join(process.env.LOCALAPPDATA || process.env.TEMP || APP_DIR, 'BizomFieldPulsePlaywright');
const PROFILE_DIR = path.join(LOCAL_PW_ROOT, 'chrome-profile');

function ensureDirs() {
  [DATA_DIR, DOWNLOAD_DIR, LOG_DIR].forEach(d => {
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  });
}

function resolvePlaywright() {
  const candidates = [
    path.join(AUTO_DIR, 'node_modules', 'playwright'),
    path.join(LOCAL_PW_ROOT, 'node_modules', 'playwright'),
    'playwright'
  ];
  for (const cand of candidates) {
    try { return require(cand); } catch {}
  }
  return null;
}

function loadConfig() {
  const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  let overrides = {};
  try {
    overrides = JSON.parse(fs.readFileSync(SELECTORS_PATH, 'utf8'));
  } catch {}
  return { cfg, overrides };
}

function isoYesterday(offsetDays = 1) {
  const d = new Date(Date.now() - offsetDays * 86400000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function fmtDDMMYYYY(iso) {
  const [y, m, d] = String(iso || '').split('-');
  return (y && m && d) ? `${d}/${m}/${y}` : iso;
}

function fmtDDMMYYYYDash(iso) {
  const [y, m, d] = String(iso || '').split('-');
  return (y && m && d) ? `${d}-${m}-${y}` : iso;
}

function parseCliArgs(argv) {
  const out = {
    from: '',
    to: '',
    zones: '',
    reports: '',
    yes: false,
    dryRun: false,
    inspect: false,
    noSupabase: false,
    cdp: ''
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--from' && argv[i + 1]) out.from = argv[++i];
    else if (a === '--to' && argv[i + 1]) out.to = argv[++i];
    else if (a === '--zones' && argv[i + 1]) out.zones = argv[++i];
    else if (a === '--reports' && argv[i + 1]) out.reports = argv[++i];
    else if (a === '--cdp') out.cdp = (argv[i + 1] && !argv[i + 1].startsWith('--')) ? argv[++i] : 'http://127.0.0.1:9222';
    else if (a === '--yes' || a === '-y') out.yes = true;
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--inspect') out.inspect = true;
    else if (a === '--no-supabase') out.noSupabase = true;
  }
  return out;
}

function createLogger() {
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const logFile = path.join(LOG_DIR, `bizom_sync_${ts}.log`);
  const latestJson = path.join(LOG_DIR, 'latest_run.json');
  const lines = [];
  const log = (level, msg) => {
    const stamp = new Date().toISOString();
    const line = `[${stamp}] [${level}] ${msg}`;
    lines.push(line);
    console.log(line);
    try { fs.appendFileSync(logFile, line + '\n', 'utf8'); } catch {}
  };
  const writeSummary = summaryObj => {
    try { fs.writeFileSync(latestJson, JSON.stringify({ ...summaryObj, logFile }, null, 2), 'utf8'); } catch {}
  };
  return { logFile, latestJson, log, writeSummary };
}

function loadAppAndDbHelpers() {
  const mkEl = () => ({
    innerHTML: '', textContent: '', value: '', checked: false,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    style: {}, dataset: {}, files: [], children: [],
    addEventListener() {}, querySelectorAll() { return []; }, querySelector() { return null; },
    setAttribute() {}, getAttribute() {}, focus() {}, showModal() {}, close() {}
  });
  global.document = { getElementById: mkEl, querySelectorAll: () => [], querySelector: () => null, addEventListener: () => {}, createElement: mkEl };
  global.window = { addEventListener: () => {}, clearTimeout: () => {}, setTimeout: () => 1 };
  global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {} };
  const app = require(path.join(APP_DIR, 'app.js'));
  const db = require(path.join(APP_DIR, 'supabase-sync.js'));
  return { app, db };
}

async function promptRunOptions(cli, cfg) {
  const defFrom = cli.from || isoYesterday(1);
  const defTo = cli.to || defFrom;
  const defZones = cli.zones ? cli.zones.split(',').map(s => s.trim()).filter(Boolean) : cfg.defaultZones;

  let selectedReports = cfg.reports;
  if (cli.reports && cli.reports.toLowerCase() !== 'all') {
    const want = new Set(cli.reports.split(',').map(s => s.trim()));
    selectedReports = cfg.reports.filter(r => want.has(r.id) || want.has(r.key));
  }

  if (cli.yes) {
    return {
      fromDate: defFrom,
      toDate: defTo,
      zones: defZones,
      reports: selectedReports,
      syncSupabase: !cli.noSupabase,
      cdpUrl: cli.cdp || ''
    };
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = q => new Promise(res => rl.question(q, ans => res(ans.trim())));

  console.log('\n====================================================================');
  console.log(' BIZOM FIELD PULSE · PLAYWRIGHT AUTO-DOWNLOAD (8 OPERATIONAL REPORTS)');
  console.log('====================================================================');
  cfg.reports.forEach((r, i) => {
    const dtNote = r.hasDateFilter ? 'Zones + Date Range' : 'Zones ONLY (no date filter)';
    console.log(`  ${i + 1}. [${r.id}] ${r.name.padEnd(20)} -> data/${r.file.padEnd(22)} (${dtNote})`);
  });
  console.log('--------------------------------------------------------------------\n');

  const inFrom = await ask(`1. From Date (YYYY-MM-DD) [${defFrom}]: `);
  const fromDate = /^\d{4}-\d{2}-\d{2}$/.test(inFrom) ? inFrom : defFrom;

  const inTo = await ask(`2. To Date   (YYYY-MM-DD) [${defTo || fromDate}]: `);
  const toDate = /^\d{4}-\d{2}-\d{2}$/.test(inTo) ? inTo : (defTo || fromDate);

  const inZones = await ask(`3. Zones to select (comma-separated) [${defZones.join(', ')}]: `);
  const zones = inZones ? inZones.split(',').map(s => s.trim()).filter(Boolean) : defZones;

  const inRep = await ask(`4. Reports to download ('all' or comma IDs e.g. 6775,5877) [all]: `);
  if (inRep && inRep.toLowerCase() !== 'all') {
    const want = new Set(inRep.split(',').map(s => s.trim()));
    selectedReports = cfg.reports.filter(r => want.has(r.id) || want.has(r.key));
  }

  const inDb = await ask(`5. Load into dashboard data/ folder & sync Supabase DB? [Y/n]: `);
  const syncSupabase = !/^n/i.test(inDb || 'y') && !cli.noSupabase;

  const inBrowser = await ask(`6. Browser Mode: [1] Launch Bizom Chrome (saves session)  [2] Attach Chrome CDP :9222 [${cli.cdp ? '2' : '1'}]: `);
  const cdpUrl = (inBrowser === '2' || (cli.cdp && inBrowser !== '1')) ? (cli.cdp || 'http://127.0.0.1:9222') : '';

  console.log('\n--- Run Plan Summary ---');
  console.log(`  Login Portal : ${cfg.loginUrl || 'https://incredibleindriya.bizom.in/users/ajaxuserindex'}`);
  console.log(`  Reports SSO  : ${cfg.reportsLoginUrl || 'https://incredibleindriya.bizom.in/users/apiReportsLogin'}`);
  console.log(`  Portal Index : ${cfg.indexUrl}`);
  console.log(`  Date Range   : ${fromDate} to ${toDate} (skipped automatically for 6999 Outlet Master)`);
  console.log(`  Zones        : ${zones.join(', ')}`);
  console.log(`  Reports (${selectedReports.length})  : ${selectedReports.map(r => `${r.name} (${r.id})`).join(', ')}`);
  console.log(`  Sync Target  : Local data/ folder${syncSupabase ? ' + Supabase DB' : ' only'}`);
  console.log(`  Browser Mode : ${cdpUrl ? `Attach running Chrome (${cdpUrl})` : `Persistent Chrome Profile (${PROFILE_DIR})`}`);

  const confirm = await ask('\nProceed with automated Bizom download & load? [Y/n]: ');
  rl.close();
  if (/^n/i.test(confirm || 'y')) {
    return null;
  }

  return { fromDate, toDate, zones, reports: selectedReports, syncSupabase, cdpUrl };
}

async function openBrowserContext(pw, cdpUrl, log) {
  if (cdpUrl) {
    log('INFO', `Connecting to running Chrome via CDP: ${cdpUrl}`);
    const browser = await pw.chromium.connectOverCDP(cdpUrl);
    const context = browser.contexts()[0] || await browser.newContext({ acceptDownloads: true });
    return { context, browser, isCdp: true };
  }
  if (!fs.existsSync(PROFILE_DIR)) fs.mkdirSync(PROFILE_DIR, { recursive: true });
  for (const channel of ['chrome', 'msedge']) {
    try {
      log('INFO', `Launching ${channel} with persistent Bizom profile...`);
      const context = await pw.chromium.launchPersistentContext(PROFILE_DIR, {
        channel,
        headless: false,
        acceptDownloads: true,
        viewport: { width: 1380, height: 860 },
        args: ['--start-maximized']
      });
      return { context, browser: null, isCdp: false };
    } catch (err) {
      log('WARN', `${channel} launch attempt failed (${err.message}); trying fallback...`);
    }
  }
  throw new Error('Could not launch Chrome or Edge for Playwright. Ensure Chrome/Edge is installed.');
}

async function ensureAuthenticated(context, page, cfg, log) {
  const loginUrl = cfg.loginUrl || 'https://incredibleindriya.bizom.in/users/ajaxuserindex';
  const reportsLoginUrl = cfg.reportsLoginUrl || 'https://incredibleindriya.bizom.in/users/apiReportsLogin';
  const indexUrl = cfg.indexUrl || 'https://reports.bizom.in/reports/index';

  const isLoginRequired = async p => {
    const u = (p.url() || '').toLowerCase();
    if (/\/users\/login|\/login\b|signin|sso\/login|\/auth\//i.test(u)) return true;
    const pwdCount = await p.locator('input[type="password"]:visible').count().catch(() => 0);
    return pwdCount > 0;
  };

  log('INFO', `Opening Bizom Login Portal: ${loginUrl}`);
  await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(1500);

  if (await isLoginRequired(page)) {
    await page.bringToFront().catch(() => {});
    log('WARN', 'Bizom login screen detected! Please sign in manually inside the opened browser window (waiting up to 5 minutes)...');
    const deadline = Date.now() + 300000;
    while (Date.now() < deadline) {
      await page.waitForTimeout(2000);
      const u = (page.url() || '').toLowerCase();
      if (!(await isLoginRequired(page)) && (u.includes('incredibleindriya.bizom.in') || u.includes('reports.bizom.in'))) {
        log('INFO', `Bizom portal login completed! Current URL: ${page.url()}`);
        break;
      }
    }
    if (await isLoginRequired(page)) {
      throw new Error('Timed out waiting for Bizom login.');
    }
    await page.waitForTimeout(1000);
  } else {
    log('INFO', `Already signed in on Bizom portal (${page.url()})`);
  }

  let activePage = page;
  log('INFO', `Activating Reports SSO via: ${reportsLoginUrl}`);
  const popupPromise = context.waitForEvent('page', { timeout: 6000 }).catch(() => null);
  await activePage.goto(reportsLoginUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
  const popup = await popupPromise;
  if (popup) {
    await popup.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(() => {});
    activePage = popup;
    log('INFO', `Reports SSO opened new tab: ${activePage.url()}`);
  }

  const ssoDeadline = Date.now() + 20000;
  while (Date.now() < ssoDeadline) {
    const u = (activePage.url() || '').toLowerCase();
    if (u.includes('reports.bizom.in') && !(await isLoginRequired(activePage))) {
      break;
    }
    if (await isLoginRequired(activePage)) {
      await activePage.bringToFront().catch(() => {});
      log('WARN', 'Login required after apiReportsLogin. Please sign in inside the opened browser window (waiting up to 5 minutes)...');
      const retryDeadline = Date.now() + 300000;
      while (Date.now() < retryDeadline) {
        await activePage.waitForTimeout(2000);
        if (!(await isLoginRequired(activePage))) break;
      }
      if (await isLoginRequired(activePage)) {
        throw new Error('Timed out waiting for Bizom login after apiReportsLogin.');
      }
      await activePage.goto(reportsLoginUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
      continue;
    }
    await activePage.waitForTimeout(500);
  }

  await activePage.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  if (!(activePage.url() || '').toLowerCase().includes('reports.bizom.in')) {
    log('INFO', `Opening Bizom Reports Index: ${indexUrl}`);
    await activePage.goto(indexUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await activePage.waitForTimeout(1500);
  }
  if (await isLoginRequired(activePage)) {
    throw new Error(`Reports SSO failed — still on login page (${activePage.url()}).`);
  }
  log('INFO', `Reports SSO active! Authenticated on: ${activePage.url()}`);
  return activePage;
}

async function inspectReportDom(page) {
  return page.evaluate(() => {
    const txt = el => (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    const selects = [...document.querySelectorAll('select')].map(s => ({
      id: s.id, name: s.name, cls: s.className,
      multiple: s.multiple,
      options: [...s.options].slice(0, 12).map(o => ({ v: o.value, t: o.text.trim() }))
    }));
    const inputs = [...document.querySelectorAll('input')].filter(i => i.type !== 'hidden').map(i => ({
      type: i.type, id: i.id, name: i.name, placeholder: i.placeholder, cls: i.className, value: i.value
    }));
    const buttons = [...document.querySelectorAll('button, a.btn, input[type="submit"], input[type="button"]')].map(b => ({
      tag: b.tagName, id: b.id, cls: b.className, text: txt(b) || b.value || ''
    })).filter(b => b.text);
    return { url: location.href, title: document.title, selects, inputs, buttons: buttons.slice(0, 40) };
  });
}

async function applyZoneFilters(page, zones, overrideSel, log) {
  if (!zones || !zones.length) return { applied: [], skipped: [] };
  const wantLower = zones.map(z => z.toLowerCase());
  const matchesZone = txt => {
    const t = String(txt || '').trim().toLowerCase();
    return wantLower.some(w => t === w || t === `${w} zone`);
  };

  // 1. Scroll filters into view
  await page.evaluate(() => window.scrollTo(0, 0));

  // 2. Custom override if configured in selectors.json
  if (overrideSel && overrideSel.zoneSelector) {
    const el = page.locator(overrideSel.zoneSelector).first();
    if (await el.count()) {
      const tag = await el.evaluate(n => n.tagName);
      if (tag === 'SELECT') {
        const picked = await el.evaluate((sel, wantZones) => {
          const matched = [];
          const wLower = wantZones.map(z => z.toLowerCase());
          for (const opt of sel.options) {
            const t = opt.text.trim().toLowerCase();
            if (wLower.some(w => t === w || t.includes(w))) {
              opt.selected = true;
              matched.push(opt.text.trim());
            }
          }
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          return matched;
        }, zones);
        return { applied: picked, skipped: zones.filter(z => !picked.some(p => p.toLowerCase().includes(z.toLowerCase()))) };
      }
    }
  }

  // 3. Bizom Virtual Select (#zones.vscomp-ele, used on e.g. 5877 Outlet Time Spent)
  const vsZone = page.locator('#zones.vscomp-ele, #zonesdiv .vscomp-ele').first();
  if (await vsZone.count().catch(() => 0)) {
    const clearBtn = vsZone.locator('.vscomp-clear-button').first();
    if (await clearBtn.isVisible().catch(() => false)) {
      await clearBtn.click().catch(() => {});
      await page.waitForTimeout(250);
    }
    const isOpen = await vsZone.evaluate(n => n.classList.contains('pop-comp-active') || n.classList.contains('focused')).catch(() => false);
    const firstOpt = vsZone.locator('.vscomp-option').first();
    if (!isOpen || !(await firstOpt.isVisible().catch(() => false))) {
      await vsZone.locator('.vscomp-toggle-button').first().click().catch(() => {});
      await firstOpt.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
    }

    const optLoc = vsZone.locator('.vscomp-option');
    const optCount = await optLoc.count().catch(() => 0);
    const applied = [];
    for (let i = 0; i < optCount; i++) {
      const opt = optLoc.nth(i);
      const label = (await opt.locator('.vscomp-option-text').first().innerText().catch(() => opt.innerText().catch(() => ''))).trim();
      const isSelected = await opt.evaluate(n => n.classList.contains('selected') || n.getAttribute('aria-selected') === 'true').catch(() => false);
      if (matchesZone(label)) {
        if (!isSelected) {
          await opt.click().catch(() => {});
          await page.waitForTimeout(120);
        }
        applied.push(label);
      } else if (isSelected) {
        await opt.click().catch(() => {});
        await page.waitForTimeout(120);
      }
    }
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(700);
    return {
      applied,
      skipped: zones.filter(z => !applied.some(a => a.toLowerCase().includes(z.toLowerCase())))
    };
  }

  // 4. Bizom Bootstrap Multiselect (#zonesdiv button.multiselect, used on 8054/3546/6999/6775/3316/3183/13895)
  const bsTrigger = page.locator('#zonesdiv button.multiselect').first();
  if (await bsTrigger.count().catch(() => 0)) {
    await bsTrigger.click().catch(() => {});
    await page.waitForTimeout(300);
    const items = page.locator('#zonesdiv ul.multiselect-container li:not(.multiselect-filter):not(.multiselect-all)');
    const itemCount = await items.count().catch(() => 0);
    const applied = [];
    for (let i = 0; i < itemCount; i++) {
      const li = items.nth(i);
      const chk = li.locator('input[type="checkbox"]').first();
      if (!(await chk.count().catch(() => 0))) continue;
      const label = (await li.locator('label').first().innerText().catch(() => '')).trim();
      const checked = await chk.isChecked().catch(() => false);
      if (matchesZone(label)) {
        if (!checked) {
          await li.locator('label').first().click().catch(() => chk.click().catch(() => {}));
          await page.waitForTimeout(120);
        }
        applied.push(label);
      } else if (checked) {
        await li.locator('label').first().click().catch(() => chk.click().catch(() => {}));
        await page.waitForTimeout(120);
      }
    }
    if (await bsTrigger.getAttribute('aria-expanded').catch(() => '') === 'true') {
      await bsTrigger.click().catch(() => page.keyboard.press('Escape').catch(() => {}));
    } else {
      await page.keyboard.press('Escape').catch(() => {});
    }
    await page.waitForTimeout(700);
    return {
      applied,
      skipped: zones.filter(z => !applied.some(a => a.toLowerCase().includes(z.toLowerCase())))
    };
  }

  // 5. Generic <select> fallback
  const selectRes = await page.evaluate(wantZones => {
    const wLower = wantZones.map(z => z.toLowerCase());
    const selects = [...document.querySelectorAll('select')];
    for (const sel of selects) {
      const meta = `${sel.id} ${sel.name} ${sel.className}`.toLowerCase();
      const opts = [...sel.options];
      const matchesZoneName = /zone|region/i.test(meta);
      const zoneOptHits = opts.filter(o => wLower.some(w => o.text.trim().toLowerCase() === w));
      if (!matchesZoneName && zoneOptHits.length < 2) continue;

      const picked = [];
      for (const opt of opts) {
        const txt = opt.text.trim().toLowerCase();
        if (wLower.some(w => txt === w || txt === `${w} zone`)) {
          opt.selected = true;
          picked.push(opt.text.trim());
        } else if (sel.multiple && (/all/i.test(txt) || txt === 'test') && zoneOptHits.length > 0) {
          opt.selected = false;
        }
      }
      if (picked.length) {
        sel.dispatchEvent(new Event('input', { bubbles: true }));
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        if (window.jQuery) { try { window.jQuery(sel).trigger('change'); } catch {} }
        return { found: true, picked };
      }
    }
    return { found: false, picked: [] };
  }, zones);

  if (selectRes.found && selectRes.picked.length) {
    await page.waitForTimeout(300);
    return {
      applied: selectRes.picked,
      skipped: zones.filter(z => !selectRes.picked.some(p => p.toLowerCase().includes(z.toLowerCase())))
    };
  }

  return { applied: [], skipped: zones };
}

async function applyDateFilter(page, fromIso, toIso, overrideSel) {
  const fromSlash = fmtDDMMYYYY(fromIso);
  const toSlash = fmtDDMMYYYY(toIso);
  const fromDash = fmtDDMMYYYYDash(fromIso);
  const toDash = fmtDDMMYYYYDash(toIso);

  if (overrideSel && overrideSel.fromDateSelector && overrideSel.toDateSelector) {
    await page.fill(overrideSel.fromDateSelector, fromIso);
    await page.fill(overrideSel.toDateSelector, toIso);
    return { mode: 'override-split', text: `${fromIso} to ${toIso}` };
  }
  if (overrideSel && overrideSel.dateRangeSelector) {
    const valStr = `${fromSlash} - ${toSlash}`;
    await page.fill(overrideSel.dateRangeSelector, valStr);
    return { mode: 'override-range', text: valStr };
  }

  // Bizom DateRangePicker trigger (#reportrange0 + hidden #fromdate0 / #todate0)
  const reportRange = page.locator('#reportrange0, .daterange').first();
  if (await reportRange.count().catch(() => 0)) {
    await reportRange.click().catch(() => {});
    await page.waitForTimeout(250);

    const drpRes = await page.evaluate(({ fromIso, toIso }) => {
      const el = document.querySelector('#reportrange0') || document.querySelector('.daterange');
      const $ = window.jQuery;
      const drp = ($ && el) ? $(el).data('daterangepicker') : null;
      const fromHidden = document.querySelector('#fromdate0');
      const toHidden = document.querySelector('#todate0');
      const span = el ? el.querySelector('span') : null;
      if (drp) {
        const s = window.moment ? window.moment(fromIso, 'YYYY-MM-DD') : new Date(`${fromIso}T00:00:00`);
        const e = window.moment ? window.moment(toIso, 'YYYY-MM-DD') : new Date(`${toIso}T00:00:00`);
        drp.setStartDate(s);
        drp.setEndDate(e);
        if (typeof drp.updateView === 'function') drp.updateView();
        if (typeof drp.updateCalendars === 'function') drp.updateCalendars();
        if (typeof drp.clickApply === 'function') {
          drp.clickApply();
        } else {
          if (typeof drp.callback === 'function') drp.callback(drp.startDate, drp.endDate, 'Custom Range');
          if (typeof drp.cb === 'function') drp.cb(drp.startDate, drp.endDate, 'Custom Range');
          if ($) $(el).trigger('apply.daterangepicker', drp);
        }
        return {
          applied: true,
          mode: 'bizom-daterangepicker',
          text: (span && span.textContent.trim()) || `${fromIso} to ${toIso}`
        };
      }
      if (fromHidden) fromHidden.value = fromIso;
      if (toHidden) toHidden.value = toIso;
      if (span) span.textContent = `${fromIso} to ${toIso}`;
      return {
        applied: Boolean(fromHidden && toHidden),
        mode: 'bizom-hidden-dates',
        text: span ? span.textContent.trim() : `${fromIso} to ${toIso}`
      };
    }, { fromIso, toIso });

    const applyRangeBtn = page.locator('.daterangepicker:visible button.applyBtn').first();
    if (await applyRangeBtn.isVisible().catch(() => false)) {
      await applyRangeBtn.click().catch(() => {});
    }
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(250);
    if (drpRes && drpRes.applied) return drpRes;
  }

  const res = await page.evaluate(({ fromIso, toIso, fromSlash, toSlash, fromDash, toDash }) => {
    const inputs = [...document.querySelectorAll('input')].filter(i => i.type !== 'hidden' && i.offsetParent !== null);
    const setVal = (inp, val) => {
      const nativeSet = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      if (nativeSet) nativeSet.call(inp, val);
      else inp.value = val;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      inp.dispatchEvent(new Event('blur', { bubbles: true }));
      if (window.jQuery) { try { window.jQuery(inp).trigger('change'); } catch {} }
    };

    // Detect combined DateRangePicker input
    const rangeInp = inputs.find(i => {
      const m = `${i.id} ${i.name} ${i.placeholder} ${i.className}`.toLowerCase();
      return /daterange|date_range|range/.test(m) || /\d{2}[/-]\d{2}[/-]\d{4}\s*[-–to]+\s*\d{2}[/-]\d{2}[/-]\d{4}/.test(i.value || '');
    });
    if (rangeInp) {
      const fmtVal = (rangeInp.value || '').includes('-') && !/\//.test(rangeInp.value || '')
        ? `${fromIso} - ${toIso}`
        : `${fromSlash} - ${toSlash}`;
      setVal(rangeInp, fmtVal);
      if (window.jQuery) {
        try {
          const drp = window.jQuery(rangeInp).data('daterangepicker');
          if (drp) {
            if (window.moment) {
              drp.setStartDate(window.moment(fromIso, 'YYYY-MM-DD'));
              drp.setEndDate(window.moment(toIso, 'YYYY-MM-DD'));
            }
            window.jQuery(rangeInp).trigger('apply.daterangepicker', drp);
          }
        } catch {}
      }
      return { applied: true, mode: 'daterangepicker', text: fmtVal };
    }

    // Separate Start/From & End/To date inputs
    const pickFormat = (inp, iso, slash, dash) => {
      if (inp.type === 'date' || /^\d{4}-\d{2}-\d{2}/.test(inp.value || '')) return iso;
      if (/\d{2}-\d{2}-\d{4}/.test(inp.value || '')) return dash;
      return slash;
    };
    const fromInp = inputs.find(i => /from|start|begin|date_from|fdate/i.test(`${i.id} ${i.name} ${i.placeholder}`));
    const toInp = inputs.find(i => /to|end|date_to|tdate/i.test(`${i.id} ${i.name} ${i.placeholder}`));
    if (fromInp && toInp) {
      const v1 = pickFormat(fromInp, fromIso, fromSlash, fromDash);
      const v2 = pickFormat(toInp, toIso, toSlash, toDash);
      setVal(fromInp, v1);
      setVal(toInp, v2);
      return { applied: true, mode: 'split-dates', text: `${v1} to ${v2}` };
    }

    // Single date input fallback
    const singleDate = inputs.find(i => i.type === 'date' || /date/i.test(`${i.id} ${i.name} ${i.placeholder}`));
    if (singleDate) {
      const v1 = pickFormat(singleDate, fromIso, fromSlash, fromDash);
      setVal(singleDate, v1);
      return { applied: true, mode: 'single-date', text: v1 };
    }

    return { applied: false, mode: 'none', text: 'No date input detected' };
  }, { fromIso, toIso, fromSlash, toSlash, fromDash, toDash });

  return res;
}

async function triggerDownloadAndSave(page, rep, overrideSel, log) {
  // 1. Click #reportsUpdateButton (handling potential paginator overlap on 5877) and wait for viewreportJson
  const updateBtn = page.locator(overrideSel?.applySelector || '#reportsUpdateButton, button:has-text("Update"), button:has-text("Apply"), button:has-text("Search"), button:has-text("View"), button:has-text("Generate"), input[type="submit"][value*="Apply" i], input[type="submit"][value*="Submit" i]').first();
  if (await updateBtn.count().catch(() => 0)) {
    const visible = await updateBtn.isVisible().catch(() => false);
    if (visible) {
      const respPromise = page.waitForResponse(
        r => r.url().includes('viewreportJson') && r.status() === 200,
        { timeout: 25000 }
      ).catch(() => null);
      const box = await updateBtn.boundingBox().catch(() => null);
      try {
        if (box && box.height > 20) {
          // Click lower half of #reportsUpdateButton to avoid <nav aria-label="paginator"> overlap on 5877
          await updateBtn.click({ position: { x: box.width / 2, y: Math.max(box.height - 6, 24) }, timeout: 5000 });
        } else {
          await updateBtn.click({ timeout: 5000 });
        }
      } catch {
        await updateBtn.evaluate(el => el.click());
      }
      await respPromise;
      await page.waitForTimeout(1200);
      log('INFO', `[${rep.id}] Updated report grid with selected filters`);
    }
  }

  // 2. Bizom Download flow: open #option-dropdown -> click #downloadReportIcon a (async generation -> download)
  const downloadPromise = page.waitForEvent('download', { timeout: 180000 });
  const optionToggle = page.locator('#option-dropdown').first();
  const bizomDlLink = page.locator(overrideSel?.downloadSelector || '#downloadReportIcon a, a[onclick*="downloadReport" i]').first();

  if (await optionToggle.count().catch(() => 0) && await bizomDlLink.count().catch(() => 0)) {
    if (!(await bizomDlLink.isVisible().catch(() => false))) {
      await optionToggle.click();
      await bizomDlLink.waitFor({ state: 'visible', timeout: 5000 });
    }
    await bizomDlLink.click();
    log('INFO', `[${rep.id}] Clicked Download in Options dropdown; waiting for Bizom report generation & file download...`);
  } else {
    // Generic fallback
    const dlSelector = overrideSel?.downloadSelector || 'a:has-text("Download"), button:has-text("Download"), a:has-text("Export"), button:has-text("Export"), button:has-text("CSV"), a[href*="download" i], a[href*="export" i], .download-btn, #downloadBtn';
    const dlCandidates = page.locator(dlSelector);
    const cnt = await dlCandidates.count().catch(() => 0);
    if (!cnt) {
      throw new Error(`No Download / Export button found on /reports/view/${rep.id}`);
    }

    let targetBtn = dlCandidates.first();
    for (let i = 0; i < cnt; i++) {
      const item = dlCandidates.nth(i);
      if (await item.isVisible().catch(() => false)) {
        const txt = (await item.innerText().catch(() => '')).toLowerCase();
        targetBtn = item;
        if (/csv|download/i.test(txt)) break;
      }
    }

    await targetBtn.scrollIntoViewIfNeeded().catch(() => {});
    await targetBtn.click();
  }

  const download = await downloadPromise;

  const suggested = download.suggestedFilename() || `${rep.id}.csv`;
  const tempPath = path.join(DOWNLOAD_DIR, `${rep.id}_${suggested}`);
  await download.saveAs(tempPath);

  let csvPath = tempPath;
  if (/\.zip$/i.test(suggested)) {
    const unzipDir = path.join(DOWNLOAD_DIR, `unzip_${rep.id}`);
    fs.rmSync(unzipDir, { recursive: true, force: true });
    fs.mkdirSync(unzipDir, { recursive: true });
    execFileSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -Path "${tempPath}" -DestinationPath "${unzipDir}" -Force`]);
    const extracted = fs.readdirSync(unzipDir).find(f => /\.csv$/i.test(f));
    if (!extracted) throw new Error(`ZIP archive ${suggested} contained no .csv file`);
    csvPath = path.join(unzipDir, extracted);
  }

  const csvText = fs.readFileSync(csvPath, 'utf8');
  const destPath = path.join(DATA_DIR, rep.file);
  fs.writeFileSync(destPath, csvText, 'utf8');

  // Mirror Teritary_Sales.csv / Tertiary_Sales.csv spelling compatibility
  if (rep.file.toLowerCase() === 'teritary_sales.csv') {
    const alt = path.join(DATA_DIR, 'Tertiary_Sales.csv');
    if (fs.existsSync(alt)) fs.writeFileSync(alt, csvText, 'utf8');
  }

  log('INFO', `Saved ${rep.file} (${Buffer.byteLength(csvText, 'utf8')} bytes, source: ${suggested})`);
  return { destPath, csvText, suggested };
}

async function run() {
  ensureDirs();
  const cli = parseCliArgs(process.argv.slice(2));
  const { cfg, overrides } = loadConfig();
  const logger = createLogger();

  const plan = await promptRunOptions(cli, cfg);
  if (!plan) {
    logger.log('INFO', 'Auto-run cancelled cleanly by user before execution.');
    return 0;
  }

  logger.log('INFO', `Run started | Dates: ${plan.fromDate}..${plan.toDate} | Zones: ${plan.zones.join(', ')} | Reports: ${plan.reports.map(r => r.id).join(',')}`);
  const tStart = Date.now();
  const pw = resolvePlaywright();
  if (!pw) {
    logger.log('ERROR', 'Playwright is not installed in LOCALAPPDATA or automation/node_modules.');
    process.exitCode = 1;
    return 1;
  }

  if (cli.dryRun) {
    logger.log('DRY-RUN', `Would authenticate via ${cfg.loginUrl || 'https://incredibleindriya.bizom.in/users/ajaxuserindex'} -> SSO via ${cfg.reportsLoginUrl || 'https://incredibleindriya.bizom.in/users/apiReportsLogin'}`);
    for (const r of plan.reports) {
      logger.log('DRY-RUN', `Would open ${cfg.baseViewUrl}${r.id} -> Zones [${plan.zones.join(', ')}] -> ${r.hasDateFilter ? `Dates ${plan.fromDate}..${plan.toDate}` : 'No Date Filter'} -> Save data/${r.file}${plan.syncSupabase ? ' -> Sync Supabase' : ''}`);
    }
    const elapsedSec = ((Date.now() - tStart) / 1000).toFixed(2);
    logger.writeSummary({ ok: true, dryRun: true, fromDate: plan.fromDate, toDate: plan.toDate, zones: plan.zones, reports: plan.reports.map(r => ({ id: r.id, name: r.name, file: r.file, status: 'dry-run' })), elapsedSec });
    logger.log('INFO', `Dry-run completed in ${elapsedSec}s. Audit log: ${logger.logFile}`);
    return 0;
  }

  const { app, db } = loadAppAndDbHelpers();
  const results = [];
  let browserCtx = null;

  try {
    browserCtx = await openBrowserContext(pw, plan.cdpUrl, logger.log);
    let page = browserCtx.context.pages()[0] || await browserCtx.context.newPage();
    page = await ensureAuthenticated(browserCtx.context, page, cfg, logger.log);

    for (const rep of plan.reports) {
      const rStart = Date.now();
      const url = `${cfg.baseViewUrl}${rep.id}`;
      logger.log('INFO', `--- [${rep.id}] ${rep.name} -> ${url} ---`);
      const rec = { id: rep.id, key: rep.key, name: rep.name, file: rep.file, url, status: 'pending', rows: 0, zonesApplied: [], dateApplied: rep.hasDateFilter ? '' : 'N/A (No date filter)', supabaseSynced: false };
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForTimeout(1600);
        // Scroll vertically so lazy Bizom report filters/export buttons initialize cleanly
        await page.evaluate(async () => {
          window.scrollTo(0, document.body.scrollHeight * 0.4);
          await new Promise(r => setTimeout(r, 250));
          window.scrollTo(0, 0);
        });

        const zRes = rep.hasZoneFilter ? await applyZoneFilters(page, plan.zones, overrides[rep.id], logger.log) : { applied: [], skipped: [] };
        rec.zonesApplied = zRes.applied;
        logger.log('INFO', `[${rep.id}] Zones selected: ${zRes.applied.length ? zRes.applied.join(', ') : 'Default/None matched'}${zRes.skipped.length ? ` (unavailable: ${zRes.skipped.join(', ')})` : ''}`);

        if (rep.hasDateFilter) {
          const dRes = await applyDateFilter(page, plan.fromDate, plan.toDate, overrides[rep.id]);
          rec.dateApplied = dRes.text || `${plan.fromDate}..${plan.toDate}`;
          logger.log('INFO', `[${rep.id}] Date filter (${dRes.mode}): ${rec.dateApplied}`);
        } else {
          logger.log('INFO', `[${rep.id}] Outlet Master has no date filter — skipped date selection cleanly.`);
        }

        if (cli.inspect) {
          const domInfo = await inspectReportDom(page);
          const diagPath = path.join(LOG_DIR, `inspect_${rep.id}.json`);
          fs.writeFileSync(diagPath, JSON.stringify(domInfo, null, 2), 'utf8');
          await page.screenshot({ path: path.join(LOG_DIR, `inspect_${rep.id}.png`), fullPage: true });
          logger.log('INFO', `[${rep.id}] Saved DOM inspect snapshot to ${diagPath}`);
        }

        const dl = await triggerDownloadAndSave(page, rep, overrides[rep.id], logger.log);
        const rows = app.parseCSV(dl.csvText, rep.key);
        app.validateReport(rep.key, rows);
        rec.rows = rows.length;
        rec.fileBytes = Buffer.byteLength(dl.csvText, 'utf8');

        if (plan.syncSupabase && db && typeof db.syncReport === 'function') {
          const sbRes = await db.syncReport(rep.key, rows);
          const uploadedCnt = sbRes?.uploaded ?? sbRes?.count ?? rows.length;
          const dbCnt = sbRes?.dbCount ?? uploadedCnt;
          rec.supabaseSynced = Boolean(sbRes && (sbRes.ok || typeof sbRes.uploaded === 'number' || typeof sbRes.dbCount === 'number'));
          rec.supabaseUploaded = uploadedCnt;
          rec.supabaseDbCount = dbCnt;
          logger.log('INFO', `[${rep.id}] Supabase sync (${sbRes?.mode || rep.syncMode}): ${uploadedCnt} rows uploaded (dbCount=${dbCnt}, latest=${sbRes?.maxDate || 'n/a'}).`);
        }

        rec.status = 'ok';
      } catch (err) {
        rec.status = 'error';
        rec.error = err.message;
        logger.log('ERROR', `[${rep.id}] ${rep.name} failed: ${err.message}`);
        try {
          const domInfo = await inspectReportDom(page);
          fs.writeFileSync(path.join(LOG_DIR, `error_${rep.id}.json`), JSON.stringify(domInfo, null, 2), 'utf8');
          await page.screenshot({ path: path.join(LOG_DIR, `error_${rep.id}.png`), fullPage: true });
        } catch {}
      }
      rec.elapsedSec = ((Date.now() - rStart) / 1000).toFixed(2);
      results.push(rec);
    }
  } finally {
    if (browserCtx && !browserCtx.isCdp && browserCtx.context) {
      await browserCtx.context.close().catch(() => {});
    }
  }

  const okCount = results.filter(r => r.status === 'ok').length;
  const elapsedSec = ((Date.now() - tStart) / 1000).toFixed(2);
  logger.writeSummary({
    ok: okCount === results.length,
    timestamp: new Date().toISOString(),
    fromDate: plan.fromDate,
    toDate: plan.toDate,
    zones: plan.zones,
    okCount,
    totalCount: results.length,
    elapsedSec,
    reports: results
  });
  logger.log('INFO', `=== Completed ${okCount}/${results.length} reports in ${elapsedSec}s ===`);
  logger.log('INFO', `Log saved: ${logger.logFile}`);
  logger.log('INFO', 'Click Refresh in Field Pulse Dashboard to view newly loaded data immediately.');
  return okCount === results.length ? 0 : 1;
}

if (require.main === module) {
  run().then(code => { process.exitCode = code; }).catch(err => {
    console.error('[FATAL]', err);
    process.exitCode = 1;
  });
}

module.exports = {
  parseCliArgs,
  loadConfig,
  isoYesterday,
  fmtDDMMYYYY,
  fmtDDMMYYYYDash,
  resolvePlaywright,
  run
};
