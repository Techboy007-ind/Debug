import React, { useMemo, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import type { LeaderboardEntry } from '../types';

interface LeaderboardViewProps {
  entries: LeaderboardEntry[];
  isLoading: boolean;
  onRefresh: () => void;
  currentParticipantId?: string;
}

export const LeaderboardView: React.FC<LeaderboardViewProps> = ({
  entries,
  isLoading,
  onRefresh,
  currentParticipantId,
}) => {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.team.toLowerCase().includes(q)
    );
  }, [entries, query]);

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Live Standings
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Ranked by verified challenges solved, then fewest compilations used.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter handle or team..."
              className="w-48 sm:w-56 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:border-blue-500 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      <div className="mt-6 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40">
        {isLoading && entries.length === 0 ? (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {[1, 2, 3].map((row) => (
              <div key={row} className="flex h-11 items-center justify-between px-4 animate-pulse">
                <div className="h-3 w-40 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-800" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              {entries.length === 0 ? 'No participants have joined yet' : 'No matching participants'}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {entries.length === 0
                ? 'Join the event from the Workspace to record your first compilation.'
                : 'Try adjusting your search filter.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-xs font-medium text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 w-16">Rank</th>
                  <th className="px-4 py-2.5">Participant</th>
                  <th className="px-4 py-2.5">Team</th>
                  <th className="px-4 py-2.5 text-right">Solved</th>
                  <th className="px-4 py-2.5 text-right">Compilations</th>
                  <th className="px-4 py-2.5 text-right">Last Active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                {filtered.map((entry, idx) => {
                  const isCurrent = entry.id === currentParticipantId;
                  return (
                    <tr
                      key={entry.id}
                      className={`h-11 transition-colors ${
                        isCurrent
                          ? 'bg-blue-50/70 dark:bg-blue-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="px-4 font-mono text-xs font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                        #{idx + 1}
                      </td>
                      <td className="px-4 font-medium text-slate-900 dark:text-slate-100">
                        {entry.name}
                        {isCurrent && (
                          <span className="ml-2 text-xs font-normal text-blue-600 dark:text-blue-400">
                            (You)
                          </span>
                        )}
                      </td>
                      <td className="px-4 text-xs text-slate-600 dark:text-slate-400">
                        {entry.team}
                      </td>
                      <td className="px-4 text-right font-mono text-xs font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {entry.solvedCount} / {entry.totalChallenges}
                      </td>
                      <td className="px-4 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                        {entry.totalCompilations}
                      </td>
                      <td className="px-4 text-right font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                        {new Date(entry.lastActiveAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
