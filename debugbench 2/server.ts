import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { compileAndRunC } from './server/compiler.ts';
import {
  adjustParticipantQuota,
  claimHostPasscode,
  createChallenge,
  deleteChallenge,
  exportEventPack,
  getChallengeById,
  getEffectiveCompilationLimit,
  getEventConfig,
  getHostAuthStatus,
  getLeaderboard,
  getParticipantSummary,
  importEventPack,
  joinOrResumeParticipant,
  listChallenges,
  listParticipantsForHost,
  recordCompilationAttempt,
  removeParticipant,
  signToken,
  updateChallenge,
  updateEventConfig,
  verifyHostPasscode,
  verifyToken,
} from './server/store.ts';
import type { CompileRunResult } from './src/types.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);

interface AuthenticatedRequest extends Request {
  authSub?: string;
  authRole?: 'host' | 'participant';
}

function extractBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  return auth.slice(7).trim();
}

function requireHost(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const payload = verifyToken(token);
  if (!payload || payload.role !== 'host') {
    res.status(401).json({ error: 'Host authorization required.' });
    return;
  }
  req.authSub = payload.sub;
  req.authRole = 'host';
  next();
}

function requireParticipant(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const payload = verifyToken(token);
  if (!payload || payload.role !== 'participant') {
    res.status(401).json({ error: 'Please join the event with your handle before compiling.' });
    return;
  }
  const summary = getParticipantSummary(payload.sub);
  if (!summary) {
    res.status(401).json({ error: 'Participant session no longer exists. Please rejoin.' });
    return;
  }
  req.authSub = payload.sub;
  req.authRole = 'participant';
  next();
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  // Public event state (config + active challenges + host auth setup status)
  app.get('/api/event', (_req, res) => {
    const config = getEventConfig();
    const challenges = listChallenges(false).map((c) => ({
      ...c,
      hint: config.allowHintDisplay ? c.hint : '',
    }));
    res.json({
      config,
      challenges,
      hostAuth: getHostAuthStatus(),
    });
  });

  app.get('/api/leaderboard', (_req, res) => {
    res.json({ leaderboard: getLeaderboard() });
  });

  // Participant join / resume
  app.post('/api/participant/join', (req, res) => {
    const { name, team, pin } = req.body ?? {};
    if (typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Participant name is required.' });
      return;
    }
    const result = joinOrResumeParticipant({
      name,
      team: typeof team === 'string' ? team : undefined,
      pin: typeof pin === 'string' ? pin : undefined,
    });
    if (!result.ok || !result.participant) {
      res.status(result.needsPin ? 409 : 400).json({
        error: result.error || 'Unable to join event.',
        needsPin: Boolean(result.needsPin),
      });
      return;
    }
    const token = signToken('participant', result.participant.id);
    res.json({
      token,
      recoveryPin: result.recoveryPin,
      participant: result.participant,
      isNew: result.isNew,
    });
  });

  // Refresh participant session & quotas
  app.get('/api/participant/me', requireParticipant, (req: AuthenticatedRequest, res) => {
    const summary = getParticipantSummary(req.authSub!);
    if (!summary) {
      res.status(404).json({ error: 'Participant not found.' });
      return;
    }
    const challenges = listChallenges(false);
    const quotas: Record<string, { limit: number; used: number; remaining: number | null }> = {};
    for (const c of challenges) {
      quotas[c.id] = getEffectiveCompilationLimit(summary.id, c.id);
    }
    res.json({ participant: summary, quotas });
  });

  // Compile & run C code for a challenge (quota-enforced)
  app.post('/api/compile', requireParticipant, async (req: AuthenticatedRequest, res) => {
    const { challengeId, code } = req.body ?? {};
    if (typeof challengeId !== 'string' || typeof code !== 'string') {
      res.status(400).json({ error: 'challengeId and code are required.' });
      return;
    }

    const config = getEventConfig();
    const challenge = getChallengeById(challengeId);
    if (!challenge || !challenge.isActive) {
      res.status(404).json({ error: 'Challenge not found or currently inactive.' });
      return;
    }

    const participantId = req.authSub!;
    const quotaBefore = getEffectiveCompilationLimit(participantId, challenge.id);

    if (config.status !== 'active') {
      const response: CompileRunResult = {
        status: 'event_paused',
        passed: false,
        stdout: '',
        stderr: '',
        expectedOutput: challenge.expectedOutput,
        exitCode: null,
        signal: null,
        executionTimeMs: 0,
        diagnostics: [],
        compilationsUsed: quotaBefore.used,
        compilationLimit: quotaBefore.limit,
        compilationsRemaining: quotaBefore.remaining,
        quotaConsumed: false,
        message:
          config.status === 'paused'
            ? 'The host has paused compilations. Please wait for the host to resume.'
            : 'The debugging event has ended. Compilations are locked.',
      };
      res.status(403).json(response);
      return;
    }

    if (quotaBefore.limit > 0 && quotaBefore.remaining !== null && quotaBefore.remaining <= 0) {
      const response: CompileRunResult = {
        status: 'quota_exceeded',
        passed: false,
        stdout: '',
        stderr: '',
        expectedOutput: challenge.expectedOutput,
        exitCode: null,
        signal: null,
        executionTimeMs: 0,
        diagnostics: [],
        compilationsUsed: quotaBefore.used,
        compilationLimit: quotaBefore.limit,
        compilationsRemaining: 0,
        quotaConsumed: false,
        message: 'Compilation limit reached for this challenge. Ask the host to grant additional compilations.',
      };
      res.status(429).json(response);
      return;
    }

    const rawResult = await compileAndRunC({
      sourceCode: code,
      stdin: challenge.stdin,
      expectedOutput: challenge.expectedOutput,
      matchMode: challenge.matchMode,
      timeLimitMs: challenge.timeLimitMs,
    });

    const consumeQuota =
      rawResult.status === 'compile_error' ? config.countCompileErrorsTowardQuota : true;

    const updated = recordCompilationAttempt({
      participantId,
      challengeId: challenge.id,
      code,
      status: rawResult.status,
      consumeQuota,
    });

    const result: CompileRunResult = {
      status: rawResult.status,
      passed: rawResult.passed,
      stdout: rawResult.stdout,
      stderr: rawResult.stderr,
      expectedOutput: challenge.expectedOutput,
      exitCode: rawResult.exitCode,
      signal: rawResult.signal,
      executionTimeMs: rawResult.executionTimeMs,
      diagnostics: rawResult.diagnostics,
      compilationsUsed: updated.used,
      compilationLimit: updated.limit,
      compilationsRemaining: updated.remaining,
      quotaConsumed: consumeQuota,
      message: rawResult.message,
    };

    res.json({ result, participant: updated.participant });
  });

  // Host Auth: first-run claim & login
  app.get('/api/host/auth-status', (_req, res) => {
    res.json(getHostAuthStatus());
  });

  app.post('/api/host/claim', (req, res) => {
    const { passcode } = req.body ?? {};
    if (typeof passcode !== 'string') {
      res.status(400).json({ error: 'Passcode is required.' });
      return;
    }
    const claim = claimHostPasscode(passcode);
    if (!claim.ok) {
      res.status(400).json({ error: claim.error });
      return;
    }
    const token = signToken('host', 'host-admin');
    res.json({ token, hostAuth: getHostAuthStatus() });
  });

  app.post('/api/host/login', (req, res) => {
    const { passcode } = req.body ?? {};
    if (typeof passcode !== 'string' || !passcode.trim()) {
      res.status(400).json({ error: 'Passcode is required.' });
      return;
    }
    const status = getHostAuthStatus();
    if (!status.hasHostPasscode) {
      res.status(409).json({ error: 'Host passcode has not been claimed yet.' });
      return;
    }
    if (!verifyHostPasscode(passcode)) {
      res.status(401).json({ error: 'Invalid host passcode.' });
      return;
    }
    const token = signToken('host', 'host-admin');
    res.json({ token, hostAuth: status });
  });

  // Host protected routes
  app.get('/api/host/overview', requireHost, (_req, res) => {
    const config = getEventConfig();
    const challenges = listChallenges(true);
    const participants = listParticipantsForHost();
    const quotas: Record<string, Record<string, { limit: number; used: number; remaining: number | null }>> = {};
    for (const p of participants) {
      quotas[p.id] = {};
      for (const c of challenges) {
        quotas[p.id][c.id] = getEffectiveCompilationLimit(p.id, c.id);
      }
    }
    res.json({
      config,
      challenges,
      participants,
      quotas,
      hostAuth: getHostAuthStatus(),
    });
  });

  app.patch('/api/host/config', requireHost, (req, res) => {
    const nextConfig = updateEventConfig(req.body ?? {});
    res.json({ config: nextConfig });
  });

  app.post('/api/host/challenges', requireHost, (req, res) => {
    const body = req.body ?? {};
    if (
      typeof body.title !== 'string' ||
      !body.title.trim() ||
      typeof body.boilerplateCode !== 'string' ||
      typeof body.expectedOutput !== 'string'
    ) {
      res.status(400).json({ error: 'Title, boilerplateCode, and expectedOutput are required.' });
      return;
    }
    const challenge = createChallenge({
      title: body.title,
      category: typeof body.category === 'string' ? body.category : 'Debugging',
      difficulty: body.difficulty,
      description: typeof body.description === 'string' ? body.description : '',
      hint: typeof body.hint === 'string' ? body.hint : '',
      boilerplateCode: body.boilerplateCode,
      stdin: typeof body.stdin === 'string' ? body.stdin : '',
      expectedOutput: body.expectedOutput,
      matchMode: body.matchMode,
      compilationLimit: body.compilationLimit,
      timeLimitMs: body.timeLimitMs,
      isActive: body.isActive,
    });
    res.status(201).json({ challenge });
  });

  app.put('/api/host/challenges/:id', requireHost, (req, res) => {
    const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const updated = updateChallenge(idParam, req.body ?? {});
    if (!updated) {
      res.status(404).json({ error: 'Challenge not found.' });
      return;
    }
    res.json({ challenge: updated });
  });

  app.delete('/api/host/challenges/:id', requireHost, (req, res) => {
    const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const ok = deleteChallenge(idParam);
    if (!ok) {
      res.status(404).json({ error: 'Challenge not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // Host sandbox compiler (does not affect any participant quota)
  app.post('/api/host/test-compile', requireHost, async (req, res) => {
    const { code, stdin, expectedOutput, matchMode, timeLimitMs } = req.body ?? {};
    if (typeof code !== 'string') {
      res.status(400).json({ error: 'Source code is required.' });
      return;
    }
    const raw = await compileAndRunC({
      sourceCode: code,
      stdin: typeof stdin === 'string' ? stdin : '',
      expectedOutput: typeof expectedOutput === 'string' ? expectedOutput : '',
      matchMode: matchMode === 'exact' ? 'exact' : 'trim',
      timeLimitMs: typeof timeLimitMs === 'number' ? timeLimitMs : 2000,
    });
    res.json({
      result: {
        ...raw,
        expectedOutput: typeof expectedOutput === 'string' ? expectedOutput : '',
        compilationsUsed: 0,
        compilationLimit: 0,
        compilationsRemaining: null,
        quotaConsumed: false,
      } satisfies CompileRunResult,
    });
  });

  app.post('/api/host/participants/:id/quota', requireHost, (req, res) => {
    const participantId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const { challengeId, bonusDelta, customLimit, resetUsed } = req.body ?? {};
    if (typeof challengeId !== 'string' || !challengeId) {
      res.status(400).json({ error: 'challengeId is required.' });
      return;
    }
    const updated = adjustParticipantQuota({
      participantId,
      challengeId,
      bonusDelta: typeof bonusDelta === 'number' ? bonusDelta : undefined,
      customLimit: customLimit === null || typeof customLimit === 'number' ? customLimit : undefined,
      resetUsed: Boolean(resetUsed),
    });
    if (!updated) {
      res.status(404).json({ error: 'Participant not found.' });
      return;
    }
    res.json({
      participant: updated,
      quota: getEffectiveCompilationLimit(participantId, challengeId),
    });
  });

  app.delete('/api/host/participants/:id', requireHost, (req, res) => {
    const participantId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const ok = removeParticipant(participantId);
    if (!ok) {
      res.status(404).json({ error: 'Participant not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/host/export', requireHost, (_req, res) => {
    res.json(exportEventPack());
  });

  app.post('/api/host/import', requireHost, (req, res) => {
    const { config, challenges } = req.body ?? {};
    const imported = importEventPack({ config, challenges });
    res.json(imported);
  });

  // Vite dev middleware or static dist serving
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // HMR is disabled in this environment; provide Vite client style/HMR stubs without opening a WebSocket.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
  }
  sheetsMap.delete(id);
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const parsed = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (parsed.search ? '&' + parsed.search.slice(1) : '') + (parsed.hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DebugBench C listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
