import React, { useState } from 'react';
import {
  CheckCircle2,
  HelpCircle,
  Lock,
  Play,
  RotateCcw,
} from 'lucide-react';
import type {
  Challenge,
  CompileRunResult,
  EventConfig,
  ParticipantSummary,
} from '../types';
import { CodeEditor } from './CodeEditor';
import { OutputDiffPanel } from './OutputDiffPanel';

interface QuotaInfo {
  limit: number;
  used: number;
  remaining: number | null;
}

interface WorkspaceViewProps {
  config: EventConfig;
  challenges: Challenge[];
  selectedChallengeId: string;
  onSelectChallenge: (id: string) => void;
  codeByChallenge: Record<string, string>;
  onChangeCode: (challengeId: string, code: string) => void;
  onResetBoilerplate: (challengeId: string) => void;
  resultByChallenge: Record<string, CompileRunResult>;
  quotas: Record<string, QuotaInfo>;
  participant: ParticipantSummary | null;
  isCompiling: boolean;
  onCompileAndRun: () => void;
  onOpenJoinModal: () => void;
}

export const WorkspaceView: React.FC<WorkspaceViewProps> = ({
  config,
  challenges,
  selectedChallengeId,
  onSelectChallenge,
  codeByChallenge,
  onChangeCode,
  onResetBoilerplate,
  resultByChallenge,
  quotas,
  participant,
  isCompiling,
  onCompileAndRun,
  onOpenJoinModal,
}) => {
  const [showHint, setShowHint] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const selectedChallenge =
    challenges.find((c) => c.id === selectedChallengeId) ?? challenges[0] ?? null;

  if (!selectedChallenge) {
    return (
      <div className="mx-auto max-w-4xl px-6 py-16 text-center">
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          No active challenges yet
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          The event host has not activated any C debugging challenges yet. Check the Host Console to create or activate challenges.
        </p>
      </div>
    );
  }

  const currentCode =
    codeByChallenge[selectedChallenge.id] ?? selectedChallenge.boilerplateCode;
  const currentResult = resultByChallenge[selectedChallenge.id] ?? null;
  const progress = participant?.progress[selectedChallenge.id];

  // Calculate effective quota either from participant's server quota or challenge/global preview
  const fallbackLimit =
    selectedChallenge.compilationLimit >= 0
      ? selectedChallenge.compilationLimit
      : config.defaultCompilationLimit;
  const effectiveBaseLimit =
    fallbackLimit === 0 ? 0 : fallbackLimit + config.globalBonusCompilations;

  const quota: QuotaInfo = quotas[selectedChallenge.id] ?? {
    limit: effectiveBaseLimit,
    used: progress?.compilationsUsed ?? 0,
    remaining:
      effectiveBaseLimit === 0
        ? null
        : Math.max(0, effectiveBaseLimit - (progress?.compilationsUsed ?? 0)),
  };

  const isUnlimited = quota.limit === 0;
  const isQuotaExhausted = !isUnlimited && quota.remaining !== null && quota.remaining <= 0;
  const isEventLocked = config.status !== 'active';
  const quotaRatio =
    isUnlimited || quota.limit === 0
      ? 0
      : Math.min(100, Math.round((quota.used / quota.limit) * 100));

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col lg:flex-row">
      {/* Left Sidebar: Challenge List */}
      <aside className="w-full shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 lg:w-[272px] lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-3">
          <h2 className="text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400">
            Challenges ({challenges.length})
          </h2>
          {participant && (
            <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
              {participant.solvedCount}/{challenges.length} solved
            </span>
          )}
        </div>

        <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80 max-h-[260px] overflow-y-auto lg:max-h-none">
          {challenges.map((challenge) => {
            const isSelected = challenge.id === selectedChallenge.id;
            const cProgress = participant?.progress[challenge.id];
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
            const usedVal = cQuota?.used ?? cProgress?.compilationsUsed ?? 0;

            return (
              <button
                key={challenge.id}
                type="button"
                onClick={() => {
                  setShowHint(false);
                  setConfirmReset(false);
                  onSelectChallenge(challenge.id);
                }}
                className={`w-full px-4 py-3 text-left transition-colors ${
                  isSelected
                    ? 'bg-blue-50/80 dark:bg-blue-950/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={`text-sm font-medium leading-snug ${
                      isSelected
                        ? 'text-blue-700 dark:text-blue-300'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {challenge.title}
                  </span>
                  {cProgress?.solved && (
                    <CheckCircle2
                      className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5"
                      aria-label="Solved"
                    />
                  )}
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="truncate">
                    {challenge.category} · {challenge.difficulty}
                  </span>
                  <span className="font-mono tabular-nums shrink-0">
                    {limitVal === 0 ? `${usedVal}/∞` : `${usedVal}/${limitVal}`}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main Debugging Workbench */}
      <section className="flex min-w-0 flex-1 flex-col gap-5 p-4 sm:p-6">
        {/* Problem Brief & Compilation Quota Strip */}
        <div className="flex flex-col gap-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>{selectedChallenge.category}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedChallenge.difficulty}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{selectedChallenge.timeLimitMs} ms limit</span>
                <span aria-hidden="true">·</span>
                <span>
                  {selectedChallenge.matchMode === 'exact' ? 'Exact whitespace match' : 'Normalized line-end match'}
                </span>
              </div>
              <h1 className="mt-1 text-xl font-semibold text-slate-900 dark:text-slate-100">
                {selectedChallenge.title}
              </h1>
              <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {selectedChallenge.description}
              </p>

              {config.allowHintDisplay && selectedChallenge.hint && (
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => setShowHint((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                    {showHint ? 'Hide hint' : 'Show debugging hint'}
                  </button>
                  {showHint && (
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {selectedChallenge.hint}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Host-Controlled Compilation Quota Meter */}
            <div className="w-full sm:w-64 shrink-0 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  Compilation Quota
                </span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    isQuotaExhausted
                      ? 'text-red-600 dark:text-red-400'
                      : isUnlimited
                      ? 'text-slate-700 dark:text-slate-200'
                      : quota.remaining !== null && quota.remaining <= 1
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {isUnlimited
                    ? `${quota.used} used · Unlimited`
                    : `${quota.remaining} / ${quota.limit} left`}
                </span>
              </div>

              {!isUnlimited && (
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className={`h-full transition-all duration-200 ${
                      isQuotaExhausted
                        ? 'bg-red-600'
                        : quotaRatio >= 75
                        ? 'bg-amber-500'
                        : 'bg-blue-600'
                    }`}
                    style={{ width: `${quotaRatio}%` }}
                  />
                </div>
              )}

              <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                {config.countCompileErrorsTowardQuota
                  ? 'All compilation attempts count toward host limit.'
                  : 'Syntax errors do not consume your quota.'}
              </p>
            </div>
          </div>
        </div>

        {/* Editor Header Bar */}
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                main.c
              </span>
              <span aria-hidden="true">·</span>
              <span>GCC C11 (-O2 -Wall)</span>
              <span aria-hidden="true">·</span>
              <span className="hidden sm:inline">Ctrl/Cmd + Enter to compile</span>
            </div>

            <div className="flex items-center gap-2">
              {!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Boilerplate
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onResetBoilerplate(selectedChallenge.id);
                      setConfirmReset(false);
                    }}
                    className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 transition-colors whitespace-nowrap shrink-0"
                  >
                    Confirm Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {!participant ? (
                <button
                  type="button"
                  onClick={onOpenJoinModal}
                  className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
                >
                  Join Event to Compile
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isCompiling || isQuotaExhausted || isEventLocked}
                  onClick={onCompileAndRun}
                  className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  {isEventLocked || isQuotaExhausted ? (
                    <Lock className="h-3.5 w-3.5" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  {isCompiling
                    ? 'Compiling...'
                    : isEventLocked
                    ? config.status === 'paused'
                      ? 'Paused by Host'
                      : 'Event Ended'
                    : isQuotaExhausted
                    ? 'Quota Exhausted'
                    : 'Compile & Run'}
                </button>
              )}
            </div>
          </div>

          <CodeEditor
            value={currentCode}
            onChange={(next) => onChangeCode(selectedChallenge.id, next)}
            diagnostics={currentResult?.diagnostics ?? []}
            onCompileShortcut={() => {
              if (participant && !isCompiling && !isQuotaExhausted && !isEventLocked) {
                onCompileAndRun();
              } else if (!participant) {
                onOpenJoinModal();
              }
            }}
          />
        </div>

        {/* Output Verification & Diff Panel */}
        <OutputDiffPanel
          result={currentResult}
          expectedOutput={selectedChallenge.expectedOutput}
          stdin={selectedChallenge.stdin}
          isCompiling={isCompiling}
        />
      </section>
    </div>
  );
};
