import React, { useCallback, useEffect, useState } from 'react';
import { Moon, Sun, UserCheck } from 'lucide-react';
import type {
  Challenge,
  CompileRunResult,
  EventConfig,
  LeaderboardEntry,
  ParticipantSummary,
} from './types';
import { ChallengesView } from './components/ChallengesView';
import { HostConsoleView } from './components/HostConsoleView';
import { LeaderboardView } from './components/LeaderboardView';
import { WorkspaceView } from './components/WorkspaceView';

type AppTab = 'workspace' | 'challenges' | 'leaderboard' | 'host';

interface QuotaInfo {
  limit: number;
  used: number;
  remaining: number | null;
}

const DEFAULT_CONFIG: EventConfig = {
  eventName: 'C Debugging Championship',
  status: 'active',
  defaultCompilationLimit: 5,
  countCompileErrorsTowardQuota: true,
  allowHintDisplay: true,
  globalBonusCompilations: 0,
};

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('workspace');
  const [isDark, setIsDark] = useState(false);

  // Event data
  const [config, setConfig] = useState<EventConfig>(DEFAULT_CONFIG);
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [hostAuth, setHostAuth] = useState({
    hasHostPasscode: false,
    usesEnvPasscode: false,
  });
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Auth tokens kept strictly in React memory
  const [participantToken, setParticipantToken] = useState<string | null>(null);
  const [participant, setParticipant] = useState<ParticipantSummary | null>(null);
  const [recoveryPin, setRecoveryPin] = useState<string | null>(null);
  const [quotas, setQuotas] = useState<Record<string, QuotaInfo>>({});
  const [hostToken, setHostToken] = useState<string | null>(null);

  // IDE state
  const [selectedChallengeId, setSelectedChallengeId] = useState<string>('');
  const [codeByChallenge, setCodeByChallenge] = useState<Record<string, string>>({});
  const [resultByChallenge, setResultByChallenge] = useState<Record<string, CompileRunResult>>({});
  const [isCompiling, setIsCompiling] = useState(false);

  // Leaderboard state
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [isLeaderboardLoading, setIsLeaderboardLoading] = useState(false);

  // Join modal state
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [joinName, setJoinName] = useState('');
  const [joinTeam, setJoinTeam] = useState('');
  const [joinPin, setJoinPin] = useState('');
  const [joinNeedsPin, setJoinNeedsPin] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  const fetchEventState = useCallback(async () => {
    try {
      const res = await fetch('/api/event');
      if (!res.ok) throw new Error('Failed to load event data');
      const data = await res.json();
      setConfig(data.config);
      setChallenges(data.challenges);
      setHostAuth(data.hostAuth);
      setLoadError(null);

      setSelectedChallengeId((prev) => {
        if (prev && data.challenges.some((c: Challenge) => c.id === prev)) {
          return prev;
        }
        return data.challenges[0]?.id ?? '';
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach compiler server.');
    } finally {
      setIsInitialLoading(false);
    }
  }, []);

  const fetchParticipantSession = useCallback(async (token: string) => {
    try {
      const res = await fetch('/api/participant/me', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        setParticipantToken(null);
        setParticipant(null);
        setRecoveryPin(null);
        setQuotas({});
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setParticipant(data.participant);
      setQuotas(data.quotas || {});
    } catch {
      // Quiet retry on next sync
    }
  }, []);

  const fetchLeaderboard = useCallback(async () => {
    setIsLeaderboardLoading(true);
    try {
      const res = await fetch('/api/leaderboard');
      if (!res.ok) return;
      const data = await res.json();
      setLeaderboard(data.leaderboard || []);
    } finally {
      setIsLeaderboardLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchEventState();
  }, [fetchEventState]);

  useEffect(() => {
    if (activeTab === 'leaderboard') {
      fetchLeaderboard();
    }
  }, [activeTab, fetchLeaderboard]);

  // Periodic sync so host quota adjustments / pause state reach participants live
  useEffect(() => {
    const interval = setInterval(() => {
      fetchEventState();
      if (participantToken) {
        fetchParticipantSession(participantToken);
      }
    }, 10000);
    return () => clearInterval(interval);
  }, [fetchEventState, fetchParticipantSession, participantToken]);

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    if (!joinName.trim()) {
      setJoinError('Enter your name or handle.');
      return;
    }
    setIsJoining(true);
    try {
      const res = await fetch('/api/participant/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: joinName.trim(),
          team: joinTeam.trim(),
          pin: joinPin.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.needsPin) {
          setJoinNeedsPin(true);
        }
        throw new Error(data.error || 'Unable to join event.');
      }

      setParticipantToken(data.token);
      setParticipant(data.participant);
      setRecoveryPin(data.recoveryPin);

      // Restore any previously compiled code from participant progress
      const restoredCode: Record<string, string> = {};
      if (data.participant?.progress) {
        for (const [chgId, pr] of Object.entries(
          data.participant.progress as Record<string, { lastCode?: string | null }>
        )) {
          if (pr?.lastCode) {
            restoredCode[chgId] = pr.lastCode;
          }
        }
      }
      if (Object.keys(restoredCode).length > 0) {
        setCodeByChallenge((prev) => ({ ...restoredCode, ...prev }));
      }

      await fetchParticipantSession(data.token);
      setShowJoinModal(false);
      setJoinPin('');
      setJoinNeedsPin(false);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Unable to join event.');
    } finally {
      setIsJoining(false);
    }
  };

  const handleCompileAndRun = async () => {
    if (!participantToken) {
      setShowJoinModal(true);
      return;
    }
    const challenge = challenges.find((c) => c.id === selectedChallengeId) ?? challenges[0];
    if (!challenge) return;

    const code = codeByChallenge[challenge.id] ?? challenge.boilerplateCode;
    setIsCompiling(true);
    try {
      const res = await fetch('/api/compile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${participantToken}`,
        },
        body: JSON.stringify({
          challengeId: challenge.id,
          code,
        }),
      });
      const data = await res.json();
      if (res.status === 401) {
        setParticipantToken(null);
        setParticipant(null);
        setShowJoinModal(true);
        return;
      }
      if (data.result) {
        setResultByChallenge((prev) => ({
          ...prev,
          [challenge.id]: data.result,
        }));
        setQuotas((prev) => ({
          ...prev,
          [challenge.id]: {
            limit: data.result.compilationLimit,
            used: data.result.compilationsUsed,
            remaining: data.result.compilationsRemaining,
          },
        }));
      }
      if (data.participant) {
        setParticipant(data.participant);
      }
    } catch {
      // Network failure fallback
    } finally {
      setIsCompiling(false);
    }
  };

  const handleResetBoilerplate = (challengeId: string) => {
    const ch = challenges.find((c) => c.id === challengeId);
    if (!ch) return;
    setCodeByChallenge((prev) => ({
      ...prev,
      [challengeId]: ch.boilerplateCode,
    }));
  };

  const renderPrimaryHeaderAction = () => {
    if (!participant && activeTab !== 'host') {
      return (
        <button
          type="button"
          onClick={() => setShowJoinModal(true)}
          className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
        >
          Join Event
        </button>
      );
    }
    if (activeTab === 'workspace' && participant) {
      return (
        <button
          type="button"
          disabled={isCompiling || config.status !== 'active' || challenges.length === 0}
          onClick={handleCompileAndRun}
          className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          {isCompiling ? 'Compiling...' : 'Compile & Run'}
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={() => setActiveTab('workspace')}
        className="rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0"
      >
        Open Workspace
      </button>
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 dark:bg-[#0b1120] text-slate-900 dark:text-slate-100">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('workspace')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            DebugBench C
          </button>

          {/* Zone 2: Clean single-line text nav links */}
          <nav className="flex items-center gap-5 sm:gap-7 overflow-x-auto text-sm font-medium">
            {(
              [
                ['workspace', 'Workspace'],
                ['challenges', 'Challenges'],
                ['leaderboard', 'Leaderboard'],
                ['host', 'Host Console'],
              ] as const
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setActiveTab(tabId)}
                className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === tabId
                    ? 'border-blue-600 text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">{renderPrimaryHeaderAction()}</div>
        </div>
      </header>

      {/* Secondary Context & Theme Toolbar */}
      <div className="border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-100/70 dark:bg-slate-900/50">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2 text-xs text-slate-600 dark:text-slate-400 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-slate-900 dark:text-slate-200">
              {config.eventName}
            </span>
            <span aria-hidden="true">·</span>
            <span
              className={
                config.status === 'active'
                  ? 'font-medium text-emerald-700 dark:text-emerald-400'
                  : config.status === 'paused'
                  ? 'font-medium text-amber-700 dark:text-amber-400'
                  : 'font-medium text-red-700 dark:text-red-400'
              }
            >
              {config.status === 'active'
                ? 'Event Active'
                : config.status === 'paused'
                ? 'Paused by Host'
                : 'Event Ended'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Default limit:{' '}
              {config.defaultCompilationLimit === 0
                ? 'Unlimited'
                : `${config.defaultCompilationLimit + config.globalBonusCompilations} runs`}
            </span>
          </div>

          <div className="flex items-center gap-4">
            {participant ? (
              <div className="flex items-center gap-2">
                <UserCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {participant.name}
                </span>
                {recoveryPin && (
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    PIN {recoveryPin}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setJoinNeedsPin(false);
                    setJoinError(null);
                    setShowJoinModal(true);
                  }}
                  className="text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                >
                  Switch
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setJoinNeedsPin(false);
                  setJoinError(null);
                  setShowJoinModal(true);
                }}
                className="font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                Register participant handle
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              {isDark ? 'Light' : 'Dark'}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex flex-1 flex-col">
        {loadError && (
          <div className="mx-auto mt-6 max-w-2xl rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-800 dark:text-red-200">
            {loadError}
          </div>
        )}

        {isInitialLoading ? (
          <div className="mx-auto w-full max-w-[1440px] p-6 space-y-4 animate-pulse">
            <div className="h-24 rounded-lg bg-slate-200/70 dark:bg-slate-800/70" />
            <div className="h-96 rounded-lg bg-slate-200/70 dark:bg-slate-800/70" />
          </div>
        ) : (
          <>
            {activeTab === 'workspace' && (
              <WorkspaceView
                config={config}
                challenges={challenges}
                selectedChallengeId={selectedChallengeId}
                onSelectChallenge={setSelectedChallengeId}
                codeByChallenge={codeByChallenge}
                onChangeCode={(id, nextCode) =>
                  setCodeByChallenge((prev) => ({ ...prev, [id]: nextCode }))
                }
                onResetBoilerplate={handleResetBoilerplate}
                resultByChallenge={resultByChallenge}
                quotas={quotas}
                participant={participant}
                isCompiling={isCompiling}
                onCompileAndRun={handleCompileAndRun}
                onOpenJoinModal={() => setShowJoinModal(true)}
              />
            )}

            {activeTab === 'challenges' && (
              <ChallengesView
                config={config}
                challenges={challenges}
                participant={participant}
                quotas={quotas}
                onOpenChallenge={(id) => {
                  setSelectedChallengeId(id);
                  setActiveTab('workspace');
                }}
              />
            )}

            {activeTab === 'leaderboard' && (
              <LeaderboardView
                entries={leaderboard}
                isLoading={isLeaderboardLoading}
                onRefresh={fetchLeaderboard}
                currentParticipantId={participant?.id}
              />
            )}

            {activeTab === 'host' && (
              <HostConsoleView
                hostToken={hostToken}
                hostAuth={hostAuth}
                onHostAuthenticated={(token, nextAuth) => {
                  setHostToken(token);
                  setHostAuth(nextAuth);
                }}
                onHostLogout={() => setHostToken(null)}
                onEventUpdated={() => {
                  fetchEventState();
                  if (participantToken) {
                    fetchParticipantSession(participantToken);
                  }
                }}
              />
            )}
          </>
        )}
      </main>

      {/* Participant Join / Resume Modal */}
      {showJoinModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Join Debugging Event
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Enter your handle to track solved challenges and host-assigned compilation quotas.
            </p>

            <form onSubmit={handleJoinSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Participant Handle / Name
                </label>
                <input
                  type="text"
                  required
                  value={joinName}
                  onChange={(e) => setJoinName(e.target.value)}
                  placeholder="e.g. alex_c"
                  className="mt-1.5 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Team or Institution (Optional)
                </label>
                <input
                  type="text"
                  value={joinTeam}
                  onChange={(e) => setJoinTeam(e.target.value)}
                  placeholder="e.g. Lab Group B"
                  className="mt-1.5 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  {joinNeedsPin
                    ? 'Recovery PIN (Required to resume this handle)'
                    : 'Custom 4-Digit Recovery PIN (Optional)'}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={joinPin}
                  onChange={(e) => setJoinPin(e.target.value)}
                  placeholder={joinNeedsPin ? 'Enter your 4-digit PIN' : 'Leave blank to auto-generate'}
                  className="mt-1.5 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>

              {joinError && (
                <p className="text-xs font-medium text-red-600 dark:text-red-400">
                  {joinError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowJoinModal(false)}
                  className="rounded-md border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isJoining}
                  className="rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {isJoining ? 'Joining...' : joinNeedsPin ? 'Resume Session' : 'Start Debugging'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
