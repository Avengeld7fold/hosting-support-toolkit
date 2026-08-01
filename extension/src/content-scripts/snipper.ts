// Content Script: Snipping Area Selector & Floating Glass Screenshot Editor Modal

interface Message {
  type?: string;
  dataUrl?: string;
}

import { COLORS, drawShape, type Shape, type Tool } from '../lib/screenshot-utils';

// Listen for message from background script
if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message: Message) => {
    if (message?.type === 'start-quick-snipping' && message.dataUrl) {
      initAreaSnipper(message.dataUrl);
    }
  });
}

// Page-level keyboard shortcut fallback listener (Cmd+Shift+S or Alt+Shift+S)
if (typeof window !== 'undefined') {
  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      // Ignore if user is typing inside text inputs, textareas, or contenteditable elements
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      const isCmdOrCtrl = e.metaKey || e.ctrlKey;
      const isShift = e.shiftKey;
      const isKeyS = e.key === 's' || e.key === 'S' || e.code === 'KeyS';

      // Trigger on Cmd+Shift+S / Ctrl+Shift+S or Alt+Shift+S
      if ((isCmdOrCtrl && isShift && isKeyS) || (e.altKey && isShift && isKeyS)) {
        e.preventDefault();
        e.stopPropagation();
        if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
          void chrome.runtime.sendMessage({ type: 'trigger-quick-snipping' }).catch(() => {});
        }
      }
    },
    true,
  );
}

function initAreaSnipper(fullDataUrl: string) {
  // Prevent duplicate overlays
  if (document.getElementById('hst-snipper-overlay')) return;

  const img = new Image();
  img.src = fullDataUrl;
  img.onload = () => {
    showSelectionOverlay(img, fullDataUrl);
  };
}

function showSelectionOverlay(img: HTMLImageElement, fullDataUrl: string) {
  const overlay = document.createElement('div');
  overlay.id = 'hst-snipper-overlay';
  overlay.style.cssText = `
    position: fixed;
    inset: 0;
    z-index: 2147483647;
    background: rgba(0, 0, 0, 0.4);
    cursor: crosshair;
    user-select: none;
    font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
  `;

  const badge = document.createElement('div');
  badge.style.cssText = `
    position: fixed;
    top: 20px;
    left: 50%;
    transform: translateX(-50%);
    background: rgba(15, 23, 42, 0.85);
    border: 1px solid rgba(255, 255, 255, 0.15);
    backdrop-filter: blur(12px);
    color: #f8fafc;
    padding: 8px 16px;
    border-radius: 9999px;
    font-size: 12px;
    font-weight: 500;
    box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.5);
    pointer-events: none;
    z-index: 2147483647;
  `;
  badge.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#3b9cff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:6px;"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg><b>Tarik kursor</b> untuk memilih area screenshot • <b>Klik 1x</b> untuk Layar Penuh • <b>Esc</b> untuk Batal`;
  overlay.appendChild(badge);

  const selBox = document.createElement('div');
  selBox.style.cssText = `
    position: fixed;
    border: 2px dashed #38bdf8;
    background: rgba(56, 189, 248, 0.1);
    box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.45);
    pointer-events: none;
    display: none;
    z-index: 2147483647;
  `;

  const dimLabel = document.createElement('div');
  dimLabel.style.cssText = `
    position: absolute;
    bottom: -24px;
    right: 0;
    background: #0284c7;
    color: #ffffff;
    font-size: 10px;
    font-weight: 600;
    padding: 2px 6px;
    border-radius: 4px;
    font-family: monospace;
  `;
  selBox.appendChild(dimLabel);
  overlay.appendChild(selBox);

  document.body.appendChild(overlay);

  let startX = 0;
  let startY = 0;
  let isDragging = false;

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      cleanup();
    }
  };

  const cleanup = () => {
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  };

  window.addEventListener('keydown', onKeyDown);

  overlay.onmousedown = (e) => {
    if (e.button !== 0) return;
    isDragging = true;
    startX = e.clientX;
    startY = e.clientY;
    selBox.style.display = 'block';
    updateBox(e.clientX, e.clientY);
  };

  overlay.onmousemove = (e) => {
    if (!isDragging) return;
    updateBox(e.clientX, e.clientY);
  };

  function updateBox(curX: number, curY: number) {
    const x1 = Math.min(startX, curX);
    const y1 = Math.min(startY, curY);
    const w = Math.abs(curX - startX);
    const h = Math.abs(curY - startY);
    selBox.style.left = `${x1}px`;
    selBox.style.top = `${y1}px`;
    selBox.style.width = `${w}px`;
    selBox.style.height = `${h}px`;
    dimLabel.textContent = `${Math.round(w)} × ${Math.round(h)} px`;
  }

  overlay.onmouseup = (e) => {
    if (!isDragging) return;
    isDragging = false;
    const curX = e.clientX;
    const curY = e.clientY;
    const x1 = Math.min(startX, curX);
    const y1 = Math.min(startY, curY);
    const w = Math.abs(curX - startX);
    const h = Math.abs(curY - startY);

    cleanup();

    // If drag distance < 10px (single click), use full visible image!
    if (w < 10 || h < 10) {
      openFloatingEditor(fullDataUrl, img.naturalWidth, img.naturalHeight);
    } else {
      // Calculate crop coordinates relative to actual natural image resolution
      const scaleX = img.naturalWidth / window.innerWidth;
      const scaleY = img.naturalHeight / window.innerHeight;

      const cropX = Math.round(x1 * scaleX);
      const cropY = Math.round(y1 * scaleY);
      const cropW = Math.round(w * scaleX);
      const cropH = Math.round(h * scaleY);

      const canvas = document.createElement('canvas');
      canvas.width = cropW;
      canvas.height = cropH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
        const croppedDataUrl = canvas.toDataURL('image/png');
        openFloatingEditor(croppedDataUrl, cropW, cropH);
      } else {
        openFloatingEditor(fullDataUrl, img.naturalWidth, img.naturalHeight);
      }
    }
  };
}

