import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CompilerDiagnostic, MatchMode } from '../src/types.ts';

const GCC_BIN = '/usr/bin/gcc';
const PRLIMIT_BIN = '/usr/bin/prlimit';
const MAX_SOURCE_BYTES = 64 * 1024;
const MAX_OUTPUT_BYTES = 128 * 1024;
const COMPILE_TIMEOUT_MS = 5000;

export interface RawCompileRunOutput {
  status: 'passed' | 'wrong_output' | 'compile_error' | 'runtime_error' | 'timeout';
  passed: boolean;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: string | null;
  executionTimeMs: number;
  diagnostics: CompilerDiagnostic[];
  message: string;
}

function validateSourceSafety(source: string): string | null {
  if (typeof source !== 'string' || source.trim().length === 0) {
    return 'Source code cannot be empty.';
  }
  if (Buffer.byteLength(source, 'utf8') > MAX_SOURCE_BYTES) {
    return 'Source code exceeds the 64 KB size limit.';
  }
  // Prevent reading host filesystem via #include "/..." or #include "../..."
  const includeRegex = /^\s*#\s*include\s*[<"]([^>"]+)[>"]/gm;
  let match: RegExpExecArray | null;
  while ((match = includeRegex.exec(source)) !== null) {
    const target = match[1].trim();
    if (target.startsWith('/') || target.includes('..') || target.includes('\\')) {
      return `Disallowed #include path: "${target}". Only standard library headers are permitted.`;
    }
  }
  return null;
}

function normalizeOutput(value: string, mode: MatchMode): string {
  const unix = value.replace(/\r\n/g, '\n');
  if (mode === 'exact') {
    return unix;
  }
  return unix
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trimEnd();
}

function parseGccDiagnostics(stderr: string, srcPath: string): {
  cleanStderr: string;
  diagnostics: CompilerDiagnostic[];
} {
  const escapedSrc = srcPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const cleanStderr = stderr.replace(new RegExp(escapedSrc, 'g'), 'main.c');

  const diagnostics: CompilerDiagnostic[] = [];
  const lineRegex = /^main\.c:(\d+):(\d+):\s+(error|warning|note):\s+(.+)$/gm;
  let m: RegExpExecArray | null;
  while ((m = lineRegex.exec(cleanStderr)) !== null) {
    diagnostics.push({
      line: Number(m[1]),
      column: Number(m[2]),
      severity: m[3] as 'error' | 'warning' | 'note',
      message: m[4].trim(),
    });
  }
  return { cleanStderr, diagnostics };
}

function runGcc(srcPath: string, binPath: string, tmpDir: string): Promise<{
  ok: boolean;
  stderr: string;
  exitCode: number | null;
}> {
  return new Promise((resolve) => {
    execFile(
      GCC_BIN,
      [
        '-std=c11',
        '-O2',
        '-Wall',
        '-Wextra',
        '-fno-asm',
        '-o',
        binPath,
        srcPath,
        '-lm',
      ],
      {
        cwd: tmpDir,
        timeout: COMPILE_TIMEOUT_MS,
        maxBuffer: MAX_OUTPUT_BYTES,
        env: {
          PATH: '/usr/bin:/bin',
          TMPDIR: tmpDir,
        },
      },
      (error, _stdout, stderr) => {
        if (!error) {
          resolve({ ok: true, stderr: stderr || '', exitCode: 0 });
          return;
        }
        const errObj = error as NodeJS.ErrnoException & { code?: number | string; killed?: boolean };
        const exitCode = typeof errObj.code === 'number' ? errObj.code : 1;
        resolve({
          ok: false,
          stderr: stderr || error.message || 'Compilation failed.',
          exitCode,
        });
      }
    );
  });
}

