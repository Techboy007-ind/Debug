export type EventStatus = 'active' | 'paused' | 'ended';
export type MatchMode = 'trim' | 'exact';
export type DifficultyLevel = 'Easy' | 'Medium' | 'Hard';

export interface Challenge {
  id: string;
  title: string;
  category: string;
  difficulty: DifficultyLevel;
  description: string;
  hint: string;
  boilerplateCode: string;
  stdin: string;
  expectedOutput: string;
  matchMode: MatchMode;
  /** -1 = inherit global event default, 0 = unlimited, >0 = explicit challenge limit */
  compilationLimit: number;
  timeLimitMs: number;
  isActive: boolean;
  order: number;
  createdAt: string;
}

export interface CompilerDiagnostic {
  line: number;
  column: number;
  severity: 'error' | 'warning' | 'note';
  message: string;
}

export type CompileStatus =
  | 'passed'
  | 'wrong_output'
  | 'compile_error'
  | 'runtime_error'
  | 'timeout'
  | 'quota_exceeded'
  | 'event_paused';

export interface CompileRunResult {
  status: CompileStatus;
  passed: boolean;
  stdout: string;
  stderr: string;
  expectedOutput: string;
  exitCode: number | null;
  signal: string | null;
  executionTimeMs: number;
  diagnostics: CompilerDiagnostic[];
  compilationsUsed: number;
  compilationLimit: number;
  compilationsRemaining: number | null;
  quotaConsumed: boolean;
  message: string;
}

export interface ParticipantChallengeProgress {
  challengeId: string;
  compilationsUsed: number;
  bonusCompilations: number;
  /** null = use challenge/global limit, 0 = unlimited, >0 = explicit override */
  customLimit: number | null;
  solved: boolean;
  solvedAt: string | null;
  lastStatus: CompileStatus | null;
  lastCode: string | null;
  lastCompiledAt: string | null;
}

export interface ParticipantSummary {
  id: string;
  name: string;
  team: string;
  joinedAt: string;
  lastActiveAt: string;
  solvedCount: number;
  totalCompilations: number;
  progress: Record<string, ParticipantChallengeProgress>;
}

export interface LeaderboardEntry {
  id: string;
  name: string;
  team: string;
  solvedCount: number;
  totalChallenges: number;
  totalCompilations: number;
  lastActiveAt: string;
  solvedAtLatest: string | null;
}

export interface EventConfig {
  eventName: string;
  status: EventStatus;
  defaultCompilationLimit: number;
  countCompileErrorsTowardQuota: boolean;
  allowHintDisplay: boolean;
  globalBonusCompilations: number;
}

export interface PublicEventState {
  config: EventConfig;
  challenges: Challenge[];
  hostAuth: {
    hasHostPasscode: boolean;
    usesEnvPasscode: boolean;
  };
}

export interface ParticipantSession {
  token: string;
  recoveryPin: string;
  participant: ParticipantSummary;
}
