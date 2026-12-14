import { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import {
  LABEL_GROUPS,
  LABELS,
  MAX_LABEL_LENGTH,
  MAX_LABELS,
  labelDef,
  labelWarnings,
  type LabelGroupId,
} from '../shared/workflow.ts';

/** Gate labels that block progress read as warnings; audit-passed reads as a pass. */
function chipClass(label: string): string {
  const def = labelDef(label);
  if (label === 'audit-passed') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300';
  }
  if (def?.group === 'gate') {
    return 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300';
  }
  if (def?.group === 'lane') {
    return 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300';
  }
  if (def?.group === 'mode') {
    return 'border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-900 dark:bg-violet-950/50 dark:text-violet-300';
  }
  return 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300';
}

/** Read-only label chips, lane first, then origin, gates, run mode and custom labels. */
export function LabelChips({ labels, className = '' }: { labels: string[]; className?: string }) {
  if (labels.length === 0) return null;
  const order: Record<LabelGroupId, number> = { lane: 0, origin: 1, gate: 2, mode: 3 };
  const rank = (label: string) => {
    const group = labelDef(label)?.group;
    return group ? order[group] : 4;
  };
  const sorted = [...labels].sort((a, b) => rank(a) - rank(b));
  return (
    <div className={`flex flex-wrap gap-1 ${className}`}>
      {sorted.map((label) => (
        <span
          key={label}
          title={labelDef(label)?.description}
          className={`rounded border px-1.5 py-px font-mono text-[10px] leading-4 ${chipClass(label)}`}
        >
          {label}
        </span>
      ))}
    </div>
  );
}

interface LabelPickerProps {
  value: string[];
  onChange: (labels: string[]) => void;
}

/** Toggle catalogue labels by group, add custom ones, and see rule warnings. */
export function LabelPicker({ value, onChange }: LabelPickerProps) {
  const [custom, setCustom] = useState('');
  const full = value.length >= MAX_LABELS;
  const customLabels = value.filter((l) => !labelDef(l));
  const warnings = labelWarnings(value);

  function toggle(label: string) {
    if (value.includes(label)) {
      onChange(value.filter((l) => l !== label));
      return;
    }
    // A ticket has exactly one execution lane: picking one replaces the other.
    const withoutLane = labelDef(label)?.group === 'lane' ? value.filter((l) => labelDef(l)?.group !== 'lane') : value;
    if (withoutLane.length >= MAX_LABELS) return;
    onChange([...withoutLane, label]);
  }

  function addCustom() {
    const label = custom.trim().toLowerCase().slice(0, MAX_LABEL_LENGTH);
    setCustom('');
    if (!label || value.includes(label) || full) return;
    onChange([...value, label]);
  }

  return (
    <div className="space-y-2.5">
      {LABEL_GROUPS.map((group) => (
        <div key={group.id}>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-600 dark:text-slate-300">{group.title}</span> · {group.rule}
          </div>
          <div className="mt-1 flex flex-wrap gap-1">
            {LABELS.filter((l) => l.group === group.id).map((l) => {
              const on = value.includes(l.id);
              const disabled = !on && full && group.id !== 'lane';
              return (
                <button
                  key={l.id}
                  type="button"
                  aria-pressed={on}
                  disabled={disabled}
                  onClick={() => toggle(l.id)}
                  title={l.description}
                  className={`rounded border px-1.5 py-0.5 font-mono text-[11px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    on
                      ? chipClass(l.id)
                      : 'border-dashed border-slate-300 text-slate-500 hover:border-slate-400 hover:text-slate-800 dark:border-slate-700 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {l.id}
                </button>
              );
            })}
          </div>
        </div>
      ))}

      <div className="flex flex-wrap items-center gap-1">
        {customLabels.map((l) => (
          <span key={l} className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[11px] ${chipClass(l)}`}>
            {l}
            <button
              type="button"
              onClick={() => onChange(value.filter((x) => x !== l))}
              aria-label={`Remove label ${l}`}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-100"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
        ))}
        <input
          type="text"
          value={custom}
          disabled={full}
          maxLength={MAX_LABEL_LENGTH}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              addCustom();
            }
          }}
          onBlur={addCustom}
          placeholder={full ? `${MAX_LABELS} labels max` : 'Custom label…'}
          aria-label="Add a custom label"
          className="h-6 w-32 rounded border border-slate-200 bg-white px-1.5 font-mono text-[11px] text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
        />
        <span className="font-mono text-[11px] tabular-nums text-slate-400">
          {value.length}/{MAX_LABELS}
        </span>
      </div>

      {warnings.length > 0 && (
        <ul className="space-y-0.5 text-[11px] text-amber-700 dark:text-amber-400">
          {warnings.map((w) => (
            <li key={w} className="flex items-start gap-1">
              <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden="true" />
              {w}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
