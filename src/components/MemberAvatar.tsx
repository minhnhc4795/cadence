import { useState } from 'react';
import { Terminal } from 'lucide-react';
import type { TeamMember } from '../shared/types.ts';

interface MemberAvatarProps {
  member?: TeamMember;
  size?: 'sm' | 'md';
}

export function MemberAvatar({ member, size = 'sm' }: MemberAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const dims = size === 'sm' ? 'h-6 w-6 text-[11px]' : 'h-8 w-8 text-xs';

  if (!member) {
    return (
      <span
        className={`inline-flex ${dims} shrink-0 items-center justify-center rounded-md border border-dashed border-slate-300 text-slate-400 dark:border-slate-700 dark:text-slate-500`}
        title="Unassigned"
      >
        —
      </span>
    );
  }

  if (member.kind === 'agent') {
    const cliCode =
      member.cliKind === 'codex' ? 'CX' : member.cliKind === 'claude-code' ? 'CC' : 'AG';
    return (
      <span
        className={`inline-flex ${dims} shrink-0 items-center justify-center rounded-md bg-slate-900 font-mono font-semibold text-white dark:bg-slate-100 dark:text-slate-900`}
        title={`${member.name} (${member.cliBinary ?? 'cli'})`}
      >
        {size === 'md' ? <Terminal className="h-3.5 w-3.5" aria-hidden="true" /> : cliCode}
      </span>
    );
  }

  const initials = member.name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  if (member.avatarUrl && !imgFailed) {
    return (
      <img
        src={member.avatarUrl}
        alt={member.name}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${dims} shrink-0 rounded-md object-cover border border-slate-200 dark:border-slate-700`}
      />
    );
  }

  return (
    <span
      className={`inline-flex ${dims} shrink-0 items-center justify-center rounded-md bg-slate-200 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200`}
      title={member.name}
    >
      {initials}
    </span>
  );
}
