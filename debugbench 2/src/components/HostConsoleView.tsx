import React, { useEffect, useState } from 'react';
import {
  Check,
  Code2,
  Download,
  KeyRound,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  Challenge,
  CompileRunResult,
  DifficultyLevel,
  EventConfig,
  EventStatus,
  MatchMode,
  ParticipantSummary,
} from '../types';
import { CodeEditor } from './CodeEditor';
import { OutputDiffPanel } from './OutputDiffPanel';

interface QuotaInfo {
  limit: number;
  used: number;
  remaining: number | null;
}

interface HostConsoleViewProps {
  hostToken: string | null;
  hostAuth: {
    hasHostPasscode: boolean;
    usesEnvPasscode: boolean;
  };
  onHostAuthenticated: (token: string, nextHostAuth: { hasHostPasscode: boolean; usesEnvPasscode: boolean }) => void;
  onHostLogout: () => void;
  onEventUpdated: () => void;
}

type HostTab = 'rules' | 'challenges' | 'participants' | 'transfer';

const BLANK_CHALLENGE_DRAFT = {
  id: '',
  title: '',
  category: 'Debugging',
  difficulty: 'Medium' as DifficultyLevel,
  description: '',
  hint: '',
  boilerplateCode: `#include <stdio.h>

int main(void) {
    int a, b;
    if (scanf("%d %d", &a, &b) != 2) {
        return 1;
    }
    // Intentional bug: subtracts instead of adding
    printf("%d\\n", a - b);
    return 0;
}
`,
  stdin: '12 8\n',
  expectedOutput: '20',
  matchMode: 'trim' as MatchMode,
  compilationLimit: -1,
  timeLimitMs: 2000,
  isActive: true,
};

