/* Bizom Field Pulse — EZE LMS Management Console (Mirrors WordPress Plugin v2.2.0)
 * Tabs: Overview | Employee Management | Approvals & Accounts (Bulk) | Reports & Exports (.xlsx/.csv) | Connection & Status
 * Combines live WordPress /wp-json/eze/v1 data with uploaded LMS Report (.xlsx/.csv) & Bizom field compliance.
 */
(function () {
  'use strict';

  const LMS_STORAGE_KEY = 'bizom-field-pulse-lms-v1';
  const APPROVAL_ORDER = { pending: 0, not_configured: 1, rejected: 2, suspended: 3, approved: 4 };

  const lmsState = {
    status: { configured: false, hasCredentials: false, wpUrl: '', hasSavedSync: false, hasSavedReport: false },
    wpSync: null,
    reportRows: [],
    reportMeta: { sourceFile: '', reportKind: '', savedAt: '' },
    mergedRecords: [],
    activeTab: 'overview', // overview | employees | approvals | reports | settings
    filterSearch: '',
    filterDesignation: 'all',
    filterZone: 'all',
    filterApproval: 'all',
    filterCourseStatus: 'all',
    filterProgress: 'all',
    perPage: 50,
    page: 1,
    selectedIds: new Set()
  };

  function el(id) {
    return document.getElementById(id);
  }

  function safeHtml(str) {
    if (typeof window.esc === 'function') return window.esc(str);
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function normKey(v) {
    return String(v == null ? '' : v).trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function normText(v) {
    return String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, ' ');
  }

  function pickCol(row, ...names) {
    if (!row) return '';
    const map = new Map();
    for (const k of Object.keys(row)) map.set(normText(k), row[k]);
    for (const n of names) {
      const hit = map.get(normText(n));
      if (hit != null && String(hit).trim() !== '') return String(hit).trim();
    }
    return '';
  }

  function normalizeApproval(raw) {
    const s = normText(raw).replace(/\s+/g, '_');
    if (['approved', 'active'].includes(s)) return 'approved';
    if (['pending'].includes(s)) return 'pending';
    if (['rejected', 'disapproved'].includes(s)) return 'rejected';
    if (['suspended', 'inactive'].includes(s)) return 'suspended';
    return 'not_configured';
  }

  function normalizeCourseStatus(raw, enrolledFlag, pct) {
    const s = normText(raw);
    if (s === 'not pass') return pct > 0 ? 'started' : (enrolledFlag ? 'enrolled' : 'not_enrolled');
    if (/pass|finish|complet/.test(s) || (pct !== null && pct >= 100)) return 'finished';
    if (/start|in progress/.test(s) || (pct !== null && pct > 0)) return 'started';
    if (/fail/.test(s)) return 'failed';
    if (/enrol|purchas/.test(s) || /^yes$/i.test(String(enrolledFlag || '').trim())) return 'enrolled';
    return 'not_enrolled';
  }

  function parseLmsRowsFromObjects(rawRows) {
    const parsed = [];
    for (const r of rawRows || []) {
      const username = pickCol(r, 'Username', 'user_login');
      const name = pickCol(r, 'Name', 'Employee Name', 'display_name');
      const email = pickCol(r, 'Email', 'user_email');
      if (!username && !name && !email) continue;

      const pctCol = pickCol(r, 'Progress %', 'Lesson Progress %', 'progress_percent');
      const rawFrac = pickCol(r, 'Progress');
      let progressPct = null;
      if (pctCol && pctCol.toUpperCase() !== 'NA') {
        const n = Number(pctCol.replace(/%/g, '').trim());
        if (Number.isFinite(n)) progressPct = n > 0 && n <= 1 && !pctCol.includes('%') ? Math.round(n * 100) : Math.round(n);
      } else if (rawFrac && rawFrac.toUpperCase() !== 'NA') {
        const n = Number(rawFrac.replace(/%/g, '').trim());
        if (Number.isFinite(n)) progressPct = n <= 1 ? Math.round(n * 100) : Math.round(n);
      }

      const enrolledFlag = pickCol(r, 'Enrolled', 'enrolled');
      const enrolledDate = pickCol(r, 'Enrolled Date', 'Enrolled At', 'enrolled_at');
      const rawStatus = pickCol(r, 'Course Status', 'LearnPress Status', 'status');
      const acctStatus = pickCol(r, 'Account Status', 'EZE Approval Status', 'approval_status');

      const lessonsDone = pickCol(r, 'Lessons Completed', 'items_completed');
      const lessonsTotal = pickCol(r, 'Total Lessons', 'items_total');
      const quizzesDone = pickCol(r, 'Quizzes Completed', 'quizzes_completed');
      const quizzesTotal = pickCol(r, 'Total Quizzes', 'quizzes_total');

      parsed.push({
        source: 'report',
        userId: Number(pickCol(r, 'User ID', 'user_id')) || null,
        username,
        name: name || username,
        email,
        registered: pickCol(r, 'Register', 'Registered', 'registered'),
        designation: pickCol(r, 'Designation', 'designation'),
        department: pickCol(r, 'Department', 'department'),
        zone: pickCol(r, 'Zone', 'zone'),
        city: pickCol(r, 'City', 'city'),
        accountStatusText: /inactive/i.test(acctStatus) ? 'Inactive' : 'Active',
        approvalStatus: normalizeApproval(acctStatus),
        enrolled: /^yes$/i.test(enrolledFlag) || Boolean(rawStatus && rawStatus !== 'Not Pass') || (progressPct !== null && progressPct > 0),
        enrolledDate: enrolledDate && enrolledDate !== 'NA' ? enrolledDate : '',
        progressPct,
        courseStatus: normalizeCourseStatus(rawStatus, /^yes$/i.test(enrolledFlag), progressPct),
        rawCourseStatus: rawStatus || '',
        lessonsDone: lessonsDone ? Number(lessonsDone) : null,
        lessonsTotal: lessonsTotal ? Number(lessonsTotal) : null,
        quizzesDone: quizzesDone ? Number(quizzesDone) : null,
        quizzesTotal: quizzesTotal ? Number(quizzesTotal) : null,
        lessonsLabel: (lessonsDone || lessonsTotal) ? `${lessonsDone || 0}/${lessonsTotal || 0}` : '',
        quizzesLabel: (quizzesDone || quizzesTotal) ? `${quizzesDone || 0}/${quizzesTotal || 0}` : ''
      });
    }
    return parsed;
  }

  function buildFieldMatchIndex() {
    const byKey = new Map();
    const appState = window.FieldPulseApp?.getState?.() || (typeof window.state !== 'undefined' ? window.state : null);
    const appModel = window.FieldPulseApp?.getModel?.() || (typeof window.model !== 'undefined' ? window.model : null);
    if (!appState && !appModel) return byKey;

    const addMatch = (k, rec) => {
      if (!k) return;
      const existing = byKey.get(k);
      if (!existing || (!existing.perf && rec.perf)) byKey.set(k, rec);
    };

    const perfMap = new Map();
    const dailyByIdentity = new Map();
    if (Array.isArray(appModel?.daily)) {
      for (const d of appModel.daily) {
        const uk = normKey(d._user);
        const nk = normKey(d._name);
        const cur = perfMap.get(uk) || perfMap.get(nk) || { days: 0, goodDays: 0, orders: 0, scoreSum: 0 };
        cur.days += 1;
        if (['Good', 'Excellent'].includes(d._compliance)) cur.goodDays += 1;
        cur.orders += (d._orderReportAmount || 0);
        if (typeof d._ratingScore === 'number') cur.scoreSum += d._ratingScore;
        if (uk) { perfMap.set(uk, cur); if (!dailyByIdentity.has(uk)) dailyByIdentity.set(uk, d); }
        if (nk) { perfMap.set(nk, cur); if (!dailyByIdentity.has(nk)) dailyByIdentity.set(nk, d); }
      }
    }

    for (const d of dailyByIdentity.values()) {
      const entry = {
        channel: 'Secondary GT',
        name: d._name || d._user,
        userId: d._user || '',
        zone: d._zone || '',
        designation: d._designation || '',
        zsm: d._zsm || '',
        perf: perfMap.get(normKey(d._user)) || perfMap.get(normKey(d._name)) || null
      };
      addMatch(normKey(d._user), entry);
      addMatch(normKey(d._name), entry);
    }

    for (const emp of (appState?.employeeDetails || [])) {
      const name = String(emp.Employee || emp.Name || '').trim();
      const userId = String(emp['Bizom User Name'] || emp.Login_ID || emp.User_ID || emp.Employee_Code || '').trim();
      const entry = {
        channel: 'Secondary GT',
        name,
        userId,
        zone: emp.Zone || '',
        designation: emp.Designation || '',
        zsm: emp.ZSM || '',
        perf: perfMap.get(normKey(userId)) || perfMap.get(normKey(name)) || null
      };
      addMatch(normKey(userId), entry);
      addMatch(normKey(name), entry);
    }

    for (const efe of (appState?.efeEmployees || [])) {
      const name = String(efe['Name of the Employee'] || efe['EFE Name'] || efe.Name || '').trim();
      const userId = String(efe['EFE Code'] || efe['EFE User ID'] || efe['User ID'] || efe.Username || '').trim();
      const email = String(efe['email id'] || efe.Email || '').trim().toLowerCase();
      const entry = {
        channel: 'Tertiary GT (EFE)',
        name: name || userId,
        userId,
        zone: efe.Zone || '',
        designation: efe.Designation || 'EFE Promoter',
        zsm: efe['RSM / ZSM'] || efe.ZSM || '',
        perf: perfMap.get(normKey(userId)) || perfMap.get(normKey(name)) || null
      };
      addMatch(normKey(userId), entry);
      addMatch(normKey(name), entry);
      if (email) addMatch(normKey(email), entry);
    }
    return byKey;
  }

  function mergeLmsDatasets() {
    const map = new Map();
    const keyFor = r => normKey(r.username) || normKey(r.email) || normKey(r.name);

    const wpStudents = Array.isArray(lmsState.wpSync?.students) ? lmsState.wpSync.students : [];
    const actMap = lmsState.wpSync?.activityByUser || {};
    const restProgMap = new Map();
    if (Array.isArray(lmsState.wpSync?.progressItems)) {
      for (const p of lmsState.wpSync.progressItems) {
        if (p?.user_id) restProgMap.set(Number(p.user_id), p);
      }
    }
    for (const s of wpStudents) {
      const rp = restProgMap.get(Number(s.id));
      const act = actMap[String(s.id)] || null;
      const pct = rp && rp.progress_available && rp.progress_percent !== null ? Math.round(Number(rp.progress_percent)) : null;
      const cStatus = rp
        ? normalizeCourseStatus(rp.status, true, pct)
        : (act && act.courseObjects?.includes('22891') ? 'started' : 'not_enrolled');
      const rec = {
        source: 'wordpress',
        userId: s.id || null,
        username: s.username || '',
        name: s.name || s.username || '',
        email: s.email || '',
        registered: s.registered || '',
        roles: s.roles || [],
        designation: s.designation || '',
        department: s.department || '',
        zone: s.zone || '',
        city: s.city || '',
        accountStatusText: 'Active',
        approvalStatus: normalizeApproval(s.approval_status),
        enrolled: Boolean(rp) || Boolean(act && act.courseObjects?.includes('22891')),
        enrolledDate: rp?.enrolled_at || '',
        progressPct: pct,
        courseStatus: cStatus,
        rawCourseStatus: rp?.status || (act ? 'WP Activity Recorded' : ''),
        lessonsDone: rp?.lessons_completed ?? null,
        lessonsTotal: rp?.lessons_total ?? null,
        quizzesDone: rp?.quizzes_completed ?? null,
        quizzesTotal: rp?.quizzes_total ?? null,
        lessonsLabel: rp && rp.lessons_total != null ? `${rp.lessons_completed || 0}/${rp.lessons_total}` : (act ? `${act.events} events` : ''),
        quizzesLabel: rp && rp.quizzes_total != null ? `${rp.quizzes_completed || 0}/${rp.quizzes_total}` : (act?.lastSeen ? `Last: ${act.lastSeen.slice(0, 10)}` : '')
      };
      const k = keyFor(rec);
      if (k) map.set(k, rec);
    }

    for (const rep of lmsState.reportRows || []) {
      const k = keyFor(rep);
      if (!k) continue;
      const prev = map.get(k);
      if (prev) {
        map.set(k, {
          ...prev,
          source: 'both',
          name: rep.name || prev.name,
          designation: prev.designation || rep.designation,
          department: prev.department || rep.department,
          zone: prev.zone || rep.zone,
          city: prev.city || rep.city,
          accountStatusText: rep.accountStatusText || prev.accountStatusText,
          approvalStatus: prev.approvalStatus !== 'not_configured' ? prev.approvalStatus : rep.approvalStatus,
          enrolled: rep.enrolled,
          enrolledDate: rep.enrolledDate || prev.enrolledDate,
          progressPct: rep.progressPct !== null ? rep.progressPct : prev.progressPct,
          courseStatus: rep.courseStatus,
          rawCourseStatus: rep.rawCourseStatus,
          lessonsDone: rep.lessonsDone ?? prev.lessonsDone,
          lessonsTotal: rep.lessonsTotal ?? prev.lessonsTotal,
          quizzesDone: rep.quizzesDone ?? prev.quizzesDone,
          quizzesTotal: rep.quizzesTotal ?? prev.quizzesTotal,
          lessonsLabel: rep.lessonsLabel || prev.lessonsLabel,
          quizzesLabel: rep.quizzesLabel || prev.quizzesLabel
        });
      } else {
        map.set(k, { ...rep });
      }
    }

    const fieldIndex = buildFieldMatchIndex();
    const out = [];
    for (const rec of map.values()) {
      const match = fieldIndex.get(normKey(rec.username))
        || fieldIndex.get(normKey(rec.name))
        || fieldIndex.get(normKey(rec.email))
        || null;
      out.push({
        ...rec,
        effectiveZone: rec.zone || match?.zone || '',
        effectiveDesignation: rec.designation || match?.designation || '',
        fieldMatch: match
      });
    }

    lmsState.mergedRecords = out;
  }

  function saveLocalCache() {
    try {
      window.localStorage?.setItem(LMS_STORAGE_KEY, JSON.stringify({
        reportRows: lmsState.reportRows,
        reportMeta: lmsState.reportMeta
      }));
    } catch (_) {}
  }

  function loadLocalCache() {
    try {
      const raw = window.localStorage?.getItem(LMS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.reportRows)) {
        lmsState.reportRows = parsed.reportRows;
        lmsState.reportMeta = parsed.reportMeta || {};
      }
    } catch (_) {}
  }

  async function hydrateFromServerData() {
    try {
      const stRes = await fetch('/api/lms-status', { cache: 'no-store' });
      if (stRes.ok) lmsState.status = await stRes.json();
    } catch (_) {}

    if (lmsState.status.hasSavedSync) {
      try {
        const r = await fetch('data/lms_sync.json', { cache: 'no-store' });
        if (r.ok) lmsState.wpSync = await r.json();
      } catch (_) {}
    }
    if (lmsState.status.hasSavedReport) {
      try {
        const r = await fetch('data/lms_report.json', { cache: 'no-store' });
        if (r.ok) {
          const rep = await r.json();
          if (Array.isArray(rep?.rows) && rep.rows.length) {
            lmsState.reportRows = rep.rows;
            lmsState.reportMeta = { sourceFile: rep.sourceFile, reportKind: rep.reportKind, savedAt: rep.savedAt };
            saveLocalCache();
          }
        }
      } catch (_) {}
    }
    mergeLmsDatasets();
    renderLmsView();
  }

  function filteredLmsRows(sortMode = 'default') {
    const q = normText(lmsState.filterSearch);
    const desig = lmsState.filterDesignation;
    const z = lmsState.filterZone;
    const ap = lmsState.filterApproval;
    const cs = lmsState.filterCourseStatus;
    const pr = lmsState.filterProgress;

    const list = lmsState.mergedRecords.filter(r => {
      if (desig !== 'all' && normText(r.effectiveDesignation) !== normText(desig)) return false;
      if (z !== 'all' && normText(r.effectiveZone) !== normText(z)) return false;
      if (ap !== 'all' && r.approvalStatus !== ap) return false;
      if (cs !== 'all' && r.courseStatus !== cs) return false;
      if (pr === 'zero' && (r.progressPct ?? 0) > 0) return false;
      if (pr === 'partial' && ((r.progressPct ?? 0) <= 0 || (r.progressPct ?? 0) >= 100)) return false;
      if (pr === 'complete' && (r.progressPct ?? 0) < 100) return false;
      if (q) {
        const hay = [r.name, r.username, r.email, r.effectiveDesignation, r.department, r.effectiveZone, r.city, r.fieldMatch?.name, r.fieldMatch?.zsm].map(normText).join(' ');
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortMode === 'approval') {
      list.sort((a, b) => {
        const pa = APPROVAL_ORDER[a.approvalStatus] ?? 1;
        const pb = APPROVAL_ORDER[b.approvalStatus] ?? 1;
        if (pa !== pb) return pa - pb;
        return String(a.name).localeCompare(String(b.name));
      });
    } else {
      list.sort((a, b) => {
        const pa = a.progressPct ?? -1;
        const pb = b.progressPct ?? -1;
        if (pb !== pa) return pb - pa;
        const oa = APPROVAL_ORDER[a.approvalStatus] ?? 1;
        const ob = APPROVAL_ORDER[b.approvalStatus] ?? 1;
        if (oa !== ob) return oa - ob;
        return String(a.name).localeCompare(String(b.name));
      });
    }
    return list;
  }

  function renderStatusChip(status) {
    const labels = {
      approved: ['Approved', 'pass'],
      pending: ['Pending', 'grace'],
      rejected: ['Rejected', 'fail'],
      suspended: ['Suspended', 'fail'],
      not_configured: ['Needs Review', 'review']
    };
    const [txt, cls] = labels[status] || ['Unknown', 'data'];
    return `<span class="status ${cls}">${safeHtml(txt)}</span>`;
  }

  function renderCourseBadge(status) {
    const labels = {
      finished: ['Passed / Finished', 'pass'],
      started: ['In Progress', 'grace'],
      enrolled: ['Enrolled (0%)', 'data'],
      failed: ['Failed', 'fail'],
      not_enrolled: ['Not Enrolled', 'absent']
    };
    const [txt, cls] = labels[status] || [status, 'data'];
    return `<span class="status ${cls}">${safeHtml(txt)}</span>`;
  }

  function switchLmsTab(tabName) {
    lmsState.activeTab = tabName || 'overview';
    lmsState.page = 1;
    document.querySelectorAll('[data-lms-tab]').forEach(b => {
      b.classList.toggle('active', b.dataset.lmsTab === lmsState.activeTab);
    });
    document.querySelectorAll('.lms-pane').forEach(p => {
      p.classList.toggle('hidden', p.id !== `lms-pane-${lmsState.activeTab}`);
    });
    renderLmsView();
  }

  function updateFilterDropdowns() {
    const zoneSel = el('lmsZoneFilter');
    if (zoneSel) {
      const cur = zoneSel.value || 'all';
      const zones = [...new Set(lmsState.mergedRecords.map(r => r.effectiveZone).filter(Boolean))].sort();
      zoneSel.innerHTML = `<option value="all">All Zones</option>` + zones.map(z => `<option value="${safeHtml(z)}">${safeHtml(z)}</option>`).join('');
      zoneSel.value = zones.includes(cur) ? cur : 'all';
      lmsState.filterZone = zoneSel.value;
    }
    const desigSel = el('lmsDesigFilter');
    if (desigSel) {
      const cur = desigSel.value || 'all';
      const desigs = [...new Set(lmsState.mergedRecords.map(r => r.effectiveDesignation).filter(Boolean))].sort();
      desigSel.innerHTML = `<option value="all">All Designations</option>` + desigs.map(d => `<option value="${safeHtml(d)}">${safeHtml(d)}</option>`).join('');
      desigSel.value = desigs.includes(cur) ? cur : 'all';
      lmsState.filterDesignation = desigSel.value;
    }
  }

  function renderOverviewPane(rows) {
    const counts = { approved: 0, pending: 0, not_configured: 0, rejected: 0, suspended: 0 };
    rows.forEach(r => { counts[r.approvalStatus] = (counts[r.approvalStatus] || 0) + 1; });
    const tot = rows.length || 1;
    const rejSusp = counts.rejected + counts.suspended;

    const enrolled = rows.filter(r => r.enrolled);
    const started = rows.filter(r => r.courseStatus === 'started');
    const finished = rows.filter(r => r.courseStatus === 'finished');
    const zeroProg = rows.filter(r => r.enrolled && (r.progressPct ?? 0) === 0);
    const completeProg = rows.filter(r => (r.progressPct ?? 0) >= 100);
    const withPct = enrolled.filter(r => typeof r.progressPct === 'number');
    const avgPct = withPct.length ? Math.round(withPct.reduce((s, r) => s + r.progressPct, 0) / withPct.length) : 0;
    const fieldMatched = rows.filter(r => r.fieldMatch).length;
    const eventsToday = lmsState.wpSync?.dashboard?.learning_events_today ?? '—';

    if (el('lmsOverviewApprovalCards')) {
      el('lmsOverviewApprovalCards').innerHTML = `
        <button type="button" class="lms-drill-card" data-drill-tab="approvals" data-drill-approval="approved">
          <small>Approved · view records</small>
          <strong style="color:#059669">${counts.approved.toLocaleString()}</strong>
          <span>Access approved</span>
        </button>
        <button type="button" class="lms-drill-card" data-drill-tab="approvals" data-drill-approval="pending">
          <small>Pending · view queue</small>
          <strong style="color:#d97706">${counts.pending.toLocaleString()}</strong>
          <span>Awaiting decision</span>
        </button>
        <button type="button" class="lms-drill-card" data-drill-tab="approvals" data-drill-approval="not_configured">
          <small>Needs review · view records</small>
          <strong style="color:#b45309">${counts.not_configured.toLocaleString()}</strong>
          <span>Legacy accounts without EZE status</span>
        </button>
        <button type="button" class="lms-drill-card" data-drill-tab="approvals" data-drill-approval="rejected">
          <small>Rejected / suspended</small>
          <strong style="color:#dc2626">${rejSusp.toLocaleString()}</strong>
          <span>Restricted in EZE workflow</span>
        </button>`;
    }

    if (el('lmsOverviewBars')) {
      const bars = [
        ['Approved', counts.approved, '#10b981'],
        ['Pending', counts.pending, '#f59e0b'],
        ['Needs Review', counts.not_configured, '#f97316'],
        ['Rejected / Suspended', rejSusp, '#ef4444']
      ];
      el('lmsOverviewBars').innerHTML = bars.map(([lbl, cnt, col]) => {
        const pct = Math.round((cnt / tot) * 100);
        return `<div class="lms-dist-row">
          <span class="lms-dist-lbl">${safeHtml(lbl)}</span>
          <div class="lms-prog-track"><div class="lms-prog-fill" style="width:${pct}%;background:${col}"></div></div>
          <strong>${cnt} (${pct}%)</strong>
        </div>`;
      }).join('');
    }

    if (el('lmsOverviewCourseCards')) {
      el('lmsOverviewCourseCards').innerHTML = `
        <button type="button" class="lms-drill-card" data-drill-tab="reports" data-drill-cs="enrolled">
          <small>Enrolled · Course 1</small>
          <strong>${enrolled.length.toLocaleString()}</strong>
          <span>Click to view Course 1 report</span>
        </button>
        <button type="button" class="lms-drill-card" data-drill-tab="reports" data-drill-cs="started">
          <small>Started / In Progress</small>
          <strong style="color:#2563eb">${started.length.toLocaleString()}</strong>
          <span>Avg Lesson Progress: ${avgPct}%</span>
        </button>
        <button type="button" class="lms-drill-card" data-drill-tab="reports" data-drill-cs="finished">
          <small>Passed / Finished</small>
          <strong style="color:#059669">${finished.length.toLocaleString()}</strong>
          <span>${completeProg.length} at 100% · ${zeroProg.length} at 0%</span>
        </button>
        <button type="button" class="lms-drill-card" data-drill-tab="employees" data-drill-approval="all">
          <small>Matched to Bizom Field</small>
          <strong style="color:#0f766e">${fieldMatched.toLocaleString()}</strong>
          <span>Events today (WP): ${safeHtml(eventsToday)}</span>
        </button>`;
    }
  }

  function renderEmployeesPane(rows) {
    const tbl = el('lmsEmployeesTable');
    if (!tbl) return;
    if (!rows.length) {
      tbl.innerHTML = '<tbody><tr><td colspan="7" style="text-align:center;padding:28px;color:#64748b;">No employees match the current filters.</td></tr></tbody>';
      return;
    }
    const canManage = Boolean(lmsState.status.hasCredentials);
    const head = '<thead><tr><th>Employee</th><th>Username</th><th>Designation &amp; Dept</th><th>Zone &amp; City</th><th>Approval</th><th>Bizom Field Match</th><th>Manage / Contact</th></tr></thead>';
    const body = rows.slice(0, lmsState.perPage).map(r => {
      const fm = r.fieldMatch;
      const fmHtml = fm
        ? `<div class="strong-cell">${safeHtml(fm.channel)}</div><div class="muted">${safeHtml(fm.userId || fm.name)}${fm.perf ? ` · ${fm.perf.goodDays}/${fm.perf.days} compliant · ₹${Math.round(fm.perf.orders).toLocaleString('en-IN')}` : ''}</div>`
        : '<span class="muted">Not in field CSV</span>';
      const mailBtn = r.email ? `<a class="gem-mini-btn" href="mailto:${safeHtml(r.email)}?subject=${encodeURIComponent('EZE LMS Training & Access')}">✉ Mail</a>` : '';
      const editBtn = canManage && r.userId ? `<button type="button" class="gem-mini-btn" data-lms-edit="${r.userId}">✎ Edit WP</button>` : '';
      return `<tr>
        <td><div class="strong-cell">${safeHtml(r.name)}</div><div class="muted">${safeHtml(r.email || '—')}</div></td>
        <td><code>${safeHtml(r.username || '—')}</code></td>
        <td><div>${safeHtml(r.effectiveDesignation || '—')}</div><div class="muted">${safeHtml(r.department || '—')}</div></td>
        <td><div>${safeHtml(r.effectiveZone || '—')}</div><div class="muted">${safeHtml(r.city || '—')}</div></td>
        <td>${renderStatusChip(r.approvalStatus)}</td>
        <td>${fmHtml}</td>
        <td><div class="lms-row-actions">${editBtn}${mailBtn || '<span class="muted">—</span>'}</div></td>
      </tr>`;
    }).join('');
    tbl.innerHTML = `${head}<tbody>${body}</tbody>`;
  }

  function renderApprovalsPane(rows) {
    const tbl = el('lmsApprovalsTable');
    if (!tbl) return;
    if (!rows.length) {
      tbl.innerHTML = '<tbody><tr><td colspan="7" style="text-align:center;padding:28px;color:#64748b;">No employees match the current filters.</td></tr></tbody>';
      return;
    }
    const canManage = Boolean(lmsState.status.hasCredentials);
    const pageRows = rows.slice(0, lmsState.perPage);
    const allChecked = pageRows.length > 0 && pageRows.every(r => r.userId && lmsState.selectedIds.has(Number(r.userId)));

    const head = `<thead><tr>
      <th><input type="checkbox" id="lmsSelectAllApprovals" ${allChecked ? 'checked' : ''} aria-label="Select all visible rows"></th>
      <th>Employee</th><th>Username</th><th>Designation &amp; Zone</th><th>Approval Status</th><th>Account</th><th>WordPress Actions</th>
    </tr></thead>`;
    const body = pageRows.map(r => {
      const uid = Number(r.userId || 0);
      const checked = uid && lmsState.selectedIds.has(uid) ? 'checked' : '';
      const actBtns = canManage && uid
        ? `<div class="lms-row-actions">
            ${r.approvalStatus !== 'approved' ? `<button type="button" class="gem-mini-btn" data-lms-act="approved" data-lms-uid="${uid}">✓ Approve</button>` : ''}
            ${r.approvalStatus !== 'pending' ? `<button type="button" class="gem-mini-btn" data-lms-act="pending" data-lms-uid="${uid}">↺ Pending</button>` : ''}
            ${r.approvalStatus !== 'rejected' ? `<button type="button" class="gem-mini-btn" style="color:#b91c1c;" data-lms-act="rejected" data-lms-uid="${uid}">✕ Reject</button>` : ''}
            ${r.approvalStatus !== 'suspended' ? `<button type="button" class="gem-mini-btn" data-lms-act="suspended" data-lms-uid="${uid}">⏸ Suspend</button>` : ''}
          </div>`
        : '<span class="muted">Connect WP API</span>';
      return `<tr>
        <td>${uid ? `<input type="checkbox" class="lms-row-chk" data-uid="${uid}" ${checked}>` : ''}</td>
        <td><div class="strong-cell">${safeHtml(r.name)}</div><div class="muted">${safeHtml(r.email || '—')}</div></td>
        <td><code>${safeHtml(r.username || '—')}</code></td>
        <td><div>${safeHtml(r.effectiveDesignation || '—')}</div><div class="muted">${safeHtml(r.effectiveZone || '—')}</div></td>
        <td>${renderStatusChip(r.approvalStatus)}</td>
        <td><span class="status ${r.accountStatusText === 'Inactive' ? 'fail' : 'data'}">${safeHtml(r.accountStatusText)}</span></td>
        <td>${actBtns}</td>
      </tr>`;
    }).join('');
    tbl.innerHTML = `${head}<tbody>${body}</tbody>`;

    if (el('lmsBulkCountTag')) {
      el('lmsBulkCountTag').textContent = `${lmsState.selectedIds.size} selected`;
    }
  }

  function renderReportsPane(rows) {
    const tbl = el('lmsTable');
    if (!tbl) return;
    const total = rows.length;
    const pageCount = Math.max(1, Math.ceil(total / lmsState.perPage));
    if (lmsState.page > pageCount) lmsState.page = pageCount;
    const startIdx = (lmsState.page - 1) * lmsState.perPage;
    const pageRows = rows.slice(startIdx, startIdx + lmsState.perPage);

    if (el('lmsPageInfo')) {
      el('lmsPageInfo').textContent = total
        ? `Showing ${startIdx + 1}–${Math.min(startIdx + lmsState.perPage, total)} of ${total} · Page ${lmsState.page} / ${pageCount}`
        : '0 rows';
    }
    if (el('lmsPrevPageBtn')) el('lmsPrevPageBtn').disabled = lmsState.page <= 1;
    if (el('lmsNextPageBtn')) el('lmsNextPageBtn').disabled = lmsState.page >= pageCount;

    if (!pageRows.length) {
      tbl.innerHTML = '<tbody><tr><td colspan="9" style="text-align:center;padding:30px;color:#64748b;">No EZE LMS records match current filters.</td></tr></tbody>';
      return;
    }

    const canManageWp = Boolean(lmsState.status.hasCredentials);
    const headHtml = '<thead><tr><th>Learner / Username</th><th>Designation &amp; Zone</th><th>Approval</th><th>Course 1 Status</th><th>Lesson Progress</th><th>Lessons / Quizzes</th><th>Enrolled</th><th>Bizom Field Match &amp; Score</th><th>Actions</th></tr></thead>';
    const bodyHtml = pageRows.map(r => {
      const pct = typeof r.progressPct === 'number' ? Math.max(0, Math.min(100, r.progressPct)) : null;
      const progBar = pct !== null
        ? `<div class="lms-prog-wrap"><div class="lms-prog-track"><div class="lms-prog-fill" style="width:${pct}%"></div></div><span>${pct}%</span></div>`
        : '<span class="muted">—</span>';

      const fm = r.fieldMatch;
      const fieldHtml = fm
        ? `<div class="strong-cell">${safeHtml(fm.channel)}</div><div class="muted">${safeHtml(fm.userId || fm.name)}${fm.perf ? ` · ${fm.perf.goodDays}/${fm.perf.days} compliant · ₹${Math.round(fm.perf.orders).toLocaleString('en-IN')}` : ''}</div>`
        : '<span class="muted">Not in field CSV</span>';

      const actBtns = canManageWp && r.userId
        ? `<div class="lms-row-actions">
            ${r.approvalStatus !== 'approved' ? `<button type="button" class="gem-mini-btn" data-lms-act="approved" data-lms-uid="${r.userId}">✓ Approve</button>` : `<button type="button" class="gem-mini-btn" data-lms-act="pending" data-lms-uid="${r.userId}">↺ Pending</button>`}
          </div>`
        : '<span class="muted">—</span>';

      return `<tr>
        <td><div class="strong-cell">${safeHtml(r.name)}</div><div class="muted">${safeHtml(r.username || r.email || '—')}</div></td>
        <td><div>${safeHtml(r.effectiveDesignation || '—')}</div><div class="muted">${safeHtml(r.effectiveZone || '—')}${r.city ? ` · ${safeHtml(r.city)}` : ''}</div></td>
        <td>${renderStatusChip(r.approvalStatus)}</td>
        <td>${renderCourseBadge(r.courseStatus)}</td>
        <td>${progBar}</td>
        <td>${safeHtml(r.lessonsLabel || '—')}${r.quizzesLabel ? `<div class="muted">Quiz: ${safeHtml(r.quizzesLabel)}</div>` : ''}</td>
        <td>${safeHtml(r.enrolledDate || '—')}</td>
        <td>${fieldHtml}</td>
        <td>${actBtns}</td>
      </tr>`;
    }).join('');

    tbl.innerHTML = `${headHtml}<tbody>${bodyHtml}</tbody>`;
  }

  function renderSettingsPane() {
    const tbl = el('lmsSettingsTable');
    if (!tbl) return;
    const h = lmsState.wpSync?.health || {};
    const d = lmsState.wpSync?.dashboard || {};
    const matched = lmsState.mergedRecords.filter(r => r.fieldMatch).length;
    const rows = [
      ['WordPress Site URL', lmsState.status.wpUrl || 'Not connected', lmsState.status.hasCredentials ? 'Authenticated' : 'Setup Needed'],
      ['EZE LMS Plugin Version', h.plugin_version || '—', h.status === 'ok' ? 'Connected' : 'Pending Sync'],
      ['LearnPress Engine', h.learnpress_version ? `v${h.learnpress_version}` : (h.learnpress_detected ? 'Detected' : '—'), h.learnpress_detected ? 'Active' : 'Not detected'],
      ['Registered WordPress Accounts', String(d.registered_users ?? lmsState.wpSync?.studentsCount ?? 0), lmsState.wpSync ? 'Synced' : '—'],
      ['Published LearnPress Courses', String(d.published_courses ?? lmsState.wpSync?.courses?.items?.length ?? 0), 'Scope: Course 1 – Everything EZE'],
      ['Learning Events Today', String(d.learning_events_today ?? '—'), 'Recording'],
      ['Course 1 Report File (.xlsx / .csv)', lmsState.reportMeta.sourceFile || 'Not uploaded yet', lmsState.reportRows.length ? `${lmsState.reportRows.length} rows loaded` : 'Optional for Lesson %'],
      ['Bizom Field Force Cross-Match', `${matched} of ${lmsState.mergedRecords.length} learners`, matched ? 'Mapped by Username / Name / Email' : 'Waiting for data']
    ];
    tbl.innerHTML = '<thead><tr><th>Integration Component</th><th>Current Value</th><th>Status</th></tr></thead><tbody>'
      + rows.map(([a, b, c]) => `<tr><td><strong>${safeHtml(a)}</strong></td><td>${safeHtml(b)}</td><td><span class="status data">${safeHtml(c)}</span></td></tr>`).join('')
      + '</tbody>';
  }

  function updateConnectionBanner() {
    const pill = el('lmsConnPill');
    const setupBar = el('lmsWpConfigBar');
    const wpUrlInp = el('lmsWpUrlInput');
    if (wpUrlInp && lmsState.status.wpUrl && !wpUrlInp.value) wpUrlInp.value = lmsState.status.wpUrl;
    if (pill) {
      if (lmsState.status.hasCredentials) {
        pill.textContent = `🟢 WordPress Connected (${lmsState.wpSync?.studentsCount ?? lmsState.mergedRecords.length} users)`;
        pill.className = 'gem-status-pill ok';
      } else if (lmsState.reportRows.length) {
        pill.textContent = `📄 Report Mode · ${lmsState.reportRows.length} rows`;
        pill.className = 'gem-status-pill ok';
      } else {
        pill.textContent = 'Connect WordPress API or Upload LMS Report';
        pill.className = 'gem-status-pill warn';
      }
    }
    if (setupBar && lmsState.status.hasCredentials && !setupBar.dataset.manualOpen) {
      setupBar.classList.add('hidden');
    }
  }

  function renderLmsView() {
    if (!el('lmsTable')) return;
    mergeLmsDatasets();
    updateConnectionBanner();
    updateFilterDropdowns();

    const rowsDefault = filteredLmsRows('default');
    const rowsApproval = filteredLmsRows('approval');
    const total = rowsDefault.length;
    const approvedCnt = rowsDefault.filter(r => r.approvalStatus === 'approved').length;
    const pendingCnt = rowsDefault.filter(r => ['pending', 'not_configured'].includes(r.approvalStatus)).length;
    const enrolledRows = rowsDefault.filter(r => r.enrolled);
    const finishedCnt = rowsDefault.filter(r => r.courseStatus === 'finished').length;
    const withPct = enrolledRows.filter(r => typeof r.progressPct === 'number');
    const avgPct = withPct.length ? Math.round(withPct.reduce((s, r) => s + r.progressPct, 0) / withPct.length) : 0;
    const linkedField = rowsDefault.filter(r => r.fieldMatch).length;

    const kpiFn = typeof window.kpi === 'function'
      ? window.kpi
      : (lbl, valTxt, foot, acc) => `<div class="kpi-card" style="--accent:${acc}"><div class="kpi-label">${safeHtml(lbl)}</div><div class="kpi-value">${safeHtml(valTxt)}</div><div class="kpi-foot">${safeHtml(foot)}</div></div>`;

    if (el('lmsKpis')) {
      el('lmsKpis').innerHTML = [
        kpiFn('LMS Accounts', total.toLocaleString(), `${approvedCnt} approved · ${pendingCnt} pending / review`, '#2563eb', '#eff6ff'),
        kpiFn('Course 1 Enrolled', enrolledRows.length.toLocaleString(), 'Course 1 – Everything EZE', '#0284c7', '#e0f2fe'),
        kpiFn('Passed / Finished', finishedCnt.toLocaleString(), `${enrolledRows.length ? Math.round((finishedCnt / enrolledRows.length) * 100) : 0}% completion rate`, '#16a34a', '#dcfce7'),
        kpiFn('Avg Lesson Progress', `${avgPct}%`, `Across ${withPct.length} tracked learners`, '#7c3aed', '#f5f3ff'),
        kpiFn('Matched to Bizom Field', linkedField.toLocaleString(), `${total ? Math.round((linkedField / total) * 100) : 0}% mapped by ID / Name`, '#10b981', '#ecfdf5')
      ].join('');
    }
    if (el('lmsCountTag')) el('lmsCountTag').textContent = `${total} learners`;

    const noticeEl = el('lmsProgressSourceNotice');
    if (noticeEl) {
      const hasProgressData = lmsState.reportRows.length > 0 || Boolean(lmsState.wpSync?.progressAvailableOverRest);
      noticeEl.classList.toggle('hidden', hasProgressData);
    }

    renderOverviewPane(rowsDefault);
    renderEmployeesPane(rowsDefault);
    renderApprovalsPane(rowsApproval);
    renderReportsPane(rowsDefault);
    renderSettingsPane();
  }

  function exportLmsReportXlsx() {
    if (!window.FieldPulseXlsx?.downloadXlsx) {
      if (typeof alert === 'function') alert('XLSX export engine not loaded.');
      return;
    }
    const rows = filteredLmsRows('default');
    if (!rows.length) {
      if (typeof alert === 'function') alert('No LMS rows to export.');
      return;
    }
    const hdrStyle = 1; // white bold on dark header (from FieldPulseXlsx STYLES)
    const headers = ['Sr', 'Username', 'Name', 'Designation', 'Account Status', 'Email', 'Register', 'Enrolled', 'Enrolled Date', 'Progress', 'Course Status', 'Progress %'];
    const sheetRows = [headers];
    rows.forEach((r, idx) => {
      const pct = typeof r.progressPct === 'number' ? r.progressPct : 0;
      const cStat = r.courseStatus === 'finished' ? 'Pass' : 'Not Pass';
      sheetRows.push([
        idx + 1,
        r.username || '',
        r.name || '',
        r.effectiveDesignation || 'NA',
        r.accountStatusText || 'Active',
        r.email || '',
        'Yes',
        r.enrolled ? 'Yes' : 'No',
        r.enrolledDate || 'NA',
        Number((pct / 100).toFixed(4)),
        cStat,
        pct
      ]);
    });
    const iso = new Date().toISOString().slice(0, 10);
    window.FieldPulseXlsx.downloadXlsx(`LMS-Report-${iso}.xlsx`, [{
      name: 'Raw Data',
      rows: sheetRows,
      colWidths: [6, 16, 26, 16, 15, 30, 10, 10, 14, 11, 14, 12],
      freeze: { row: 1, col: 0 },
      autoFilter: `A1:L${sheetRows.length}`
    }]);
    if (typeof window.showToast === 'function') window.showToast(`✓ Downloaded LMS-Report-${iso}.xlsx (${rows.length} rows, Raw Data sheet)`);
  }

  function exportLmsCsv(kind) {
    const rows = filteredLmsRows('default');
    const csvCell = v => {
      const s = String(v == null ? '' : v);
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    let headers, body, fileName;
    if (kind === 'course1') {
      fileName = `eze-lms-course1-enrolments-${new Date().toISOString().slice(0, 10)}.csv`;
      headers = ['Username', 'Employee Name', 'Email', 'Designation', 'Department', 'Zone', 'City', 'Course 1 Status', 'Lesson Progress %', 'Lessons', 'Quizzes', 'Enrolled At', 'Bizom Match'];
      body = rows.map(r => [r.username, r.name, r.email, r.effectiveDesignation, r.department, r.effectiveZone, r.city, r.courseStatus, r.progressPct ?? '', r.lessonsLabel, r.quizzesLabel, r.enrolledDate, r.fieldMatch ? `${r.fieldMatch.channel} (${r.fieldMatch.userId || r.fieldMatch.name})` : '']);
    } else {
      fileName = `eze-lms-employee-master-${new Date().toISOString().slice(0, 10)}.csv`;
      headers = ['User ID', 'Username', 'Employee Name', 'Email', 'Registered', 'Designation', 'Department', 'Zone', 'City', 'EZE Approval Status', 'Bizom Field Match'];
      body = rows.map(r => [r.userId || '', r.username, r.name, r.email, r.registered, r.effectiveDesignation, r.department, r.effectiveZone, r.city, r.approvalStatus, r.fieldMatch ? `${r.fieldMatch.channel} (${r.fieldMatch.userId || r.fieldMatch.name})` : '']);
    }
    const csv = '\uFEFF' + [headers, ...body].map(row => row.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = fileName;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  async function handleFileUpload(file) {
    if (!file) return;
    let rawRows = [];
    if (/\.xlsx$/i.test(file.name)) {
      const ab = await file.arrayBuffer();
      let bin = '';
      const bytes = new Uint8Array(ab);
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      const resp = await fetch('/api/lms-parse-xlsx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base64: btoa(bin) })
      });
      const res = await resp.json();
      if (!res.ok) { alert(`Could not read XLSX: ${res.error}`); return; }
      rawRows = res.rows || [];
    } else {
      const text = await file.text();
      rawRows = typeof window.parseCSV === 'function' ? window.parseCSV(text, 'lms') : [];
    }
    const parsed = parseLmsRowsFromObjects(rawRows);
    if (!parsed.length) {
      if (typeof alert === 'function') alert('No LMS learner rows found in that file.');
      return;
    }
    lmsState.reportRows = parsed;
    lmsState.reportMeta = { sourceFile: file.name, reportKind: /\.xlsx$/i.test(file.name) ? 'xlsx' : 'csv', savedAt: new Date().toISOString() };
    saveLocalCache();
    mergeLmsDatasets();
    renderLmsView();

    try {
      await fetch('/api/lms-save-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceFile: file.name, reportKind: lmsState.reportMeta.reportKind, rows: parsed })
      });
    } catch (_) {}
    if (typeof window.showToast === 'function') window.showToast(`✓ Loaded ${parsed.length} EZE LMS rows from ${file.name}`);
  }

  async function runBulkApproval(approvalStatus) {
    const userIds = [...lmsState.selectedIds];
    if (!userIds.length) {
      if (typeof alert === 'function') alert('Select one or more learners using the checkboxes first.');
      return;
    }
    if (approvalStatus === 'rejected' && typeof confirm === 'function' && !confirm(`Reject WordPress access for ${userIds.length} selected employees?`)) return;
    try {
      const r = await fetch('/api/lms-bulk-manage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userIds, approval_status: approvalStatus })
      });
      const res = await r.json();
      if (res.updated && lmsState.wpSync?.students) {
        for (const u of res.updated) {
          const hit = lmsState.wpSync.students.find(s => Number(s.id) === Number(u.id));
          if (hit) Object.assign(hit, u);
        }
      }
      lmsState.selectedIds.clear();
      renderLmsView();
      if (typeof window.showToast === 'function') window.showToast(`✓ Updated ${res.updatedCount || 0} accounts to ${approvalStatus}`);
    } catch (err) {
      if (typeof alert === 'function') alert(`Bulk update error: ${err.message}`);
    }
  }

  async function handleRowAction(e) {
    const actBtn = e.target.closest('[data-lms-act]');
    if (actBtn) {
      const uid = Number(actBtn.dataset.lmsUid);
      const act = actBtn.dataset.lmsAct;
      actBtn.disabled = true;
      try {
        const r = await fetch('/api/lms-manage-user', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: uid, approval_status: act })
        });
        const res = await r.json();
        if (!res.ok) throw new Error(res.error || 'Approval update failed');
        if (lmsState.wpSync?.students && res.user) {
          const hit = lmsState.wpSync.students.find(s => Number(s.id) === uid);
          if (hit) Object.assign(hit, res.user);
        }
        renderLmsView();
        if (typeof window.showToast === 'function') window.showToast(`✓ Updated WordPress approval to ${act}`);
      } catch (err) {
        if (typeof alert === 'function') alert(err.message);
      } finally {
        actBtn.disabled = false;
      }
      return;
    }

    const editBtn = e.target.closest('[data-lms-edit]');
    if (editBtn) {
      const uid = Number(editBtn.dataset.lmsEdit);
      const user = lmsState.mergedRecords.find(r => Number(r.userId) === uid);
      if (!user) return;
      const newDesig = typeof prompt === 'function' ? prompt(`Designation for ${user.name} (${user.username}):`, user.designation || user.effectiveDesignation || '') : null;
      if (newDesig === null) return;
      const newZone = typeof prompt === 'function' ? prompt(`Zone for ${user.name} (East / West / South / North):`, user.zone || user.effectiveZone || '') : null;
      if (newZone === null) return;
      const newCity = typeof prompt === 'function' ? prompt(`City for ${user.name}:`, user.city || '') : null;
      if (newCity === null) return;
      try {
        const r = await fetch('/api/lms-manage-user', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: uid, designation: newDesig, zone: newZone, city: newCity })
        });
        const res = await r.json();
        if (!res.ok) throw new Error(res.error || 'Update failed');
        if (lmsState.wpSync?.students && res.user) {
          const hit = lmsState.wpSync.students.find(s => Number(s.id) === uid);
          if (hit) Object.assign(hit, res.user);
        }
        renderLmsView();
        if (typeof window.showToast === 'function') window.showToast(`✓ Saved WordPress metadata for ${user.name}`);
      } catch (err) {
        if (typeof alert === 'function') alert(err.message);
      }
    }
  }

  function getGeminiSummary() {
    if (!lmsState.mergedRecords.length) return null;
    const rows = lmsState.mergedRecords;
    const completed = rows.filter(r => r.courseStatus === 'finished');
    const zeroProg = rows.filter(r => r.enrolled && (r.progressPct ?? 0) === 0);
    const pending = rows.filter(r => ['pending', 'not_configured'].includes(r.approvalStatus));
    const withPct = rows.filter(r => typeof r.progressPct === 'number');
    const avgPct = withPct.length ? Math.round(withPct.reduce((s, r) => s + r.progressPct, 0) / withPct.length) : null;

    const matchedCompletedField = completed.filter(r => r.fieldMatch?.perf);
    const matchedIncompleteField = rows.filter(r => r.courseStatus !== 'finished' && r.fieldMatch?.perf);
    const avgCompRate = arr => {
      const days = arr.reduce((s, r) => s + r.fieldMatch.perf.days, 0);
      const ok = arr.reduce((s, r) => s + r.fieldMatch.perf.goodDays, 0);
      return days ? Math.round((ok / days) * 100) : null;
    };

    return {
      source: lmsState.reportMeta.sourceFile || (lmsState.wpSync ? 'WordPress API' : 'LMS Cache'),
      totalAccounts: rows.length,
      approved: rows.filter(r => r.approvalStatus === 'approved').length,
      pendingOrUnconfigured: pending.length,
      course1Finished: completed.length,
      course1AvgLessonPct: avgPct,
      zeroProgressEnrolledSample: zeroProg.slice(0, 12).map(r => ({ name: r.name, username: r.username, zone: r.effectiveZone, designation: r.designation })),
      fieldComplianceCorrelation: {
        finishedCourse1FieldReps: matchedCompletedField.length,
        finishedCourse1FieldCompliancePct: avgCompRate(matchedCompletedField),
        incompleteCourse1FieldReps: matchedIncompleteField.length,
        incompleteCourse1FieldCompliancePct: avgCompRate(matchedIncompleteField)
      }
    };
  }

  function wireLmsUI() {
    loadLocalCache();
    mergeLmsDatasets();

    document.querySelectorAll('[data-lms-tab]').forEach(btn => {
      btn.addEventListener('click', () => switchLmsTab(btn.dataset.lmsTab));
    });

    el('view-lmsTraining')?.addEventListener('click', e => {
      const card = e.target.closest('[data-drill-tab]');
      if (!card) return;
      if (card.dataset.drillApproval) {
        lmsState.filterApproval = card.dataset.drillApproval;
        if (el('lmsApprovalFilter')) el('lmsApprovalFilter').value = card.dataset.drillApproval;
      }
      if (card.dataset.drillCs) {
        lmsState.filterCourseStatus = card.dataset.drillCs;
        if (el('lmsCourseStatusFilter')) el('lmsCourseStatusFilter').value = card.dataset.drillCs;
      }
      switchLmsTab(card.dataset.drillTab);
    });

    el('lmsToggleConfigBtn')?.addEventListener('click', () => {
      const bar = el('lmsWpConfigBar');
      if (!bar) return;
      const hidden = bar.classList.toggle('hidden');
      bar.dataset.manualOpen = hidden ? '' : '1';
    });

    el('lmsSaveWpBtn')?.addEventListener('click', async () => {
      const wpUrl = el('lmsWpUrlInput')?.value?.trim() || '';
      const wpUser = el('lmsWpUserInput')?.value?.trim() || '';
      const wpAppPass = el('lmsWpPassInput')?.value?.trim() || '';
      if (!wpUrl) { if (typeof alert === 'function') alert('Enter your WordPress site URL.'); return; }
      const btn = el('lmsSaveWpBtn');
      btn.disabled = true;
      try {
        const r = await fetch('/api/lms-save-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ wpUrl, wpUser, wpAppPass })
        });
        const res = await r.json();
        if (!res.ok) throw new Error(res.error || 'Save failed');
        if (el('lmsWpPassInput')) el('lmsWpPassInput').value = '';
        await hydrateFromServerData();
        if (typeof window.showToast === 'function') window.showToast('✓ Saved EZE WordPress LMS config to local .env');
      } catch (err) {
        if (typeof alert === 'function') alert(`Save error: ${err.message}`);
      } finally {
        btn.disabled = false;
      }
    });

    el('lmsSyncWpBtn')?.addEventListener('click', async () => {
      const btn = el('lmsSyncWpBtn');
      const prev = btn.textContent;
      btn.disabled = true; btn.textContent = '⏳ Syncing WP…';
      try {
        const r = await fetch('/api/lms-sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        const res = await r.json();
        if (!res.ok) throw new Error(res.error || 'Sync failed');
        if (res.students) lmsState.wpSync = res;
        await hydrateFromServerData();
        if (typeof window.showToast === 'function') window.showToast(`✓ Synced ${res.studentsCount || 0} EZE LMS accounts from WordPress`);
      } catch (err) {
        if (typeof alert === 'function') alert(`WordPress sync error: ${err.message}`);
      } finally {
        btn.disabled = false; btn.textContent = prev;
      }
    });

    el('lmsCsvFileInput')?.addEventListener('change', e => {
      const f = e.target.files?.[0];
      if (f) handleFileUpload(f);
      e.target.value = '';
    });
    el('lmsUploadCsvBtn')?.addEventListener('click', () => el('lmsCsvFileInput')?.click());
    el('lmsUploadReportTabBtn')?.addEventListener('click', () => el('lmsCsvFileInput')?.click());
    el('lmsExportXlsxBtn')?.addEventListener('click', exportLmsReportXlsx);
    el('lmsExportCourse1CsvBtn')?.addEventListener('click', () => exportLmsCsv('course1'));
    el('lmsExportEmpCsvBtn')?.addEventListener('click', () => exportLmsCsv('employees'));
    el('lmsAskGeminiBtn')?.addEventListener('click', () => el('openGeminiBtn')?.click());

    el('lmsClearFiltersBtn')?.addEventListener('click', () => {
      lmsState.filterSearch = ''; lmsState.filterDesignation = 'all'; lmsState.filterZone = 'all';
      lmsState.filterApproval = 'all'; lmsState.filterCourseStatus = 'all'; lmsState.filterProgress = 'all'; lmsState.page = 1;
      if (el('lmsSearchInput')) el('lmsSearchInput').value = '';
      if (el('lmsDesigFilter')) el('lmsDesigFilter').value = 'all';
      if (el('lmsZoneFilter')) el('lmsZoneFilter').value = 'all';
      if (el('lmsApprovalFilter')) el('lmsApprovalFilter').value = 'all';
      if (el('lmsCourseStatusFilter')) el('lmsCourseStatusFilter').value = 'all';
      if (el('lmsProgressFilter')) el('lmsProgressFilter').value = 'all';
      renderLmsView();
    });

    ['lmsSearchInput', 'lmsDesigFilter', 'lmsZoneFilter', 'lmsApprovalFilter', 'lmsCourseStatusFilter', 'lmsProgressFilter', 'lmsPerPageSelect'].forEach(id => {
      const node = el(id);
      if (!node) return;
      node.addEventListener(id === 'lmsSearchInput' ? 'input' : 'change', () => {
        lmsState.filterSearch = el('lmsSearchInput')?.value || '';
        lmsState.filterDesignation = el('lmsDesigFilter')?.value || 'all';
        lmsState.filterZone = el('lmsZoneFilter')?.value || 'all';
        lmsState.filterApproval = el('lmsApprovalFilter')?.value || 'all';
        lmsState.filterCourseStatus = el('lmsCourseStatusFilter')?.value || 'all';
        lmsState.filterProgress = el('lmsProgressFilter')?.value || 'all';
        lmsState.perPage = Number(el('lmsPerPageSelect')?.value || 50) || 50;
        lmsState.page = 1;
        renderLmsView();
      });
    });

    el('lmsPrevPageBtn')?.addEventListener('click', () => { if (lmsState.page > 1) { lmsState.page--; renderLmsView(); } });
    el('lmsNextPageBtn')?.addEventListener('click', () => { lmsState.page++; renderLmsView(); });

    el('lmsBulkApproveBtn')?.addEventListener('click', () => runBulkApproval('approved'));
    el('lmsBulkRejectBtn')?.addEventListener('click', () => runBulkApproval('rejected'));
    el('lmsBulkPendingBtn')?.addEventListener('click', () => runBulkApproval('pending'));
    el('lmsBulkSuspendBtn')?.addEventListener('click', () => runBulkApproval('suspended'));

    el('lmsApprovalsTable')?.addEventListener('change', e => {
      if (e.target.id === 'lmsSelectAllApprovals') {
        const checked = e.target.checked;
        document.querySelectorAll('#lmsApprovalsTable .lms-row-chk').forEach(chk => {
          chk.checked = checked;
          const uid = Number(chk.dataset.uid);
          if (uid) { if (checked) lmsState.selectedIds.add(uid); else lmsState.selectedIds.delete(uid); }
        });
        if (el('lmsBulkCountTag')) el('lmsBulkCountTag').textContent = `${lmsState.selectedIds.size} selected`;
      } else if (e.target.classList?.contains('lms-row-chk')) {
        const uid = Number(e.target.dataset.uid);
        if (uid) { if (e.target.checked) lmsState.selectedIds.add(uid); else lmsState.selectedIds.delete(uid); }
        if (el('lmsBulkCountTag')) el('lmsBulkCountTag').textContent = `${lmsState.selectedIds.size} selected`;
      }
    });

    ['lmsTable', 'lmsEmployeesTable', 'lmsApprovalsTable'].forEach(id => {
      el(id)?.addEventListener('click', handleRowAction);
    });

    hydrateFromServerData();
  }

  window.renderLmsTrainingView = renderLmsView;
  window.FieldPulseLMS = {
    getGeminiSummary,
    parseLmsRowsFromObjects,
    renderLmsView,
    exportLmsReportXlsx,
    state: lmsState
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireLmsUI);
  } else {
    wireLmsUI();
  }
})();
