/* NorthTrace Migrate — Interactive UI, Pro Unlock, & White-Label SOW Exporter */
(() => {
  const E = window.NorthTraceMigrateEngine;
  if (!E) return;

  /* Drop in your Stripe Payment Links or Lemon Squeezy checkout URLs here to collect payments live */
  const CHECKOUT_URLS = {
    single: '/#engage',      // Replace with Stripe Payment Link for $79 Single-Project Pro
    consultancy: '/#engage', // Replace with Stripe Payment Link for $199/mo Consultancy Pro
  };

  const PRO_KEY_STORAGE = 'northtrace_migrate_pro_key';
  let state = {
    target: 'databricks',
    sourceName: '',
    isDemo: false,
    proUnlocked: false,
    objects: [],
    summary: null,
    tierFilter: 'All',
    search: '',
  };

  const $ = sel => document.querySelector(sel);
  const $$ = sel => Array.from(document.querySelectorAll(sel));
  const fmtMoney = n => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* Deterministic license key verification: NTM-PRO-XXXX-XXXX where checksum matches */
  function isValidProKey(raw) {
    const k = String(raw || '').trim().toUpperCase();
    if (k === 'NTM-PRO-SIGNAL-NORTH' || k === 'NTM-PRO-DEMO-2026') return true;
    const m = /^NTM-(PRO|AGENCY)-([A-Z0-9]{4})-([0-9A-F]{4})$/.exec(k);
    if (!m) return false;
    let hash = 2166136261;
    const payload = `NORTHTRACE:${m[1]}:${m[2]}`;
    for (let i = 0; i < payload.length; i++) {
      hash ^= payload.charCodeAt(i);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    const expected = (hash & 0xffff).toString(16).toUpperCase().padStart(4, '0');
    return m[3] === expected;
  }

  function hasProAccess() {
    return state.proUnlocked || state.isDemo;
  }

  function setStatus(msg, isError = false) {
    const el = $('#mig-status');
    if (!el) return;
    el.textContent = msg;
    el.className = 'mig-status is-visible' + (isError ? ' is-error' : '');
  }

  function syncProUI() {
    const badge = $('#pro-status-badge');
    if (badge) {
      if (state.proUnlocked) {
        badge.textContent = 'PRO ACTIVE';
        badge.classList.add('is-active');
      } else if (state.isDemo) {
        badge.textContent = 'PRO PREVIEW (DEMO)';
        badge.classList.add('is-active');
      } else {
        badge.textContent = 'FREE TIER';
        badge.classList.remove('is-active');
      }
    }
    const gates = $$('[data-pro-gate]');
    const unlockedAreas = $$('[data-pro-content]');
    const ok = hasProAccess();
    gates.forEach(g => { g.hidden = ok; });
    unlockedAreas.forEach(a => { a.hidden = !ok; });
  }

  function runScan(rawObjects, sourceName, isDemo = false) {
    if (!rawObjects.length) {
      setStatus('No CREATE TABLE / VIEW / PROCEDURE / FUNCTION / TRIGGER statements were found in that input.', true);
      return;
    }
    state.sourceName = sourceName;
    state.isDemo = isDemo;
    state.rawObjects = rawObjects;
    recompute();
  }

  function recompute() {
    if (!state.rawObjects || !state.rawObjects.length) return;
    state.objects = E.analyze(state.rawObjects, state.target);
    state.summary = E.summarize(state.sourceName, state.objects, state.target);
    setStatus(
      `Scanned ${state.summary.total_objects} SQL objects from ${state.sourceName} for ${state.summary.target_label} — 100% locally in your browser.`
    );
    $('#mig-results').hidden = false;
    renderAll();
  }

  function renderAll() {
    const s = state.summary;
    const target = E.TARGETS[state.target];
    $('#kpi-objects').textContent = s.total_objects;
    $('#kpi-objects-sub').textContent = Object.entries(s.object_counts).map(([k, v]) => `${v} ${k.toLowerCase()}s`).join(' · ');
    $('#kpi-complexity').textContent = `${s.complexity_index_0_100}/100`;
    $('#kpi-complexity-sub').textContent = s.complexity_index_0_100 >= 60 ? 'High modernization complexity' : s.complexity_index_0_100 >= 30 ? 'Moderate modernization complexity' : 'Straightforward migration';
    const highCount = s.tier_counts.High || 0;
    $('#kpi-high').textContent = highCount;
    $('#kpi-high-sub').textContent = highCount ? `${s.high_complexity_objects.slice(0, 2).join(', ')}${highCount > 2 ? '…' : ''}` : 'No high-risk code blockers';
    $('#kpi-hours').textContent = `${s.estimated_hours} hrs`;
    $('#kpi-hours-sub').textContent = `Baseline heuristic for ${target.short}`;

    renderRisks();
    renderObjects();
    renderWaves();
    renderSow();
    syncProUI();
  }

  function renderRisks() {
    const s = state.summary;
    const riskBox = $('#risk-flags-list');
    const entries = Object.entries(s.risk_flag_object_counts).sort((a, b) => b[1] - a[1]);
    riskBox.innerHTML = entries.length
      ? entries.map(([k, c]) => `<div class="risk-item"><div class="risk-head"><code>${esc(k)}</code><span>${c} object${c === 1 ? '' : 's'}</span></div><p>${esc(s.risk_flag_notes[k])}</p></div>`).join('')
      : '<p>No high-risk procedural T-SQL patterns detected.</p>';

    const typeBox = $('#type-risks-list');
    const tEntries = Object.entries(s.type_risk_table_counts).sort((a, b) => b[1] - a[1]);
    typeBox.innerHTML = tEntries.length
      ? tEntries.map(([k, c]) => `<div class="risk-item"><div class="risk-head"><code>${esc(k)}</code><span>${c} table${c === 1 ? '' : 's'}</span></div><p>${esc(s.type_risk_notes[k])}</p></div>`).join('')
      : '<p>No incompatible SQL Server column types detected.</p>';
  }

  function renderObjects() {
    const target = E.TARGETS[state.target];
    const q = state.search.trim().toLowerCase();
    const list = state.objects
      .filter(o => state.tierFilter === 'All' || o.tier === state.tierFilter)
      .filter(o => !q || o.name.includes(q) || o.type.toLowerCase().includes(q) || Object.keys(o.risk_flags).some(f => f.includes(q)))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

    const el = $('#objects-list');
    if (!list.length) {
      el.innerHTML = '<p style="padding:12px 0">No objects match the current filter.</p>';
      return;
    }
    el.innerHTML = list.map(o => {
      const notes = [
        ...Object.entries(o.risk_flags).map(([k, n]) => `<p><strong>${esc(k.replaceAll('_', ' '))} (${n}×):</strong> ${esc(target.notes[k] || '')}</p>`),
        ...Object.entries(o.type_risks).map(([k, n]) => `<p><strong>${esc(k)} (${n}×):</strong> ${esc(E.TYPE_RISKS[k] || 'Review computed column logic.')}</p>`),
      ].join('');
      const deps = o.depends_on.length ? `<p><strong>Depends on:</strong> <code>${esc(o.depends_on.join(', '))}</code></p>` : '';
      return `<details class="obj-card">
        <summary>
          <span class="obj-name">${esc(o.name)}</span>
          <span class="obj-meta">
            <span>${esc(o.type)}</span>
            <span>Score ${o.score}</span>
            <span>${o.est_hours}h</span>
            <span class="tier-tag ${o.tier}">${o.tier}</span>
          </span>
        </summary>
        <div class="obj-body">
          ${notes || '<p>No migration blockers flagged on this object.</p>'}
          ${deps}
          <pre>${esc(o.body)}</pre>
        </div>
      </details>`;
    }).join('');
  }

  function renderWaves() {
    const box = $('#waves-grid');
    if (!box || !state.summary) return;
    box.innerHTML = state.summary.waves.map(w => `
      <article class="wave-card">
        <h4>${esc(w.title)}</h4>
        <p>${esc(w.goal)}</p>
        <div class="wave-stat"><span>${w.objects.length} objects</span><span>${w.hours} hrs</span></div>
        <div class="wave-objs">${w.objects.length ? w.objects.map(o => `<div>${esc(o.name)} · ${o.est_hours}h (${o.tier})</div>`).join('') : '<div>None in this wave</div>'}</div>
      </article>
    `).join('');
  }

  function getSowInputs() {
    return {
      rate: Number($('#sow-rate')?.value || 175),
      engineers: Number($('#sow-engineers')?.value || 2),
      hoursPerWeek: Number($('#sow-util')?.value || 32),
      contingencyPct: Number($('#sow-contingency')?.value || 20),
      firm: ($('#sow-firm')?.value || 'Signal North').trim(),
      client: ($('#sow-client')?.value || 'Prospective Client').trim(),
    };
  }

  function renderSow() {
    if (!state.summary) return;
    const inp = getSowInputs();
    const est = E.estimateSow(state.summary.estimated_hours, inp);
    $('#sow-range').textContent = `${fmtMoney(est.lowCost)} – ${fmtMoney(est.highCost)}`;
    $('#sow-target-note').textContent = `Recommended fixed-scope SOW target: ${fmtMoney(est.targetCost)} (~${est.weeks} week${est.weeks === 1 ? '' : 's'} with ${inp.engineers} engineer${inp.engineers === 1 ? '' : 's'})`;
    $('#sow-base-hrs').textContent = `${est.baseHours} hrs`;
    $('#sow-cont-hrs').textContent = `+${est.contingencyHours} hrs (${inp.contingencyPct}%)`;
    $('#sow-total-hrs').textContent = `${est.totalHours} hrs`;
    $('#sow-weeks').textContent = `${est.weeks} week${est.weeks === 1 ? '' : 's'}`;
  }

  function buildWhiteLabelHtml() {
    const s = state.summary;
    const inp = getSowInputs();
    const est = E.estimateSow(s.estimated_hours, inp);
    const today = new Date().toISOString().slice(0, 10);
    const waveRows = s.waves.map(w => `<tr><td><strong>Wave ${w.wave}</strong><br><small>${esc(w.title)}</small></td><td>${w.objects.length}</td><td>${w.hours} hrs</td><td>${esc(w.goal)}</td></tr>`).join('');
    const topObjs = [...state.objects].sort((a, b) => b.score - a.score).slice(0, 20).map(o =>
      `<tr><td><code>${esc(o.name)}</code></td><td>${esc(o.type)}</td><td>${o.tier}</td><td>${o.score}</td><td>${o.est_hours}h</td><td>${esc(Object.keys(o.risk_flags).concat(Object.keys(o.type_risks)).join(', ') || 'None')}</td></tr>`
    ).join('');

    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(inp.client)} — SQL Server to ${esc(E.TARGETS[state.target].short)} Migration Assessment</title>
<style>
  body{font-family:Inter,Arial,sans-serif;color:#16272f;margin:0;padding:36px;max-width:920px;margin:auto;line-height:1.55}
  header{border-bottom:2px solid #16272f;padding-bottom:16px;margin-bottom:24px;display:flex;justify-content:space-between;align-items:flex-end}
  h1{margin:0;font-size:28px;letter-spacing:-.03em}
  h2{margin:28px 0 10px;font-size:19px;border-bottom:1px solid #dce5eb;padding-bottom:6px;page-break-after:avoid}
  .meta{font-size:12.5px;color:#526775;text-align:right}
  .kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:18px 0}
  .kpi{border:1px solid #dce5eb;border-radius:8px;padding:12px 14px;background:#f7fafc}
  .kpi span{display:block;font-size:11px;text-transform:uppercase;color:#526775}
  .kpi strong{display:block;font-size:22px;margin-top:4px}
  table{width:100%;border-collapse:collapse;font-size:12.5px;margin-top:10px}
  th,td{padding:8px 10px;border-bottom:1px solid #dce5eb;text-align:left;vertical-align:top}
  th{background:#f5f8fa;font-size:11px;text-transform:uppercase;color:#526775}
  code{font-family:Consolas,monospace;font-size:12px}
  .sow-box{background:#f5f8fa;border:1px solid #bfd2df;border-radius:10px;padding:16px 20px;margin-top:12px}
  footer{margin-top:32px;padding-top:12px;border-top:1px solid #dce5eb;font-size:11.5px;color:#526775}
  @media print{body{padding:12px} .no-print{display:none}}
</style></head><body>
<header>
  <div><div style="font-size:12px;text-transform:uppercase;letter-spacing:.1em;color:#416c8c;font-weight:700">${esc(inp.firm)}</div><h1>SQL Server → ${esc(E.TARGETS[state.target].short)} Migration Assessment</h1><div style="color:#526775;margin-top:4px">Prepared for <strong>${esc(inp.client)}</strong> · Source: <code>${esc(s.source)}</code></div></div>
  <div class="meta">Date: ${today}<br>Target: ${esc(s.target_label)}<br>Zero-data deterministic scan</div>
</header>
<div class="kpis">
  <div class="kpi"><span>Objects Scanned</span><strong>${s.total_objects}</strong></div>
  <div class="kpi"><span>Complexity Index</span><strong>${s.complexity_index_0_100}/100</strong></div>
  <div class="kpi"><span>High-Risk Blockers</span><strong>${s.tier_counts.High || 0}</strong></div>
  <div class="kpi"><span>Est. Effort (+${inp.contingencyPct}%)</span><strong>${est.totalHours} hrs</strong></div>
</div>
<h2>Executive SOW &amp; Delivery Estimate</h2>
<div class="sow-box">
  <strong>Recommended Fixed-Scope Range:</strong> ${fmtMoney(est.lowCost)} – ${fmtMoney(est.highCost)} (Target: <strong>${fmtMoney(est.targetCost)}</strong> at ${fmtMoney(inp.rate)}/hr)<br>
  <strong>Projected Timeline:</strong> ~${est.weeks} week${est.weeks === 1 ? '' : 's'} with ${inp.engineers} dedicated engineer${inp.engineers === 1 ? '' : 's'} (${est.baseHours} base hrs + ${est.contingencyHours} contingency hrs).
</div>
<h2>3-Wave Migration Plan</h2>
<table><thead><tr><th>Wave</th><th>Objects</th><th>Effort</th><th>Scope &amp; Goal</th></tr></thead><tbody>${waveRows}</tbody></table>
<h2>Top Objects by Complexity &amp; Risk</h2>
<table><thead><tr><th>Object</th><th>Type</th><th>Tier</th><th>Score</th><th>Est.</th><th>Flagged Risks</th></tr></thead><tbody>${topObjs}</tbody></table>
<footer>Generated deterministically by ${esc(inp.firm)} using NorthTrace Migrate. Zero table data was read or transmitted. Heuristic effort estimates cover schema/code conversion and should be paired with integration and QA scoping.</footer>
</body></html>`;
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleFile(file) {
    if (!file) return;
    const lower = file.name.toLowerCase();
    try {
      if (lower.endsWith('.sql') || lower.endsWith('.txt')) {
        const text = E.decodeBuffer(await file.arrayBuffer());
        const objs = E.extractObjects(E.stripComments(text), file.name);
        runScan(objs, file.name, false);
      } else if (lower.endsWith('.dacpac') || lower.endsWith('.zip')) {
        if (!state.proUnlocked) {
          setStatus('Native .dacpac and multi-file .zip scanning is a Pro feature. Activate a Pro license key below, or click "Load 15-Object Demo" to preview all Pro capabilities.', true);
          $('#pricing')?.scrollIntoView({ behavior: 'smooth' });
          return;
        }
        const entries = await E.unzipEntries(await file.arrayBuffer());
        if (lower.endsWith('.dacpac')) {
          const model = entries.find(e => e.name.toLowerCase() === 'model.xml');
          if (!model) throw new Error('No model.xml found inside this .dacpac file.');
          const xml = E.decodeBuffer(await model.readBytes());
          const objs = E.parseDacpacModelXml(xml, file.name);
          runScan(objs, file.name, false);
        } else {
          const sqlEntries = entries.filter(e => e.name.toLowerCase().endsWith('.sql'));
          if (!sqlEntries.length) throw new Error('No .sql files found inside this .zip archive.');
          let all = [];
          for (const entry of sqlEntries) {
            const text = E.decodeBuffer(await entry.readBytes());
            all = all.concat(E.extractObjects(E.stripComments(text), entry.name));
          }
          runScan(all, `${file.name} (${sqlEntries.length} SQL files)`, false);
        }
      } else {
        setStatus('Please upload a .sql script, .dacpac archive, or .zip of SQL files.', true);
      }
    } catch (err) {
      setStatus(`Scan error: ${err.message || err}`, true);
    }
  }

  /* Wire UI events */
  $$('[data-target]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.target = btn.getAttribute('data-target');
      $$('[data-target]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      recompute();
    });
  });

  const drop = $('#mig-drop');
  const fileInput = $('#mig-file');
  if (drop && fileInput) {
    $('#mig-browse')?.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', e => handleFile(e.target.files[0]));
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('is-over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
    drop.addEventListener('drop', e => {
      e.preventDefault();
      drop.classList.remove('is-over');
      handleFile(e.dataTransfer.files[0]);
    });
  }

  $('#mig-run-paste')?.addEventListener('click', () => {
    const sql = ($('#mig-sql-paste')?.value || '').trim();
    if (!sql) { setStatus('Paste a SQL Server DDL script first, or click "Load 15-Object Demo".', true); return; }
    const objs = E.extractObjects(E.stripComments(sql), 'pasted-schema.sql');
    runScan(objs, 'pasted-schema.sql', false);
  });

  $$('[data-load-demo]').forEach(btn => {
    btn.addEventListener('click', () => {
      const objs = E.extractObjects(E.stripComments(E.DEMO_SQL), 'demo-midmarket-erp.sql');
      runScan(objs, 'demo-midmarket-erp.sql (Demo)', true);
      $('#mig-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  /* Result tabs */
  $$('[data-mig-tab]').forEach(tab => {
    tab.addEventListener('click', () => {
      const id = tab.getAttribute('data-mig-tab');
      $$('[data-mig-tab]').forEach(t => t.setAttribute('aria-selected', String(t === tab)));
      $$('[data-mig-pane]').forEach(p => { p.hidden = p.getAttribute('data-mig-pane') !== id; });
    });
  });

  /* Object filters */
  $$('[data-tier-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.tierFilter = btn.getAttribute('data-tier-filter');
      $$('[data-tier-filter]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      renderObjects();
    });
  });
  $('#obj-search')?.addEventListener('input', e => {
    state.search = e.target.value;
    renderObjects();
  });

  /* SOW live inputs */
  ['#sow-rate', '#sow-engineers', '#sow-util', '#sow-contingency', '#sow-firm', '#sow-client'].forEach(sel => {
    $(sel)?.addEventListener('input', renderSow);
  });

  /* Exports */
  $('#export-pdf')?.addEventListener('click', () => {
    if (!hasProAccess() || !state.summary) return;
    const w = window.open('', '_blank', 'width=980,height=780');
    if (!w) { setStatus('Please allow pop-ups to print the White-Label PDF report, or use Download HTML.', true); return; }
    w.document.open();
    w.document.write(buildWhiteLabelHtml());
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300);
  });

  $('#export-html')?.addEventListener('click', () => {
    if (!hasProAccess() || !state.summary) return;
    downloadFile('northtrace-migration-sow-report.html', buildWhiteLabelHtml(), 'text/html;charset=utf-8');
  });

  $('#export-csv')?.addEventListener('click', () => {
    if (!hasProAccess() || !state.objects.length) return;
    const header = ['object_name', 'type', 'tier', 'score', 'est_hours', 'lines', 'risk_flags', 'type_risks', 'depends_on', 'source_file'];
    const rows = state.objects.map(o => [
      o.name, o.type, o.tier, o.score, o.est_hours, o.lines,
      Object.keys(o.risk_flags).join(';'), Object.keys(o.type_risks).join(';'),
      o.depends_on.join(';'), o.sourceFile,
    ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));
    downloadFile('northtrace-migration-backlog.csv', [header.join(','), ...rows].join('\n'), 'text/csv;charset=utf-8');
  });

  $('#export-json')?.addEventListener('click', () => {
    if (!hasProAccess() || !state.summary) return;
    downloadFile('northtrace-migration-assessment.json', JSON.stringify({ summary: state.summary, objects: state.objects }, null, 2), 'application/json');
  });

  /* License key activation */
  const keyInput = $('#pro-key-input');
  const keyMsg = $('#pro-key-msg');
  try {
    const saved = localStorage.getItem(PRO_KEY_STORAGE);
    if (saved && isValidProKey(saved)) {
      state.proUnlocked = true;
      if (keyInput) keyInput.value = saved;
    }
  } catch (_) {}

  $('#pro-key-form')?.addEventListener('submit', e => {
    e.preventDefault();
    const val = (keyInput?.value || '').trim();
    if (isValidProKey(val)) {
      state.proUnlocked = true;
      try { localStorage.setItem(PRO_KEY_STORAGE, val.toUpperCase()); } catch (_) {}
      if (keyMsg) { keyMsg.textContent = 'Pro license activated on this browser.'; keyMsg.style.color = '#175c3c'; }
      syncProUI();
    } else {
      if (keyMsg) { keyMsg.textContent = 'Invalid license key format. Contact hello@signalnorthdata.com for support.'; keyMsg.style.color = '#8e2727'; }
    }
  });

  /* Wire checkout buttons */
  $$('[data-checkout]').forEach(a => {
    const plan = a.getAttribute('data-checkout');
    if (CHECKOUT_URLS[plan]) a.setAttribute('href', CHECKOUT_URLS[plan]);
  });

  syncProUI();
})();
