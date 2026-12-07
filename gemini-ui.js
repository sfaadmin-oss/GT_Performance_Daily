/* Bizom Field Pulse — Gemini AI Analyst Drawer UI
 * Communicates strictly with local server /api/gemini* endpoints backed by @google/genai + .env.
 */
(function () {
  'use strict';

  const geminiState = {
    status: { ok: false, sdkReady: false, configured: false, model: 'gemini-3.5-flash-lite', source: 'none' },
    history: [],
    busy: false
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

  function renderSafeMarkdown(rawText) {
    const lines = safeHtml(rawText || '').split(/\r?\n/);
    const html = [];
    let inList = false;

    const inlineFmt = s => s
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+?)`/g, '<code>$1</code>');

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        if (inList) { html.push('</ul>'); inList = false; }
        continue;
      }
      const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (hMatch) {
        if (inList) { html.push('</ul>'); inList = false; }
        const lvl = Math.min(4, hMatch[1].length + 2);
        html.push(`<h${lvl} class="gem-md-h">${inlineFmt(hMatch[2])}</h${lvl}>`);
        continue;
      }
      const liMatch = trimmed.match(/^[-*•]\s+(.+)$/) || trimmed.match(/^\d+[.)]\s+(.+)$/);
      if (liMatch) {
        if (!inList) { html.push('<ul class="gem-md-ul">'); inList = true; }
        html.push(`<li>${inlineFmt(liMatch[1])}</li>`);
        continue;
      }
      if (inList) { html.push('</ul>'); inList = false; }
      html.push(`<p class="gem-md-p">${inlineFmt(trimmed)}</p>`);
    }
    if (inList) html.push('</ul>');
    return html.join('');
  }

  function buildDashboardContextSnapshot() {
    const from = el('dateFromFilter')?.value || '';
    const to = el('dateToFilter')?.value || '';
    const zsm = el('zsmFilter')?.value || 'all';
    const manager = el('managerFilter')?.value || 'all';
    const compliance = el('complianceFilter')?.value || 'all';
    const zonesSel = typeof selectedZones === 'function' ? selectedZones() : [];

    const f = typeof filtered === 'function' ? filtered() : { daily: [], visits: [], stockAudits: [] };
    const daily = f.daily || [];
    const visits = f.visits || [];
    const orders = typeof currentOrders === 'function' ? currentOrders(daily, '') : [];

    const goodExc = daily.filter(d => ['Good', 'Excellent', 'Compliant', 'Compliant with grace'].includes(d._compliance)).length;
    const absent = daily.filter(d => d._compliance === 'Absent').length;
    const bad = daily.filter(d => d._compliance === 'Bad').length;
    const lateAtt = daily.filter(d => !d._attPass).length;
    const lateFirst = daily.filter(d => d._timing === 'Non-compliant').length;
    const missingEod = daily.filter(d => !d._eod).length;
    const totalOrderAmt = Math.round(daily.reduce((s, d) => s + (d._orderReportAmount || 0), 0));
    const totalColAmt = Math.round(daily.reduce((s, d) => s + (d._collectionAmount || 0), 0));
    const totalPhysical = daily.reduce((s, d) => s + (d._verifiedPhysicalCount || 0), 0);
    const stockInvalid = daily.filter(d => !d._stockPass && d._stockAuditRule !== 'Not required').length;

    const zoneStats = ['East', 'West', 'South', 'North'].map(z => {
      const zRows = daily.filter(d => d._zone === z);
      const zOk = zRows.filter(d => ['Good', 'Excellent'].includes(d._compliance)).length;
      return {
        zone: z,
        records: zRows.length,
        goodOrExcellent: zOk,
        compliancePct: zRows.length ? Math.round((zOk / zRows.length) * 100) : 0,
        orderAmt: Math.round(zRows.reduce((s, d) => s + (d._orderReportAmount || 0), 0)),
        collectionAmt: Math.round(zRows.reduce((s, d) => s + (d._collectionAmount || 0), 0))
      };
    });

    const perfs = typeof allPerformanceRecords === 'function'
      ? allPerformanceRecords(daily, visits, orders)
      : [];
    const topReps = perfs.slice(0, 8).map(p => ({
      rank: p.rank,
      name: p.name,
      zone: p.zone,
      zsm: p.zsm,
      periodScore: Math.round(p.periodScore || 0),
      status: p.statusTier,
      activeDays: `${p.activeDays}/${p.totalDays}`,
      avgFirstCall: typeof clockLabel === 'function' ? clockLabel(p.avgFirstCallMin) : '',
      orderAmt: Math.round(p.totalOrderAmount || 0),
      pc: p.totalPC,
      tc: p.totalTC
    }));
    const bottomReps = perfs.slice(-10).reverse().map(p => ({
      rank: p.rank,
      name: p.name,
      zone: p.zone,
      zsm: p.zsm,
      periodScore: Math.round(p.periodScore || 0),
      status: p.statusTier,
      activeDays: `${p.activeDays}/${p.totalDays}`,
      orderAmt: Math.round(p.totalOrderAmount || 0),
      stockValid: `${p.stockValidOutlets || 0}/${p.stockReqOutlets || 0}`
    }));

    // Stock audit & exception samples
    const stockIssues = daily
      .filter(d => d._stockAuditInvalid > 0 || d._stockAuditRule === 'Missing')
      .slice(0, 15)
      .map(d => ({
        date: d._date,
        name: d._name,
        zone: d._zone,
        rule: d._stockAuditRule,
        valid: d._stockAuditValid,
        invalid: d._stockAuditInvalid,
        required: d._stockAuditRequired,
        exceptions: d._exceptions
      }));

    // Telephonic call hotspots
    const teleCount = visits.filter(v => v._distinctVisit && ['Telephonic', 'Phone call (distance-based)'].includes(v._callType)).length;

    // Order Book Dec 26 snapshot
    let orderBookSummary = null;
    if (typeof state !== 'undefined' && state.obLastRep && state.obLastRep.rep) {
      const rep = state.obLastRep.rep;
      orderBookSummary = {
        totalWithGst: Math.round(rep.totals?.total || 0),
        targetWithGst: Math.round(rep.totals?.target || 0),
        pctAchieved: Number((rep.totals?.pct || 0).toFixed(1)),
        regionTotals: (rep.regionGroups || []).map(rg => ({
          zone: rg.zone,
          total: Math.round(rg.total || 0),
          target: Math.round(rg.target || 0),
          pct: Number((rg.pct || 0).toFixed(1))
        })),
        lowestTargets: (rep.rows || [])
          .filter(r => r.target > 0)
          .sort((a, b) => (a.pct || 0) - (b.pct || 0))
          .slice(0, 8)
          .map(r => ({ name: r.name, zone: r.zone, state: r.state, total: Math.round(r.total), target: Math.round(r.target), pct: Number((r.pct || 0).toFixed(1)) }))
      };
    }

    // Tertiary GT snapshot
    let tertiarySummary = null;
    if (typeof model !== 'undefined' && model.tertiary) {
      const t = model.tertiary;
      tertiarySummary = {
        totalSalesAmount: Math.round((t.sales || []).reduce((s, x) => s + (x._amount || 0), 0)),
        totalSalesRows: (t.sales || []).length,
        totalActiveEfes: t.totalActiveEfes || 0,
        totalSellingEfes: t.totalSellingEfes || 0,
        promotersWithAttendance: t.promotersWithAttendance || 0
      };
    }

    // Parity unregistered personnel
    let parityMissing = [];
    if (typeof auditRosterParity === 'function') {
      const parity = auditRosterParity();
      parityMissing = (parity?.missing || []).slice(0, 25).map(m => ({
        name: m.name,
        userId: m.userId,
        zone: m.zone,
        designation: m.designation,
        supervisor: m.supervisor,
        source: m.source,
        channel: m.channel
      }));
    }

    return {
      filters: { from, to, zones: zonesSel.length ? zonesSel : ['All'], zsm, manager, compliance },
      kpis: {
        employees: new Set(daily.map(d => String(d._user || d._name).toLowerCase())).size,
        dailyRecords: daily.length,
        goodOrExcellent: goodExc,
        compliancePct: daily.length ? Math.round((goodExc / daily.length) * 100) : 0,
        absentRecords: absent,
        badRecords: bad,
        lateAttendance: lateAtt,
        lateFirstCalls: lateFirst,
        missingEod,
        confirmedPhysicalVisits: totalPhysical,
        telephonicCalls: teleCount,
        stockAuditNonCompliantDays: stockInvalid,
        orderAmountInr: totalOrderAmt,
        collectionsInr: totalColAmt
      },
      zoneStats,
      topReps,
      bottomReps,
      stockIssuesSample: stockIssues,
      orderBookSummary,
      tertiarySummary,
      parityUnregisteredSample: parityMissing,
      lmsTrainingSummary: window.FieldPulseLMS?.getGeminiSummary?.() || null
    };
  }

  async function refreshStatus() {
    const pill = el('geminiStatusPill');
    const setupBar = el('geminiKeySetupBar');
    const modelSel = el('geminiModelSelect');
    try {
      const r = await fetch('/api/gemini-status', { cache: 'no-store' });
      const data = await r.json();
      geminiState.status = data;
      if (modelSel && data.model) modelSel.value = data.model;
      if (pill) {
        if (!data.sdkReady) {
          pill.textContent = '⚠ SDK missing';
          pill.className = 'gem-status-pill warn';
        } else if (data.configured) {
          pill.textContent = `🟢 Ready · ${data.model}`;
          pill.className = 'gem-status-pill ok';
          if (setupBar) setupBar.classList.add('hidden');
        } else {
          pill.textContent = '🔑 API Key Needed';
          pill.className = 'gem-status-pill warn';
          if (setupBar) setupBar.classList.remove('hidden');
        }
      }
    } catch (_) {
      if (pill) {
        pill.textContent = '⚠ Start via Start Dashboard.bat';
        pill.className = 'gem-status-pill warn';
      }
    }
  }

  function appendMessage(role, rawText, meta) {
    const feed = el('geminiChatFeed');
    if (!feed) return;
    const empty = feed.querySelector('.gem-empty-state');
    if (empty) empty.remove();

    const wrap = document.createElement('div');
    wrap.className = `gem-msg gem-msg-${role}`;

    const header = document.createElement('div');
    header.className = 'gem-msg-head';
    header.innerHTML = role === 'user'
      ? '<span>You</span>'
      : `<span>✨ Gemini${meta?.model ? ` · ${safeHtml(meta.model)}` : ''}</span>`;
    wrap.appendChild(header);

    const body = document.createElement('div');
    body.className = 'gem-msg-body';
    if (role === 'user') {
      body.textContent = rawText;
    } else {
      body.innerHTML = renderSafeMarkdown(rawText);
    }
    wrap.appendChild(body);

    if (role === 'model' && !meta?.isError) {
      const actions = document.createElement('div');
      actions.className = 'gem-msg-actions';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'gem-mini-btn';
      copyBtn.textContent = '📋 Copy';
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(rawText);
          if (typeof showToast === 'function') showToast('✓ Copied AI summary to clipboard');
        } catch (_) {}
      });

      const waBtn = document.createElement('button');
      waBtn.type = 'button';
      waBtn.className = 'gem-mini-btn';
      waBtn.textContent = '💬 WhatsApp';
      waBtn.addEventListener('click', () => {
        window.open('https://api.whatsapp.com/send?text=' + encodeURIComponent(rawText), '_blank');
      });

      actions.appendChild(copyBtn);
      actions.appendChild(waBtn);
      wrap.appendChild(actions);
    }

    feed.appendChild(wrap);
    feed.scrollTop = feed.scrollHeight;
  }

  async function askGemini(promptText, taskType = 'chat') {
    const cleanPrompt = String(promptText || '').trim();
    if (!cleanPrompt || geminiState.busy) return;
    if (!geminiState.status.configured) {
      el('geminiKeySetupBar')?.classList.remove('hidden');
      el('geminiApiKeyInput')?.focus();
      appendMessage('model', 'Please paste your **Gemini API key** above and click **Save Key to Local .env** first (your key stays safely on this computer in a git-ignored `.env` file).', { isError: true });
      return;
    }

    geminiState.busy = true;
    const sendBtn = el('geminiSendBtn');
    const prevBtn = sendBtn ? sendBtn.textContent : '';
    if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = 'Thinking…'; }

    appendMessage('user', cleanPrompt);
    const typingEl = document.createElement('div');
    typingEl.className = 'gem-msg gem-msg-model gem-typing';
    typingEl.innerHTML = '<div class="gem-msg-head"><span>✨ Gemini</span></div><div class="gem-msg-body">Analyzing live filtered Bizom data…</div>';
    el('geminiChatFeed')?.appendChild(typingEl);
    if (el('geminiChatFeed')) el('geminiChatFeed').scrollTop = el('geminiChatFeed').scrollHeight;

    try {
      const model = el('geminiModelSelect')?.value || geminiState.status.model || 'gemini-3.5-flash-lite';
      const dashboardContext = buildDashboardContextSnapshot();
      const resp = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: cleanPrompt,
          taskType,
          model,
          history: geminiState.history,
          dashboardContext
        })
      });
      const res = await resp.json();
      typingEl.remove();
      if (!res.ok) {
        throw new Error(res.error || 'Gemini request failed');
      }
      geminiState.history.push({ role: 'user', text: cleanPrompt });
      geminiState.history.push({ role: 'model', text: res.text });
      appendMessage('model', res.text, { model: res.model });
    } catch (err) {
      typingEl.remove();
      appendMessage('model', `Could not complete Gemini request: ${err.message}`, { isError: true });
    } finally {
      geminiState.busy = false;
      if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = prevBtn || 'Send ↵'; }
    }
  }

  function wireGeminiUI() {
    const dialog = el('geminiDialog');
    if (!dialog) return;

    el('openGeminiBtn')?.addEventListener('click', () => {
      refreshStatus();
      if (!dialog.open && typeof dialog.showModal === 'function') dialog.showModal();
    });

    el('geminiCloseBtn')?.addEventListener('click', () => dialog.close());
    el('geminiToggleKeyBtn')?.addEventListener('click', () => {
      el('geminiKeySetupBar')?.classList.toggle('hidden');
    });

    el('geminiSaveKeyBtn')?.addEventListener('click', async () => {
      const keyVal = el('geminiApiKeyInput')?.value?.trim() || '';
      const modelVal = el('geminiModelSelect')?.value || 'gemini-3.5-flash-lite';
      if (!keyVal) {
        if (typeof alert === 'function') alert('Paste your Gemini API key first.');
        return;
      }
      const btn = el('geminiSaveKeyBtn');
      btn.disabled = true;
      try {
        const r = await fetch('/api/gemini-save-key', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ apiKey: keyVal, model: modelVal })
        });
        const res = await r.json();
        if (!res.ok) throw new Error(res.error || 'Failed to save key');
        if (el('geminiApiKeyInput')) el('geminiApiKeyInput').value = '';
        await refreshStatus();
        if (typeof showToast === 'function') showToast('✓ Gemini API key saved locally in .env');
      } catch (err) {
        if (typeof alert === 'function') alert(`Failed to save API key: ${err.message}`);
      } finally {
        btn.disabled = false;
      }
    });

    el('geminiClearChatBtn')?.addEventListener('click', () => {
      geminiState.history = [];
      const feed = el('geminiChatFeed');
      if (feed) {
        feed.innerHTML = '<div class="gem-empty-state">Ask any question about your active filtered Compliance, Performance, Stock Audits, Order Book (`Dec 26`), Tertiary GT, or Employee Parity data — or pick a 1-click insight above.</div>';
      }
    });

    document.querySelectorAll('[data-gemini-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        const prompt = btn.dataset.geminiPrompt || btn.textContent.trim();
        const task = btn.dataset.geminiTask || 'chat';
        askGemini(prompt, task);
      });
    });

    el('geminiSendBtn')?.addEventListener('click', () => {
      const inp = el('geminiPromptInput');
      const txt = inp?.value || '';
      if (txt.trim()) {
        inp.value = '';
        askGemini(txt, 'chat');
      }
    });

    el('geminiPromptInput')?.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        el('geminiSendBtn')?.click();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireGeminiUI);
  } else {
    wireGeminiUI();
  }

  window.FieldPulseGemini = {
    openWithPrompt(prompt, taskType = 'executive_brief') {
      const dialog = el('geminiDialog');
      if (dialog && !dialog.open && typeof dialog.showModal === 'function') dialog.showModal();
      refreshStatus().then(() => askGemini(prompt, taskType));
    }
  };
})();
