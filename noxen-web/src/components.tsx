import type { ReactNode } from "react";
export function GitHubMark({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.8c-2.8.6-3.4-1.3-3.4-1.3-.5-1.1-1.1-1.4-1.1-1.4-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.4 1.1 3 .8.1-.6.3-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.2-.4-1.3.1-2.7 0 0 .8-.3 2.8 1a9.4 9.4 0 0 1 5 0c2-1.3 2.8-1 2.8-1 .5 1.4.2 2.5.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7 1 .7 1.9v2.8c0 .3.2.6.7.5A10 10 0 0 0 12 2z" />
    </svg>
  );
}
function renderInline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={idx} className="font-semibold text-zinc-100">{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`")) return <code key={idx} className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[11.5px] text-sky-300">{part.slice(1, -1)}</code>;
    if (part.startsWith("*") && part.endsWith("*")) return <em key={idx} className="text-zinc-300">{part.slice(1, -1)}</em>;
    return <span key={idx}>{part}</span>;
  });
}
export function MarkdownNotes({ body }: { body: string }) {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const nodes: ReactNode[] = [];
  let items: string[] = [];
  const flush = (k: number) => {
    if (items.length === 0) return;
    nodes.push(<ul key={`ul-${k}`} className="my-2.5 list-disc space-y-1.5 pl-4 text-[13.5px] leading-relaxed text-zinc-300 marker:text-violet-400">{items.map((it, i) => <li key={i}>{renderInline(it)}</li>)}</ul>);
    items = [];
  };
  lines.forEach((raw, idx) => {
    const t = raw.trim();
    if (!t) { flush(idx); return; }
    if (t.startsWith("### ")) { flush(idx); nodes.push(<h4 key={idx} className="font-display mt-4 mb-1.5 text-[14px] font-semibold text-white">{t.slice(4)}</h4>); return; }
    if (t.startsWith("## ")) { flush(idx); nodes.push(<h3 key={idx} className="font-display mt-4 mb-1.5 text-[15.5px] font-bold text-white">{t.slice(3)}</h3>); return; }
    if (t.startsWith("- ") || t.startsWith("* ")) { items.push(t.slice(2)); return; }
    flush(idx); nodes.push(<p key={idx} className="my-2 text-[13.5px] leading-relaxed text-zinc-400">{renderInline(t)}</p>);
  });
  flush(lines.length);
  return <div>{nodes}</div>;
}