function runBinary(
  binPath: string,
  stdinInput: string,
  timeLimitMs: number,
  tmpDir: string
): Promise<{
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: string | null;
  timedOut: boolean;
  durationMs: number;
}> {
  return new Promise((resolve) => {
    const clampedTimeout = Math.min(Math.max(timeLimitMs || 2000, 500), 5000);
    const usePrlimit = fs.existsSync(PRLIMIT_BIN);
    const cpuSeconds = Math.max(1, Math.ceil(clampedTimeout / 1000));

    const command = usePrlimit ? PRLIMIT_BIN : binPath;
    const args = usePrlimit
      ? [`--cpu=${cpuSeconds}`, '--fsize=1048576', '--as=268435456', '--', binPath]
      : [];

    const startedAt = performance.now();
    const child = execFile(
      command,
      args,
      {
        cwd: tmpDir,
        timeout: clampedTimeout,
        maxBuffer: MAX_OUTPUT_BYTES,
        env: { PATH: '/usr/bin:/bin' },
      },
      (error, stdout, stderr) => {
        const durationMs = Math.round(performance.now() - startedAt);
        if (!error) {
          resolve({
            stdout: stdout || '',
            stderr: stderr || '',
            exitCode: 0,
            signal: null,
            timedOut: false,
            durationMs,
          });
          return;
        }

        const errObj = error as NodeJS.ErrnoException & {
          code?: number | string | null;
          signal?: string | null;
          killed?: boolean;
        };
        const timedOut =
          Boolean(errObj.killed) &&
          (errObj.signal === 'SIGTERM' || errObj.signal === 'SIGKILL' || durationMs >= clampedTimeout - 30);

        resolve({
          stdout: stdout || '',
          stderr: stderr || (timedOut ? '' : error.message || ''),
          exitCode: typeof errObj.code === 'number' ? errObj.code : null,
          signal: errObj.signal ?? null,
          timedOut,
          durationMs,
        });
      }
    );

    if (child.stdin) {
      child.stdin.on('error', () => {
        // Ignore EPIPE if binary exits early before reading all stdin
      });
      child.stdin.write(stdinInput || '');
      child.stdin.end();
    }
  });
}

export async function compileAndRunC(params: {
  sourceCode: string;
  stdin: string;
  expectedOutput: string;
  matchMode: MatchMode;
  timeLimitMs: number;
}): Promise<RawCompileRunOutput> {
  const safetyError = validateSourceSafety(params.sourceCode);
  if (safetyError) {
    return {
      status: 'compile_error',
      passed: false,
      stdout: '',
      stderr: safetyError,
      exitCode: 1,
      signal: null,
      executionTimeMs: 0,
      diagnostics: [{ line: 1, column: 1, severity: 'error', message: safetyError }],
      message: 'Compilation blocked by source validation.',
    };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `debugbench-${crypto.randomUUID()}-`));
  const srcPath = path.join(tmpDir, 'main.c');
  const binPath = path.join(tmpDir, 'main');

  try {
    fs.writeFileSync(srcPath, params.sourceCode, { encoding: 'utf8', mode: 0o600 });

    const compileRes = await runGcc(srcPath, binPath, tmpDir);
    const { cleanStderr: compileStderr, diagnostics } = parseGccDiagnostics(compileRes.stderr, srcPath);

    if (!compileRes.ok) {
      return {
        status: 'compile_error',
        passed: false,
        stdout: '',
        stderr: compileStderr,
        exitCode: compileRes.exitCode,
        signal: null,
        executionTimeMs: 0,
        diagnostics,
        message: 'Compilation failed. Fix the compiler errors and try again.',
      };
    }

    const execRes = await runBinary(binPath, params.stdin, params.timeLimitMs, tmpDir);

    if (execRes.timedOut) {
      return {
        status: 'timeout',
        passed: false,
        stdout: execRes.stdout,
        stderr: compileStderr ? `${compileStderr}\nExecution timed out.` : 'Execution timed out.',
        exitCode: execRes.exitCode,
        signal: execRes.signal,
        executionTimeMs: execRes.durationMs,
        diagnostics,
        message: `Time limit exceeded (${params.timeLimitMs} ms). Check for infinite loops.`,
      };
    }

    if (execRes.exitCode !== 0 || execRes.signal) {
      const runtimeDetail = execRes.signal
        ? `Process terminated by signal ${execRes.signal}`
        : `Process exited with non-zero code ${execRes.exitCode}`;
      const combinedStderr = [compileStderr.trim(), execRes.stderr.trim(), runtimeDetail]
        .filter(Boolean)
        .join('\n');

      return {
        status: 'runtime_error',
        passed: false,
        stdout: execRes.stdout,
        stderr: combinedStderr,
        exitCode: execRes.exitCode,
        signal: execRes.signal,
        executionTimeMs: execRes.durationMs,
        diagnostics,
        message: runtimeDetail,
      };
    }

    const normActual = normalizeOutput(execRes.stdout, params.matchMode);
    const normExpected = normalizeOutput(params.expectedOutput, params.matchMode);
    const passed = normActual === normExpected;

    return {
      status: passed ? 'passed' : 'wrong_output',
      passed,
      stdout: execRes.stdout,
      stderr: compileStderr,
      exitCode: 0,
      signal: null,
      executionTimeMs: execRes.durationMs,
      diagnostics,
      message: passed
        ? 'Output matches expected output.'
        : 'Program exited cleanly, but output does not match expected output.',
    };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Best-effort temp directory cleanup
    }
  }
}