export const HostConsoleView: React.FC<HostConsoleViewProps> = ({
  hostToken,
  hostAuth,
  onHostAuthenticated,
  onHostLogout,
  onEventUpdated,
}) => {
  // Auth gate state
  const [passcodeInput, setPasscodeInput] = useState('');
  const [confirmPasscodeInput, setConfirmPasscodeInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAuthenticating, setIsAuthenticating] = useState(false);

  // Overview state
  const [activeTab, setActiveTab] = useState<HostTab>('rules');
  const [config, setConfig] = useState<EventConfig | null>(null);
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [participants, setParticipants] = useState<ParticipantSummary[]>([]);
  const [quotas, setQuotas] = useState<Record<string, Record<string, QuotaInfo>>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Rules form state
  const [rulesDraft, setRulesDraft] = useState<EventConfig | null>(null);
  const [isSavingRules, setIsSavingRules] = useState(false);

  // Challenge authoring state
  const [editingId, setEditingId] = useState<string | 'new'>('new');
  const [challengeDraft, setChallengeDraft] = useState({ ...BLANK_CHALLENGE_DRAFT });
  const [isSavingChallenge, setIsSavingChallenge] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [sandboxResult, setSandboxResult] = useState<CompileRunResult | null>(null);
  const [isSandboxRunning, setIsSandboxRunning] = useState(false);

  // Participant inspection state
  const [selectedParticipantChallengeId, setSelectedParticipantChallengeId] = useState<string>('');
  const [inspectingCode, setInspectingCode] = useState<{
    participantName: string;
    challengeTitle: string;
    code: string;
  } | null>(null);
  const [customCapDrafts, setCustomCapDrafts] = useState<Record<string, string>>({});

  // Import/Export state
  const [importJsonText, setImportJsonText] = useState('');

  const fetchOverview = async () => {
    if (!hostToken) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/host/overview', {
        headers: { Authorization: `Bearer ${hostToken}` },
      });
      if (res.status === 401) {
        onHostLogout();
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load host overview');
      setConfig(data.config);
      setRulesDraft(data.config);
      setChallenges(data.challenges);
      setParticipants(data.participants);
      setQuotas(data.quotas);
      if (data.challenges.length > 0) {
        setSelectedParticipantChallengeId((prev) =>
          prev && data.challenges.some((c: Challenge) => c.id === prev)
            ? prev
            : data.challenges[0].id
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch host data.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (hostToken) {
      fetchOverview();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostToken]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!passcodeInput.trim()) {
      setAuthError('Enter a passcode.');
      return;
    }

    const isClaimFlow = !hostAuth.hasHostPasscode;
    if (isClaimFlow) {
      if (passcodeInput.trim().length < 4) {
        setAuthError('Passcode must be at least 4 characters.');
        return;
      }
      if (passcodeInput !== confirmPasscodeInput) {
        setAuthError('Passcodes do not match.');
        return;
      }
    }

    setIsAuthenticating(true);
    try {
      const endpoint = isClaimFlow ? '/api/host/claim' : '/api/host/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcodeInput }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Authentication failed.');
      }
      setPasscodeInput('');
      setConfirmPasscodeInput('');
      onHostAuthenticated(data.token, data.hostAuth);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hostToken || !rulesDraft) return;
    setIsSavingRules(true);
    setErrorMsg(null);
    setBannerMsg(null);
    try {
      const res = await fetch('/api/host/config', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify(rulesDraft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update event rules.');
      setConfig(data.config);
      setRulesDraft(data.config);
      setBannerMsg('Event rules and compilation limits updated.');
      onEventUpdated();
      await fetchOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setIsSavingRules(false);
    }
  };

  const handleSelectChallengeForEdit = (challenge: Challenge | 'new') => {
    setSandboxResult(null);
    setConfirmDeleteId(null);
    if (challenge === 'new') {
      setEditingId('new');
      setChallengeDraft({ ...BLANK_CHALLENGE_DRAFT });
    } else {
      setEditingId(challenge.id);
      setChallengeDraft({
        id: challenge.id,
        title: challenge.title,
        category: challenge.category,
        difficulty: challenge.difficulty,
        description: challenge.description,
        hint: challenge.hint,
        boilerplateCode: challenge.boilerplateCode,
        stdin: challenge.stdin,
        expectedOutput: challenge.expectedOutput,
        matchMode: challenge.matchMode,
        compilationLimit: challenge.compilationLimit,
        timeLimitMs: challenge.timeLimitMs,
        isActive: challenge.isActive,
      });
    }
  };

  const handleSaveChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hostToken) return;
    setIsSavingChallenge(true);
    setErrorMsg(null);
    setBannerMsg(null);
    try {
      const isNew = editingId === 'new';
      const url = isNew ? '/api/host/challenges' : `/api/host/challenges/${editingId}`;
      const res = await fetch(url, {
        method: isNew ? 'POST' : 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify(challengeDraft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save challenge.');
      setBannerMsg(isNew ? 'New challenge created and published.' : 'Challenge saved.');
      setEditingId(data.challenge.id);
      onEventUpdated();
      await fetchOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save challenge.');
    } finally {
      setIsSavingChallenge(false);
    }
  };

  const handleDeleteChallenge = async (id: string) => {
    if (!hostToken) return;
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/host/challenges/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${hostToken}` },
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Delete failed.');
      }
      setConfirmDeleteId(null);
      handleSelectChallengeForEdit('new');
      setBannerMsg('Challenge deleted.');
      onEventUpdated();
      await fetchOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete challenge.');
    }
  };

  const handleRunHostSandbox = async () => {
    if (!hostToken) return;
    setIsSandboxRunning(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/host/test-compile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify({
          code: challengeDraft.boilerplateCode,
          stdin: challengeDraft.stdin,
          expectedOutput: challengeDraft.expectedOutput,
          matchMode: challengeDraft.matchMode,
          timeLimitMs: challengeDraft.timeLimitMs,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Test run failed.');
      setSandboxResult(data.result);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Host test compilation failed.');
    } finally {
      setIsSandboxRunning(false);
    }
  };

  const handleAdjustQuota = async (
    participantId: string,
    payload: { bonusDelta?: number; customLimit?: number | null; resetUsed?: boolean }
  ) => {
    if (!hostToken || !selectedParticipantChallengeId) return;
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/host/participants/${participantId}/quota`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify({
          challengeId: selectedParticipantChallengeId,
          ...payload,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Quota adjustment failed.');
      await fetchOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to adjust quota.');
    }
  };

  const handleRemoveParticipant = async (participantId: string) => {
    if (!hostToken) return;
    try {
      const res = await fetch(`/api/host/participants/${participantId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${hostToken}` },
      });
      if (!res.ok) throw new Error('Failed to remove participant.');
      await fetchOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to remove participant.');
    }
  };

  const handleExportPack = async () => {
    if (!hostToken) return;
    try {
      const res = await fetch('/api/host/export', {
        headers: { Authorization: `Bearer ${hostToken}` },
      });
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `debugbench-event-pack.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setErrorMsg('Failed to export event pack.');
    }
  };

  const handleImportPack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hostToken || !importJsonText.trim()) return;
    setErrorMsg(null);
    setBannerMsg(null);
    try {
      const parsed = JSON.parse(importJsonText);
      const res = await fetch('/api/host/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${hostToken}`,
        },
        body: JSON.stringify(parsed),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import failed.');
      setImportJsonText('');
      setBannerMsg(`Imported ${data.challenges?.length ?? 0} challenges successfully.`);
      onEventUpdated();
      await fetchOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid JSON event pack.');
    }
  };

  // Unauthenticated Host Access Gate
  if (!hostToken) {
    const isClaimFlow = !hostAuth.hasHostPasscode;
    return (
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-6">
          <div className="flex items-center gap-2.5 text-slate-900 dark:text-slate-100">
            <KeyRound className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            <h1 className="text-lg font-semibold">
              {isClaimFlow ? 'Claim Host Console Access' : 'Host Console Sign-In'}
            </h1>
          </div>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            {isClaimFlow
              ? 'No host passcode is set yet. Choose a host passcode now to lock the Host Console and manage compilation limits and challenges.'
              : 'Enter the host passcode to manage debugging challenges, compilation quotas, and live event state.'}
          </p>

          <form onSubmit={handleAuthSubmit} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {isClaimFlow ? 'New Host Passcode' : 'Host Passcode'}
              </label>
              <input
                type="password"
                value={passcodeInput}
                onChange={(e) => setPasscodeInput(e.target.value)}
                placeholder="Minimum 4 characters"
                className="mt-1.5 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                autoFocus
              />
            </div>

            {isClaimFlow && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Confirm Passcode
                </label>
                <input
                  type="password"
                  value={confirmPasscodeInput}
                  onChange={(e) => setConfirmPasscodeInput(e.target.value)}
                  placeholder="Re-enter passcode"
                  className="mt-1.5 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>
            )}

            {authError && (
              <p className="text-xs font-medium text-red-600 dark:text-red-400">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={isAuthenticating}
              className="w-full rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {isAuthenticating
                ? 'Verifying...'
                : isClaimFlow
                ? 'Set Host Passcode & Enter'
                : 'Unlock Host Console'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6">
      {/* Host Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Host Controls Active</span>
            <span aria-hidden="true">·</span>
            <span>{participants.length} participants</span>
            <span aria-hidden="true">·</span>
            <span>{challenges.length} challenges</span>
          </div>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Host Control Center
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchOverview}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Sync
          </button>
          <button
            type="button"
            onClick={onHostLogout}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            Lock Console
          </button>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 p-1">
          {(
            [
              ['rules', 'Event & Quota Rules'],
              ['challenges', 'Challenge Authoring'],
              ['participants', 'Participant Quotas'],
              ['transfer', 'Import / Export'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === id
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {bannerMsg && (
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <Check className="h-3.5 w-3.5" />
            {bannerMsg}
          </div>
        )}
        {errorMsg && (
          <div className="text-xs font-medium text-red-600 dark:text-red-400">
            {errorMsg}
          </div>
        )}
      </div>

      {/* Tab 1: Event & Quota Rules */}
      {activeTab === 'rules' && rulesDraft && (
        <form
          onSubmit={handleSaveRules}
          className="mt-6 max-w-3xl space-y-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 p-6"
        >
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Event Name
              </label>
              <input
                type="text"
                value={rulesDraft.eventName}
                onChange={(e) => setRulesDraft({ ...rulesDraft, eventName: e.target.value })}
                className="mt-1.5 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Event Gate Status
              </label>
              <div className="mt-1.5 flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-1">
                {(['active', 'paused', 'ended'] as EventStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setRulesDraft({ ...rulesDraft, status: st })}
                    className={`flex-1 rounded px-2.5 py-1.5 text-xs font-medium capitalize transition-colors ${
                      rulesDraft.status === st
                        ? st === 'active'
                          ? 'bg-emerald-600 text-white'
                          : st === 'paused'
                          ? 'bg-amber-600 text-white'
                          : 'bg-red-600 text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Default Compilations per Challenge (0 = Unlimited)
              </label>
              <input
                type="number"
                min={0}
                max={999}
                value={rulesDraft.defaultCompilationLimit}
                onChange={(e) =>
                  setRulesDraft({
                    ...rulesDraft,
                    defaultCompilationLimit: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="mt-1.5 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Global Bonus Compilations (+ Added to All)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={rulesDraft.globalBonusCompilations}
                onChange={(e) =>
                  setRulesDraft({
                    ...rulesDraft,
                    globalBonusCompilations: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="mt-1.5 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
            <label className="flex items-center gap-3 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={rulesDraft.countCompileErrorsTowardQuota}
                onChange={(e) =>
                  setRulesDraft({
                    ...rulesDraft,
                    countCompileErrorsTowardQuota: e.target.checked,
                  })
                }
                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Consume compilation quota even when code fails with GCC syntax errors</span>
            </label>

            <label className="flex items-center gap-3 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={rulesDraft.allowHintDisplay}
                onChange={(e) =>
                  setRulesDraft({
                    ...rulesDraft,
                    allowHintDisplay: e.target.checked,
                  })
                }
                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Allow participants to reveal challenge hints</span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-4">
            <button
              type="submit"
              disabled={isSavingRules}
              className="rounded-md bg-blue-600 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {isSavingRules ? 'Saving...' : 'Save Event Rules'}
            </button>
          </div>
        </form>
      )}

      {/* Tab 2: Challenge Authoring */}
      {activeTab === 'challenges' && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Challenge Selector Column */}
          <div className="lg:col-span-3 space-y-3">
            <button
              type="button"
              onClick={() => handleSelectChallengeForEdit('new')}
              className={`flex w-full items-center justify-center gap-2 rounded-md border px-4 py-2.5 text-xs font-semibold transition-colors ${
                editingId === 'new'
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Plus className="h-4 w-4" />
              New Challenge
            </button>

            <div className="divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40">
              {challenges.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleSelectChallengeForEdit(c)}
                  className={`w-full px-4 py-3 text-left transition-colors ${
                    editingId === c.id
                      ? 'bg-blue-50/80 dark:bg-blue-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {c.title}
                    </span>
                    {!c.isActive && (
                      <span className="text-[11px] text-slate-400 shrink-0">Hidden</span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {c.category} ·{' '}
                    {c.compilationLimit === -1
                      ? `Default (${config?.defaultCompilationLimit ?? 5})`
                      : c.compilationLimit === 0
                      ? 'Unlimited'
                      : `${c.compilationLimit} runs`}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Challenge Editor Form */}
          <form
            onSubmit={handleSaveChallenge}
            className="lg:col-span-9 space-y-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {editingId === 'new' ? 'Create New C Challenge' : 'Edit Challenge'}
              </h2>

              <div className="flex items-center gap-2">
                {editingId !== 'new' && (
                  confirmDeleteId === editingId ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDeleteChallenge(editingId)}
                        className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700"
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(editingId)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-red-200 dark:border-red-900/60 px-3 py-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  )
                )}

                <button
                  type="submit"
                  disabled={isSavingChallenge}
                  className="rounded-md bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {isSavingChallenge
                    ? 'Saving...'
                    : editingId === 'new'
                    ? 'Publish Challenge'
                    : 'Save Changes'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Challenge Title
                </label>
                <input
                  type="text"
                  required
                  value={challengeDraft.title}
                  onChange={(e) => setChallengeDraft({ ...challengeDraft, title: e.target.value })}
                  placeholder="e.g. 04. Binary Search Overflow"
                  className="mt-1 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Difficulty
                </label>
                <select
                  value={challengeDraft.difficulty}
                  onChange={(e) =>
                    setChallengeDraft({
                      ...challengeDraft,
                      difficulty: e.target.value as DifficultyLevel,
                    })
                  }
                  className="mt-1 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                >
                  <option value="Easy">Easy</option>
                  <option value="Medium">Medium</option>
                  <option value="Hard">Hard</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Category
                </label>
                <input
                  type="text"
                  value={challengeDraft.category}
                  onChange={(e) => setChallengeDraft({ ...challengeDraft, category: e.target.value })}
                  placeholder="Pointers, Strings, Structs..."
                  className="mt-1 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Compilation Limit (-1 = Default, 0 = Unlimited)
                </label>
                <input
                  type="number"
                  min={-1}
                  max={999}
                  value={challengeDraft.compilationLimit}
                  onChange={(e) =>
                    setChallengeDraft({
                      ...challengeDraft,
                      compilationLimit: Number(e.target.value),
                    })
                  }
                  className="mt-1 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Output Match Mode
                </label>
                <select
                  value={challengeDraft.matchMode}
                  onChange={(e) =>
                    setChallengeDraft({
                      ...challengeDraft,
                      matchMode: e.target.value as MatchMode,
                    })
                  }
                  className="mt-1 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                >
                  <option value="trim">Trim trailing spaces &amp; newlines</option>
                  <option value="exact">Exact byte-for-byte match</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Problem Instructions
                </label>
                <textarea
                  rows={3}
                  value={challengeDraft.description}
                  onChange={(e) =>
                    setChallengeDraft({ ...challengeDraft, description: e.target.value })
                  }
                  placeholder="Describe the intended behavior and what bug participants must fix..."
                  className="mt-1 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Optional Hint
                </label>
                <textarea
                  rows={3}
                  value={challengeDraft.hint}
                  onChange={(e) => setChallengeDraft({ ...challengeDraft, hint: e.target.value })}
                  placeholder="Optional subtle clue shown if hints are enabled..."
                  className="mt-1 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Buggy C Boilerplate Code
                </label>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={challengeDraft.isActive}
                      onChange={(e) =>
                        setChallengeDraft({ ...challengeDraft, isActive: e.target.checked })
                      }
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                    />
                    Visible to participants
                  </label>
                  <button
                    type="button"
                    disabled={isSandboxRunning}
                    onClick={handleRunHostSandbox}
                    className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 dark:bg-slate-100 px-3 py-1 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50"
                  >
                    <Play className="h-3 w-3" />
                    {isSandboxRunning ? 'Testing...' : 'Host Sandbox Test'}
                  </button>
                </div>
              </div>
              <CodeEditor
                value={challengeDraft.boilerplateCode}
                onChange={(next) =>
                  setChallengeDraft({ ...challengeDraft, boilerplateCode: next })
                }
                diagnostics={sandboxResult?.diagnostics ?? []}
                minHeightClass="min-h-[280px]"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Test Input (stdin)
                </label>
                <textarea
                  rows={4}
                  value={challengeDraft.stdin}
                  onChange={(e) => setChallengeDraft({ ...challengeDraft, stdin: e.target.value })}
                  placeholder="Optional stdin lines..."
                  className="mt-1 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Required Expected Output (stdout)
                </label>
                <textarea
                  rows={4}
                  required
                  value={challengeDraft.expectedOutput}
                  onChange={(e) =>
                    setChallengeDraft({ ...challengeDraft, expectedOutput: e.target.value })
                  }
                  placeholder="Exact stdout expected from fixed C code..."
                  className="mt-1 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            {sandboxResult && (
              <OutputDiffPanel
                result={sandboxResult}
                expectedOutput={challengeDraft.expectedOutput}
                stdin={challengeDraft.stdin}
                isCompiling={isSandboxRunning}
              />
            )}
          </form>
        </div>
      )}

      {/* Tab 3: Live Participant Quota Controls */}
      {activeTab === 'participants' && (
        <div className="mt-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 p-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Per-Participant Compilation Controls
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Grant bonus compilations, reset used counts, or set custom caps for individual participants on a specific challenge.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Target Challenge:
              </label>
              <select
                value={selectedParticipantChallengeId}
                onChange={(e) => setSelectedParticipantChallengeId(e.target.value)}
                className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                {challenges.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40">
            {participants.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                No participants have joined the live event yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Participant</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Used / Limit</th>
                      <th className="px-4 py-2.5 text-right">Adjust Quota</th>
                      <th className="px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                    {participants.map((p) => {
                      const pr = p.progress[selectedParticipantChallengeId];
                      const q = quotas[p.id]?.[selectedParticipantChallengeId] ?? {
                        limit: config?.defaultCompilationLimit ?? 5,
                        used: 0,
                        remaining: config?.defaultCompilationLimit ?? 5,
                      };
                      const capDraft = customCapDrafts[p.id] ?? '';

                      return (
                        <tr key={p.id} className="h-12 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-4">
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {p.name}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {p.team} · {p.solvedCount} solved overall
                            </div>
                          </td>
                          <td className="px-4 text-xs">
                            {pr?.solved ? (
                              <span className="font-medium text-emerald-600 dark:text-emerald-400">
                                Passed
                              </span>
                            ) : pr?.lastStatus ? (
                              <span className="text-slate-600 dark:text-slate-300">
                                {pr.lastStatus.replace('_', ' ')}
                              </span>
                            ) : (
                              <span className="text-slate-400">Not attempted</span>
                            )}
                          </td>
                          <td className="px-4 text-right font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100">
                            {q.limit === 0 ? `${q.used} / ∞` : `${q.used} / ${q.limit}`}
                          </td>
                          <td className="px-4">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleAdjustQuota(p.id, { bonusDelta: 1 })}
                                className="rounded border border-slate-200 dark:border-slate-700 px-2 py-1 font-mono text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                +1
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAdjustQuota(p.id, { bonusDelta: -1 })}
                                className="rounded border border-slate-200 dark:border-slate-700 px-2 py-1 font-mono text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                -1
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAdjustQuota(p.id, { resetUsed: true })}
                                className="rounded border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                Reset
                              </button>
                              <input
                                type="number"
                                min={0}
                                placeholder="Cap"
                                value={capDraft}
                                onChange={(e) =>
                                  setCustomCapDrafts({ ...customCapDrafts, [p.id]: e.target.value })
                                }
                                className="w-16 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono text-xs tabular-nums"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const val = capDraft.trim();
                                  if (!val) {
                                    handleAdjustQuota(p.id, { customLimit: null });
                                  } else {
                                    handleAdjustQuota(p.id, {
                                      customLimit: Math.max(0, Number(val) || 0),
                                    });
                                  }
                                }}
                                className="rounded bg-slate-900 dark:bg-slate-100 px-2 py-1 text-xs font-medium text-white dark:text-slate-900"
                              >
                                Set
                              </button>
                            </div>
                          </td>
                          <td className="px-4 text-right">
                            <div className="inline-flex items-center gap-2">
                              {pr?.lastCode && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const ch = challenges.find(
                                      (c) => c.id === selectedParticipantChallengeId
                                    );
                                    setInspectingCode({
                                      participantName: p.name,
                                      challengeTitle: ch?.title ?? 'Challenge',
                                      code: pr.lastCode ?? '',
                                    });
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Code2 className="h-3.5 w-3.5" />
                                  Code
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleRemoveParticipant(p.id)}
                                className="rounded border border-red-200 dark:border-red-900/50 px-2 py-1 text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                              >
                                Remove
                              </button>
                            </div>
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
      )}

      {/* Tab 4: Export / Import */}
      {activeTab === 'transfer' && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 p-6">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Export Event Pack
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Download your event configuration, compilation limits, and all C debugging challenges as a portable JSON bundle.
            </p>
            <button
              type="button"
              onClick={handleExportPack}
              className="mt-4 inline-flex items-center gap-2 rounded-md bg-slate-900 dark:bg-slate-100 px-4 py-2 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white"
            >
              <Download className="h-4 w-4" />
              Download Event JSON
            </button>
          </div>

          <form
            onSubmit={handleImportPack}
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 p-6"
          >
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Import Event Pack
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Paste a previously exported JSON bundle to restore or swap your event problem set.
            </p>
            <textarea
              rows={6}
              value={importJsonText}
              onChange={(e) => setImportJsonText(e.target.value)}
              placeholder='{"config": {...}, "challenges": [...]}'
              className="mt-3 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 font-mono text-xs text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!importJsonText.trim()}
              className="mt-3 inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Upload className="h-4 w-4" />
              Import Event Pack
            </button>
          </form>
        </div>
      )}

      {/* Code Inspection Modal */}
      {inspectingCode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="flex w-full max-w-3xl flex-col rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {inspectingCode.participantName} — {inspectingCode.challengeTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectingCode(null)}
                className="rounded-md border border-slate-200 dark:border-slate-700 px-3 py-1 text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Close
              </button>
            </div>
            <div className="mt-4">
              <CodeEditor
                value={inspectingCode.code}
                onChange={() => {}}
                readOnly
                minHeightClass="min-h-[340px]"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