// Open Floating Glass Editor Modal on the page
function openFloatingEditor(dataUrl: string, origWidth: number, origHeight: number) {
  if (document.getElementById('hst-editor-modal')) return;

  const croppedImg = new Image();
  croppedImg.src = dataUrl;

  croppedImg.onload = () => {
    const modal = document.createElement('div');
    modal.id = 'hst-editor-modal';
    modal.style.cssText = `
      position: fixed;
      inset: 0;
      z-index: 2147483646;
      background: rgba(0, 0, 0, 0.25);
      backdrop-filter: blur(2px);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 20px;
      font-family: "SF Pro Text", -apple-system, BlinkMacSystemFont, ui-sans-serif, system-ui, sans-serif;
      user-select: none;
    `;

    const container = document.createElement('div');
    container.style.cssText = `
      background: rgba(23, 26, 32, 0.92);
      border: 1px solid rgba(255, 255, 255, 0.12);
      box-shadow: 0 32px 64px -16px rgba(0, 0, 0, 0.85), inset 0 1px 0 rgba(255, 255, 255, 0.12);
      backdrop-filter: blur(24px) saturate(180%);
      border-radius: 14px;
      display: flex;
      flex-direction: column;
      max-width: 92vw;
      max-height: 92vh;
      overflow: hidden;
      color: #f5f5f7;
    `;

    // Header
    const header = document.createElement('div');
    header.style.cssText = `
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 18px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      background: rgba(17, 19, 21, 0.5);
    `;

    const titleLeft = document.createElement('div');
    titleLeft.style.cssText = `display: flex; align-items: center; gap: 12px;`;

    // Traffic light dots
    const dots = document.createElement('div');
    dots.style.cssText = `display: flex; align-items: center; gap: 6px; margin-right: 4px;`;
    const redDot = document.createElement('div');
    redDot.style.cssText = `width: 10px; height: 10px; border-radius: 50%; background: #ff5f57; cursor: pointer;`;
    redDot.onclick = () => closeModal();
    const yellowDot = document.createElement('div');
    yellowDot.style.cssText = `width: 10px; height: 10px; border-radius: 50%; background: #febc2e;`;
    const greenDot = document.createElement('div');
    greenDot.style.cssText = `width: 10px; height: 10px; border-radius: 50%; background: #28c840;`;
    dots.appendChild(redDot);
    dots.appendChild(yellowDot);
    dots.appendChild(greenDot);

    const title = document.createElement('div');
    title.style.cssText = `font-size: 13px; font-weight: 600; color: #f5f5f7; display: flex; align-items: center; gap: 8px; tracking-tight: -0.01em;`;
    title.innerHTML = `<span>Screenshot Snipping Editor</span> <span style="font-size: 11px; color: #a7abb5; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.1); padding: 2px 8px; border-radius: 9999px; font-family: 'SF Mono', monospace;">${origWidth} × ${origHeight} px</span>`;

    titleLeft.appendChild(dots);
    titleLeft.appendChild(title);

    const headerBtns = document.createElement('div');
    headerBtns.style.cssText = `display: flex; align-items: center; gap: 8px;`;

    const copyBtn = document.createElement('button');
    copyBtn.style.cssText = `
      background: #0a84ff;
      color: #ffffff;
      border: none;
      padding: 7px 16px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 6px;
      box-shadow: 0 4px 12px rgba(10, 132, 255, 0.35);
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
    `;
    copyBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg> <span>Copy & Close</span>`;
    copyBtn.onmouseover = () => {
      copyBtn.style.background = '#3b9cff';
      copyBtn.style.transform = 'translateY(-1px)';
      copyBtn.style.boxShadow = '0 6px 16px rgba(10, 132, 255, 0.5)';
    };
    copyBtn.onmouseout = () => {
      copyBtn.style.background = '#0a84ff';
      copyBtn.style.transform = 'none';
      copyBtn.style.boxShadow = '0 4px 12px rgba(10, 132, 255, 0.35)';
    };

    const saveBtn = document.createElement('button');
    saveBtn.style.cssText = `
      background: rgba(255, 255, 255, 0.08);
      color: #f5f5f7;
      border: 1px solid rgba(255, 255, 255, 0.12);
      padding: 7px 14px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 6px;
      transition: all 0.15s ease;
    `;
    saveBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg> <span>Save</span>`;
    saveBtn.onmouseover = () => {
      saveBtn.style.background = 'rgba(255, 255, 255, 0.15)';
      saveBtn.style.borderColor = 'rgba(255, 255, 255, 0.25)';
    };
    saveBtn.onmouseout = () => {
      saveBtn.style.background = 'rgba(255, 255, 255, 0.08)';
      saveBtn.style.borderColor = 'rgba(255, 255, 255, 0.12)';
    };

    const closeBtn = document.createElement('button');
    closeBtn.style.cssText = `
      background: rgba(255, 69, 58, 0.12);
      color: #ff453a;
      border: 1px solid rgba(255, 69, 58, 0.25);
      padding: 7px 12px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 5px;
      transition: all 0.15s ease;
    `;
    closeBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg> <span>Tutup</span>`;
    closeBtn.onmouseover = () => (closeBtn.style.background = 'rgba(255, 69, 58, 0.25)');
    closeBtn.onmouseout = () => (closeBtn.style.background = 'rgba(255, 69, 58, 0.12)');

    headerBtns.appendChild(copyBtn);
    headerBtns.appendChild(saveBtn);
    headerBtns.appendChild(closeBtn);
    header.appendChild(titleLeft);
    header.appendChild(headerBtns);
    container.appendChild(header);

    // Toolbar
    const toolbar = document.createElement('div');
    toolbar.style.cssText = `
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      padding: 10px 18px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      background: rgba(17, 19, 21, 0.4);
      font-size: 12px;
    `;

    // State variables
    let currentTool: Tool = 'arrow';
    let currentColor = '#f43f5e';
    let shapes: Shape[] = [];
    let activeShapeIndex: number | null = null;
    let stepCounter = 1;
    let thickness = 3;
    let fillMode = false;
    let fillOpacity = 40;
    let blurLevel = 12;
    let censorMode: 'blur' | 'pixel' = 'pixel';
    let zoom = 1;
    let panX = 0;
    let panY = 0;
    let drawingShape: Shape | null = null;
    let dragIdx: number | null = null;
    let dragStart: { x: number; y: number } | null = null;
    let panning: { x: number; y: number } | null = null;

    // Segmented tools capsule
    const toolsGroup = document.createElement('div');
    toolsGroup.style.cssText = `
      display: flex;
      align-items: center;
      gap: 2px;
      background: rgba(17, 19, 21, 0.7);
      padding: 3px;
      border-radius: 9px;
      border: 1px solid rgba(255, 255, 255, 0.08);
    `;

    // SVG icons helper
    const SVG_ICONS = {
      arrow: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="7" y1="17" x2="17" y2="7"></line><polyline points="7 7 17 7 17 17"></polyline></svg>`,
      circle: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle></svg>`,
      rect: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"></rect></svg>`,
      censor: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"></rect><path d="M7 7h10v10H7z"></path></svg>`,
      step: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><path d="M12 8v8"></path><path d="M8 12h8"></path></svg>`,
      text: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 7 4 4 20 4 20 7"></polyline><line x1="9" y1="20" x2="15" y2="20"></line><line x1="12" y1="4" x2="12" y2="20"></line></svg>`,
      undo: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6"></path><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"></path></svg>`,
      fill: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline></svg>`,
      pixel: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect></svg>`,
      blur: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"></path></svg>`,
      check: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:-2px; margin-right:6px;"><polyline points="20 6 9 17 4 12"></polyline></svg>`,
    };

    const toolsDef: { id: Tool; label: string; icon: string; key: string }[] = [
      { id: 'arrow', label: 'Panah', icon: SVG_ICONS.arrow, key: '1' },
      { id: 'circle', label: 'Lingkaran', icon: SVG_ICONS.circle, key: '2' },
      { id: 'rect', label: 'Kotak', icon: SVG_ICONS.rect, key: '3' },
      { id: 'censor', label: 'Sensor', icon: SVG_ICONS.censor, key: '4' },
      { id: 'step', label: 'Langkah', icon: SVG_ICONS.step, key: '5' },
      { id: 'text', label: 'Teks', icon: SVG_ICONS.text, key: '6' },
    ];

    const toolBtnsMap: Map<Tool, HTMLButtonElement> = new Map();

    toolsDef.forEach((t) => {
      const btn = document.createElement('button');
      btn.style.cssText = `
        padding: 5px 10px;
        font-size: 11px;
        font-weight: 500;
        border: none;
        border-radius: 6px;
        background: transparent;
        color: #a7abb5;
        cursor: pointer;
        transition: all 0.15s ease;
        display: flex;
        align-items: center;
        gap: 5px;
      `;
      btn.innerHTML = `<span style="display:flex; align-items:center;">${t.icon}</span> <span>${t.label}</span> <span style="font-size: 9px; opacity: 0.6; font-family: monospace;">${t.key}</span>`;
      btn.onclick = () => selectTool(t.id);
      toolBtnsMap.set(t.id, btn);
      toolsGroup.appendChild(btn);
    });

    function selectTool(t: Tool) {
      currentTool = t;

      // Check if last shape in shapes array matches this tool
      let foundIdx = -1;
      for (let i = shapes.length - 1; i >= 0; i--) {
        if (shapes[i].tool === t) {
          foundIdx = i;
          break;
        }
      }
      activeShapeIndex = foundIdx !== -1 ? foundIdx : null;

      toolBtnsMap.forEach((btn, id) => {
        if (id === t) {
          btn.style.background = '#0a84ff';
          btn.style.color = '#ffffff';
          btn.style.fontWeight = '600';
          btn.style.boxShadow = '0 2px 8px rgba(10, 132, 255, 0.4)';
        } else {
          btn.style.background = 'transparent';
          btn.style.color = '#a7abb5';
          btn.style.fontWeight = '500';
          btn.style.boxShadow = 'none';
        }
      });
      updateOptionsBar();
    }

    toolbar.appendChild(toolsGroup);

    // Color Swatches Palette
    const colorGroup = document.createElement('div');
    colorGroup.style.cssText = `
      display: flex;
      align-items: center;
      gap: 6px;
      background: rgba(17, 19, 21, 0.7);
      padding: 4px 8px;
      border-radius: 9999px;
      border: 1px solid rgba(255, 255, 255, 0.08);
    `;
    COLORS.forEach((c) => {
      const swatch = document.createElement('button');
      const isActive = c === currentColor;
      swatch.style.cssText = `
        width: 16px;
        height: 16px;
        border-radius: 50%;
        border: none;
        background-color: ${c};
        cursor: pointer;
        transition: transform 0.15s ease, box-shadow 0.15s ease;
        box-shadow: ${isActive ? '0 0 0 2px #171a20, 0 0 0 4px #0a84ff' : 'inset 0 0 0 1px rgba(255,255,255,0.2)'};
        transform: ${isActive ? 'scale(1.15)' : 'scale(1)'};
      `;
      swatch.onclick = () => {
        currentColor = c;
        if (
          activeShapeIndex !== null &&
          activeShapeIndex >= 0 &&
          activeShapeIndex < shapes.length &&
          shapes[activeShapeIndex].tool === currentTool
        ) {
          shapes[activeShapeIndex].color = c;
          renderCanvas();
        }
        Array.from(colorGroup.children).forEach((el, idx) => {
          const isSel = COLORS[idx] === c;
          (el as HTMLElement).style.boxShadow = isSel
            ? '0 0 0 2px #171a20, 0 0 0 4px #0a84ff'
            : 'inset 0 0 0 1px rgba(255,255,255,0.2)';
          (el as HTMLElement).style.transform = isSel ? 'scale(1.15)' : 'scale(1)';
        });
      };
      colorGroup.appendChild(swatch);
    });

    // Per-tool default sizes & ranges
    const DEFAULT_SIZES: Record<Tool, number> = {
      arrow: 4,
      circle: 3,
      rect: 3,
      censor: 12,
      step: 16,
      text: 14,
    };

    const SIZE_CONFIGS: Record<Tool, { min: number; max: number; label: string }> = {
      arrow: { min: 2, max: 40, label: 'Panah' },
      circle: { min: 1, max: 30, label: 'Garis' },
      rect: { min: 1, max: 30, label: 'Garis' },
      censor: { min: 4, max: 40, label: 'Sensor' },
      step: { min: 10, max: 36, label: 'Langkah' },
      text: { min: 10, max: 48, label: 'Teks' },
    };

    let toolSizes: Record<Tool, number> = { ...DEFAULT_SIZES };

    // Load saved sizes from chrome.storage.local
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      void chrome.storage.local.get('hst:tool-sizes').then((res) => {
        if (res?.['hst:tool-sizes']) {
          toolSizes = { ...DEFAULT_SIZES, ...res['hst:tool-sizes'] };
          updateOptionsBar();
        }
      });
    }

    const saveToolSizes = () => {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        void chrome.storage.local.set({ 'hst:tool-sizes': toolSizes });
      }
    };

    const optionsContainer = document.createElement('div');
    optionsContainer.style.cssText = `display: flex; align-items: center; gap: 8px; margin-left: auto;`;

    const deleteActiveShape = () => {
      if (
        activeShapeIndex !== null &&
        activeShapeIndex >= 0 &&
        activeShapeIndex < shapes.length
      ) {
        shapes.splice(activeShapeIndex, 1);
        activeShapeIndex = shapes.length > 0 ? Math.min(activeShapeIndex, shapes.length - 1) : null;
        renderCanvas();
        updateOptionsBar();
      }
    };

    function updateOptionsBar() {
      optionsContainer.innerHTML = '';

      // Size slider for current active tool
      const cfg = SIZE_CONFIGS[currentTool];
      // If there is an active shape matching currentTool, use its thickness!
      let curSize = toolSizes[currentTool] ?? DEFAULT_SIZES[currentTool];
      if (
        activeShapeIndex !== null &&
        activeShapeIndex >= 0 &&
        activeShapeIndex < shapes.length &&
        shapes[activeShapeIndex].tool === currentTool
      ) {
        curSize = shapes[activeShapeIndex].thickness ?? curSize;
      }
      thickness = curSize;

      const sliderWrap = document.createElement('div');
      sliderWrap.style.cssText = `
        display: flex;
        align-items: center;
        gap: 6px;
        background: rgba(17, 19, 21, 0.7);
        padding: 4px 10px;
        border-radius: 9999px;
        border: 1px solid rgba(255, 255, 255, 0.08);
        font-size: 11px;
        color: #a7abb5;
      `;

      const sliderLabel = document.createElement('span');
      sliderLabel.style.cssText = `font-weight: 500; font-size: 11px; color: #f5f5f7; display: flex; align-items: center; gap: 4px;`;
      sliderLabel.textContent = `Ukuran:`;

      const sliderVal = document.createElement('span');
      sliderVal.style.cssText = `font-family: 'SF Mono', monospace; font-size: 10px; color: #3b9cff; background: rgba(10, 132, 255, 0.15); padding: 1px 6px; border-radius: 4px; border: 1px solid rgba(10, 132, 255, 0.3); font-weight: 600; min-width: 34px; text-align: center;`;
      sliderVal.textContent = `${curSize}px`;

      const rangeInput = document.createElement('input');
      rangeInput.type = 'range';
      rangeInput.min = String(cfg.min);
      rangeInput.max = String(cfg.max);
      rangeInput.value = String(curSize);
      rangeInput.style.cssText = `
        width: 70px;
        height: 4px;
        accent-color: #0a84ff;
        cursor: pointer;
        background: rgba(255,255,255,0.15);
        border-radius: 2px;
      `;

      rangeInput.oninput = () => {
        const val = parseInt(rangeInput.value, 10);
        toolSizes[currentTool] = val;
        thickness = val;
        sliderVal.textContent = `${val}px`;

        // Update active shape in real-time if selected
        if (
          activeShapeIndex !== null &&
          activeShapeIndex >= 0 &&
          activeShapeIndex < shapes.length &&
          shapes[activeShapeIndex].tool === currentTool
        ) {
          shapes[activeShapeIndex].thickness = val;
          if (currentTool === 'censor') {
            shapes[activeShapeIndex].blurLevel = val;
          }
          renderCanvas();
        }

        saveToolSizes();
      };

      sliderWrap.appendChild(sliderLabel);
      sliderWrap.appendChild(rangeInput);
      sliderWrap.appendChild(sliderVal);
      optionsContainer.appendChild(sliderWrap);

      if (currentTool === 'rect' || currentTool === 'circle') {
        const fillBtn = document.createElement('button');
        fillBtn.style.cssText = `
          padding: 4px 10px; font-size: 11px; border-radius: 6px; cursor: pointer; font-weight: 500;
          background: ${fillMode ? 'rgba(10, 132, 255, 0.25)' : 'rgba(255,255,255,0.06)'};
          color: ${fillMode ? '#3b9cff' : '#a7abb5'};
          border: 1px solid ${fillMode ? 'rgba(10, 132, 255, 0.4)' : 'rgba(255,255,255,0.1)'};
          transition: all 0.15s ease; display: flex; align-items: center; gap: 5px;
        `;
        fillBtn.innerHTML = `${SVG_ICONS.fill} <span>${fillMode ? 'Fill On' : 'Fill Off'}</span>`;
        fillBtn.onclick = () => {
          fillMode = !fillMode;
          if (
            activeShapeIndex !== null &&
            activeShapeIndex >= 0 &&
            activeShapeIndex < shapes.length &&
            shapes[activeShapeIndex].tool === currentTool
          ) {
            shapes[activeShapeIndex].fill = fillMode;
            renderCanvas();
          }
          updateOptionsBar();
        };
        optionsContainer.appendChild(fillBtn);
      }
      if (currentTool === 'censor') {
        const modeBtn = document.createElement('button');
        modeBtn.style.cssText = `
          padding: 4px 10px; font-size: 11px; border-radius: 6px; cursor: pointer; font-weight: 500;
          background: rgba(10, 132, 255, 0.2); color: #3b9cff; border: 1px solid rgba(10,132,255,0.35);
          transition: all 0.15s ease; display: flex; align-items: center; gap: 5px;
        `;
        modeBtn.innerHTML = censorMode === 'pixel' ? `${SVG_ICONS.pixel} <span>Pixelate</span>` : `${SVG_ICONS.blur} <span>Blur</span>`;
        modeBtn.onclick = () => {
          censorMode = censorMode === 'pixel' ? 'blur' : 'pixel';
          if (
            activeShapeIndex !== null &&
            activeShapeIndex >= 0 &&
            activeShapeIndex < shapes.length &&
            shapes[activeShapeIndex].tool === currentTool
          ) {
            shapes[activeShapeIndex].censorMode = censorMode;
            renderCanvas();
          }
          updateOptionsBar();
        };
        optionsContainer.appendChild(modeBtn);
      }

      // Delete active shape button (if a shape is selected)
      if (activeShapeIndex !== null && activeShapeIndex >= 0 && activeShapeIndex < shapes.length) {
        const delBtn = document.createElement('button');
        delBtn.style.cssText = `
          padding: 4px 10px; font-size: 11px; border-radius: 6px; cursor: pointer; font-weight: 500;
          background: rgba(255, 69, 58, 0.15); color: #ff453a; border: 1px solid rgba(255,69,58,0.3);
          transition: all 0.15s ease; display: flex; align-items: center; gap: 5px;
        `;
        delBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg> <span>Hapus</span> <span style="font-size: 9px; opacity: 0.6; font-family: monospace;">⌫</span>`;
        delBtn.onclick = () => {
          deleteActiveShape();
        };
        optionsContainer.appendChild(delBtn);
      }

      // Undo button
      const undoBtn = document.createElement('button');
      undoBtn.style.cssText = `
        padding: 4px 10px; font-size: 11px; border-radius: 6px; cursor: pointer; font-weight: 500;
        background: rgba(255,255,255,0.06); color: #a7abb5; border: 1px solid rgba(255,255,255,0.1);
        transition: all 0.15s ease; display: flex; align-items: center; gap: 5px;
      `;
      undoBtn.innerHTML = `${SVG_ICONS.undo} <span>Undo</span> <span style="font-size: 9px; opacity: 0.6; font-family: monospace;">⌘Z</span>`;
      undoBtn.onclick = () => {
        shapes.pop();
        activeShapeIndex = shapes.length > 0 ? shapes.length - 1 : null;
        renderCanvas();
        updateOptionsBar();
      };
      optionsContainer.appendChild(undoBtn);
    }

    toolbar.appendChild(colorGroup);
    toolbar.appendChild(optionsContainer);

    // Canvas view area
    const body = document.createElement('div');
    body.style.cssText = `
      position: relative;
      overflow: auto;
      padding: 20px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(15, 17, 21, 0.7);
      max-height: calc(92vh - 110px);
      margin: 12px;
      border-radius: 10px;
      border: 1px solid rgba(255, 255, 255, 0.06);
    `;

    const displayW = Math.min(840, origWidth);
    const displayH = displayW * (origHeight / origWidth);

    const canvas = document.createElement('canvas');
    canvas.width = displayW;
    canvas.height = displayH;
    canvas.style.cssText = `
      border-radius: 8px;
      border: 1px solid rgba(255, 255, 255, 0.12);
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.6);
      cursor: crosshair;
    `;
    body.appendChild(canvas);
    container.appendChild(toolbar);
    container.appendChild(body);
    modal.appendChild(container);
    document.body.appendChild(modal);

    const ctx = canvas.getContext('2d')!;

    function renderCanvas() {
      ctx.clearRect(0, 0, displayW, displayH);
      const scale = displayW / origWidth;
      ctx.setTransform(zoom, 0, 0, zoom, panX, panY);
      ctx.drawImage(croppedImg, 0, 0, origWidth, origHeight, 0, 0, displayW, displayH);

      const all = drawingShape ? [...shapes, drawingShape] : shapes;
      for (let i = 0; i < all.length; i++) {
        const sh = all[i];
        const sx = sh.x1 * scale;
        const sy = sh.y1 * scale;
        const ex = sh.x2 * scale;
        const ey = sh.y2 * scale;
        const scaled: Shape = { ...sh, x1: sx, y1: sy, x2: ex, y2: ey };
        drawShape(ctx, scaled);

        // Draw selection outline around active shape
        if (i === activeShapeIndex && !drawingShape) {
          ctx.save();
          ctx.strokeStyle = '#0a84ff';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 4]);

          if (sh.tool === 'step') {
            const r = Math.max(12, (sh.thickness ?? 16) * scale);
            ctx.beginPath();
            ctx.arc(ex, ey, r + 4, 0, Math.PI * 2);
            ctx.stroke();
          } else if (sh.tool === 'circle') {
            const cx = (sx + ex) / 2;
            const cy = (sy + ey) / 2;
            const rx = Math.abs(ex - sx) / 2;
            const ry = Math.abs(ey - sy) / 2;
            ctx.beginPath();
            ctx.ellipse(cx, cy, rx + 4, ry + 4, 0, 0, Math.PI * 2);
            ctx.stroke();
          } else {
            const minX = Math.min(sx, ex) - 6;
            const minY = Math.min(sy, ey) - 6;
            const width = Math.abs(ex - sx) + 12;
            const height = Math.abs(ey - sy) + 12;
            ctx.strokeRect(minX, minY, width, height);
          }
          ctx.restore();
        }
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    selectTool('arrow');
    renderCanvas();

    // Canvas Events
    function relPos(e: MouseEvent) {
      const rect = canvas.getBoundingClientRect();
      const scale = displayW / origWidth;
      return {
        x: (e.clientX - rect.left - panX) / zoom / scale,
        y: (e.clientY - rect.top - panY) / zoom / scale,
      };
    }

    function hitTest(sh: Shape, px: number, py: number): boolean {
      if (sh.tool === 'step') {
        const r = Math.max(12, sh.thickness ?? 16);
        return Math.hypot(px - sh.x2, py - sh.y2) <= r + 8;
      }
      if (sh.tool === 'circle') {
        const cx = (sh.x1 + sh.x2) / 2;
        const cy = (sh.y1 + sh.y2) / 2;
        const r = Math.max(Math.abs(sh.x2 - sh.x1) / 2, Math.abs(sh.y2 - sh.y1) / 2, 12);
        return Math.hypot(px - cx, py - cy) <= r + 8;
      }
      if (sh.tool === 'rect' || sh.tool === 'censor' || sh.tool === 'text') {
        const minX = Math.min(sh.x1, sh.x2) - 10;
        const maxX = Math.max(sh.x1, sh.x2) + 10;
        const minY = Math.min(sh.y1, sh.y2) - 10;
        const maxY = Math.max(sh.y1, sh.y2) + 10;
        return px >= minX && px <= maxX && py >= minY && py <= maxY;
      }
      if (sh.tool === 'arrow') {
        const L2 = (sh.x2 - sh.x1) ** 2 + (sh.y2 - sh.y1) ** 2;
        if (L2 === 0) return Math.hypot(px - sh.x1, py - sh.y1) <= 12;
        let t = ((px - sh.x1) * (sh.x2 - sh.x1) + (py - sh.y1) * (sh.y2 - sh.y1)) / L2;
        t = Math.max(0, Math.min(1, t));
        const projX = sh.x1 + t * (sh.x2 - sh.x1);
        const projY = sh.y1 + t * (sh.y2 - sh.y1);
        const thresh = Math.max(12, (sh.thickness ?? 4) + 8);
        return Math.hypot(px - projX, py - projY) <= thresh;
      }
      return false;
    }

    canvas.onmousedown = (e) => {
      if (e.button === 0 && e.altKey) {
        panning = { x: e.clientX - canvas.getBoundingClientRect().left, y: e.clientY - canvas.getBoundingClientRect().top };
        return;
      }
      const p = relPos(e);

      // Check if clicking on an existing shape (especially step numbers!) to drag it around
      if (e.button === 0 && shapes.length > 0) {
        for (let i = shapes.length - 1; i >= 0; i--) {
          if (hitTest(shapes[i], p.x, p.y)) {
            dragIdx = i;
            activeShapeIndex = i;
            dragStart = { x: p.x, y: p.y };
            updateOptionsBar();
            renderCanvas();
            return;
          }
        }
      }

      const s: Shape = {
        tool: currentTool,
        x1: p.x,
        y1: p.y,
        x2: p.x,
        y2: p.y,
        color: currentColor,
        thickness,
        fill: currentTool === 'rect' || currentTool === 'circle' ? fillMode : undefined,
        fillOpacity: currentTool === 'rect' || currentTool === 'circle' ? fillOpacity : undefined,
      };
      if (currentTool === 'censor') {
        s.blurLevel = blurLevel;
        s.censorMode = censorMode;
      }
      if (currentTool === 'step') {
        const nextStep = shapes.reduce((max, sh) => (sh.tool === 'step' && (sh.stepNumber ?? 0) > max ? (sh.stepNumber ?? 0) : max), 0) + 1;
        s.stepNumber = nextStep;
        shapes.push(s);
        activeShapeIndex = shapes.length - 1;
        renderCanvas();
        return;
      }
      if (currentTool === 'text') {
        const t = window.prompt('Teks/caption:');
        if (!t) return;
        s.textContent = t;
        shapes.push(s);
        activeShapeIndex = shapes.length - 1;
        renderCanvas();
        return;
      }
      drawingShape = s;
    };

    canvas.onmousemove = (e) => {
      if (panning) {
        const rect = canvas.getBoundingClientRect();
        panX += e.clientX - rect.left - panning.x;
        panY += e.clientY - rect.top - panning.y;
        panning = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        renderCanvas();
        return;
      }
      if (dragIdx !== null && dragStart) {
        const p = relPos(e);
        const dx = p.x - dragStart.x;
        const dy = p.y - dragStart.y;
        shapes[dragIdx].x1 += dx;
        shapes[dragIdx].y1 += dy;
        shapes[dragIdx].x2 += dx;
        shapes[dragIdx].y2 += dy;
        dragStart = { x: p.x, y: p.y };
        renderCanvas();
        return;
      }
      if (drawingShape) {
        const p = relPos(e);
        drawingShape.x2 = p.x;
        drawingShape.y2 = p.y;
        renderCanvas();
      }
    };

    canvas.onmouseup = () => {
      if (panning) {
        panning = null;
        return;
      }
      if (dragIdx !== null) {
        dragIdx = null;
        dragStart = null;
        return;
      }
      if (!drawingShape) return;
      if (Math.abs(drawingShape.x2 - drawingShape.x1) > 2 || Math.abs(drawingShape.y2 - drawingShape.y1) > 2) {
        shapes.push(drawingShape);
        activeShapeIndex = shapes.length - 1;
      }
      drawingShape = null;
      renderCanvas();
    };

    // Hotkeys
    const onModalKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === 'Escape') {
        closeModal();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteActiveShape();
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        if (e.key === 'z') {
          e.preventDefault();
          shapes.pop();
          activeShapeIndex = shapes.length > 0 ? shapes.length - 1 : null;
          renderCanvas();
          updateOptionsBar();
        }
        return;
      }
      const keys: Record<string, Tool> = { '1': 'arrow', '2': 'circle', '3': 'rect', '4': 'censor', '5': 'step', '6': 'text' };
      if (keys[e.key]) {
        selectTool(keys[e.key]);
      }
    };

    window.addEventListener('keydown', onModalKeyDown);

    function closeModal() {
      window.removeEventListener('keydown', onModalKeyDown);
      modal.remove();
    }

    closeBtn.onclick = closeModal;

    function renderFullCanvas(): HTMLCanvasElement {
      const c = document.createElement('canvas');
      c.width = origWidth;
      c.height = origHeight;
      const cCtx = c.getContext('2d')!;
      cCtx.drawImage(croppedImg, 0, 0, origWidth, origHeight);

      const ratio = origWidth / (displayW || 1);
      for (const sh of shapes) {
        const fullResShape: Shape = {
          ...sh,
          thickness: (sh.thickness ?? 3) * ratio,
          blurLevel: (sh.blurLevel ?? 12) * ratio,
        };
        drawShape(cCtx, fullResShape);
      }
      return c;
    }

    copyBtn.onclick = async () => {
      const fullCanvas = renderFullCanvas();
      fullCanvas.toBlob(async (blob) => {
        if (blob) {
          try {
            const item = new ClipboardItem({ 'image/png': blob });
            await navigator.clipboard.write([item]);
            showToast('Gambar anotasi berhasil disalin ke clipboard!');
          } catch (err) {
            console.error('Clipboard copy failed:', err);
          }
        }
        closeModal();
      }, 'image/png');
    };

    saveBtn.onclick = () => {
      const fullCanvas = renderFullCanvas();
      const a = document.createElement('a');
      const d = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      a.download = `Screenshot ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} at ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}.png`;
      a.href = fullCanvas.toDataURL('image/png');
      a.click();
    };
  };
}

function showToast(text: string) {
  const toast = document.createElement('div');
  toast.style.cssText = `
    position: fixed;
    top: 24px;
    left: 50%;
    transform: translateX(-50%);
    background: rgba(48, 209, 88, 0.95);
    color: #ffffff;
    padding: 10px 20px;
    border-radius: 10px;
    font-size: 12px;
    font-weight: 600;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.4);
    backdrop-filter: blur(16px);
    z-index: 2147483647;
    font-family: "SF Pro Text", -apple-system, BlinkMacSystemFont, sans-serif;
    transition: opacity 0.3s, transform 0.3s;
    display: flex;
    align-items: center;
    gap: 6px;
  `;
  toast.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg> <span>${text}</span>`;
  document.body.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(-50%) translateY(-10px)';
    setTimeout(() => toast.remove(), 300);
  }, 2500);
}


