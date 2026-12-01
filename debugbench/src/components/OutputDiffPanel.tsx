import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Terminal, XCircle } from 'lucide-react';
import type { CompileRunResult } from '../types';

interface OutputDiffPanelProps {
  result: CompileRunResult | null;
  expectedOutput: string;
  stdin: string;
  isCompiling: boolean;
}

type ResultTab = 'diff' | 'compiler' | 'stdin';

export const OutputDiffPanel: React.FC<OutputDiffPanelProps> = ({
  result,
  expectedOutput,
  stdin,
  isCompiling,
}) => {
  const [activeTab, setActiveTab] = useState<ResultTab>('diff');

  const diffRows = useMemo(() => {
    const expLines = (result?.expectedOutput ?? expectedOutput).replace(/\r\n/g, '\n').split('\n');
    const actLines = result ? result.stdout.replace(/\r\n/g, '\n').split('\n') : [];
    const maxLen = Math.max(expLines.length, actLines.length);
    return Array.from({ length: maxLen }, (_, idx) => {
      const exp = expLines[idx] ?? '';
      const act = actLines[idx] ?? '';
      const matches = result ? exp.trimEnd() === act.trimEnd() : true;
      return { lineNo: idx + 1, exp, act, matches };
    });
  }, [result, expectedOutput]);

  const statusInfo = useMemo(() => {
    if (isCompiling) {
      return {
        label: 'Compiling & Running...',
        detail: 'Executing gcc (-std=c11 -O2 -Wall) in isolated sandbox',
        tone: 'border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 text-blue-800 dark:text-blue-200',
        Icon: Terminal,
      };
    }
    if (!result) {
      return {
        label: 'Ready to Compile',
        detail: 'Edit the C boilerplate above and run against the expected output.',
        tone: 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 text-slate-700 dark:text-slate-300',
        Icon: Terminal,
      };
    }
    switch (result.status) {
      case 'passed':
        return {
          label: 'Passed — Output Verified',
          detail: result.message,
          tone: 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200',
          Icon: CheckCircle2,
        };
      case 'wrong_output':
        return {
          label: 'Output Mismatch',
          detail: result.message,
          tone: 'border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200',
          Icon: AlertTriangle,
        };
      case 'timeout':
        return {
          label: 'Time Limit Exceeded',
          detail: result.message,
          tone: 'border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200',
          Icon: Clock,
        };
      case 'quota_exceeded':
      case 'event_paused':
        return {
          label: result.status === 'quota_exceeded' ? 'Compilation Limit Reached' : 'Compilations Locked',
          detail: result.message,
          tone: 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-200',
          Icon: XCircle,
        };
      case 'compile_error':
      case 'runtime_error':
      default:
        return {
          label: result.status === 'compile_error' ? 'Compilation Error' : 'Runtime Error',
          detail: result.message,
          tone: 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-200',
          Icon: XCircle,
        };
    }
  }, [result, isCompiling]);

  const StatusIcon = statusInfo.Icon;

  return (
    <div className="flex flex-col rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 overflow-hidden">
      {/* Status Banner */}
      <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b ${statusInfo.tone}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <StatusIcon className="w-4 h-4 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-semibold leading-tight">{statusInfo.label}</div>
            <div className="text-xs opacity-85 truncate">{statusInfo.detail}</div>
          </div>
        </div>
        {result && !isCompiling && (
          <div className="flex items-center gap-3 text-xs font-mono tabular-nums opacity-85 shrink-0">
            {result.exitCode !== null && <span>Exit {result.exitCode}</span>}
            {result.executionTimeMs > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{result.executionTimeMs} ms</span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Segmented Tabs */}
      <div className="flex items-center justify-between gap-4 px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60">
        <div className="flex items-center gap-1 p-1 rounded-md bg-slate-200/70 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab('diff')}
            className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'diff'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Expected vs Actual
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('compiler')}
            className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'compiler'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Compiler Log{result?.diagnostics.length ? ` (${result.diagnostics.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('stdin')}
            className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'stdin'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Test Input
          </button>
        </div>
      </div>

      {/* Tab Body */}
      <div className="p-4">
        {activeTab === 'diff' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Expected Output */}
            <div className="flex flex-col rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 overflow-hidden">
              <div className="px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-400">
                Expected Output
              </div>
              <div className="p-3 font-mono text-xs leading-5 text-slate-900 dark:text-slate-100 overflow-x-auto">
                {diffRows.map((row) => (
                  <div key={`exp-${row.lineNo}`} className="flex gap-3">
                    <span className="w-5 shrink-0 text-right text-slate-400 dark:text-slate-600 select-none tabular-nums">
                      {row.lineNo}
                    </span>
                    <span className="whitespace-pre">{row.exp || ' '}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Actual Output */}
            <div className="flex flex-col rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 overflow-hidden">
              <div className="px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-400">
                Your Output
              </div>
              {!result || (result.status === 'compile_error' && !result.stdout) ? (
                <div className="p-3 font-mono text-xs text-slate-400 dark:text-slate-500">
                  {result?.status === 'compile_error'
                    ? 'No runtime output because compilation failed. Check Compiler Log.'
                    : 'Run your code to compare actual stdout line-by-line.'}
                </div>
              ) : (
                <div className="p-3 font-mono text-xs leading-5 text-slate-900 dark:text-slate-100 overflow-x-auto">
                  {diffRows.map((row) => (
                    <div
                      key={`act-${row.lineNo}`}
                      className={`flex gap-3 rounded-xs px-1 -mx-1 ${
                        !row.matches
                          ? 'bg-red-500/10 text-red-700 dark:text-red-300'
                          : result.passed
                          ? 'bg-emerald-500/5'
                          : ''
                      }`}
                    >
                      <span className="w-5 shrink-0 text-right text-slate-400 dark:text-slate-600 select-none tabular-nums">
                        {row.lineNo}
                      </span>
                      <span className="whitespace-pre">{row.act || ' '}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'compiler' && (
          <div className="space-y-3">
            {result?.diagnostics && result.diagnostics.length > 0 && (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                {result.diagnostics.map((d, idx) => (
                  <div key={idx} className="flex items-start gap-3 px-3 py-2 text-xs">
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                      Line {d.line}:{d.column}
                    </span>
                    <span
                      className={`font-medium shrink-0 ${
                        d.severity === 'error'
                          ? 'text-red-600 dark:text-red-400'
                          : d.severity === 'warning'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-500'
                      }`}
                    >
                      {d.severity}
                    </span>
                    <span className="font-mono text-slate-800 dark:text-slate-200 break-words">
                      {d.message}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <pre className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 font-mono text-xs leading-5 text-slate-800 dark:text-slate-200 overflow-x-auto whitespace-pre-wrap">
              {result?.stderr?.trim()
                ? result.stderr
                : 'No compiler warnings or errors recorded.'}
            </pre>
          </div>
        )}

        {activeTab === 'stdin' && (
          <pre className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 font-mono text-xs leading-5 text-slate-800 dark:text-slate-200 overflow-x-auto whitespace-pre">
            {stdin.trim().length > 0 ? stdin : '(No stdin required for this challenge)'}
          </pre>
        )}
      </div>
    </div>
  );
};
