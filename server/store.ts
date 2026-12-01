import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  Challenge,
  CompileStatus,
  DifficultyLevel,
  EventConfig,
  LeaderboardEntry,
  MatchMode,
  ParticipantChallengeProgress,
  ParticipantSummary,
} from '../src/types.ts';

interface StoredParticipant {
  id: string;
  name: string;
  team: string;
  pinHash: string;
  recoveryPin: string;
  joinedAt: string;
  lastActiveAt: string;
  progress: Record<string, ParticipantChallengeProgress>;
}

interface PersistedStore {
  version: number;
  hostAuthHash: string | null;
  config: EventConfig;
  challenges: Challenge[];
  participants: Record<string, StoredParticipant>;
}

const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'event-store.json');
const EPHEMERAL_SECRET = crypto.randomBytes(32);

function getSigningKey(): Buffer {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  return EPHEMERAL_SECRET;
}

function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifySecretHash(secret: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(secret, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

function timingSafeTextEqual(a: string, b: string): boolean {
  const da = crypto.createHash('sha256').update(a).digest();
  const db = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(da, db);
}

function createDefaultChallenges(): Challenge[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'chg-reverse-array',
      title: '01. In-Place Array Reversal',
      category: 'Arrays & Loops',
      difficulty: 'Easy',
      description:
        'The program reads an integer n followed by n integers, then reverses the array in-place and prints the reversed sequence separated by single spaces. Fix the loop boundary and output formatting bugs in the boilerplate without changing the input parsing.',
      hint: 'Check how many iterations the swap loop runs and watch out for trailing spaces or missing loop bounds.',
      boilerplateCode: `#include <stdio.h>

void reverseArray(int arr[], int n) {
    for (int i = 0; i < n; i++) {
        int temp = arr[i];
        arr[i] = arr[n - 1 - i];
        arr[n - 1 - i] = temp;
    }
}

int main(void) {
    int n;
    if (scanf("%d", &n) != 1) {
        return 1;
    }

    int arr[100];
    for (int i = 0; i < n; i++) {
        scanf("%d", &arr[i]);
    }

    reverseArray(arr, n);

    for (int i = 0; i <= n; i++) {
        printf("%d ", arr[i]);
    }
    printf("\\n");
    return 0;
}
`,
      stdin: '5\n10 20 30 40 50\n',
      expectedOutput: '50 40 30 20 10',
      matchMode: 'trim',
      compilationLimit: -1,
      timeLimitMs: 2000,
      isActive: true,
      order: 1,
      createdAt: now,
    },
    {
      id: 'chg-pointer-stats',
      title: '02. Pointer Swap & Mean Precision',
      category: 'Pointers & Math',
      difficulty: 'Medium',
      description:
        'Read n integers, swap the first and last values using swapValues(), then compute the arithmetic mean formatted to 2 decimal places. Fix the pointer dereferencing bug, uninitialized accumulator, and integer division truncation.',
      hint: 'Inside swapValues, swapping local pointer copies does not modify caller variables. Also verify sum initialization and floating-point division.',
      boilerplateCode: `#include <stdio.h>

void swapValues(int *a, int *b) {
    int *temp = a;
    a = b;
    b = temp;
}

int main(void) {
    int n;
    if (scanf("%d", &n) != 1 || n <= 0) {
        return 1;
    }

    int values[100];
    int sum;
    for (int i = 0; i < n; i++) {
        scanf("%d", &values[i]);
        sum += values[i];
    }

    swapValues(&values[0], &values[n - 1]);

    double avg = sum / n;
    printf("Swapped: %d %d\\n", values[0], values[n - 1]);
    printf("Average: %.2f\\n", avg);
    return 0;
}
`,
      stdin: '4\n10 15 20 22\n',
      expectedOutput: 'Swapped: 22 10\nAverage: 16.75',
      matchMode: 'trim',
      compilationLimit: -1,
      timeLimitMs: 2000,
      isActive: true,
      order: 2,
      createdAt: now,
    },
    {
      id: 'chg-palindrome-null',
      title: '03. String Palindrome & Null Guard',
      category: 'Strings & Memory',
      difficulty: 'Medium',
      description:
        'Read a single lowercase word and determine whether it is a palindrome. Fix the index bounds and comparison logic so the program outputs "<word> is a palindrome" or "<word> is not a palindrome".',
      hint: 'What character sits at index strlen(word)? Also verify the assignment vs equality operator inside the check.',
      boilerplateCode: `#include <stdio.h>
#include <string.h>

int isPalindrome(const char *s) {
    int left = 0;
    int right = (int)strlen(s);
    int matched = 1;

    while (left < right) {
        if (s[left] != s[right]) {
            matched = 0;
        }
        left++;
        right--;
    }
    return matched;
}

int main(void) {
    char word[128];
    if (scanf("%127s", word) != 1) {
        return 1;
    }

    if (isPalindrome(word) = 1) {
        printf("%s is a palindrome\\n", word);
    } else {
        printf("%s is not a palindrome\\n", word);
    }
    return 0;
}
`,
      stdin: 'racecar\n',
      expectedOutput: 'racecar is a palindrome',
      matchMode: 'trim',
      compilationLimit: -1,
      timeLimitMs: 2000,
      isActive: true,
      order: 3,
      createdAt: now,
    },
  ];
}

