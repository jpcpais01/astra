import { useEffect, useRef, useState } from 'preact/hooks';
import { chat, busy, askAstro, stopAstro, resetChat, type ChatMsg } from './client';
import { chatOpen, view, gear, site } from '../state';
import { gearSummary } from '../astro/gear';
import { I } from '../ui/icons';
import { glassTrack } from '../ui/TopBar';

/** tiny, safe Markdown: escape first, then a few inline and block rules */
function md(src: string) {
  const esc = src.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s: string) => s
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  for (const raw of esc.split('\n')) {
    const line = raw.trimEnd();
    const ul = line.match(/^\s*[-•*]\s+(.*)$/), ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const kind = ul ? 'ul' : ol ? 'ol' : null;
    if (list && kind !== list) { out.push(`</${list}>`); list = null; }
    if (kind) { if (!list) { out.push(`<${kind}>`); list = kind; } const sub = /^(\s{2,}|\t)/.test(raw); out.push(`<li${sub ? ' class="sub"' : ''}>${inline((ul || ol)![1])}</li>`); continue; }
    const h = line.match(/^#{1,4}\s+(.*)$/);
    if (h) out.push(`<p class="h">${inline(h[1])}</p>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push(`</${list}>`);
  return out.join('');
}

export function AstroOrb() {
  if (chatOpen.value) return null;
  return (
    <button class="astro-orb" onClick={() => (chatOpen.value = true)} title="Ask Astro" aria-label="Ask Astro">
      <span class="orb-core" />
      <span class="orb-label">Astro</span>
    </button>
  );
}

export function AstroChat() {
  const [text, setText] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const msgs = chat.value;
  useEffect(() => { const el = list.current; if (el) el.scrollTop = el.scrollHeight; }, [msgs]);
  useEffect(() => { input.current?.focus(); }, []);
  const send = () => { if (!text.trim()) return; askAstro(text); setText(''); };
  const v = view.value;
  const suggestions = v === 'cosmos'
    ? ['Take me to Saturn and explain the rings', 'Show me the biggest star you have', 'Fly to the Orion Nebula', 'How far is Andromeda, really?']
    : [`What's worth seeing tonight from ${site.value.name}?`, `Plan my night with my ${gearSummary(gear.value)}`, 'Find me a darker sky within 150 km', 'Will the clouds clear later?'];
  return (
    <aside class="astro-chat glass hi rise" onPointerMove={glassTrack}>
      <header class="ac-head">
        <span class="orb-core sm" />
        <div><div class="gt ac-title">Astro</div><div class="caps">Your astronomer</div></div>
        <span class="grow" />
        {msgs.length > 0 && <button class="btn sm icon" title="New conversation" onClick={resetChat}><I.plus /></button>}
        <button class="btn sm icon" title="Close" onClick={() => (chatOpen.value = false)}><I.close /></button>
      </header>
      <div class="ac-list" ref={list}>
        {msgs.length === 0 && (
          <div class="ac-empty">
            <p class="serif ac-hello">Clear skies. What shall we look at?</p>
            <p class="muted">I can read tonight's conditions, rate targets for your gear, change the site, time and view, and fly you anywhere in the 3D atlas.</p>
            <div class="ac-sugg">{suggestions.map((s) => <button class="chip" onClick={() => askAstro(s)}>{s}</button>)}</div>
          </div>
        )}
        {msgs.map((m) => <Msg m={m} />)}
      </div>
      <form class="ac-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <textarea ref={input} rows={1} value={text} placeholder="Ask about tonight, your gear, any object…" onInput={(e) => { const t = e.target as HTMLTextAreaElement; setText(t.value); t.style.height = 'auto'; t.style.height = Math.min(140, t.scrollHeight) + 'px'; }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
        {busy.value
          ? <button type="button" class="btn icon solid" title="Stop" onClick={stopAstro}><I.pause /></button>
          : <button type="submit" class="btn icon solid" title="Send" disabled={!text.trim()}><I.send /></button>}
      </form>
    </aside>
  );
}

function Msg({ m }: { m: ChatMsg }) {
  if (m.role === 'user') return <div class="ac-msg user"><div class="bubble">{(m.parts[0] as { text: string }).text}</div></div>;
  return (
    <div class="ac-msg astro">
      {m.parts.map((p) => p.kind === 'text'
        ? <div class="md" dangerouslySetInnerHTML={{ __html: md(p.text) }} />
        : <div class={`ac-tool ${p.state}`}><span class="dot" />{p.label}</div>)}
      {m.thinking && !m.done && <div class="ac-thinking"><i /><i /><i /></div>}
      {m.error && <div class="ac-error">{m.error}</div>}
      {m.sources && m.sources.length > 0 && (
        <div class="ac-sources"><span class="caps">Sources</span>{m.sources.slice(0, 6).map((s) => <a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a>)}</div>
      )}
    </div>
  );
}
