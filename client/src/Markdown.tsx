// A small Markdown renderer for the preview dialog: headings, lists,
// blockquotes, tables, inline formatting, and fenced code blocks — each
// fenced block gets its own Copy button that copies only that block.

import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

function CodeBlock({ code, onCopied }: { code: string; onCopied: (text: string) => void }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
  }, []);
  return (
    <div className="overflow-hidden rounded-xl border border-(--border) bg-(--surface-2)">
      <div className="flex items-center justify-between border-b border-(--border) px-3 py-1.5">
        <span className="font-mono text-xs text-(--dim)">code</span>
        <button
          type="button"
          aria-label={copied ? "Copied" : "Copy code block"}
          onClick={() => {
            onCopied(code);
            setCopied(true);
            if (timer.current) window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => setCopied(false), 2000);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-(--accent) hover:bg-(--accent-soft)"
        >
          {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[13px] leading-relaxed whitespace-pre-wrap break-words">{code}</pre>
    </div>
  );
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*)|(~~[^~]+~~)|(\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    const key = `${keyPrefix}-${i++}`;
    if (tok.startsWith("`")) {
      parts.push(
        <code key={key} className="rounded-md bg-(--surface-2) px-1.5 py-0.5 font-mono text-[0.85em]">
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith("**")) {
      parts.push(<strong key={key}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith("~~")) {
      parts.push(<del key={key}>{tok.slice(2, -2)}</del>);
    } else if (tok.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(tok);
      if (linkMatch) {
        parts.push(
          <a key={key} href={linkMatch[2]} target="_blank" rel="noreferrer" className="font-medium text-(--accent) underline">
            {linkMatch[1]}
          </a>,
        );
      } else {
        parts.push(tok);
      }
    } else {
      parts.push(<em key={key}>{tok.slice(1, -1)}</em>);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function Markdown({ text, onCopied }: { text: string; onCopied: (text: string) => void }) {
  const lines = text.split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;
  const nextKey = () => `b${key++}`;

  while (i < lines.length) {
    const line = lines[i] ?? "";

    // Fenced code block
    if (line.trimStart().startsWith("```")) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !(lines[i] ?? "").trimStart().startsWith("```")) {
        buf.push(lines[i] ?? "");
        i++;
      }
      i++; // closing fence
      blocks.push(<CodeBlock key={nextKey()} code={buf.join("\n")} onCopied={onCopied} />);
      continue;
    }

    // Blank line
    if (line.trim() === "") {
      i++;
      continue;
    }

    // Heading
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = (heading[1] ?? "#").length;
      const content = renderInline(heading[2] ?? "", nextKey());
      const cls =
        level === 1
          ? "text-2xl font-extrabold tracking-tight"
          : level === 2
            ? "text-xl font-bold tracking-tight"
            : level === 3
              ? "text-lg font-bold"
              : "text-base font-bold";
      blocks.push(
        <div key={nextKey()} className={`${cls} mt-2`}>
          {content}
        </div>,
      );
      i++;
      continue;
    }

    // Horizontal rule
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      blocks.push(<hr key={nextKey()} className="border-(--border)" />);
      i++;
      continue;
    }

    // Table: header row followed by a separator row
    if (line.trim().startsWith("|") && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1] ?? "") && (lines[i + 1] ?? "").includes("-")) {
      const splitRow = (row: string) =>
        row
          .trim()
          .replace(/^\||\|$/g, "")
          .split("|")
          .map((c) => c.trim());
      const header = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith("|")) {
        rows.push(splitRow(lines[i] ?? ""));
        i++;
      }
      blocks.push(
        <div key={nextKey()} className="overflow-x-auto rounded-xl border border-(--border)">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-(--surface-2)">
                {header.map((h, hi) => (
                  <th key={hi} className="px-3 py-2 text-left font-semibold">
                    {renderInline(h, `${nextKey()}-h${hi}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri} className="border-t border-(--border)">
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-3 py-2 align-top">
                      {renderInline(cell, `${nextKey()}-r${ri}c${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Blockquote (consecutive lines merged)
    if (/^\s*>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i] ?? "")) {
        buf.push((lines[i] ?? "").replace(/^\s*>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote key={nextKey()} className="border-l-4 border-(--accent) bg-(--accent-soft) px-4 py-2 rounded-r-xl">
          {buf.map((b, bi) => (
            <p key={bi} className="leading-relaxed">
              {renderInline(b, `${nextKey()}-q${bi}`)}
            </p>
          ))}
        </blockquote>,
      );
      continue;
    }

    // Lists (consecutive items, one level)
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i] ?? "")) {
        items.push((lines[i] ?? "").replace(/^\s*([-*+]|\d+[.)])\s+/, ""));
        i++;
      }
      const listItems = items.map((item, li) => (
        <li key={li} className="leading-relaxed">
          {renderInline(item.replace(/^\[( |x|X)\]\s+/, ""), `${nextKey()}-li${li}`)}
        </li>
      ));
      blocks.push(
        ordered ? (
          <ol key={nextKey()} className="list-decimal space-y-1 pl-6">
            {listItems}
          </ol>
        ) : (
          <ul key={nextKey()} className="list-disc space-y-1 pl-6">
            {listItems}
          </ul>
        ),
      );
      continue;
    }

    // Paragraph (merge consecutive plain lines)
    const buf: string[] = [line];
    i++;
    while (
      i < lines.length &&
      (lines[i] ?? "").trim() !== "" &&
      !/^(#{1,6})\s/.test(lines[i] ?? "") &&
      !(lines[i] ?? "").trimStart().startsWith("```") &&
      !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i] ?? "") &&
      !/^\s*>/.test(lines[i] ?? "")
    ) {
      buf.push(lines[i] ?? "");
      i++;
    }
    blocks.push(
      <p key={nextKey()} className="leading-relaxed">
        {buf.map((b, bi) => (
          <span key={bi}>
            {bi > 0 && <br />}
            {renderInline(b, `${nextKey()}-p${bi}`)}
          </span>
        ))}
      </p>,
    );
  }

  return <div className="space-y-3.5">{blocks}</div>;
}
