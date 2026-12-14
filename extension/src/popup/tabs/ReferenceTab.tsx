import { useState } from 'react';
import CheatSheetTab from './CheatSheetTab';
import GlossaryTab from './GlossaryTab';
import MacrosTab from './MacrosTab';

const REF_SUB = [
  { id: 'cheatsheet', label: 'Cheat Sheet' },
  { id: 'macros', label: 'Macros' },
  { id: 'glossary', label: 'Glossary' },
] as const;
type RefSubTab = (typeof REF_SUB)[number]['id'];

export default function ReferenceTab({ lastDomain }: { lastDomain: string }) {
  const [subTab, setSubTab] = useState<RefSubTab>('cheatsheet');

  return (
    <div className="space-y-3">
      <nav className="glass-item flex gap-1 p-1">
        {REF_SUB.map((st) => (
          <button
            key={st.id}
            onClick={() => setSubTab(st.id)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === st.id
                ? 'border border-sky-500/40 bg-sky-500/20 text-sky-200'
                : 'border border-transparent text-slate-400 hover:bg-white/[0.05] hover:text-slate-100'
            }`}
          >
            {st.label}
          </button>
        ))}
      </nav>

      {subTab === 'cheatsheet' && <CheatSheetTab lastDomain={lastDomain} />}
      {subTab === 'macros' && <MacrosTab lastDomain={lastDomain} />}
      {subTab === 'glossary' && <GlossaryTab />}
    </div>
  );
}
