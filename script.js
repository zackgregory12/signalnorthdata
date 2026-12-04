(() => {
  const menu = document.querySelector('.menu-toggle');
  const navigation = document.querySelector('#site-navigation');
  const closeMenu = () => {
    if (!menu || !navigation) return;
    menu.setAttribute('aria-expanded', 'false');
    navigation.classList.remove('is-open');
    menu.querySelector('span').textContent = '+';
  };
  if (menu && navigation) {
    menu.addEventListener('click', () => {
      const open = menu.getAttribute('aria-expanded') !== 'true';
      menu.setAttribute('aria-expanded', String(open));
      navigation.classList.toggle('is-open', open);
      menu.querySelector('span').textContent = open ? '−' : '+';
    });
    navigation.querySelectorAll('a').forEach(a => a.addEventListener('click', closeMenu));
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
        closeMenu(); menu.focus();
      }
    });
    window.matchMedia('(min-width: 801px)').addEventListener('change', e => { if (e.matches) closeMenu(); });
  }
  const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
  function selectTab(tab) {
    tabs.forEach(t => {
      const selected = t === tab;
      t.setAttribute('aria-selected', String(selected));
      t.tabIndex = selected ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !selected;
    });
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', e => {
      let next = i;
      if (e.key === 'ArrowRight') next = (i + 1) % tabs.length;
      else if (e.key === 'ArrowLeft') next = (i + tabs.length - 1) % tabs.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = tabs.length - 1;
      else return;
      e.preventDefault(); selectTab(tabs[next]); tabs[next].focus();
    });
  });
})();

