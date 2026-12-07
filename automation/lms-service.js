/* Bizom Field Pulse — EZE LMS Dashboard API Connector (WordPress /wp-json/eze/v1)
 * Connects securely using WordPress URL + Application Password stored strictly in local git-ignored .env.
 * Never places WordPress credentials inside browser JavaScript.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const LMS_SYNC_FILE = path.join(DATA_DIR, 'lms_sync.json');
const LMS_REPORT_FILE = path.join(DATA_DIR, 'lms_report.json');

function parseEnvFile(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  for (const raw of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const k = line.slice(0, eq).trim();
    let v = line.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[k] = v;
  }
  return out;
}

function readLmsConfig() {
  const envMerged = {};
  for (const f of [path.join(ROOT_DIR, '.env'), path.join(ROOT_DIR, '.env.local'), path.join(__dirname, '.env')]) {
    Object.assign(envMerged, parseEnvFile(f));
  }
  const wpUrl = String(process.env.EZE_WP_URL || envMerged.EZE_WP_URL || '').trim().replace(/\/+$/, '');
  const wpUser = String(process.env.EZE_WP_USER || envMerged.EZE_WP_USER || '').trim();
  const wpAppPass = String(process.env.EZE_WP_APP_PASSWORD || envMerged.EZE_WP_APP_PASSWORD || '').trim();
  return {
    wpUrl,
    wpUser,
    wpAppPass,
    configured: Boolean(wpUrl),
    hasCredentials: Boolean(wpUrl && wpUser && wpAppPass)
  };
}

function saveLmsEnvConfig(wpUrl, wpUser, wpAppPass) {
  const cleanUrl = String(wpUrl || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[a-zA-Z0-9._-]+(:\d+)?(\/.*)?$/i.test(cleanUrl)) {
    throw new Error('Enter a valid WordPress site URL (e.g. https://yourdomain.com).');
  }
  const cleanUser = String(wpUser || '').trim().replace(/[\r\n]/g, '');
  const cleanPass = String(wpAppPass || '').trim().replace(/[\r\n]/g, '');
  const envPath = path.join(ROOT_DIR, '.env');
  const existing = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8').split(/\r?\n/) : [];
  const filtered = existing.filter(l => !/^\s*(EZE_WP_URL|EZE_WP_USER|EZE_WP_APP_PASSWORD)\s*=/.test(l) && l.trim() !== '');
  filtered.push(`EZE_WP_URL=${cleanUrl}`);
  if (cleanUser) filtered.push(`EZE_WP_USER=${cleanUser}`);
  if (cleanPass) filtered.push(`EZE_WP_APP_PASSWORD=${cleanPass}`);
  fs.writeFileSync(envPath, filtered.join('\n') + '\n', 'utf8');
  return { ok: true, wpUrl: cleanUrl, hasCredentials: Boolean(cleanUser && cleanPass) };
}

function authHeaders(cfg) {
  const h = { 'Accept': 'application/json', 'Content-Type': 'application/json' };
  if (cfg.wpUser && cfg.wpAppPass) {
    const token = Buffer.from(`${cfg.wpUser}:${cfg.wpAppPass}`, 'utf8').toString('base64');
    h['Authorization'] = `Basic ${token}`;
  }
  return h;
}

async function wpJson(cfg, route) {
  const url = `${cfg.wpUrl}/wp-json/eze/v1${route}`;
  const res = await fetch(url, { method: 'GET', headers: authHeaders(cfg) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  if (!res.ok) {
    const msg = json?.message || `WordPress HTTP ${res.status} on ${route}`;
    throw new Error(msg);
  }
  return json;
}

async function syncFromWordPress() {
  const cfg = readLmsConfig();
  if (!cfg.wpUrl) throw new Error('EZE_WP_URL is not configured yet. Click "Connect WordPress LMS" to set your site URL & Application Password.');

  const health = await wpJson(cfg, '/health').catch(e => ({ status: 'error', error: e.message }));
  if (!cfg.hasCredentials) {
    return {
      ok: true,
      partial: true,
      message: 'Public /health reachable. Add WordPress Username + Application Password in .env for /dashboard & /students sync.',
      health,
      syncedAt: new Date().toISOString()
    };
  }

  const [dashboard, courses, wpEnroll, wpProg] = await Promise.all([
    wpJson(cfg, '/dashboard'),
    wpJson(cfg, '/courses?page=1&per_page=50').catch(() => ({ available: false, items: [] })),
    wpJson(cfg, '/enrollments').catch(() => ({ available: false, items: [] })),
    wpJson(cfg, '/progress').catch(() => ({ available: false, items: [] }))
  ]);

  const students = [];
  for (let page = 1; page <= 25; page++) {
    const res = await wpJson(cfg, `/students?page=${page}&per_page=100`);
    const items = Array.isArray(res?.items) ? res.items : [];
    students.push(...items);
    if (items.length < 100) break;
  }

  // Pull recent learning activity heartbeats/sessions from /eze/v1/activity (last 500 events)
  const activityByUser = {};
  for (let page = 1; page <= 5; page++) {
    const act = await wpJson(cfg, `/activity?page=${page}&per_page=100`).catch(() => ({ items: [] }));
    const aItems = Array.isArray(act?.items) ? act.items : [];
    for (const ev of aItems) {
      const uid = String(ev.user_id || '').trim();
      if (!uid) continue;
      if (!activityByUser[uid]) {
        activityByUser[uid] = { events: 0, lastSeen: ev.created_at || '', courseObjects: [] };
      }
      activityByUser[uid].events += 1;
      if (ev.object_id && !activityByUser[uid].courseObjects.includes(String(ev.object_id))) {
        activityByUser[uid].courseObjects.push(String(ev.object_id));
      }
    }
    if (aItems.length < 100) break;
  }

  const progressItems = Array.isArray(wpProg?.items) && wpProg.available !== false
    ? wpProg.items
    : (Array.isArray(wpEnroll?.items) && wpEnroll.available !== false ? wpEnroll.items : []);

  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const snapshot = {
    ok: true,
    wpUrl: cfg.wpUrl,
    syncedAt: new Date().toISOString(),
    health,
    dashboard,
    courses,
    progressAvailableOverRest: progressItems.length > 0,
    progressItems,
    activityByUser,
    studentsCount: students.length,
    students
  };
  fs.writeFileSync(LMS_SYNC_FILE, JSON.stringify(snapshot, null, 2), 'utf8');
  return snapshot;
}

function updateLocalSyncUser(updatedUser) {
  if (!updatedUser || !updatedUser.id || !fs.existsSync(LMS_SYNC_FILE)) return;
  try {
    const snap = JSON.parse(fs.readFileSync(LMS_SYNC_FILE, 'utf8'));
    if (Array.isArray(snap?.students)) {
      const idx = snap.students.findIndex(s => Number(s.id) === Number(updatedUser.id));
      if (idx >= 0) {
        snap.students[idx] = { ...snap.students[idx], ...updatedUser };
        fs.writeFileSync(LMS_SYNC_FILE, JSON.stringify(snap, null, 2), 'utf8');
      }
    }
  } catch (_) {}
}

async function manageWordPressUser(payload = {}) {
  const cfg = readLmsConfig();
  if (!cfg.hasCredentials) {
    throw new Error('WordPress Username + Application Password must be saved in .env to approve or update LMS users.');
  }
  const userId = parseInt(payload.userId, 10);
  if (!Number.isFinite(userId) || userId <= 0) throw new Error('Invalid WordPress userId.');

  const body = {};
  if (['approved', 'pending', 'rejected', 'suspended'].includes(payload.approval_status)) {
    body.approval_status = payload.approval_status;
  }
  if (typeof payload.designation === 'string') body.designation = payload.designation.trim();
  if (typeof payload.department === 'string') body.department = payload.department.trim();
  if (typeof payload.zone === 'string') body.zone = payload.zone.trim();
  if (typeof payload.city === 'string') body.city = payload.city.trim();

  const url = `${cfg.wpUrl}/wp-json/eze/v1/users/${userId}/manage`;
  const res = await fetch(url, {
    method: 'POST',
    headers: authHeaders(cfg),
    body: JSON.stringify(body)
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  if (!res.ok) {
    throw new Error(json?.message || `WordPress HTTP ${res.status} on manage user ${userId}`);
  }
  const userObj = json?.user || json;
  updateLocalSyncUser(userObj);
  return { ok: true, user: userObj };
}

async function bulkManageWordPressUsers(payload = {}) {
  const ids = Array.isArray(payload.userIds) ? payload.userIds.map(x => parseInt(x, 10)).filter(n => Number.isFinite(n) && n > 0) : [];
  const approvalStatus = String(payload.approval_status || '').trim();
  if (!ids.length) throw new Error('Select at least one WordPress user.');
  if (!['approved', 'pending', 'rejected', 'suspended'].includes(approvalStatus)) {
    throw new Error('Invalid bulk approval_status.');
  }
  const updated = [];
  const errors = [];
  for (const userId of ids) {
    try {
      const r = await manageWordPressUser({ userId, approval_status: approvalStatus });
      if (r.user) updated.push(r.user);
    } catch (err) {
      errors.push({ userId, error: err?.message || String(err) });
    }
  }
  return { ok: errors.length === 0, updatedCount: updated.length, updated, errors };
}

function unzipEntries(buf) {
  const entries = new Map();
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocdOffset = i; break; }
  }
  if (eocdOffset < 0) throw new Error('Invalid XLSX archive (missing EOCD)');
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const total = buf.readUInt16LE(eocdOffset + 10);
  let pos = cdOffset;
  for (let i = 0; i < total; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const lhOffset = buf.readUInt32LE(pos + 42);
    const name = buf.toString('utf8', pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;
    if (buf.readUInt32LE(lhOffset) !== 0x04034b50) continue;
    const lNameLen = buf.readUInt16LE(lhOffset + 26);
    const lExtraLen = buf.readUInt16LE(lhOffset + 28);
    const dataStart = lhOffset + 30 + lNameLen + lExtraLen;
    const compData = buf.subarray(dataStart, dataStart + compSize);
    const raw = method === 8 ? zlib.inflateRawSync(compData) : compData;
    entries.set(name, raw.toString('utf8'));
  }
  return entries;
}

function decodeXmlEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

function colRefToIndex(ref) {
  const letters = String(ref || '').replace(/\d+/g, '').toUpperCase();
  let n = 0;
  for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
  return Math.max(0, n - 1);
}

function parseLmsXlsxBase64(base64Str) {
  const cleanB64 = String(base64Str || '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleanB64) throw new Error('Empty XLSX upload.');
  const buf = Buffer.from(cleanB64, 'base64');
  const entries = unzipEntries(buf);

  const shared = [];
  const ssXml = entries.get('xl/sharedStrings.xml');
  if (ssXml) {
    const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
    let m;
    while ((m = siRe.exec(ssXml)) !== null) {
      const texts = [];
      const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
      let tm;
      while ((tm = tRe.exec(m[1])) !== null) texts.push(decodeXmlEntities(tm[1]));
      shared.push(texts.join(''));
    }
  }

  const sheetXml = entries.get('xl/worksheets/sheet1.xml')
    || [...entries.entries()].find(([k]) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))?.[1];
  if (!sheetXml) throw new Error('Could not find worksheet XML inside XLSX.');

  const matrix = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/gi;
  let rm;
  while ((rm = rowRe.exec(sheetXml)) !== null) {
    const rowArr = [];
    const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/gi;
    let cm;
    while ((cm = cellRe.exec(rm[1])) !== null) {
      const attrs = cm[1];
      const inner = cm[2];
      const rMatch = attrs.match(/\br=["']([A-Z]+\d+)["']/i);
      const tMatch = attrs.match(/\bt=["']([^"']+)["']/i);
      const cIdx = rMatch ? colRefToIndex(rMatch[1]) : rowArr.length;
      const cType = tMatch ? tMatch[1] : '';
      let val = '';
      if (cType === 'inlineStr') {
        const tm = inner.match(/<t\b[^>]*>([\s\S]*?)<\/t>/i);
        val = tm ? decodeXmlEntities(tm[1]) : '';
      } else {
        const vm = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i);
        if (vm) {
          val = cType === 's' ? (shared[parseInt(vm[1], 10)] ?? '') : decodeXmlEntities(vm[1]);
        }
      }
      rowArr[cIdx] = val;
    }
    if (rowArr.some(x => x !== undefined && String(x).trim() !== '')) matrix.push(rowArr);
  }
  if (matrix.length < 2) return { ok: true, rows: [] };
  const headers = matrix[0].map(h => String(h || '').trim());
  const rows = [];
  for (let i = 1; i < matrix.length; i++) {
    const obj = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = matrix[i][idx] !== undefined ? String(matrix[i][idx]) : '';
    });
    rows.push(obj);
  }
  return { ok: true, headers, rows };
}

function saveReportSnapshot(payload = {}) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const snapshot = {
    ok: true,
    savedAt: new Date().toISOString(),
    sourceFile: String(payload.sourceFile || 'LMS-Report.csv'),
    reportKind: String(payload.reportKind || 'lms_report'),
    rows: Array.isArray(payload.rows) ? payload.rows : []
  };
  fs.writeFileSync(LMS_REPORT_FILE, JSON.stringify(snapshot, null, 2), 'utf8');
  return { ok: true, savedAt: snapshot.savedAt, count: snapshot.rows.length };
}

function getStatus() {
  const cfg = readLmsConfig();
  return {
    ok: true,
    configured: cfg.configured,
    hasCredentials: cfg.hasCredentials,
    wpUrl: cfg.wpUrl,
    hasSavedSync: fs.existsSync(LMS_SYNC_FILE),
    hasSavedReport: fs.existsSync(LMS_REPORT_FILE)
  };
}

module.exports = {
  readLmsConfig,
  saveLmsEnvConfig,
  syncFromWordPress,
  manageWordPressUser,
  bulkManageWordPressUsers,
  parseLmsXlsxBase64,
  saveReportSnapshot,
  getStatus
};

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.includes('--status')) {
    process.stdout.write(JSON.stringify(getStatus()));
    process.exit(0);
  }
  let stdinData = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => { stdinData += chunk; });
  process.stdin.on('end', async () => {
    try {
      const payload = stdinData.trim() ? JSON.parse(stdinData) : {};
      let res;
      if (args.includes('--save-config')) {
        res = saveLmsEnvConfig(payload.wpUrl, payload.wpUser, payload.wpAppPass);
      } else if (args.includes('--sync')) {
        res = await syncFromWordPress();
      } else if (args.includes('--manage-user')) {
        res = await manageWordPressUser(payload);
      } else if (args.includes('--bulk-manage')) {
        res = await bulkManageWordPressUsers(payload);
      } else if (args.includes('--parse-xlsx')) {
        res = parseLmsXlsxBase64(payload.base64);
      } else if (args.includes('--save-report')) {
        res = saveReportSnapshot(payload);
      } else {
        res = getStatus();
      }
      process.stdout.write(JSON.stringify(res));
    } catch (err) {
      process.stdout.write(JSON.stringify({ ok: false, error: err?.message || String(err) }));
      process.exitCode = 1;
    }
  });
}
