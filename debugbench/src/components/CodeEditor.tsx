import React, { useMemo, useRef } from 'react';
import type { CompilerDiagnostic } from '../types';

interface CodeEditorProps {
  value: string;
  onChange: (next: string) => void;
  diagnostics?: CompilerDiagnostic[];
  readOnly?: boolean;
  onCompileShortcut?: () => void;
  jumpToLine?: number | null;
  minHeightClass?: string;
}

export const CodeEditor: React.FC<CodeEditorProps> = ({
  value,
  onChange,
  diagnostics = [],
  readOnly = false,
  onCompileShortcut,
  minHeightClass = 'min-h-[380px]',
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);

  const lines = useMemo(() => {
    const count = Math.max(1, value.split('\n').length);
    return Array.from({ length: count }, (_, idx) => idx + 1);
  }, [value]);

  const diagByLine = useMemo(() => {
    const map = new Map<number, CompilerDiagnostic>();
    for (const d of diagnostics) {
      const existing = map.get(d.line);
      if (!existing || (existing.severity !== 'error' && d.severity === 'error')) {
        map.set(d.line, d);
      }
    }
    return map;
  }, [diagnostics]);

  const handleScroll = () => {
    if (textareaRef.current && gutterRef.current) {
      gutterRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      if (onCompileShortcut) {
        e.preventDefault();
        onCompileShortcut();
      }
      return;
    }

    if (readOnly) return;

    const el = e.currentTarget;
    const start = el.selectionStart;
    const end = el.selectionEnd;

    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        // Outdent selected lines or current line
        const lineStart = value.lastIndexOf('\n', start - 1) + 1;
        const selectedSegment = value.slice(lineStart, end);
        const linesOut = selectedSegment.split('\n').map((line) => {
          if (line.startsWith('    ')) return line.slice(4);
          if (line.startsWith('\t')) return line.slice(1);
          return line.replace(/^ {1,3}/, '');
        });
        const replaced = linesOut.join('\n');
        const diff = selectedSegment.length - replaced.length;
        const nextVal = value.slice(0, lineStart) + replaced + value.slice(end);
        onChange(nextVal);
        requestAnimationFrame(() => {
          if (textareaRef.current) {
            textareaRef.current.selectionStart = Math.max(lineStart, start - (start === lineStart ? 0 : Math.min(4, diff)));
            textareaRef.current.selectionEnd = Math.max(lineStart, end - diff);
          }
        });
      } else {
        const nextVal = value.slice(0, start) + '    ' + value.slice(end);
        onChange(nextVal);
        requestAnimationFrame(() => {
          if (textareaRef.current) {
            textareaRef.current.selectionStart = start + 4;
            textareaRef.current.selectionEnd = start + 4;
          }
        });
      }
      return;
    }

    if (e.key === 'Enter') {
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const currentLineBeforeCursor = value.slice(lineStart, start);
      const indentMatch = currentLineBeforeCursor.match(/^([ \t]*)/);
      const baseIndent = indentMatch ? indentMatch[1] : '';
      const extraIndent = currentLineBeforeCursor.trimEnd().endsWith('{') ? '    ' : '';
      const insertion = '\n' + baseIndent + extraIndent;
      e.preventDefault();
      const nextVal = value.slice(0, start) + insertion + value.slice(end);
      onChange(nextVal);
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          const nextPos = start + insertion.length;
          textareaRef.current.selectionStart = nextPos;
          textareaRef.current.selectionEnd = nextPos;
        }
      });
    }
  };

  return (
    <div
      className={`relative flex w-full overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 ${minHeightClass}`}
    >
      {/* Synced line numbers gutter */}
      <div
        ref={gutterRef}
        aria-hidden="true"
        className="w-12 shrink-0 select-none overflow-hidden border-r border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 py-3 text-right font-mono text-xs leading-6 text-slate-400 dark:text-slate-500"
      >
        {lines.map((num) => {
          const diag = diagByLine.get(num);
          const lineColor =
            diag?.severity === 'error'
              ? 'bg-red-500/15 text-red-600 dark:text-red-400 font-semibold'
              : diag?.severity === 'warning'
              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 font-semibold'
              : '';
          return (
            <div key={num} className={`px-2.5 tabular-nums ${lineColor}`} title={diag?.message}>
              {num}
            </div>
          );
        })}
      </div>

      {/* Monospace code textarea */}
      <textarea
        ref={textareaRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onScroll={handleScroll}
        onKeyDown={handleKeyDown}
        readOnly={readOnly}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        aria-label="C source code editor"
        className="w-full flex-1 resize-none bg-transparent px-4 py-3 font-mono text-[13px] leading-6 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none overflow-auto whitespace-pre"
      />
    </div>
  );
};
