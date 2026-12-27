import { typeName } from '../core/catalog';
import type { Effort, Verdict } from '../core/quality';
import type { Ranked, Snapshot } from '../core/session';
import * as m from './model';
import { T, type Ink } from './parts';
import { FramedPicture } from './pictures';

/** the easier, the greener */
export const effortInk = (e: Effort): Ink => (e === 'easy' ? 'good' : e === 'medium' ? 'ink' : 'ink3');
/** How long to shoot it, or how easy it is to see */
export const EffortMark = ({ v }: { v: Verdict }) => <T s="strong" c={effortInk(v.effort)} as="span" class="r-mark">{v.label}</T>;

export function TargetRow({ r, snap }: { r: Ranked; snap: Snapshot | null }) {
  const t = r.target, best = r.best, open = m.open.value, clock = m.clock.value;
  const up = m.date.value === m.today.value && r.now.alt > 10 && open.sees(r.now.alt, r.now.az) && (snap?.sun.alt ?? 0) < -6;
  // anything west of the meridian is on its way down
  const type = t.kind !== 'moon' && typeName(t) !== t.name && typeName(t), alias = t.kind === 'dso' ? t.alias.split(' · ')[0] : t.alias;
  return (
    <button class="r-row" aria-current={m.opened.value === t.key ? 'true' : undefined} onClick={() => { m.opened.value = t.key; }}>
      <span class="r-picture"><FramedPicture t={t} snap={snap} gear={m.gear.value} size={200} /></span>
      <span class="r-text">
        <span class="r-top"><T s="name" as="span" one>{t.name}</T>{best && <EffortMark v={best.verdict} />}</span>
        <T s="small" c="ink3" as="span" one>{[type, alias].filter(Boolean).join(' · ')}</T>
        <T s="small" c="ink2" as="span" one>{!best ? (open.on ? 'Not in your view' : 'Not up tonight') : up && best.t < m.now.value ? (r.now.az > 180 ? 'Up now, getting lower' : 'Up now') : `${up ? 'Up now, best' : 'Best'} at ${clock.time(best.t)}`}</T>
      </span>
    </button>
  );
}
