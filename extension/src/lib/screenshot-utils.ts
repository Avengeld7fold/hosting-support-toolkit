// Shared Screenshot Editor Types & Canvas Rendering Utilities

export type Tool = 'arrow' | 'circle' | 'rect' | 'censor' | 'step' | 'text';

export interface Shape {
  tool: Tool;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  stepNumber?: number;
  textContent?: string;
  blurLevel?: number;
  censorMode?: 'blur' | 'pixel';
  thickness?: number;
  fill?: boolean;
  fillOpacity?: number;
}

export const COLORS = ['#f43f5e', '#10b981', '#f59e0b', '#3b82f6', '#8b5cf6', '#ffffff', '#000000'];

export function drawShape(ctx: CanvasRenderingContext2D, sh: Shape): void {
  const { tool, x1, y1, x2, y2, color, stepNumber, textContent, thickness: t = 3, fill, fillOpacity: fo = 40 } = sh;
  const w = x2 - x1;
  const h = y2 - y1;

  const applyStroke = () => {
    ctx.strokeStyle = color;
    ctx.lineWidth = t;
    ctx.stroke();
  };

  const applyFill = () => {
    if (!fill) return;
    const alpha = Math.max(0, Math.min(100, fo)) / 100;
    ctx.fillStyle = color + Math.round(alpha * 255).toString(16).padStart(2, '0');
    ctx.fill();
  };

  switch (tool) {
    case 'rect': {
      ctx.beginPath();
      ctx.rect(x1, y1, w, h);
      applyFill();
      applyStroke();
      break;
    }
    case 'circle': {
      const cx = x1 + w / 2;
      const cy = y1 + h / 2;
      const rx = Math.abs(w) / 2;
      const ry = Math.abs(h) / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      applyFill();
      applyStroke();
      break;
    }
    case 'arrow': {
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = t;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'miter';

      const angle = Math.atan2(y2 - y1, x2 - x1);
      const head = Math.max(12, t * 2.8);
      const arrowAngle = Math.PI / 7.5; // Sharp 24-degree arrowhead angle

      // Draw shaft line ending inside the arrowhead base so line cap never protrudes past tip
      const shaftEndX = x2 - head * 0.6 * Math.cos(angle);
      const shaftEndY = y2 - head * 0.6 * Math.sin(angle);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(shaftEndX, shaftEndY);
      ctx.stroke();

      // Draw sharp arrowhead triangle at (x2, y2)
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - head * Math.cos(angle - arrowAngle), y2 - head * Math.sin(angle - arrowAngle));
      ctx.lineTo(x2 - head * Math.cos(angle + arrowAngle), y2 - head * Math.sin(angle + arrowAngle));
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'censor': {
      const mode = sh.censorMode ?? 'pixel';
      const lvl = sh.thickness ?? sh.blurLevel ?? 12;
      const sx = Math.min(x1, x2);
      const sy = Math.min(y1, y2);
      const sw = Math.abs(w);
      const sH = Math.abs(h);
      if (sw < 1 || sH < 1) break;
      if (mode === 'pixel') {
        const ps = Math.max(2, lvl);
        const dw = Math.max(1, Math.floor(sw / ps));
        const dh = Math.max(1, Math.floor(sH / ps));
        const tmp = document.createElement('canvas');
        tmp.width = dw;
        tmp.height = dh;
        const tc = tmp.getContext('2d')!;
        tc.imageSmoothingEnabled = false;
        tc.drawImage(ctx.canvas, sx, sy, sw, sH, 0, 0, dw, dh);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tmp, 0, 0, dw, dh, sx, sy, sw, sH);
      } else {
        ctx.filter = `blur(${lvl}px)`;
        ctx.drawImage(ctx.canvas, sx, sy, sw, sH, sx, sy, sw, sH);
        ctx.filter = 'none';
      }
      break;
    }
    case 'step': {
      const r = Math.max(8, t);
      const fontSize = Math.max(9, Math.round(r * 0.85));
      ctx.fillStyle = color || '#f43f5e';
      ctx.beginPath();
      ctx.arc(x2, y2, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${fontSize}px "SF Pro Text", -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(stepNumber ?? 1), x2, y2 + 1);
      break;
    }
    case 'text': {
      if (!textContent) break;
      const fontSize = Math.max(10, t);
      const lineHeight = Math.round(fontSize * 1.3);
      ctx.font = `bold ${fontSize}px "SF Pro Text", -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.fillStyle = color;
      ctx.textBaseline = 'top';
      const lines = textContent.split('\n');
      for (let i = 0; i < lines.length; i++) ctx.fillText(lines[i], x2, y2 + i * lineHeight);
      break;
    }
  }
}
