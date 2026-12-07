/* Bizom Field Pulse — ZSM Escalation & Defaulter Coaching Pack
 * Aggregates filtered compliance, stock audit, GPS proximity, order & EZE LMS Course 1 metrics per ZSM
 * and generates 1-click WhatsApp packs + Gemini AI coaching scripts.
 */
(function () {
  'use strict';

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

  function buildLmsLookup() {
    const map = new Map();
    const list = window.FieldPulseLMS?.state?.mergedRecords || [];
    for (const r of list) {
      if (r.username) map.set(normKey(r.username), r);
      if (r.name) map.set(normKey(r.name), r);
    }
    return map;
  }

  function buildZsmCoachingModel() {
    const fp = window.FieldPulseApp;
    const f = typeof fp?.filtered === 'function' ? fp.filtered() : null;
    if (!f || !Array.isArray(f.daily)) return { zsmCards: [], defaulters: [], totals: {} };

    const daily = f.daily;
    const visits = f.visits || [];
    const perfs = typeof fp.allPerformanceRecords === 'function'
      ? fp.allPerformanceRecords(daily, visits, [])
      : [];
    const perfByUser = new Map();
    for (const p of perfs) perfByUser.set(normKey(p.user || p.name), p);

    const lmsMap = buildLmsLookup();

    // Index telephonic / out-of-range calls by user
    const teleByUser = new Map();
    for (const v of visits) {
      if (!v._distinctVisit) continue;
      if (['Telephonic', 'Phone call (distance-based)'].includes(v._callType) || v._grade === 'Outside range') {
        const uk = normKey(v._user || v._name);
        teleByUser.set(uk, (teleByUser.get(uk) || 0) + 1);
      }
    }

    // Group daily activity per rep inside filtered scope
    const repMap = new Map();
    for (const d of daily) {
      const repKey = normKey(d._user || d._name);
      if (!repMap.has(repKey)) {
        const p = perfByUser.get(repKey) || perfByUser.get(normKey(d._name));
        const lms = lmsMap.get(normKey(d._user)) || lmsMap.get(normKey(d._name)) || null;
        repMap.set(repKey, {
          key: repKey,
          name: d._name,
          userId: d._user,
          zone: d._zone || 'Other',
          zsm: d._zsm || 'Unassigned ZSM',
          designation: d._designation || '',
          days: 0,
          goodDays: 0,
          absentDays: 0,
          lateAttDays: 0,
          lateFirstDays: 0,
          zeroPcDays: 0,
          missingEodDays: 0,
          stockFailDays: 0,
          teleCount: teleByUser.get(repKey) || 0,
          orderAmt: 0,
          collectionAmt: 0,
          periodScore: p ? Math.round(p.periodScore || 0) : null,
          statusTier: p?.statusTier || '',
          lms,
          issues: new Set()
        });
      }
      const r = repMap.get(repKey);
      r.days += 1;
      if (['Good', 'Excellent'].includes(d._compliance)) r.goodDays += 1;
      if (d._compliance === 'Absent') r.absentDays += 1;
      if (!d._attPass) r.lateAttDays += 1;
      if (d._timing === 'Non-compliant') r.lateFirstDays += 1;
      if (d._productive !== null && d._productive < 1) r.zeroPcDays += 1;
      if (!d._eod) r.missingEodDays += 1;
      if (!d._stockPass && d._stockAuditRule !== 'Not required') r.stockFailDays += 1;
      r.orderAmt += (d._orderReportAmount || 0);
      r.collectionAmt += (d._collectionAmount || 0);
    }

    const reps = [...repMap.values()];
    for (const r of reps) {
      if (r.lateAttDays > 0) r.issues.add(`Late Att (${r.lateAttDays}d)`);
      if (r.lateFirstDays > 0) r.issues.add(`Late 1st Call (${r.lateFirstDays}d)`);
      if (r.stockFailDays > 0) r.issues.add(`Stock Audit Fail (${r.stockFailDays}d)`);
      if (r.teleCount >= 3) r.issues.add(`Telephonic/Far GPS (${r.teleCount})`);
      if (r.zeroPcDays > Math.floor(r.days / 2) || (r.days > 0 && r.orderAmt === 0)) r.issues.add('Low/0 Productive Calls');
      if (r.missingEodDays > 0) r.issues.add(`EOD Missing (${r.missingEodDays}d)`);
      if (r.absentDays > 0) r.issues.add(`Absent (${r.absentDays}d)`);
      if (r.lms && (!r.lms.enrolled || (r.lms.progressPct ?? 0) === 0)) r.issues.add('LMS 0% / Pending');
      r.compliancePct = r.days ? Math.round((r.goodDays / r.days) * 100) : 0;
      r.issueScore = r.lateFirstDays * 2 + r.stockFailDays * 2 + r.absentDays * 3 + (r.teleCount >= 3 ? 2 : 0) + r.missingEodDays;
    }

    // Group by ZSM
    const zsmGroups = new Map();
    for (const r of reps) {
      const zsmKey = normKey(r.zsm) || 'unassigned';
      if (!zsmGroups.has(zsmKey)) {
        zsmGroups.set(zsmKey, {
          zsm: r.zsm,
          zones: new Set(),
          reps: [],
          totalDays: 0,
          goodDays: 0,
          orderAmt: 0,
          collectionAmt: 0,
          teleTotal: 0,
          lateCallReps: [],
          stockFailReps: [],
          teleReps: [],
          zeroOrderReps: [],
          lmsGapReps: []
        });
      }
      const g = zsmGroups.get(zsmKey);
      g.zones.add(r.zone);
      g.reps.push(r);
      g.totalDays += r.days;
      g.goodDays += r.goodDays;
      g.orderAmt += r.orderAmt;
      g.collectionAmt += r.collectionAmt;
      g.teleTotal += r.teleCount;
      if (r.lateFirstDays > 0) g.lateCallReps.push(r);
      if (r.stockFailDays > 0) g.stockFailReps.push(r);
      if (r.teleCount >= 3) g.teleReps.push(r);
      if (r.orderAmt === 0) g.zeroOrderReps.push(r);
      if (r.lms && (!r.lms.enrolled || (r.lms.progressPct ?? 0) === 0)) g.lmsGapReps.push(r);
    }

    const zsmCards = [...zsmGroups.values()].map(g => ({
      ...g,
      zoneLabel: [...g.zones].filter(Boolean).join(', ') || '—',
      compliancePct: g.totalDays ? Math.round((g.goodDays / g.totalDays) * 100) : 0
    })).sort((a, b) => b.reps.length - a.reps.length || a.zsm.localeCompare(b.zsm));

    const defaulters = reps
      .filter(r => r.issues.size > 0)
      .sort((a, b) => b.issueScore - a.issueScore || a.compliancePct - b.compliancePct);

    const lms0Count = reps.filter(r => r.lms && (!r.lms.enrolled || (r.lms.progressPct ?? 0) === 0)).length;
    const totalTele = reps.reduce((s, r) => s + r.teleCount, 0);

    return {
      zsmCards,
      defaulters,
      totals: {
        zsmCount: zsmCards.length,
        defaulterCount: defaulters.length,
        totalReps: reps.length,
        lms0Count,
        totalTele
      }
    };
  }

  function formatZsmWhatsAppPack(g) {
    const names = arr => arr.slice(0, 6).map(r => r.name).join(', ') + (arr.length > 6 ? ` (+${arr.length - 6} more)` : '');
    const from = el('dateFromFilter')?.value || 'Start';
    const to = el('dateToFilter')?.value || 'End';
    return [
      `📊 *ZSM ESCALATION & COACHING PACK* 📊`,
      `*ZSM:* ${g.zsm} (${g.zoneLabel})`,
      `*Period:* ${from} to ${to}`,
      `*Team:* ${g.reps.length} Reps · *Compliance:* ${g.compliancePct}% · *Orders:* ₹${Math.round(g.orderAmt).toLocaleString('en-IN')}`,
      ``,
      `⚠️ *Key Coaching Focus Areas:*`,
      `• Late 1st Call (>11:30 AM): *${g.lateCallReps.length}* ${g.lateCallReps.length ? `— ${names(g.lateCallReps)}` : ''}`,
      `• Stock Audit Failures: *${g.stockFailReps.length}* ${g.stockFailReps.length ? `— ${names(g.stockFailReps)}` : ''}`,
      `• Telephonic / >100m GPS Alerts (3+): *${g.teleReps.length}* ${g.teleReps.length ? `— ${names(g.teleReps)}` : ''}`,
      `• Zero-Order Reps: *${g.zeroOrderReps.length}* ${g.zeroOrderReps.length ? `— ${names(g.zeroOrderReps)}` : ''}`,
      `• EZE LMS Course 1 Pending / 0%: *${g.lmsGapReps.length}* ${g.lmsGapReps.length ? `— ${names(g.lmsGapReps)}` : ''}`,
      ``,
      `Generated via Bizom Field Pulse`
    ].join('\n');
  }

  function formatRepCoachMessage(r) {
    const lmsNote = r.lms
      ? `EZE Course 1: ${r.lms.courseStatus === 'finished' ? 'Completed' : `${r.lms.progressPct ?? 0}% (${r.lms.courseStatus})`}`
      : 'Complete EZE Course 1 training';
    return [
      `Hi ${r.name} (${r.userId}),`,
      `Daily Compliance Coaching Update (${r.zone} · ZSM: ${r.zsm}):`,
      `• Compliance Rate: ${r.compliancePct}% (${r.goodDays}/${r.days} compliant days)`,
      `• Order Value: ₹${Math.round(r.orderAmt).toLocaleString('en-IN')}`,
      `• Action Items: ${[...r.issues].join('; ')}`,
      `• Training: ${lmsNote}`,
      `Please ensure on-time 10:30 AM Attendance, <11:30 AM First Call within 100m GPS, ≥3 non-tester SKU Stock Audits, and EOD submission.`
    ].join('\n');
  }

  let _cachedModel = null;

  function renderZsmCoachingView() {
    if (!el('zsmCoachCards') || !el('zsmDefaulterTable')) return;
    _cachedModel = buildZsmCoachingModel();
    const { zsmCards, defaulters, totals } = _cachedModel;

    const kpiFn = typeof window.kpi === 'function'
      ? window.kpi
      : (lbl, valTxt, foot, acc) => `<div class="kpi-card" style="--accent:${acc}"><div class="kpi-label">${safeHtml(lbl)}</div><div class="kpi-value">${safeHtml(valTxt)}</div><div class="kpi-foot">${safeHtml(foot)}</div></div>`;

    if (el('zsmCoachKpis')) {
      el('zsmCoachKpis').innerHTML = [
        kpiFn('ZSM Teams', String(totals.zsmCount || 0), `${totals.totalReps || 0} active reps in filtered window`, '#2563eb', '#eff6ff'),
        kpiFn('Reps Needing Coaching', String(totals.defaulterCount || 0), `${totals.totalReps ? Math.round((totals.defaulterCount / totals.totalReps) * 100) : 0}% with rule exceptions`, '#dc2626', '#fef2f2'),
        kpiFn('Telephonic / >100m GPS', String(totals.totalTele || 0), 'Non-physical & out-of-range calls', '#d97706', '#fffbeb'),
        kpiFn('LMS 0% / Pending Reps', String(totals.lms0Count || 0), 'Field reps yet to progress Course 1', '#7c3aed', '#f5f3ff')
      ].join('');
    }

    el('zsmCoachCards').innerHTML = zsmCards.length
      ? zsmCards.map((g, idx) => `
        <article class="zsm-coach-card">
          <div class="zsm-card-head">
            <div>
              <span class="eyebrow">${safeHtml(g.zoneLabel)} ZONE</span>
              <h3>${safeHtml(g.zsm)}</h3>
            </div>
            <span class="status ${g.compliancePct >= 50 ? 'pass' : g.compliancePct >= 20 ? 'grace' : 'fail'}">${g.compliancePct}% Team Compliance</span>
          </div>
          <div class="zsm-metrics-row">
            <div><small>Reps</small><strong>${g.reps.length}</strong></div>
            <div><small>Orders</small><strong>₹${Math.round(g.orderAmt).toLocaleString('en-IN')}</strong></div>
            <div><small>Collections</small><strong>₹${Math.round(g.collectionAmt).toLocaleString('en-IN')}</strong></div>
            <div><small>Telephonic GPS</small><strong>${g.teleTotal}</strong></div>
          </div>
          <div class="zsm-flags">
            <span>⏰ Late 1st Call: <b>${g.lateCallReps.length}</b></span>
            <span>📦 Stock Audit Fail: <b>${g.stockFailReps.length}</b></span>
            <span>📵 Telephonic ≥3: <b>${g.teleReps.length}</b></span>
            <span>📉 Zero Orders: <b>${g.zeroOrderReps.length}</b></span>
            <span>🎓 LMS 0%: <b>${g.lmsGapReps.length}</b></span>
          </div>
          <div class="zsm-card-actions">
            <button type="button" class="button button-primary" data-zsm-wa="${idx}">💬 WhatsApp Pack</button>
            <button type="button" class="button button-ghost" data-zsm-copy="${idx}">📋 Copy</button>
            <button type="button" class="button button-ghost" data-zsm-ai="${idx}">✨ AI Coaching Plan</button>
          </div>
        </article>`).join('')
      : '<p class="muted">No ZSM records match current filters.</p>';

    const issueFilter = el('zsmIssueFilter')?.value || 'all';
    const q = normKey(el('zsmDefaulterSearch')?.value || '');
    const filteredDefs = defaulters.filter(r => {
      if (q && !normKey(`${r.name} ${r.userId} ${r.zsm} ${r.zone}`).includes(q)) return false;
      if (issueFilter === 'late') return r.lateFirstDays > 0 || r.lateAttDays > 0;
      if (issueFilter === 'stock') return r.stockFailDays > 0;
      if (issueFilter === 'tele') return r.teleCount >= 3;
      if (issueFilter === 'zero') return r.orderAmt === 0 || r.zeroPcDays > 0;
      if (issueFilter === 'lms') return r.lms && (!r.lms.enrolled || (r.lms.progressPct ?? 0) === 0);
      return true;
    });

    if (el('zsmDefaulterCount')) el('zsmDefaulterCount').textContent = `${filteredDefs.length} reps flagged`;

    const tbl = el('zsmDefaulterTable');
    if (!filteredDefs.length) {
      tbl.innerHTML = '<tbody><tr><td colspan="7" style="text-align:center;padding:24px;color:#64748b;">No field reps flagged for the selected coaching filter.</td></tr></tbody>';
      return;
    }

    const head = '<thead><tr><th>ZSM &amp; Zone</th><th>Field Rep</th><th>Compliance</th><th>Flagged Rule Exceptions</th><th>EZE Course 1</th><th>Orders</th><th>Coach</th></tr></thead>';
    const body = filteredDefs.slice(0, 150).map((r, idx) => {
      const chips = [...r.issues].map(iss => `<span class="zsm-issue-pill">${safeHtml(iss)}</span>`).join('');
      const lmsHtml = r.lms
        ? `<span class="status ${r.lms.courseStatus === 'finished' ? 'pass' : 'grace'}">${r.lms.progressPct ?? 0}% (${safeHtml(r.lms.courseStatus)})</span>`
        : '<span class="muted">Not in LMS</span>';
      return `<tr>
        <td><div class="strong-cell">${safeHtml(r.zsm)}</div><div class="muted">${safeHtml(r.zone)}</div></td>
        <td><div class="strong-cell">${safeHtml(r.name)}</div><div class="muted">${safeHtml(r.userId)}</div></td>
        <td><span class="status ${r.compliancePct >= 60 ? 'pass' : r.compliancePct >= 30 ? 'grace' : 'fail'}">${r.compliancePct}% (${r.goodDays}/${r.days}d)</span></td>
        <td><div class="zsm-chips-wrap">${chips}</div></td>
        <td>${lmsHtml}</td>
        <td>₹${Math.round(r.orderAmt).toLocaleString('en-IN')}</td>
        <td><button type="button" class="gem-mini-btn" data-rep-wa="${safeHtml(r.key)}">💬 Nudge</button></td>
      </tr>`;
    }).join('');
    tbl.innerHTML = `${head}<tbody>${body}</tbody>`;
  }

  function wireZsmCoaching() {
    el('zsmIssueFilter')?.addEventListener('change', renderZsmCoachingView);
    el('zsmDefaulterSearch')?.addEventListener('input', renderZsmCoachingView);

    el('zsmCoachCards')?.addEventListener('click', async e => {
      if (!_cachedModel) return;
      const waBtn = e.target.closest('[data-zsm-wa]');
      if (waBtn) {
        const g = _cachedModel.zsmCards[Number(waBtn.dataset.zsmWa)];
        if (g) window.open('https://api.whatsapp.com/send?text=' + encodeURIComponent(formatZsmWhatsAppPack(g)), '_blank');
        return;
      }
      const copyBtn = e.target.closest('[data-zsm-copy]');
      if (copyBtn) {
        const g = _cachedModel.zsmCards[Number(copyBtn.dataset.zsmCopy)];
        if (g) {
          try { await navigator.clipboard.writeText(formatZsmWhatsAppPack(g)); } catch (_) {}
          if (typeof window.showToast === 'function') window.showToast(`✓ Copied ZSM Escalation Pack for ${g.zsm}`);
        }
        return;
      }
      const aiBtn = e.target.closest('[data-zsm-ai]');
      if (aiBtn) {
        const g = _cachedModel.zsmCards[Number(aiBtn.dataset.zsmAi)];
        if (g && window.FieldPulseGemini?.openWithPrompt) {
          const prompt = `Draft a practical 5-point coaching & escalation action plan for ZSM ${g.zsm} (${g.zoneLabel} zone, Team Compliance ${g.compliancePct}%, Orders ₹${Math.round(g.orderAmt).toLocaleString('en-IN')}). Specific reps flagged: Late 1st Call (${g.lateCallReps.map(r => r.name).join(', ') || 'None'}), Stock Audit Fail (${g.stockFailReps.map(r => r.name).join(', ') || 'None'}), Telephonic >=3 (${g.teleReps.map(r => r.name).join(', ') || 'None'}), LMS 0% (${g.lmsGapReps.map(r => r.name).join(', ') || 'None'}).`;
          window.FieldPulseGemini.openWithPrompt(prompt, 'executive_brief');
        }
      }
    });

    el('zsmDefaulterTable')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-rep-wa]');
      if (!btn || !_cachedModel) return;
      const r = _cachedModel.defaulters.find(x => x.key === btn.dataset.repWa);
      if (r) window.open('https://api.whatsapp.com/send?text=' + encodeURIComponent(formatRepCoachMessage(r)), '_blank');
    });
  }

  window.renderZsmCoachingView = renderZsmCoachingView;
  window.FieldPulseZsmCoaching = { buildZsmCoachingModel, renderZsmCoachingView };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireZsmCoaching);
  } else {
    wireZsmCoaching();
  }
})();
