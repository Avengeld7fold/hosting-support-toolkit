// Content script: floating panel HST langsung di halaman Tab 1.
// Gantikan Document PiP API yang selalu melayang di semua tab/aplikasi.
// Panel DOM murni → otomatis hanya ada di tab ini, tidak bocor ke tab lain.
//
// Flow:
// 1. Popup minimize → pill muncul di halaman (targeted message ke tab aktif)
// 2. Klik pill → panel DOM di-inject langsung ke halaman (pojok kanan bawah)
// 3. Panel bisa di-drag + resize, punya tombol close
// 4. Pindah tab → panel otomatis tidak terlihat (DOM tab ini di-background)
//
// Styling inline JS + animasi Web Animations API — CSP-safe.

(() => {
  if (document.getElementById('hst-pip-launcher-host')) return;

  const POS_KEY = 'ui:pip-launcher-pos';
  const CLOSE_KEY = 'ui:pip-close';

  // ---- Pill launcher (sama seperti sebelumnya) ----
  const host = document.createElement('div');
  host.id = 'hst-pip-launcher-host';
  host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;top:0;left:0;width:0;height:0;';

  const pill = document.createElement('div');
  pill.setAttribute('role', 'button');
  pill.style.cssText = [
    'position:fixed', 'display:none', 'align-items:center', 'gap:8px',
    'padding:9px 14px 9px 11px', 'border-radius:9999px',
    'background:linear-gradient(135deg,#0ea5e9,#6366f1)',
    'box-shadow:0 8px 24px rgba(14,165,233,.5),0 0 0 1px rgba(255,255,255,.18)',
    'color:#fff', "font:600 12px/1 ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif",
    'cursor:grab', 'user-select:none', '-webkit-user-select:none',
    'pointer-events:auto', 'white-space:nowrap',
  ].join(';');

  const pipIcon =
    '<svg viewBox="0 0 24 24" style="width:18px;height:18px;fill:none;stroke:#fff;stroke-width:2;stroke-linejoin:round;pointer-events:none;flex:none;"><rect x="3" y="4" width="18" height="15" rx="2"/><rect x="11.5" y="11" width="7.5" height="5.5" rx="1" fill="#fff" stroke="none"/></svg>';
  const label = document.createElement('span');
  label.textContent = 'Buka Panel';
  label.style.pointerEvents = 'none';

  const dismiss = document.createElement('span');
  dismiss.textContent = '✕';
  dismiss.title = 'Sembunyikan';
  dismiss.style.cssText = 'margin-left:4px;padding:0 3px;font-size:11px;opacity:.7;pointer-events:auto;cursor:pointer;';

  pill.innerHTML = pipIcon;
  pill.appendChild(label);
  pill.appendChild(dismiss);
  host.appendChild(pill);

  const PILL_W = 150;
  const PILL_H = 40;
  let px = window.innerWidth - PILL_W - 20;
  let py = window.innerHeight - PILL_H - 20;
  let pulse: Animation | null = null;

  function applyPos() {
    px = Math.max(8, Math.min(px, window.innerWidth - PILL_W - 8));
    py = Math.max(8, Math.min(py, window.innerHeight - PILL_H - 8));
    pill.style.left = `${px}px`;
    pill.style.top = `${py}px`;
  }

  function showPill() {
    pill.style.display = 'flex';
    applyPos();
    pulse?.cancel();
    pulse = pill.animate([
      { boxShadow: '0 8px 24px rgba(14,165,233,.5),0 0 0 1px rgba(255,255,255,.18)' },
      { boxShadow: '0 8px 30px rgba(14,165,233,.85),0 0 0 5px rgba(56,189,248,.22)' },
      { boxShadow: '0 8px 24px rgba(14,165,233,.5),0 0 0 1px rgba(255,255,255,.18)' },
    ], { duration: 1600, iterations: Infinity, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  }

  function hidePill() {
    pill.style.display = 'none';
    pulse?.cancel();
    pulse = null;
  }

  // ---- Pill drag ----
  let dragging = false, moved = false, sx = 0, sy = 0, ox = 0, oy = 0;

  pill.addEventListener('pointerdown', (e: PointerEvent) => {
    if (e.target === dismiss) return;
    dragging = true; moved = false;
    sx = e.clientX; sy = e.clientY;
    ox = px; oy = py;
    pill.style.cursor = 'grabbing';
    pulse?.cancel();
    pill.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  pill.addEventListener('pointermove', (e: PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
    px = ox + dx; py = oy + dy;
    applyPos();
  });

  pill.addEventListener('pointerup', (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    pill.releasePointerCapture(e.pointerId);
    pill.style.cursor = 'grab';
    if (moved) {
      void chrome.storage.local.set({ [POS_KEY]: { x: px, y: py } });
    } else {
      injectPanel();
    }
  });

  dismiss.addEventListener('click', (e) => { e.stopPropagation(); hidePill(); });

  // ---- Floating Panel (gantikan Document PiP API) ----
  let panelEl: HTMLDivElement | null = null;

  const PANEL_W = 400;
  const PANEL_H = 580;

  function injectPanel() {
    if (panelEl) return; // sudah ada
    hidePill();

    const container = document.createElement('div');
    container.id = 'hst-floating-panel';

    // Perhitungan posisi: 16px dari kanan bawah viewport
    const top = Math.max(0, window.innerHeight - PANEL_H - 16);
    const left = Math.max(0, window.innerWidth - PANEL_W - 16);

    container.style.cssText = [
      'all:initial',
      'position:fixed', `top:${top}px`, `left:${left}px`,
      `width:${PANEL_W}px`, `height:${PANEL_H}px`,
      'z-index:2147483646',
      'border-radius:14px', 'overflow:hidden',
      'box-shadow:0 8px 32px rgba(0,0,0,.55),0 0 0 1px rgba(255,255,255,.08)',
      'background:#0b0d10',
      'display:flex', 'flex-direction:column',
      'font-family:ui-sans-serif,system-ui,-apple-system,sans-serif',
    ].join(';');

    // Header drag bar
    const header = document.createElement('div');
    header.style.cssText = [
      'flex:none', 'height:32px',
      'background:rgba(255,255,255,.04)',
      'border-bottom:1px solid rgba(255,255,255,.06)',
      'display:flex', 'align-items:center',
      'padding:0 10px', 'cursor:grab', 'user-select:none',
    ].join(';');

    const title = document.createElement('span');
    title.textContent = 'Hosting Support Toolkit';
    title.style.cssText = 'font-size:11px;font-weight:600;color:rgba(255,255,255,.6);pointer-events:none;';

    const closeBtn = document.createElement('button');
    closeBtn.textContent = '✕';
    closeBtn.title = 'Tutup panel';
    closeBtn.style.cssText = [
      'margin-left:auto', 'background:none', 'border:none',
      'color:rgba(255,255,255,.5)', 'font-size:14px',
      'cursor:pointer', 'padding:2px 6px', 'border-radius:4px',
      'line-height:1',
    ].join(';');
    closeBtn.addEventListener('mouseenter', () => { closeBtn.style.color = '#f5f5f7'; closeBtn.style.background = 'rgba(255,69,58,.3)'; });
    closeBtn.addEventListener('mouseleave', () => { closeBtn.style.color = 'rgba(255,255,255,.5)'; closeBtn.style.background = 'none'; });
    closeBtn.addEventListener('click', () => removePanel());

    header.appendChild(title);
    header.appendChild(closeBtn);
    container.appendChild(header);

    // Iframe content
    const iframe = document.createElement('iframe');
    iframe.src = chrome.runtime.getURL('src/popup/index.html?pip=1');
    iframe.style.cssText = 'flex:1;width:100%;border:none;background:#0b0d10;';
    container.appendChild(iframe);

    document.documentElement.appendChild(container);
    panelEl = container;

    // Panel drag (via header)
    let pDragging = false, pSX = 0, pSY = 0, pOX = 0, pOY = 0;

    header.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.target === closeBtn) return;
      pDragging = true;
      pSX = e.clientX; pSY = e.clientY;
      pOX = container.offsetLeft; pOY = container.offsetTop;
      header.style.cursor = 'grabbing';
      header.setPointerCapture(e.pointerId);
      e.preventDefault();
    });

    header.addEventListener('pointermove', (e: PointerEvent) => {
      if (!pDragging) return;
      const nx = pOX + (e.clientX - pSX);
      const ny = pOY + (e.clientY - pSY);
      container.style.left = `${Math.max(-panelW + 60, Math.min(nx, window.innerWidth - 60))}px`;
      container.style.top = `${Math.max(0, Math.min(ny, window.innerHeight - 40))}px`;
    });

    header.addEventListener('pointerup', (e: PointerEvent) => {
      if (!pDragging) return;
      pDragging = false;
      header.style.cursor = 'grab';
      header.releasePointerCapture(e.pointerId);
    });

    // ---- Resize handles ----
    let panelW = PANEL_W, panelH = PANEL_H;
    const MIN_W = 320, MIN_H = 360;

    interface HandleDef { style: string; dirs: number[] }
    const handleDefs: HandleDef[] = [
      { style: 'top:0;left:8px;right:8px;height:6px;', dirs: [0] },
      { style: 'bottom:0;left:8px;right:8px;height:6px;', dirs: [2] },
      { style: 'left:0;top:8px;bottom:8px;width:6px;', dirs: [3] },
      { style: 'right:0;top:8px;bottom:8px;width:6px;', dirs: [1] },
      { style: 'top:0;left:0;width:12px;height:12px;', dirs: [0, 3] },
      { style: 'top:0;right:0;width:12px;height:12px;', dirs: [0, 1] },
      { style: 'bottom:0;left:0;width:12px;height:12px;', dirs: [2, 3] },
      { style: 'bottom:0;right:0;width:12px;height:12px;', dirs: [2, 1] },
    ];
    const cursors: Record<string, string> = {
      '0': 'n-resize', '2': 's-resize', '3': 'w-resize', '1': 'e-resize',
      '0,3': 'nw-resize', '0,1': 'ne-resize', '2,3': 'sw-resize', '2,1': 'se-resize',
    };

    handleDefs.forEach((def) => {
      const h = document.createElement('div');
      h.style.cssText = `position:absolute;z-index:10;${def.style}cursor:${cursors[def.dirs.join(',')]};`;
      container.appendChild(h);

      h.addEventListener('pointerdown', (e: PointerEvent) => {
        rDragging = true; rDirs = def.dirs;
        rSX = e.clientX; rSY = e.clientY;
        rOW = panelW; rOH = panelH;
        rOX = container.offsetLeft; rOY = container.offsetTop;
        h.setPointerCapture(e.pointerId);
        e.preventDefault();
        e.stopPropagation();
      });

      h.addEventListener('pointermove', (e: PointerEvent) => {
        if (!rDragging) return;
        const dx = e.clientX - rSX;
        const dy = e.clientY - rSY;
        let nw = rOW, nh = rOH, nl = rOX, nt = rOY;

        if (rDirs.includes(1)) nw = Math.max(MIN_W, rOW + dx);
        if (rDirs.includes(3)) { nw = Math.max(MIN_W, rOW - dx); nl = rOX + dx; }
        if (rDirs.includes(2)) nh = Math.max(MIN_H, rOH + dy);
        if (rDirs.includes(0)) { nh = Math.max(MIN_H, rOH - dy); nt = rOY + dy; }

        container.style.width = `${nw}px`;
        container.style.height = `${nh}px`;
        container.style.left = `${nl}px`;
        container.style.top = `${nt}px`;
        panelW = nw; panelH = nh;
      });

      h.addEventListener('pointerup', (e: PointerEvent) => {
        rDragging = false;
        h.releasePointerCapture(e.pointerId);
      });
    });

    let rDragging = false, rDirs: number[] = [], rSX = 0, rSY = 0;
    let rOW = 0, rOH = 0, rOX = 0, rOY = 0;

    // Resize observer: jaga panel tetap dalam viewport saat resize window
    const onResize = () => {
      if (!panelEl) return;
      container.style.left = `${Math.max(-panelW + 60, Math.min(container.offsetLeft, window.innerWidth - 60))}px`;
      container.style.top = `${Math.max(0, Math.min(container.offsetTop, window.innerHeight - 40))}px`;
    };
    window.addEventListener('resize', onResize);
    container.addEventListener('remove', () => window.removeEventListener('resize', onResize), { once: true });
  }

  function removePanel() {
    panelEl?.remove();
    panelEl = null;
  }

  // ---- Messaging ----
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'show-bubble') showPill();
    if (msg?.type === 'hide-bubble') hidePill();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    // Close dari dalam popup (tombol ✕ di App.tsx PiP mode)
    if (changes[CLOSE_KEY]) removePanel();
    // Posisi pill
    if (changes[POS_KEY]?.newValue) {
      const p = changes[POS_KEY].newValue as { x: number; y: number };
      px = p.x; py = p.y;
      if (pill.style.display !== 'none') applyPos();
    }
  });

  void chrome.storage.local.get(POS_KEY).then((data) => {
    if (data[POS_KEY]) { px = data[POS_KEY].x; py = data[POS_KEY].y; }
  });

  document.documentElement.appendChild(host);
})();
export {};
