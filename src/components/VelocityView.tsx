import { Download } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { TeamMember, VelocitySnapshot } from '../shared/types.ts';
import { MemberAvatar } from './MemberAvatar.tsx';

interface VelocityViewProps {
  velocity: VelocitySnapshot;
  members: TeamMember[];
  darkMode: boolean;
}

export function VelocityView({ velocity, members, darkMode }: VelocityViewProps) {
  const memberMap = new Map(members.map((m) => [m.id, m]));
  const active = velocity.activeSprintProgress;
  const activeCompletion =
    active.totalPoints > 0 ? Math.round((active.completedPoints / active.totalPoints) * 100) : 0;

  const gridStroke = darkMode ? '#1e293b' : '#e2e8f0';
  const tickFill = darkMode ? '#94a3b8' : '#64748b';
  const tooltipStyle = {
    backgroundColor: darkMode ? '#0f172a' : '#ffffff',
    borderColor: darkMode ? '#334155' : '#e2e8f0',
    borderRadius: '8px',
    fontSize: '12px',
    color: darkMode ? '#f1f5f9' : '#0f172a',
  };

  function handleExportCsv() {
    const header = [
      'Sprint',
      'Status',
      'Committed Points',
      'Completed Points',
      'Agent CLI Points',
      'Engineer Points',
      'Completion Rate (%)',
    ];
    const rows = velocity.sprints.map((s) => [
      s.sprintName,
      s.status,
      s.committedPoints,
      s.completedPoints,
      s.agentCompletedPoints,
      s.humanCompletedPoints,
      s.completionRate,
    ]);
    const csv = [header, ...rows].map((row) => row.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'cadence-team-velocity.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Team Velocity &amp; Insights
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Real-time story point delivery across completed sprints, active burndown, and CLI agent
            throughput.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Download CSV
        </button>
      </div>

      {/* 4-Column Flat KPI Strip separated by hairline dividers */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Average Velocity
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {velocity.averageVelocity} pts
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Per completed 2-week sprint
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Active Sprint Completed
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {active.completedPoints} / {active.totalPoints} pts
          </div>
          <div className="mt-1 font-mono text-xs tabular-nums text-emerald-700 dark:text-emerald-400">
            {activeCompletion}% burned · {active.doneTasks}/{active.totalTasks} issues delivered
            {active.readyToClose ? ' · ready to close' : ''}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Remaining in Sprint
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {active.remainingPoints} pts
          </div>
          <div
            className="mt-1 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400"
            title="Ready · In Progress · In Review · Ready to Merge"
          >
            {active.pointsByStatus.ready} ready · {active.pointsByStatus.in_progress} active ·{' '}
            {active.pointsByStatus.in_review} review · {active.pointsByStatus.ready_to_merge} merge · WIP{' '}
            {active.wipTasks}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            CLI Agent Delivery Share
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-blue-600 dark:text-blue-400">
            {velocity.agentSharePercent}%
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Codex, Claude Code &amp; Agy combined
          </div>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Velocity Bar Chart */}
        <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Sprint Velocity History
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Committed vs. completed story points (updates live on status changes)
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-slate-300 dark:bg-slate-700" />
                Committed
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-blue-600" />
                Completed
              </span>
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={velocity.sprints} barGap={6}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis
                  dataKey="sprintName"
                  tick={{ fill: tickFill, fontSize: 12 }}
                  axisLine={{ stroke: gridStroke }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: tickFill, fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  width={34}
                />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar
                  dataKey="committedPoints"
                  name="Committed pts"
                  fill={darkMode ? '#334155' : '#cbd5e1'}
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="completedPoints"
                  name="Completed pts"
                  fill="#2563eb"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Active Sprint Burndown Line Chart */}
        <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Live Burndown — {active.sprintName}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Remaining story points compared against ideal linear burn rate
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-3 bg-slate-400" />
                Ideal
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-3 bg-emerald-600" />
                Remaining
              </span>
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={active.burndown}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis
                  dataKey="day"
                  tick={{ fill: tickFill, fontSize: 12 }}
                  axisLine={{ stroke: gridStroke }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: tickFill, fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  width={34}
                />
                <Tooltip contentStyle={tooltipStyle} />
                <Line
                  type="monotone"
                  dataKey="ideal"
                  name="Ideal Remaining"
                  stroke="#94a3b8"
                  strokeDasharray="4 4"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="remaining"
                  name="Actual Remaining"
                  stroke="#16a34a"
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: '#16a34a' }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Team & Agent Throughput Table */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Engineer &amp; CLI Agent Throughput
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Completed points and active sprint workload per contributor
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                <th className="px-5 py-3">Contributor</th>
                <th className="px-5 py-3">Track</th>
                <th className="px-5 py-3 text-right">Completed Tasks</th>
                <th className="px-5 py-3 text-right">Completed Points</th>
                <th className="px-5 py-3 text-right">Active Sprint WIP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {velocity.agentBreakdown.map((row) => {
                const member = memberMap.get(row.id);
                return (
                  <tr
                    key={row.id}
                    className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <MemberAvatar member={member} size="sm" />
                        <div>
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {row.name}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {row.role}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-400">
                      {row.kind === 'agent' ? `CLI Agent · ${row.cliKind}` : 'Human Engineer'}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                      {row.completedTasks}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {row.completedPoints} pts
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                      {row.activeTasks} tasks ({row.activePoints} pts)
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