function createInitialStore(): PersistedStore {
  return {
    version: 1,
    hostAuthHash: null,
    config: {
      eventName: 'C Debugging Championship',
      status: 'active',
      defaultCompilationLimit: 5,
      countCompileErrorsTowardQuota: true,
      allowHintDisplay: true,
      globalBonusCompilations: 0,
    },
    challenges: createDefaultChallenges(),
    participants: {},
  };
}

let storeCache: PersistedStore | null = null;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadStore(): PersistedStore {
  if (storeCache) {
    return storeCache;
  }
  ensureDataDir();
  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as PersistedStore;
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.challenges)) {
        storeCache = parsed;
        return storeCache;
      }
    } catch {
      // Fallback to fresh store if corrupted
    }
  }
  storeCache = createInitialStore();
  saveStore(storeCache);
  return storeCache;
}

function saveStore(store: PersistedStore): void {
  ensureDataDir();
  storeCache = store;
  const tmpPath = `${STORE_PATH}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export interface TokenPayload {
  role: 'host' | 'participant';
  sub: string;
  exp: number;
}

export function signToken(role: 'host' | 'participant', subjectId: string, ttlSeconds = 60 * 60 * 24): string {
  const payload: TokenPayload = {
    role,
    sub: subjectId,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningKey()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken(token: string | undefined | null): TokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSigningKey()).update(encoded).digest('base64url');
  if (!timingSafeTextEqual(sig, expectedSig)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!payload || typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    if (payload.role !== 'host' && payload.role !== 'participant') return null;
    return payload;
  } catch {
    return null;
  }
}

export function getHostAuthStatus(): { hasHostPasscode: boolean; usesEnvPasscode: boolean } {
  const envPass = process.env.HOST_PASSCODE?.trim();
  const store = loadStore();
  return {
    hasHostPasscode: Boolean(envPass || store.hostAuthHash),
    usesEnvPasscode: Boolean(envPass),
  };
}

export function claimHostPasscode(passcode: string): { ok: boolean; error?: string } {
  const envPass = process.env.HOST_PASSCODE?.trim();
  if (envPass) {
    return { ok: false, error: 'Host passcode is configured via environment variables.' };
  }
  const store = loadStore();
  if (store.hostAuthHash) {
    return { ok: false, error: 'Host passcode has already been claimed.' };
  }
  const trimmed = passcode.trim();
  if (trimmed.length < 4) {
    return { ok: false, error: 'Passcode must be at least 4 characters.' };
  }
  store.hostAuthHash = hashSecret(trimmed);
  saveStore(store);
  return { ok: true };
}

export function verifyHostPasscode(passcode: string): boolean {
  const envPass = process.env.HOST_PASSCODE?.trim();
  if (envPass) {
    return timingSafeTextEqual(passcode.trim(), envPass);
  }
  const store = loadStore();
  if (!store.hostAuthHash) {
    return false;
  }
  return verifySecretHash(passcode.trim(), store.hostAuthHash);
}

export function getEventConfig(): EventConfig {
  return loadStore().config;
}

export function updateEventConfig(patch: Partial<EventConfig>): EventConfig {
  const store = loadStore();
  const next: EventConfig = {
    eventName:
      typeof patch.eventName === 'string' && patch.eventName.trim().length > 0
        ? patch.eventName.trim().slice(0, 80)
        : store.config.eventName,
    status:
      patch.status === 'active' || patch.status === 'paused' || patch.status === 'ended'
        ? patch.status
        : store.config.status,
    defaultCompilationLimit:
      typeof patch.defaultCompilationLimit === 'number' &&
      Number.isFinite(patch.defaultCompilationLimit) &&
      patch.defaultCompilationLimit >= 0
        ? Math.floor(patch.defaultCompilationLimit)
        : store.config.defaultCompilationLimit,
    countCompileErrorsTowardQuota:
      typeof patch.countCompileErrorsTowardQuota === 'boolean'
        ? patch.countCompileErrorsTowardQuota
        : store.config.countCompileErrorsTowardQuota,
    allowHintDisplay:
      typeof patch.allowHintDisplay === 'boolean'
        ? patch.allowHintDisplay
        : store.config.allowHintDisplay,
    globalBonusCompilations:
      typeof patch.globalBonusCompilations === 'number' &&
      Number.isFinite(patch.globalBonusCompilations) &&
      patch.globalBonusCompilations >= 0
        ? Math.floor(patch.globalBonusCompilations)
        : store.config.globalBonusCompilations,
  };
  store.config = next;
  saveStore(store);
  return next;
}

export function listChallenges(includeInactive = false): Challenge[] {
  const store = loadStore();
  const list = includeInactive
    ? store.challenges
    : store.challenges.filter((c) => c.isActive);
  return [...list].sort((a, b) => a.order - b.order);
}

export function getChallengeById(id: string): Challenge | null {
  const store = loadStore();
  return store.challenges.find((c) => c.id === id) ?? null;
}

export function createChallenge(input: {
  title: string;
  category?: string;
  difficulty?: DifficultyLevel;
  description: string;
  hint?: string;
  boilerplateCode: string;
  stdin?: string;
  expectedOutput: string;
  matchMode?: MatchMode;
  compilationLimit?: number;
  timeLimitMs?: number;
  isActive?: boolean;
}): Challenge {
  const store = loadStore();
  const maxOrder = store.challenges.reduce((acc, c) => Math.max(acc, c.order), 0);
  const challenge: Challenge = {
    id: `chg-${crypto.randomUUID().slice(0, 8)}`,
    title: input.title.trim(),
    category: (input.category || 'Debugging').trim(),
    difficulty: input.difficulty || 'Medium',
    description: input.description.trim(),
    hint: (input.hint || '').trim(),
    boilerplateCode: input.boilerplateCode,
    stdin: input.stdin ?? '',
    expectedOutput: input.expectedOutput,
    matchMode: input.matchMode === 'exact' ? 'exact' : 'trim',
    compilationLimit:
      typeof input.compilationLimit === 'number' && Number.isFinite(input.compilationLimit)
        ? Math.max(-1, Math.floor(input.compilationLimit))
        : -1,
    timeLimitMs:
      typeof input.timeLimitMs === 'number' && Number.isFinite(input.timeLimitMs)
        ? Math.min(Math.max(500, Math.floor(input.timeLimitMs)), 5000)
        : 2000,
    isActive: input.isActive !== false,
    order: maxOrder + 1,
    createdAt: new Date().toISOString(),
  };
  store.challenges.push(challenge);
  saveStore(store);
  return challenge;
}

export function updateChallenge(id: string, patch: Partial<Challenge>): Challenge | null {
  const store = loadStore();
  const idx = store.challenges.findIndex((c) => c.id === id);
  if (idx === -1) return null;
  const current = store.challenges[idx];
  const updated: Challenge = {
    ...current,
    title: typeof patch.title === 'string' && patch.title.trim() ? patch.title.trim() : current.title,
    category: typeof patch.category === 'string' ? patch.category.trim() : current.category,
    difficulty:
      patch.difficulty === 'Easy' || patch.difficulty === 'Medium' || patch.difficulty === 'Hard'
        ? patch.difficulty
        : current.difficulty,
    description: typeof patch.description === 'string' ? patch.description.trim() : current.description,
    hint: typeof patch.hint === 'string' ? patch.hint.trim() : current.hint,
    boilerplateCode:
      typeof patch.boilerplateCode === 'string' ? patch.boilerplateCode : current.boilerplateCode,
    stdin: typeof patch.stdin === 'string' ? patch.stdin : current.stdin,
    expectedOutput:
      typeof patch.expectedOutput === 'string' ? patch.expectedOutput : current.expectedOutput,
    matchMode: patch.matchMode === 'exact' || patch.matchMode === 'trim' ? patch.matchMode : current.matchMode,
    compilationLimit:
      typeof patch.compilationLimit === 'number' && Number.isFinite(patch.compilationLimit)
        ? Math.max(-1, Math.floor(patch.compilationLimit))
        : current.compilationLimit,
    timeLimitMs:
      typeof patch.timeLimitMs === 'number' && Number.isFinite(patch.timeLimitMs)
        ? Math.min(Math.max(500, Math.floor(patch.timeLimitMs)), 5000)
        : current.timeLimitMs,
    isActive: typeof patch.isActive === 'boolean' ? patch.isActive : current.isActive,
    order:
      typeof patch.order === 'number' && Number.isFinite(patch.order)
        ? Math.floor(patch.order)
        : current.order,
  };
  store.challenges[idx] = updated;
  saveStore(store);
  return updated;
}

export function deleteChallenge(id: string): boolean {
  const store = loadStore();
  const prevLen = store.challenges.length;
  store.challenges = store.challenges.filter((c) => c.id !== id);
  if (store.challenges.length === prevLen) return false;
  saveStore(store);
  return true;
}

function toParticipantSummary(p: StoredParticipant): ParticipantSummary {
  const entries = Object.values(p.progress);
  const solvedCount = entries.filter((e) => e.solved).length;
  const totalCompilations = entries.reduce((acc, e) => acc + e.compilationsUsed, 0);
  return {
    id: p.id,
    name: p.name,
    team: p.team,
    joinedAt: p.joinedAt,
    lastActiveAt: p.lastActiveAt,
    solvedCount,
    totalCompilations,
    progress: p.progress,
  };
}

export function joinOrResumeParticipant(params: {
  name: string;
  team?: string;
  pin?: string;
}): {
  ok: boolean;
  error?: string;
  needsPin?: boolean;
  participant?: ParticipantSummary;
  recoveryPin?: string;
  isNew?: boolean;
} {
  const store = loadStore();
  const cleanName = params.name.trim().slice(0, 48);
  const cleanTeam = (params.team || '').trim().slice(0, 48);
  if (cleanName.length < 2) {
    return { ok: false, error: 'Name must be at least 2 characters.' };
  }

  const normalizedKey = cleanName.toLowerCase();
  const existing = Object.values(store.participants).find(
    (p) => p.name.toLowerCase() === normalizedKey
  );

  if (existing) {
    const providedPin = (params.pin || '').trim();
    if (!providedPin) {
      return {
        ok: false,
        needsPin: true,
        error: `Handle "${existing.name}" is already registered. Enter its 4-digit recovery PIN to resume, or choose another handle.`,
      };
    }
    if (!verifySecretHash(providedPin, existing.pinHash)) {
      return {
        ok: false,
        needsPin: true,
        error: 'Incorrect recovery PIN for this handle.',
      };
    }
    if (cleanTeam) {
      existing.team = cleanTeam;
    }
    existing.lastActiveAt = new Date().toISOString();
    saveStore(store);
    return {
      ok: true,
      participant: toParticipantSummary(existing),
      recoveryPin: existing.recoveryPin,
      isNew: false,
    };
  }

  const generatedPin =
    params.pin && /^\d{4,8}$/.test(params.pin.trim())
      ? params.pin.trim()
      : String(crypto.randomInt(1000, 10000));
  const now = new Date().toISOString();
  const newParticipant: StoredParticipant = {
    id: `prt-${crypto.randomUUID().slice(0, 8)}`,
    name: cleanName,
    team: cleanTeam || 'Solo',
    pinHash: hashSecret(generatedPin),
    recoveryPin: generatedPin,
    joinedAt: now,
    lastActiveAt: now,
    progress: {},
  };
  store.participants[newParticipant.id] = newParticipant;
  saveStore(store);

  return {
    ok: true,
    participant: toParticipantSummary(newParticipant),
    recoveryPin: generatedPin,
    isNew: true,
  };
}

export function getParticipantSummary(participantId: string): ParticipantSummary | null {
  const store = loadStore();
  const p = store.participants[participantId];
  return p ? toParticipantSummary(p) : null;
}

export function listParticipantsForHost(): ParticipantSummary[] {
  const store = loadStore();
  return Object.values(store.participants)
    .map(toParticipantSummary)
    .sort((a, b) => new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime());
}

export function getEffectiveCompilationLimit(
  participantId: string,
  challengeId: string
): {
  limit: number; // 0 = unlimited
  used: number;
  remaining: number | null;
} {
  const store = loadStore();
  const challenge = store.challenges.find((c) => c.id === challengeId);
  const participant = store.participants[participantId];
  const progress = participant?.progress[challengeId];

  const used = progress?.compilationsUsed ?? 0;

  // Check per-participant explicit override first
  if (progress && progress.customLimit !== null && progress.customLimit !== undefined) {
    if (progress.customLimit === 0) {
      return { limit: 0, used, remaining: null };
    }
    const effective = Math.max(0, progress.customLimit + (progress.bonusCompilations || 0));
    return { limit: effective, used, remaining: Math.max(0, effective - used) };
  }

  const baseLimit =
    challenge && challenge.compilationLimit >= 0
      ? challenge.compilationLimit
      : store.config.defaultCompilationLimit;

  if (baseLimit === 0) {
    return { limit: 0, used, remaining: null };
  }

  const effective = Math.max(
    0,
    baseLimit + store.config.globalBonusCompilations + (progress?.bonusCompilations || 0)
  );
  return { limit: effective, used, remaining: Math.max(0, effective - used) };
}

export function recordCompilationAttempt(params: {
  participantId: string;
  challengeId: string;
  code: string;
  status: CompileStatus;
  consumeQuota: boolean;
}): {
  used: number;
  limit: number;
  remaining: number | null;
  participant: ParticipantSummary;
} {
  const store = loadStore();
  const participant = store.participants[params.participantId];
  if (!participant) {
    throw new Error('Participant not found');
  }
  const now = new Date().toISOString();
  participant.lastActiveAt = now;

  const existing = participant.progress[params.challengeId] ?? {
    challengeId: params.challengeId,
    compilationsUsed: 0,
    bonusCompilations: 0,
    customLimit: null,
    solved: false,
    solvedAt: null,
    lastStatus: null,
    lastCode: null,
    lastCompiledAt: null,
  };

  if (params.consumeQuota) {
    existing.compilationsUsed += 1;
  }
  existing.lastStatus = params.status;
  existing.lastCode = params.code;
  existing.lastCompiledAt = now;
  if (params.status === 'passed' && !existing.solved) {
    existing.solved = true;
    existing.solvedAt = now;
  }

  participant.progress[params.challengeId] = existing;
  saveStore(store);

  const quota = getEffectiveCompilationLimit(params.participantId, params.challengeId);
  return {
    used: quota.used,
    limit: quota.limit,
    remaining: quota.remaining,
    participant: toParticipantSummary(participant),
  };
}

export function adjustParticipantQuota(params: {
  participantId: string;
  challengeId: string;
  bonusDelta?: number;
  customLimit?: number | null;
  resetUsed?: boolean;
}): ParticipantSummary | null {
  const store = loadStore();
  const participant = store.participants[params.participantId];
  if (!participant) return null;

  const progress = participant.progress[params.challengeId] ?? {
    challengeId: params.challengeId,
    compilationsUsed: 0,
    bonusCompilations: 0,
    customLimit: null,
    solved: false,
    solvedAt: null,
    lastStatus: null,
    lastCode: null,
    lastCompiledAt: null,
  };

  if (typeof params.bonusDelta === 'number' && Number.isFinite(params.bonusDelta)) {
    progress.bonusCompilations = Math.max(
      -50,
      Math.floor(progress.bonusCompilations + params.bonusDelta)
    );
  }
  if (params.customLimit !== undefined) {
    progress.customLimit =
      params.customLimit === null
        ? null
        : Math.max(0, Math.floor(params.customLimit));
  }
  if (params.resetUsed) {
    progress.compilationsUsed = 0;
  }

  participant.progress[params.challengeId] = progress;
  saveStore(store);
  return toParticipantSummary(participant);
}

export function removeParticipant(participantId: string): boolean {
  const store = loadStore();
  if (!store.participants[participantId]) return false;
  delete store.participants[participantId];
  saveStore(store);
  return true;
}

export function getLeaderboard(): LeaderboardEntry[] {
  const store = loadStore();
  const activeChallenges = store.challenges.filter((c) => c.isActive);
  const activeIds = new Set(activeChallenges.map((c) => c.id));
  const totalChallenges = activeChallenges.length;

  return Object.values(store.participants)
    .map((p) => {
      const relevant = Object.values(p.progress).filter((pr) => activeIds.has(pr.challengeId));
      const solvedEntries = relevant.filter((pr) => pr.solved);
      const solvedCount = solvedEntries.length;
      const totalCompilations = relevant.reduce((sum, pr) => sum + pr.compilationsUsed, 0);
      const solvedAtLatest = solvedEntries.reduce<string | null>((latest, pr) => {
        if (!pr.solvedAt) return latest;
        if (!latest || pr.solvedAt > latest) return pr.solvedAt;
        return latest;
      }, null);

      return {
        id: p.id,
        name: p.name,
        team: p.team,
        solvedCount,
        totalChallenges,
        totalCompilations,
        lastActiveAt: p.lastActiveAt,
        solvedAtLatest,
      };
    })
    .sort((a, b) => {
      if (b.solvedCount !== a.solvedCount) return b.solvedCount - a.solvedCount;
      if (a.totalCompilations !== b.totalCompilations) return a.totalCompilations - b.totalCompilations;
      if (a.solvedAtLatest && b.solvedAtLatest) {
        return a.solvedAtLatest.localeCompare(b.solvedAtLatest);
      }
      return b.lastActiveAt.localeCompare(a.lastActiveAt);
    });
}

export function exportEventPack(): { config: EventConfig; challenges: Challenge[] } {
  const store = loadStore();
  return {
    config: store.config,
    challenges: store.challenges,
  };
}

export function importEventPack(payload: {
  config?: Partial<EventConfig>;
  challenges?: Challenge[];
}): { config: EventConfig; challenges: Challenge[] } {
  const store = loadStore();
  if (payload.config) {
    updateEventConfig(payload.config);
  }
  if (Array.isArray(payload.challenges) && payload.challenges.length > 0) {
    store.challenges = payload.challenges.map((c, idx) => ({
      id: typeof c.id === 'string' && c.id.trim() ? c.id.trim() : `chg-${crypto.randomUUID().slice(0, 8)}`,
      title: String(c.title || `Challenge ${idx + 1}`).trim(),
      category: String(c.category || 'Debugging').trim(),
      difficulty:
        c.difficulty === 'Easy' || c.difficulty === 'Medium' || c.difficulty === 'Hard'
          ? c.difficulty
          : 'Medium',
      description: String(c.description || '').trim(),
      hint: String(c.hint || '').trim(),
      boilerplateCode: String(c.boilerplateCode || ''),
      stdin: String(c.stdin || ''),
      expectedOutput: String(c.expectedOutput || ''),
      matchMode: c.matchMode === 'exact' ? 'exact' : 'trim',
      compilationLimit:
        typeof c.compilationLimit === 'number' && Number.isFinite(c.compilationLimit)
          ? Math.max(-1, Math.floor(c.compilationLimit))
          : -1,
      timeLimitMs:
        typeof c.timeLimitMs === 'number' && Number.isFinite(c.timeLimitMs)
          ? Math.min(Math.max(500, Math.floor(c.timeLimitMs)), 5000)
          : 2000,
      isActive: c.isActive !== false,
      order: typeof c.order === 'number' ? c.order : idx + 1,
      createdAt: c.createdAt || new Date().toISOString(),
    }));
    saveStore(store);
  }
  return { config: store.config, challenges: store.challenges };
}
