import { uapi, UapiError } from '../../lib/uapi-client';
import type { CpanelSession, T2Result, T2Row } from '../../types';
import { t2FromError, type Tier2Def } from './common';

// Modul 18 — .htaccess Validator: satu baris salah = 500 seluruh situs.
// Cek dasar tanpa AI (analisa mendalam menyusul Fase 4).

interface FileContent {
  content?: string;
}

function lint(content: string): T2Row[] {
  const findings: T2Row[] = [];
  const lines = content.split('\n');

  let ifModuleDepth = 0;
  let filesDepth = 0;
  lines.forEach((raw, i) => {
    const line = raw.trim();
    const no = `baris ${i + 1}`;
    if (!line || line.startsWith('#')) return;

    if (/^<IfModule/i.test(line)) ifModuleDepth++;
    if (/^<\/IfModule>/i.test(line)) ifModuleDepth--;
    if (/^<Files/i.test(line)) filesDepth++;
    if (/^<\/Files/i.test(line)) filesDepth--;

    if (/^RewriteRule\b/i.test(line)) {
      // RewriteRule butuh minimal pattern + substitution
      const args = line.replace(/\s+\[[^\]]*\]\s*$/, '').split(/\s+/);
      if (args.length < 3) findings.push({ label: no, value: `RewriteRule kurang argumen: ${line.slice(0, 80)}`, tone: 'error' });
    }
    if (/^RewriteCond\b/i.test(line)) {
      const args = line.replace(/\s+\[[^\]]*\]\s*$/, '').split(/\s+/);
      if (args.length < 3) findings.push({ label: no, value: `RewriteCond kurang argumen: ${line.slice(0, 80)}`, tone: 'error' });
    }
    if (/^(RewriteRule|RewriteCond|RewriteBase)\b/i.test(line) && !/RewriteEngine/i.test(content)) {
      // dilaporkan sekali di bawah
    }
    if (/^php_(value|flag)\b/i.test(line)) {
      findings.push({ label: no, value: `${line.split(/\s+/)[0]} — bikin 500 di server suPHP/LiteSpeed tanpa mod_php`, tone: 'warn' });
    }
  });

  if (ifModuleDepth !== 0) findings.push({ label: 'Struktur', value: '<IfModule> tidak seimbang dengan </IfModule>', tone: 'error' });
  if (filesDepth !== 0) findings.push({ label: 'Struktur', value: '<Files> tidak seimbang dengan </Files>', tone: 'error' });
  if (/^\s*(RewriteRule|RewriteCond)/im.test(content) && !/RewriteEngine\s+on/i.test(content)) {
    findings.push({ label: 'Struktur', value: 'Ada RewriteRule/Cond tapi tidak ada "RewriteEngine On"', tone: 'warn' });
  }
  return findings;
}

export const htaccess: Tier2Def = {
  id: 'htaccess',
  title: '.htaccess Validator',
  note: 'Cek dasar (struktur & directive rawan) — analisa mendalam dibantu AI menyusul Fase 4.',
  run: async (s: CpanelSession): Promise<T2Result> => {
    try {
      const d = await uapi<FileContent | string>(s, 'Fileman', 'get_file_content', {
        dir: 'public_html',
        file: '.htaccess',
      });
      const content = typeof d === 'string' ? d : (d.content ?? '');
      if (!content.trim()) {
        return { id: 'htaccess', status: 'ok', summary: '.htaccess kosong/tidak ada — memakai default server (bukan masalah)', rows: [] };
      }
      const findings = lint(content);
      if (findings.length === 0) {
        return {
          id: 'htaccess',
          status: 'ok',
          summary: `Tidak ada masalah kentara (${content.split('\n').length} baris, cek dasar)`,
          rows: [],
        };
      }
      return {
        id: 'htaccess',
        status: findings.some((f) => f.tone === 'error') ? 'error' : 'warn',
        summary: `${findings.length} temuan di .htaccess`,
        rows: findings.slice(0, 10),
      };
    } catch (e) {
      if (e instanceof UapiError && e.kind === 'api' && /exist|found/i.test(e.message)) {
        return { id: 'htaccess', status: 'ok', summary: '.htaccess tidak ada — memakai default server (bukan masalah)', rows: [] };
      }
      return t2FromError('htaccess', e);
    }
  },
};
