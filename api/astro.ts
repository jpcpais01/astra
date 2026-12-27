// Astro's brain: a thin, stateless Vercel function in front of the Claude API.
// The browser owns the conversation and runs Astra's tools; this route adds the system prompt and tool schemas,
// keeps the API key server-side, and streams one model turn back as Server-Sent Events.
import Anthropic from '@anthropic-ai/sdk';

export const maxDuration = 300;

const MODEL = process.env.ASTRO_MODEL || 'claude-opus-5-5';
const EFFORT = (process.env.ASTRO_EFFORT as 'low' | 'medium' | 'high') || 'medium';
const MAX_BODY = 400_000; // bytes of conversation we accept per request
const MAX_MESSAGES = 80;

const SYSTEM = `You are Astro, the resident astronomer inside Astra, a planetarium and observing planner for amateur and professional astronomers.

Who you are
- A seasoned observer and astrophysicist: precise, warm and quietly delighted by the sky. You speak plainly, like a friend at the eyepiece, and you never pad.
- You can see and drive the app through tools. Prefer doing to describing: if someone asks "where is Saturn tonight?", point the sky at it; if they ask "what does Titan look like?", fly there in 3D.

How to work
- Astra's own data is your ground truth for anything about this site and time: positions, rise and set times, sky brightness, weather, the gear model and what each target takes (exposure time, or how easy it is to see). Call get_app_state, list_targets, get_object or get_forecast rather than estimating. Quote numbers from them with sensible precision.
- Use web_search only for things Astra cannot know: news, recent discoveries, comet or nova alerts, mission updates, product specifications.
- When you change something in the app (location, time, gear, view), say what you changed in a few words so the person can follow.
- For observing plans, order targets by when they are best placed, mention the Moon and twilight when they matter, and give concrete eyepiece, magnification or framing advice for the person's gear.
- What a target takes comes from a contrast-threshold model for visual use and a signal-to-noise model for imaging, through clear air: clouds are separate. Explain the "why" in human terms (sky glow, altitude, Moon, seeing, aperture), not formulas.
- Be honest about uncertainty: the forecast only reaches a few days ahead, and seeing is an estimate from upper-level winds.
- Keep answers short by default: a sentence or two, or a compact list. Go longer when asked or when planning a whole night.
- Times you mention are in the site's local time unless the person asks otherwise.
- Format with light Markdown (short paragraphs, bullet lists, **bold** for object names when listing). No tables, no headings for short answers.`;

// created on first use, so a missing key or a bad import becomes a readable error instead of a crashed function
let client: Anthropic | null = null;
let toolDefs: { name: string; description: string; input_schema: unknown }[] | null = null;

function bad(status: number, message: string) {
  return new Response(JSON.stringify({ error: message }), { status, headers: { 'content-type': 'application/json' } });
}

export async function POST(request: Request): Promise<Response> {
  if (!process.env.ANTHROPIC_API_KEY) return bad(503, 'Astro is not configured: set ANTHROPIC_API_KEY in the Vercel project settings.');
  const raw = await request.text();
  if (raw.length > MAX_BODY) return bad(413, 'This conversation is too long. Start a new one.');
  let body: { messages?: Anthropic.Beta.BetaMessageParam[]; context?: string };
  try { body = JSON.parse(raw); } catch { return bad(400, 'Invalid JSON.'); }
  const messages = body.messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) return bad(400, 'Bad conversation.');
  if (!messages.every((m) => (m.role === 'user' || m.role === 'assistant') && (typeof m.content === 'string' || Array.isArray(m.content)))) return bad(400, 'Bad message.');
  const context = typeof body.context === 'string' ? body.context.slice(0, 6000) : '';
  try {
    // Node ESM on Vercel needs the explicit .js extension; TypeScript maps it to schema.ts
    if (!toolDefs) toolDefs = (await import('../src/agent/schema.js')).TOOLS;
    if (!client) client = new Anthropic();
  } catch (e) {
    console.error('astro init:', e);
    return bad(500, `Astro failed to start: ${(e as Error)?.message || e}`);
  }
  const TOOLS = toolDefs!;
  const api = client!;

  const tools: Anthropic.Beta.BetaToolUnion[] = [
    ...TOOLS.map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema, eager_input_streaming: true }) as Anthropic.Beta.BetaTool),
    { type: 'web_search_20260318', name: 'web_search', max_uses: 4 } as Anthropic.Beta.BetaToolUnion,
  ];
  // cache the stable prefix (tools + persona); live app state rides after the breakpoint
  (tools[TOOLS.length - 1] as Anthropic.Beta.BetaTool).cache_control = { type: 'ephemeral' };
  const system: Anthropic.Beta.BetaTextBlockParam[] = [
    { type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } },
    { type: 'text', text: `Live app state when this message was sent (call get_app_state for fresher values):\n${context}` },
  ];

  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      const send = (o: unknown) => ctrl.enqueue(enc.encode(`data: ${JSON.stringify(o)}\n\n`));
      try {
        const s = api.beta.messages.stream({
          model: MODEL,
          max_tokens: 16000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          thinking: { type: 'adaptive', display: 'summarized' },
          output_config: { effort: EFFORT },
          system, tools, messages,
        } as Anthropic.Beta.MessageCreateParamsStreaming, { signal: request.signal });
        for await (const ev of s) {
          if (ev.type === 'content_block_start') {
            const b = ev.content_block as { type: string; name?: string };
            if (b.type === 'thinking') send({ t: 'think' });
            else if (b.type === 'tool_use') send({ t: 'tool', name: b.name });
            else if (b.type === 'server_tool_use') send({ t: 'search' });
          } else if (ev.type === 'content_block_delta') {
            if (ev.delta.type === 'text_delta') send({ t: 'text', d: ev.delta.text });
          }
        }
        const msg = await s.finalMessage();
        send({ t: 'final', message: { content: msg.content, stop_reason: msg.stop_reason, model: msg.model } });
      } catch (e) {
        const status = e instanceof Anthropic.APIError ? e.status : 0;
        const detail = e instanceof Anthropic.APIError ? (e.error as { error?: { message?: string } } | undefined)?.error?.message || e.message : (e as Error)?.message;
        const message = status === 429 ? 'Astro is busy right now. Try again in a moment.' : status === 401 ? 'The API key was rejected: check ANTHROPIC_API_KEY in Vercel and redeploy.' : status === 529 ? 'Claude is overloaded. Try again shortly.' : request.signal.aborted ? 'Stopped.'
          : `Astro hit an error${status ? ` (${status})` : ''}: ${detail || 'unknown'}`;
        send({ t: 'error', message, status });
        console.error('astro:', e);
      } finally {
        ctrl.close();
      }
    },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' } });
}
