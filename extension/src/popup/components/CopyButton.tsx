import { useState } from 'react';
import Icon from './Icon';

interface Props {
  text: string;
  label?: string;
  small?: boolean;
}

export default function CopyButton({ text, label = 'Copy', small = false }: Props) {
  const [copied, setCopied] = useState(false);

  const onClick = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      // clipboard ditolak browser — tidak fatal
    }
  };

  return (
    <button
      onClick={() => void onClick()}
      className={`inline-flex shrink-0 items-center gap-1 rounded-lg font-medium ${
        small ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-xs'
      } ${
        copied
          ? 'bg-emerald-500/15 text-emerald-400'
          : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.1] hover:text-white'
      }`}
    >
      <Icon name={copied ? 'check' : 'copy'} size={small ? 11 : 13} />
      {copied ? 'Tersalin' : label}
    </button>
  );
}
