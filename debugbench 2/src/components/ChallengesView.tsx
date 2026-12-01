import React from 'react';
import { ArrowRight, CheckCircle2, Clock } from 'lucide-react';
import type { Challenge, EventConfig, ParticipantSummary } from '../types';

interface QuotaInfo {
  limit: number;
  used: number;
  remaining: number | null;
}

interface ChallengesViewProps {
  config: EventConfig;
  challenges: Challenge[];
  participant: ParticipantSummary | null;
  quotas: Record<string, QuotaInfo>;
  onOpenChallenge: (challengeId: string) => void;
}

export const ChallengesView: React.FC<ChallengesViewProps> = ({
  config,
  challenges,
  participant,
  quotas,
  onOpenChallenge,
}) => {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Debugging Challenges
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Select a C boilerplate problem to debug against its expected stdout within the host compilation budget.
          </p>
        </div>
        <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {challenges.length} active {challenges.length === 1 ? 'problem' : 'problems'}
        </div>
      </div>

      {challenges.length === 0 ? (
        <div className="mt-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 p-10 text-center">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No active challenges available
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Ask the event host to publish or activate C debugging challenges in the Host Console.
          </p>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
          {challenges.map((challenge) => {
            const progress = participant?.progress[challenge.id];
            const cQuota = quotas[challenge.id];
            const limitVal =
              cQuota?.limit ??
              (challenge.compilationLimit >= 0
                ? challenge.compilationLimit === 0
                  ? 0
                  : challenge.compilationLimit + config.globalBonusCompilations
                : config.defaultCompilationLimit === 0
                ? 0
                : config.defaultCompilationLimit + config.globalBonusCompilations);
            const usedVal = cQuota?.used ?? progress?.compilationsUsed ?? 0;

            return (
              <div
                key={challenge.id}
                className="flex flex-col justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 p-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {challenge.category} · {challenge.difficulty}
                    </span>
                    {progress?.solved ? (
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Solved
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Clock className="h-3.5 w-3.5" />
                        {challenge.timeLimitMs} ms
                      </span>
                    )}
                  </div>

                  <h2 className="mt-2 text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {challenge.title}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300 line-clamp-3">
                    {challenge.description}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-between gap-4 border-t border-slate-100 dark:border-slate-800 pt-4">
                  <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    Compilations:{' '}
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {limitVal === 0 ? `${usedVal} / ∞` : `${usedVal} / ${limitVal}`}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenChallenge(challenge.id)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 dark:bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0"
                  >
                    Open in IDE
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
