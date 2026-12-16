import type { AgentCliKind, AgentRun } from './types.ts';

export const AGENT_CLIS: AgentCliKind[] = ['codex', 'claude-code', 'agy', 'grok'];

export const AGENT_CLI_LABELS: Record<AgentCliKind, string> = {
  codex: 'Codex CLI',
  'claude-code': 'Claude Code',
  agy: 'Agy CLI',
  grok: 'Grok Build',
};

/**
 * One fixed color per CLI (categorical slots 1-3, validated all-pairs in both modes).
 * Color follows the CLI, never its rank, so filters never repaint a series.
 */
export const AGENT_CLI_COLORS: Record<AgentCliKind, { light: string; dark: string }> = {
  codex: { light: '#257de0', dark: '#338ced' },
  'claude-code': { light: '#f47230', dark: '#e76624' },
  agy: { light: '#00b894', dark: '#00a888' },
  grok: { light: '#8e5cd9', dark: '#a274e8' },
};

export interface UsageTotals {
  runs: number;
  succeeded: number;
  failed: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  totalTokens: number;
  /** Runs that reported token counts at all. */
  tokenReportedRuns: number;
  costUsd: number;
  /** Runs whose CLI reported a cost (Claude Code only). */
  costReportedRuns: number;
  durationMs: number;
  timedRuns: number;
}

export function emptyTotals(): UsageTotals {
  return {
    runs: 0,
    succeeded: 0,
    failed: 0,
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    tokenReportedRuns: 0,
    costUsd: 0,
    costReportedRuns: 0,
    durationMs: 0,
    timedRuns: 0,
  };
}

export function addRun(totals: UsageTotals, run: AgentRun): UsageTotals {
  totals.runs += 1;
  if (run.outcome === 'succeeded') totals.succeeded += 1;
  else totals.failed += 1;
  if (run.totalTokens !== undefined) {
    totals.tokenReportedRuns += 1;
    totals.totalTokens += run.totalTokens;
    totals.inputTokens += run.inputTokens ?? 0;
    totals.cachedInputTokens += run.cachedInputTokens ?? 0;
    totals.outputTokens += run.outputTokens ?? 0;
  }
  if (run.costUsd !== undefined) {
    totals.costReportedRuns += 1;
    totals.costUsd += run.costUsd;
  }
  if (run.durationMs !== undefined) {
    totals.timedRuns += 1;
    totals.durationMs += run.durationMs;
  }
  return totals;
}

export function totalsOf(runs: AgentRun[]): UsageTotals {
  return runs.reduce(addRun, emptyTotals());
}

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat('en');

export function formatTokens(value: number): string {
  return value >= 10_000 ? compact.format(value) : whole.format(value);
}

export function formatTokensExact(value: number): string {
  return whole.format(value);
}

export function formatCost(value: number): string {
  if (value === 0) return '$0';
  if (value < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(value < 100 ? 2 : 0)}`;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${(ms / 1000).toFixed(s < 10 ? 1 : 0)}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** Local calendar day (YYYY-MM-DD) of an ISO timestamp. */
export function localDay(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
