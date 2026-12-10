// Astro's conversation loop, run in the browser: stream a turn from /api/astro, execute the tools Claude asks for
// against the live app, send the results back, repeat until Claude is done.
import { signal } from '@preact/signals';
import { TOOLS, validate } from './schema';
import { appContext, runTool, toolLabel } from './tools';

type Block = Record<string, any> & { type: string };
interface ApiMessage { role: 'user' | 'assistant'; content: string | Block[] }

export interface Part { kind: 'text'; text: string }
export interface ToolPart { kind: 'tool'; label: string; state: 'run' | 'ok' | 'err' }
export interface ChatMsg { id: number; role: 'user' | 'astro'; parts: (Part | ToolPart)[]; sources?: { url: string; title: string }[]; error?: string; thinking?: boolean; done?: boolean }

export const chat = signal<ChatMsg[]>([]);
export const busy = signal(false);
let api: ApiMessage[] = [];
let ctrl: AbortController | null = null;
let nextId = 1;

function patch(id: number, f: (m: ChatMsg) => ChatMsg) { chat.value = chat.value.map((m) => (m.id === id ? f(m) : m)); }
function appendText(id: number, d: string) {
  patch(id, (m) => {
    const parts = [...m.parts]; const last = parts[parts.length - 1];
    if (last && last.kind === 'text') parts[parts.length - 1] = { kind: 'text', text: last.text + d }; else parts.push({ kind: 'text', text: d });
    return { ...m, parts, thinking: false };
  });
}

export function resetChat() { stopAstro(); api = []; chat.value = []; }
export function stopAstro() { ctrl?.abort(); ctrl = null; busy.value = false; }

async function streamTurn(onEvent: (e: any) => void, signal: AbortSignal) {
  const res = await fetch('/api/astro', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: api, context: appContext() }), signal });
  if (!res.ok || !res.body) {
    let msg = `Astro is unavailable (${res.status}).`;
    try { const j = await res.json(); if (j.error) msg = j.error; } catch { /* not JSON: likely no API route in this environment */ if (res.status === 404) msg = 'Astro needs the /api/astro route: deploy on Vercel or run `npm run dev` with ANTHROPIC_API_KEY set.'; }
    throw new Error(msg);
  }
  const reader = res.body.getReader(); const dec = new TextDecoder();
  let buf = '', final: any = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
      const line = chunk.split('\n').find((l) => l.startsWith('data: '));
      if (!line) continue;
      const ev = JSON.parse(line.slice(6));
      if (ev.t === 'final') final = ev.message;
      else if (ev.t === 'error') throw new Error(ev.message);
      else onEvent(ev);
    }
  }
  if (!final) throw new Error('Astro lost the connection.');
  return final as { content: Block[]; stop_reason: string };
}

export async function askAstro(text: string) {
  text = text.trim();
  if (!text) return;
  if (busy.value) stopAstro();
  busy.value = true;
  ctrl = new AbortController();
  const signal = ctrl.signal;
  chat.value = [...chat.value, { id: nextId++, role: 'user', parts: [{ kind: 'text', text }] }];
  const id = nextId++;
  chat.value = [...chat.value, { id, role: 'astro', parts: [], thinking: true }];
  const base = api.length;
  api.push({ role: 'user', content: text });
  let retries = 0;
  try {
    for (let turn = 0; turn < 14; turn++) {
      let msg;
      try {
        msg = await streamTurn((ev) => {
          if (ev.t === 'text') appendText(id, ev.d);
          else if (ev.t === 'think') patch(id, (m) => ({ ...m, thinking: true }));
          else if (ev.t === 'search') patch(id, (m) => ({ ...m, parts: [...m.parts, { kind: 'tool', label: toolLabel('web_search', null), state: 'run' }] }));
        }, signal);
        retries = 0;
      } catch (e) {
        if (signal.aborted) throw e;
        // a dropped stream or an unparseable tool input: re-issue the turn once
        if (retries++ < 1 && !(e instanceof Error && /configured|rejected|too long|needs the/.test(e.message))) continue;
        throw e;
      }
      // web-search results: collect sources from citations
      const sources: { url: string; title: string }[] = [];
      for (const b of msg.content) if (b.type === 'text' && Array.isArray(b.citations)) for (const c of b.citations) if (c.url && !sources.some((s) => s.url === c.url)) sources.push({ url: c.url, title: c.title || new URL(c.url).hostname });
      patch(id, (m) => ({ ...m, parts: m.parts.map((p) => (p.kind === 'tool' && p.state === 'run' && p.label === toolLabel('web_search', null) ? { ...p, state: 'ok' } : p)), sources: sources.length ? [...(m.sources ?? []), ...sources] : m.sources }));

      if (msg.stop_reason === 'refusal') { patch(id, (m) => ({ ...m, error: 'Astro can\'t help with that one.' })); api = api.slice(0, base); break; }
      if (msg.stop_reason === 'max_tokens') { api = api.slice(0, base); patch(id, (m) => ({ ...m, error: 'That answer ran long and was cut off.' })); break; }
      // full assistant content (thinking blocks included) goes back unchanged
      api.push({ role: 'assistant', content: msg.content });
      if (msg.stop_reason === 'pause_turn') continue;
      const uses = msg.content.filter((b) => b.type === 'tool_use');
      if (msg.stop_reason !== 'tool_use' || uses.length === 0) break;
      const results: Block[] = [];
      for (const u of uses) {
        const def = TOOLS.find((t) => t.name === u.name);
        const label = toolLabel(u.name, u.input);
        patch(id, (m) => ({ ...m, parts: [...m.parts, { kind: 'tool', label, state: 'run' }] }));
        let out: unknown, isErr = false;
        const bad = def ? validate(def, u.input) : `Unknown tool ${u.name}`;
        if (bad) { out = { error: `Invalid input: ${bad}` }; isErr = true; }
        else {
          try { out = await runTool(u.name, u.input); isErr = !!(out && typeof out === 'object' && 'error' in (out as object)); }
          catch (e) { out = { error: String(e instanceof Error ? e.message : e) }; isErr = true; }
        }
        patch(id, (m) => ({ ...m, parts: m.parts.map((p) => (p.kind === 'tool' && p.label === label && p.state === 'run' ? { ...p, state: isErr ? 'err' : 'ok' } : p)) }));
        results.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out), ...(isErr ? { is_error: true } : {}) });
      }
      api.push({ role: 'user', content: results });
      patch(id, (m) => ({ ...m, thinking: true }));
    }
  } catch (e) {
    if (!signal.aborted) patch(id, (m) => ({ ...m, error: e instanceof Error ? e.message : String(e) }));
    // keep the conversation valid for the next question: forget this failed exchange
    api = api.slice(0, base);
  } finally {
    patch(id, (m) => ({ ...m, thinking: false, done: true }));
    if (ctrl?.signal === signal) { busy.value = false; ctrl = null; }
  }
}