(() => {
  const stage = document.getElementById('brand-reveal');
  const canvas = document.getElementById('reveal-canvas');
  if (!stage || !canvas) return;

  const ctx = canvas.getContext('2d');
  const toggle = document.getElementById('reveal-toggle');
  const replay = document.getElementById('reveal-replay');
  const line1 = document.getElementById('reveal-line-1');
  const line2 = document.getElementById('reveal-line-2');
  const lockup = document.getElementById('reveal-lockup');
  const tagline = document.getElementById('reveal-tagline');
  const sheen = document.getElementById('reveal-sheen');
  const progressBar = document.getElementById('reveal-progress-bar');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  const DURATION = 6.4;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const easeOutCubic = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

  const orbits = [
    { rx: 0.42, ry: 0.21, rot: -0.34, ox: -0.06, oy: -0.04, speed: 0.52, phase: 0.4, dot: '#2b536f' },
    { rx: 0.36, ry: 0.17, rot: 0.42, ox: 0.05, oy: 0.03, speed: -0.64, phase: 1.9, dot: '#4a86c5' },
    { rx: 0.47, ry: 0.25, rot: 0.14, ox: -0.03, oy: 0.05, speed: 0.44, phase: 3.1, dot: '#6ba3d6' },
    { rx: 0.30, ry: 0.15, rot: -0.62, ox: 0.04, oy: -0.05, speed: 0.72, phase: 4.4, dot: '#416c8c' },
    { rx: 0.40, ry: 0.28, rot: 0.78, ox: -0.04, oy: 0.02, speed: -0.48, phase: 5.2, dot: '#16272f' },
    { rx: 0.25, ry: 0.19, rot: -0.18, ox: 0.02, oy: -0.02, speed: 0.85, phase: 2.6, dot: '#4a86c5' },
  ];

  let width = 0, height = 0, dpr = 1;
  let elapsed = 0;
  let playing = false;
  let finished = false;
  let advanced = false;
  let lastTs = null;
  let rafId = null;

  function resize() {
    const rect = stage.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(320, rect.width);
    height = Math.max(240, rect.height);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    render(elapsed);
  }

  function syncButton() {
    if (!toggle) return;
    toggle.textContent = finished ? 'Play reveal' : (playing ? 'Pause' : 'Play reveal');
  }

  function advance() {
    if (advanced) return;
    advanced = true;
    const next = document.getElementById('hero') || document.getElementById('advisory');
    if (!next || document.hidden || reduced.matches) return;
    if (stage.getBoundingClientRect().bottom <= 100) return;
    next.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function drawStar(cx, cy, radius, alpha) {
    if (alpha <= 0.005 || radius <= 1) return;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalAlpha = alpha;
    const inner = radius * 0.16;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? radius : inner;
      const a = (i * Math.PI) / 4 - Math.PI / 2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
    grad.addColorStop(0, '#4a86c5');
    grad.addColorStop(0.55, 'rgba(65,108,140,0.45)');
    grad.addColorStop(1, 'rgba(65,108,140,0)');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();
  }

  function render(t) {
    ctx.clearRect(0, 0, width, height);
    const cx = width * 0.5;
    const cy = height * 0.5;
    const base = Math.min(width, height);

    // 0 -> 1 as fragmented orbits align into concentric geometry (2.4s to 4.1s).
    const align = easeOutCubic(smooth(2.4, 4.1, t));
    // Fade orbits cleanly to zero as they crystallize into the final lockup.
    const orbitAlpha = lerp(1, 0, smooth(3.65, 4.55, t));

    orbits.forEach((o, idx) => {
      const targetR = base * (0.24 + (idx % 3) * 0.11);
      const rx = lerp(width * o.rx, targetR, align);
      const ry = lerp(height * o.ry, targetR * 0.88, align);
      const rot = lerp(o.rot, 0, align);
      const ox = cx + lerp(width * o.ox, 0, align);
      const oy = cy + lerp(height * o.oy, 0, align);

      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(65, 108, 140, ${(0.17 * orbitAlpha).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Travelling data signal pulse along each orbit.
      const angle = o.phase + t * o.speed * (1 + align * 0.65);
      const trailLen = 0.42;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, angle - trailLen, angle, false);
      ctx.strokeStyle = `rgba(74, 134, 197, ${(0.52 * orbitAlpha).toFixed(3)})`;
      ctx.lineWidth = 1.85;
      ctx.stroke();

      const px = Math.cos(angle) * rx;
      const py = Math.sin(angle) * ry;
      ctx.beginPath();
      ctx.arc(px, py, 3.1, 0, Math.PI * 2);
      ctx.fillStyle = o.dot;
      ctx.globalAlpha = 0.78 * orbitAlpha;
      ctx.fill();
      ctx.restore();
    });

    // Soft radial clearing behind Act 1 & Act 2 headlines (no hard rectangular box).
    const textMask = (smooth(0.1, 0.5, t) - smooth(3.45, 3.95, t));
    if (textMask > 0.01) {
      const rad = ctx.createRadialGradient(cx, cy, base * 0.08, cx, cy, width * 0.36);
      rad.addColorStop(0, `rgba(255,255,255,${(0.92 * textMask).toFixed(3)})`);
      rad.addColorStop(0.55, `rgba(255,255,255,${(0.58 * textMask).toFixed(3)})`);
      rad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = rad;
      ctx.fillRect(0, 0, width, height);
    }

    // Precision convergence star pulse right as lockup crystallizes (3.55s -> 4.45s).
    const pulseIn = smooth(3.55, 3.95, t);
    const pulseOut = 1 - smooth(3.95, 4.55, t);
    const pulse = pulseIn * pulseOut;
    drawStar(cx, cy, base * lerp(0.08, 0.32, smooth(3.55, 4.45, t)), pulse * 0.72);

    // Subtle expanding ripple ring on lockup reveal.
    const ringT = smooth(3.8, 4.9, t);
    if (ringT > 0 && ringT < 1) {
      ctx.beginPath();
      ctx.arc(cx, cy, base * lerp(0.06, 0.42, easeOutCubic(ringT)), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(74, 134, 197, ${((1 - ringT) * 0.24).toFixed(3)})`;
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }

    // Act 1 copy: 0.20s -> 2.10s
    const l1In = easeOutCubic(smooth(0.20, 0.75, t));
    const l1Out = smooth(1.75, 2.15, t);
    const l1Op = clamp(l1In * (1 - l1Out), 0, 1);
    const l1Y = lerp(14, 0, l1In) - lerp(0, 12, l1Out);
    line1.style.opacity = l1Op.toFixed(3);
    line1.style.transform = `translateY(calc(-50% + ${l1Y.toFixed(1)}px))`;

    // Act 2 copy: 2.05s -> 3.85s
    const l2In = easeOutCubic(smooth(2.05, 2.60, t));
    const l2Out = smooth(3.45, 3.88, t);
    const l2Op = clamp(l2In * (1 - l2Out), 0, 1);
    const l2Y = lerp(14, 0, l2In) - lerp(0, 12, l2Out);
    line2.style.opacity = l2Op.toFixed(3);
    line2.style.transform = `translateY(calc(-50% + ${l2Y.toFixed(1)}px))`;

    // Act 3 brand lockup: 3.85s -> 6.40s
    const lkIn = easeOutCubic(smooth(3.85, 4.65, t));
    lockup.style.opacity = lkIn.toFixed(3);
    lockup.style.transform = `scale(${lerp(0.955, 1, lkIn).toFixed(4)})`;

    const tagIn = easeOutCubic(smooth(4.35, 5.05, t));
    tagline.style.opacity = tagIn.toFixed(3);
    tagline.style.transform = `translateY(${lerp(12, 0, tagIn).toFixed(1)}px)`;

    // Refined diagonal sheen: 4.80s -> 5.65s (never obscures text)
    const shT = smooth(4.80, 5.65, t);
    sheen.style.transform = `translateX(${lerp(-120, 145, shT).toFixed(1)}%)`;

    progressBar.style.width = `${clamp((t / DURATION) * 100, 0, 100).toFixed(2)}%`;
  }

  function tick(ts) {
    if (!playing) return;
    if (lastTs === null) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    elapsed = Math.min(DURATION, elapsed + dt);
    render(elapsed);
    if (elapsed >= DURATION) {
      playing = false;
      finished = true;
      syncButton();
      setTimeout(advance, 450);
      return;
    }
    rafId = requestAnimationFrame(tick);
  }

  function start(fromZero) {
    if (fromZero) {
      elapsed = 0;
      finished = false;
      advanced = false;
    } else if (finished) {
      elapsed = 0;
      finished = false;
      advanced = false;
    }
    playing = true;
    lastTs = null;
    syncButton();
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(tick);
  }

  function pause() {
    playing = false;
    cancelAnimationFrame(rafId);
    syncButton();
  }

  toggle.addEventListener('click', () => {
    if (playing) pause();
    else start(false);
  });
  replay.addEventListener('click', () => start(true));
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => { if (document.hidden && playing) pause(); });
  reduced.addEventListener('change', () => {
    if (reduced.matches) { pause(); elapsed = DURATION; finished = true; render(elapsed); syncButton(); }
  });

  resize();
  if (reduced.matches) {
    elapsed = DURATION;
    finished = true;
    render(elapsed);
    syncButton();
  } else {
    start(true);
  }
})();

/* Copy email buttons */
(() => {
  document.querySelectorAll('[data-copy-email]').forEach(btn => {
    const email = btn.getAttribute('data-copy-email');
    const original = btn.textContent;
    let timer = null;
    btn.addEventListener('click', async () => {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(email);
        } else {
          const ta = document.createElement('textarea');
          ta.value = email;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
        }
        btn.textContent = 'Copied ✓';
      } catch (_) {
        btn.textContent = email;
      }
      clearTimeout(timer);
      timer = setTimeout(() => { btn.textContent = original; }, 2200);
    });
  });
})();

/* Netlify Forms AJAX submission */
(() => {
  document.querySelectorAll('form[data-netlify="true"]').forEach(form => {
    const status = form.querySelector('.form-status');
    const submitBtn = form.querySelector('button[type="submit"]');
    const originalLabel = submitBtn ? submitBtn.textContent : '';

    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (!form.checkValidity()) {
        form.reportValidity();
        return;
      }
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Sending…';
      }
      if (status) {
        status.className = 'form-status';
        status.textContent = '';
      }
      const action = form.getAttribute('action') || window.location.pathname;
      const body = new URLSearchParams(new FormData(form)).toString();
      try {
        const res = await fetch(action, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
        });
        if (res.ok) {
          form.reset();
          if (status) {
            status.className = 'form-status is-success';
            status.textContent = 'Thanks — your message has been sent to Zack. Expect a reply within one business day.';
          }
        } else if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
          if (status) {
            status.className = 'form-status is-success';
            status.textContent = 'Local preview mode: Netlify Forms will capture this submission once deployed to signalnorthdata.com.';
          }
        } else {
          throw new Error(`HTTP ${res.status}`);
        }
      } catch (_) {
        if (status) {
          status.className = 'form-status is-error';
          status.innerHTML = 'We could not send the form right now. Please email <a href="mailto:hello@signalnorthdata.com" style="text-decoration:underline;font-weight:600">hello@signalnorthdata.com</a> directly.';
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = originalLabel;
        }
      }
    });
  });
})();

/* Deterministic 6-step Fix Replay Stepper (exact trustsprint/resolve.py trajectory) */
(() => {
  const root = document.getElementById('replay-stepper');
  if (!root) return;

  const STEPS = [
    {
      gap: '+$4,235,846.97',
      isZero: false,
      open: '826',
      closedPct: 0,
      badge: 'Step 0 · Baseline',
      note: 'Before applying any fixes: ERP revenue is $86,762,206.65 (4,968 invoices) vs. reported BI revenue of $90,998,053.62 (4,822 rows). Click any step above—or press Next fix—to watch deterministic code replay each fix on a copy of the BI extract.',
    },
    {
      gap: '+$902,105.35',
      isZero: false,
      open: '226',
      closedPct: 78.7,
      badge: 'Step 1 · −$3,333,741.62',
      note: 'fx_unconverted: Convert non-USD entity amounts at the period rate (CAD 0.7150) before aggregation; carry currency in the BI model grain.',
    },
    {
      gap: '+$324,663.21',
      isZero: false,
      open: '76',
      closedPct: 92.3,
      badge: 'Step 2 · −$577,442.14',
      note: 'filter_drift: Remove the document-type filter so credit memos net against revenue as they do in the ERP.',
    },
    {
      gap: '−$167,746.84',
      isZero: false,
      open: '56',
      closedPct: 96.0,
      badge: 'Step 3 · −$492,410.05',
      note: 'join_fanout: Make the offending join one-row-per-invoice (deduplicate the dimension or aggregate before joining). Clearing the fan-out exposes the $167.7k timing understatement underneath.',
    },
    {
      gap: '$0.00',
      isZero: true,
      open: '24',
      closedPct: 100,
      badge: 'Step 4 · +$167,746.84',
      note: 'period_cutoff: Assign the reporting period from the ERP local posting date (America/Chicago), not the UTC timestamp. Net dollar gap hits $0.00, while 24 offsetting key-mapping records remain open.',
    },
    {
      gap: '$0.00',
      isZero: true,
      open: '0',
      closedPct: 100,
      badge: 'Step 5 · 12 pairs resolved',
      note: 'mapping_fold: Correct the invoice key mapping so each ERP invoice keeps its own reporting key. Deterministic replay complete: $0.00 variance across 0 open discrepancy records.',
    },
  ];

  const buttons = Array.from(root.querySelectorAll('[data-replay-step]'));
  const gapEl = root.querySelector('[data-replay-gap]');
  const openEl = root.querySelector('[data-replay-open]');
  const pctEl = root.querySelector('[data-replay-pct]');
  const barEl = root.querySelector('[data-replay-bar]');
  const badgeEl = root.querySelector('[data-replay-badge]');
  const noteEl = root.querySelector('[data-replay-note]');
  const nextBtn = root.querySelector('[data-replay-next]');
  const resetBtn = root.querySelector('[data-replay-reset]');

  let current = 0;

  function renderStep(idx) {
    current = Math.max(0, Math.min(STEPS.length - 1, idx));
    const s = STEPS[current];
    buttons.forEach((btn, i) => {
      btn.setAttribute('aria-pressed', String(i === current));
      btn.setAttribute('data-done', String(i > 0 && i <= current));
    });
    gapEl.textContent = s.gap;
    gapEl.classList.toggle('is-zero', s.isZero);
    openEl.textContent = s.open;
    openEl.classList.toggle('is-zero', s.open === '0');
    pctEl.textContent = `${s.closedPct.toFixed(1)}%`;
    barEl.style.width = `${s.closedPct}%`;
    badgeEl.textContent = s.badge;
    noteEl.textContent = s.note;
    if (nextBtn) {
      nextBtn.textContent = current === STEPS.length - 1 ? 'Replay from start ↻' : `Next fix (${current + 1}/5) →`;
    }
  }

  buttons.forEach((btn, i) => btn.addEventListener('click', () => renderStep(i)));
  if (nextBtn) {
    nextBtn.addEventListener('click', () => {
      renderStep(current === STEPS.length - 1 ? 0 : current + 1);
    });
  }
  if (resetBtn) {
    resetBtn.addEventListener('click', () => renderStep(0));
  }
  renderStep(0);
})();
