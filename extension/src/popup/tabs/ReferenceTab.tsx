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
            className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === st.id
                ? 'border border-white/[0.12] bg-white/[0.1] text-white shadow-[0_2px_8px_-2px_rgba(0,0,0,0.4),inset_0_1px_0_0_rgba(255,255,255,0.14)] backdrop-blur-md'
                : 'border border-transparent text-slate-400 hover:bg-white/[0.05] hover:text-slate-100'
            }`}
          >
            {st.label}
          </button>
        ))}
      </nav>

      <div className={subTab === 'cheatsheet' ? '' : 'hidden'}>
        <CheatSheetTab lastDomain={lastDomain} />
      </div>
      <div className={subTab === 'macros' ? '' : 'hidden'}>
        <MacrosTab lastDomain={lastDomain} />
      </div>
      <div className={subTab === 'glossary' ? '' : 'hidden'}>
        <GlossaryTab />
      </div>
    </div>
  );
}
