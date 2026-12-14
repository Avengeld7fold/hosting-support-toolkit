import { useEffect, useRef, useState } from 'react';
import { askAi, vScreenshotRead, type AiResult, type ScreenshotRead } from '../../lib/ai';
import { storageGet, storageRemove, storageSet } from '../../lib/storage';
import { AiFailure, ConfBadge } from './ai-bits';
import CopyButton from './CopyButton';
import Icon from './Icon';
import { COLORS, drawShape, type Shape, type Tool } from '../../lib/screenshot-utils';

const inExtension = typeof chrome !== 'undefined' && !!chrome.tabs?.captureVisibleTab;
const SS_KEY = 'screenshot-state';

interface ScreenshotState {
  dataUrl: string;
  shapes: Shape[];
  stepCounter: number;
  blurLevel: number;
}

export default function ScreenshotTool() {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [baseDataUrl, setBaseDataUrl] = useState<string>('');
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [tool, setTool] = useState<Tool>('arrow');
  const [color, setColor] = useState('#f43f5e');
  const [recentColors, setRecentColors] = useState<string[]>(['#f43f5e']);
  const [stepCounter, setStepCounter] = useState(1);
  const [blurLevel, setBlurLevel] = useState(12);
  const [censorMode, setCensorMode] = useState<'blur' | 'pixel'>('pixel');
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [thickness, setThickness] = useState(3);
  const [fillMode, setFillMode] = useState(false);
  const [fillOpacity, setFillOpacity] = useState(40);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [drawing, setDrawing] = useState<Shape | null>(null);
  const [panning, setPanning] = useState<{ x: number; y: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [captureError, setCaptureError] = useState('');
  const [read, setRead] = useState<AiResult<ScreenshotRead> | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Canvas display size
  const canvasW = img ? Math.min(720, img.width) : 0;
  const canvasH = img ? canvasW * (img.height / img.width) : 1;

  // Restore from storage
  useEffect(() => {
    void storageGet<ScreenshotState>(SS_KEY).then((saved) => {
      if (!saved?.dataUrl) return;
      setBaseDataUrl(saved.dataUrl);
      const image = new Image();
      image.onload = () => setImg(image);
      image.src = saved.dataUrl;
      setShapes(saved.shapes ?? []);
      setStepCounter(saved.stepCounter ?? 1);
      if (saved.blurLevel) setBlurLevel(saved.blurLevel);
    });
  }, []);

  // Render to canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !img) return;
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvasW, canvasH);
    const scale = canvasW / img.width;
    ctx.setTransform(zoom, 0, 0, zoom, panX, panY);
    ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, canvasW, canvasH);
    const all = drawing ? [...shapes, drawing] : shapes;
    for (const sh of all) {
      const sx = sh.x1 * scale;
      const sy = sh.y1 * scale;
      const ex = sh.x2 * scale;
      const ey = sh.y2 * scale;
      const scaled: Shape = { ...sh, x1: sx, y1: sy, x2: ex, y2: ey };
      drawShape(ctx, scaled);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }, [img, shapes, drawing, zoom, panX, panY, canvasW]);

  // Persist
  const persist = () => {
    if (!baseDataUrl) {
      void storageRemove(SS_KEY);
      return;
    }
    void storageSet(SS_KEY, { dataUrl: baseDataUrl, shapes, stepCounter, blurLevel });
  };
  useEffect(() => {
    if (img && baseDataUrl) {
      persist();
    } else if (!baseDataUrl) {
      void storageRemove(SS_KEY);
    }
  }, [img, shapes, stepCounter, baseDataUrl, blurLevel]);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        setShapes((s) => s.length > 0 ? s.slice(0, -1) : s);
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        if (e.key === 'z') { e.preventDefault(); setShapes((s) => s.length > 0 ? s.slice(0, -1) : s); }
        return;
      }
      const keys: Record<string, Tool> = { '1': 'arrow', '2': 'circle', '3': 'rect', '4': 'censor', '5': 'step', '6': 'text' };
      if (keys[e.key]) { e.preventDefault(); setTool(keys[e.key]); return; }
      if (e.key === 'Escape') { e.preventDefault(); setShapes([]); setStepCounter(1); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // Reset zoom on new image
  useEffect(() => {
    if (!img) return;
    setZoom(1); setPanX(0); setPanY(0);
  }, [img]);

  const capture = async () => {
    setCaptureError('');
    setRead(null);
    setShapes([]);
    setStepCounter(1);
    if (!inExtension) {
      setCaptureError('Screenshot hanya tersedia di extension terpasang (bukan mode preview).');
      return;
    }
    try {
      const dataUrl = await chrome.tabs.captureVisibleTab({ format: 'png' });
      setBaseDataUrl(dataUrl);
      void storageSet(SS_KEY, { dataUrl, shapes: [], stepCounter: 1, blurLevel });
      const image = new Image();
      image.onload = () => setImg(image);
      image.src = dataUrl;
    } catch (e) {
      setCaptureError(`Gagal capture: ${String(e)}. Buka tab halaman biasa dulu (bukan chrome://).`);
    }
  };

  const newSession = () => {
    setImg(null);
    setBaseDataUrl('');
    setShapes([]);
    setStepCounter(1);
    setRead(null);
    setCaptureError('');
    void storageRemove(SS_KEY);
  };

  const relPos = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const scale = canvasW / (img?.width ?? 1);
    return { x: (e.clientX - rect.left - panX) / zoom / scale, y: (e.clientY - rect.top - panY) / zoom / scale };
  };

  const pickColor = (c: string) => {
    setColor(c);
    setRecentColors((prev) => [c, ...prev.filter((x) => x !== c)].slice(0, 3));
  };

  const hitTest = (sh: Shape, px: number, py: number): boolean => {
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
    const mx1 = Math.min(sh.x1, sh.x2);
    const my1 = Math.min(sh.y1, sh.y2);
    const mx2 = Math.max(sh.x1, sh.x2);
    const my2 = Math.max(sh.y1, sh.y2);
    const pad = 10;
    return px >= mx1 - pad && px <= mx2 + pad && py >= my1 - pad && py <= my2 + pad;
  };

  const handleMouseDownCanvas = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button === 0 && e.altKey) {
      const rect = e.currentTarget.getBoundingClientRect();
      setPanning({ x: e.clientX - rect.left, y: e.clientY - rect.top });
      return;
    }
    if (e.button === 0 && shapes.length > 0) {
      const p = relPos(e);
      for (let i = shapes.length - 1; i >= 0; i--) {
        if (hitTest(shapes[i], p.x, p.y)) {
          setDragIdx(i);
          setDragStart({ x: shapes[i].x1 - p.x, y: shapes[i].y1 - p.y });
          return;
        }
      }
    }
    handleMouseDown(e);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const p = relPos(e);
    const s: Shape = {
      tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y, color, thickness,
      fill: (tool === 'rect' || tool === 'circle') ? fillMode : undefined,
      fillOpacity: (tool === 'rect' || tool === 'circle') ? fillOpacity : undefined,
    };
    if (tool === 'censor') { s.blurLevel = blurLevel; s.censorMode = censorMode; }
    if (tool === 'step') {
      const nextStep = shapes.reduce((max, sh) => (sh.tool === 'step' && (sh.stepNumber ?? 0) > max ? (sh.stepNumber ?? 0) : max), 0) + 1;
      s.stepNumber = nextStep;
      setShapes((prev) => [...prev, s]);
      return;
    }
    if (tool === 'text') {
      const t = window.prompt('Teks/caption:');
      if (!t) return;
      s.textContent = t;
      setShapes((prev) => [...prev, s]);
      return;
    }
    setDrawing(s);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (panning) {
      const rect = e.currentTarget.getBoundingClientRect();
      setPanX((x) => x + (e.clientX - rect.left - panning.x));
      setPanY((y) => y + (e.clientY - rect.top - panning.y));
      setPanning({ x: e.clientX - rect.left, y: e.clientY - rect.top });
      return;
    }
    if (dragIdx !== null && dragStart) {
      const p = relPos(e);
      setShapes((prev) => {
        const next = [...prev];
        const sh = next[dragIdx];
        const dx = p.x + dragStart.x - sh.x1;
        const dy = p.y + dragStart.y - sh.y1;
        next[dragIdx] = { ...sh, x1: sh.x1 + dx, y1: sh.y1 + dy, x2: sh.x2 + dx, y2: sh.y2 + dy };
        return next;
      });
      setDragStart({ x: shapes[dragIdx].x1 - p.x, y: shapes[dragIdx].y1 - p.y });
      return;
    }
    if (drawing) {
      const p = relPos(e);
      setDrawing({ ...drawing, x2: p.x, y2: p.y });
    }
  };

  const handleMouseUp = () => {
    if (panning) { setPanning(null); return; }
    if (dragIdx !== null) { setDragIdx(null); setDragStart(null); return; }
    if (!drawing) return;
    if (Math.abs(drawing.x2 - drawing.x1) > 2 || Math.abs(drawing.y2 - drawing.y1) > 2) {
      setShapes((prev) => [...prev, drawing]);
    }
    setDrawing(null);
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const d = e.deltaY > 0 ? -0.15 : 0.15;
    setZoom((z) => Math.max(0.25, Math.min(3, z + d)));
  };

  const renderFullCanvas = (): HTMLCanvasElement | null => {
    if (!img) return null;
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, img.width, img.height);
    const ratio = img.width / (canvasW || 1);
    for (const sh of shapes) {
      const fullResShape: Shape = {
        ...sh,
        thickness: (sh.thickness ?? 3) * ratio,
        blurLevel: (sh.blurLevel ?? 12) * ratio,
      };
      drawShape(ctx, fullResShape);
    }
    return c;
  };

  const filename = () => {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `Screenshot ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} at ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}.png`;
  };

  const copyImage = async () => {
    const canvas = renderFullCanvas();
    if (!canvas) return;
    await new Promise<void>((resolve) =>
      canvas.toBlob(async (blob) => {
        if (blob) {
          const f = new File([blob], filename(), { type: 'image/png' });
          try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': f })]); } catch {}
        }
        resolve();
      }, 'image/png'),
    );
  };

  const saveImage = () => {
    const canvas = renderFullCanvas();
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = filename();
    a.click();
  };

  const exportDataUrl = (): string | null => renderFullCanvas()?.toDataURL('image/png') ?? null;

  const runRead = async () => {
    const image = exportDataUrl();
    if (!image) return;
    setBusy(true);
    setRead(await askAi('read_screenshot', { image }, vScreenshotRead));
    setBusy(false);
  };

  const undo = () => {
    const last = shapes[shapes.length - 1];
    if (last?.tool === 'step') setStepCounter((n) => Math.max(1, n - 1));
    setShapes((s) => s.slice(0, -1));
  };

  const tools: { id: Tool; label: string }[] = [
    { id: 'arrow', label: '↗ Panah (1)' },
    { id: 'circle', label: '○ Lingkaran (2)' },
    { id: 'rect', label: '▭ Kotak (3)' },
    { id: 'censor', label: '▓ Sensor (4)' },
    { id: 'step', label: '① Step (5)' },
    { id: 'text', label: 'T Teks (6)' },
  ];

  const showColorPicker = tool !== 'censor' && tool !== 'step';

  return (
    <section className="glass-card">
      <header className="flex items-center gap-2 border-b border-white/[0.06] px-3 py-2">
        <span className="panel-icon"><Icon name="inspect" size={13} /></span>
        <span className="panel-title">Screenshot + Annotate</span>
      </header>
      <div className="space-y-2 px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {!img ? (
            <button onClick={() => void capture()} className="btn-primary">Ambil Screenshot Tab</button>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              <button onClick={newSession} className="btn-ghost">
                New Screenshot
              </button>
              <button onClick={() => void copyImage()} className="btn-primary text-[11px]">Copy</button>
              <button onClick={saveImage} className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-600/60">Save ↓</button>
            </div>
          )}
        </div>

        {captureError && <p className="text-xs text-amber-400">{captureError}</p>}

        {img && (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex overflow-hidden rounded-md border border-white/[0.08]">
                {tools.map((t) => (
                  <button key={t.id} onClick={() => setTool(t.id)}
                    className={`px-2 py-1.5 text-[11px] font-medium transition-colors ${tool === t.id ? 'bg-sky-500/15 text-sky-300' : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-200'}`}>
                    {t.label}
                  </button>
                ))}
              </div>

              {showColorPicker && (
                <div className="flex items-center gap-0.5 rounded-md border border-white/[0.08] px-1.5 py-1">
                  {recentColors.length > 0 && (
                    <>
                      {recentColors.map((c) => (
                        <button key={'rc-' + c} onClick={() => pickColor(c)}
                          className={`h-4 w-4 rounded-full border-2 transition-transform ${color === c ? 'scale-125 border-white' : 'border-transparent'}`}
                          style={{ backgroundColor: c }} title={c} />
                      ))}
                      <span className="w-px h-3 bg-white/[0.1] mx-0.5" />
                    </>
                  )}
                  {COLORS.map((c) => (
                    <button key={c} onClick={() => pickColor(c)}
                      className={`h-4 w-4 rounded-full border-2 transition-transform ${color === c ? 'scale-125 border-white' : 'border-transparent'} ${recentColors.includes(c) ? 'hidden' : ''}`}
                      style={{ backgroundColor: c }} title={c} />
                  ))}
                </div>
              )}

              {(tool === 'rect' || tool === 'circle') && (
                <div className="flex items-center gap-1.5 rounded-md border border-white/[0.08] px-1.5 py-1">
                  <button onClick={() => setFillMode((f) => !f)}
                    className={`px-1.5 py-0.5 text-[10px] font-medium rounded ${fillMode ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'}`}>
                    Fill
                  </button>
                  {fillMode && (
                    <label className="flex items-center gap-1 text-[10px] text-slate-400">
                      <input type="range" min={15} max={80} value={fillOpacity} onChange={(e) => setFillOpacity(Number(e.target.value))} className="w-10 h-3 accent-sky-500" />
                      <span className="w-5 text-slate-300">{fillOpacity}%</span>
                    </label>
                  )}
                </div>
              )}

              {tool !== 'censor' && tool !== 'step' && (
                <label className="flex items-center gap-1 text-[10px] text-slate-400 rounded-md border border-white/[0.08] px-1.5 py-1">
                  <span className="w-5">{thickness}px</span>
                  <input type="range" min={1} max={6} value={thickness} onChange={(e) => setThickness(Number(e.target.value))} className="w-12 h-3 accent-sky-500" />
                </label>
              )}

              {tool === 'censor' && (
                <div className="flex items-center gap-2 rounded-md border border-white/[0.08] px-2 py-1">
                  <div className="flex overflow-hidden rounded border border-white/[0.08]">
                    <button onClick={() => setCensorMode('pixel')}
                      className={`px-2 py-0.5 text-[10px] font-medium ${censorMode === 'pixel' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'}`}>Pixel</button>
                    <button onClick={() => setCensorMode('blur')}
                      className={`px-2 py-0.5 text-[10px] font-medium ${censorMode === 'blur' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'}`}>Blur</button>
                  </div>
                  <label className="flex items-center gap-1 text-[10px] text-slate-400">
                    Size
                    <input type="range" min={2} max={50} value={blurLevel} onChange={(e) => setBlurLevel(Number(e.target.value))} className="w-14 h-3 accent-sky-500" />
                    <span className="w-5 text-slate-300">{blurLevel}</span>
                  </label>
                </div>
              )}

              {shapes.length > 0 && (
                <>
                  <button onClick={undo} className="btn-ghost text-[11px]">Undo</button>
                  <button onClick={() => { setShapes([]); setStepCounter(1); }} className="btn-ghost text-[11px]">Clear</button>
                  <button onClick={() => { setZoom(1); setPanX(0); setPanY(0); }} className="btn-ghost text-[11px]">Fit</button>
                  <label className="flex items-center gap-1 text-[10px] text-slate-400 ml-auto">
                    <button onClick={() => setZoom((z) => Math.max(0.25, z - 0.25))} className="btn-ghost text-[11px] px-1">−</button>
                    <span className="w-10 text-center tabular-nums text-slate-300">{Math.round(zoom * 100)}%</span>
                    <button onClick={() => setZoom((z) => Math.min(3, z + 0.25))} className="btn-ghost text-[11px] px-1">+</button>
                  </label>
                  <button onClick={() => void runRead()} disabled={busy} className="btn-primary text-[11px]">
                    {busy ? 'Membaca…' : 'Baca dgn AI'}
                  </button>
                </>
              )}
            </div>

            <canvas
              ref={canvasRef}
              onMouseDown={handleMouseDownCanvas}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
              onWheel={handleWheel}
              onContextMenu={(e) => e.preventDefault()}
              className="max-w-full rounded-md border border-white/[0.05]"
            />
          </>
        )}

        {!img && (
          <p className="text-[11px] text-slate-500 py-4 text-center">
            Klik <b className="text-slate-300">Ambil Screenshot Tab</b> untuk menangkap halaman client, lalu beri anotasi.
          </p>
        )}

        {read && !read.ok && <AiFailure error={read.error} raw={read.raw} busy={busy} onRetry={() => void runRead()} />}
        {read?.ok && (
          <div className="space-y-1.5 glass-inset p-2.5 text-xs">
            <div className="flex items-start gap-2">
              <p className="flex-1 leading-relaxed text-slate-100">{read.data.interpretation}</p>
              <ConfBadge c={read.data.confidence} />
            </div>
            {read.data.error_text && (
              <p className="rounded bg-slate-950 p-1.5 font-mono text-[11px] text-amber-300">{read.data.error_text}</p>
            )}
            <p className="text-slate-300">
              <b className="text-slate-400">Langkah: </b>
              {read.data.suggested_next_step}
            </p>
            <CopyButton small label="Copy hasil baca"
              text={`${read.data.error_text ? read.data.error_text + '\n\n' : ''}${read.data.interpretation}\n\nLangkah: ${read.data.suggested_next_step}`} />
          </div>
        )}
      </div>
    </section>
  );
}
