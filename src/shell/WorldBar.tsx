// ─────────────────────────────────────────────────────────────
// WORLD BAR — chrome for a generated world. Every control is a
// real op through the command bus: weather, season, time-of-day,
// and the law preset all write canonical state (and undo through
// history). Nothing here is decoration.
// ─────────────────────────────────────────────────────────────

import type { WorldState } from '../core/types';
import type { CommandBus } from './bus';
import { Segmented } from './kit';
import { SEASONS, WEATHER_STATES, LAW_PRESETS, type Season, type WeatherState } from '../core/worldmodel';

const SEASON_ICON: Record<Season, string> = { spring: '❀', summer: '☀', autumn: '🍂', winter: '❆' };
const TIER_LABEL: Record<string, string> = { R0: 'draft', R1: 'studio', R2: 'studio+' };

export function WorldBar({ world, bus, onPhoto }: { world: WorldState; bus: CommandBus; onPhoto?: () => void }) {
  const gen = world.generation!;
  const weather = world.weather ?? { state: 'clear' as WeatherState, intensity: 0.5 };
  const time = world.time ?? { dateTime: '2025-06-21T12:00:00', speed: 1, season: 'summer' as Season };
  const hour = new Date(time.dateTime).getHours() + new Date(time.dateTime).getMinutes() / 60;
  const lawsId = Object.entries(LAW_PRESETS).find(([, l]) => l.gravity === world.laws?.gravity)?.[0] ?? 'custom';

  const setHour = (h: number) => {
    const d = new Date(time.dateTime);
    if (Number.isNaN(d.getTime())) return;
    d.setHours(Math.floor(h), Math.round((h % 1) * 60), 0, 0);
    bus.apply({ kind: 'world-time', time: { dateTime: d.toISOString().slice(0, 19) } }, `time ${String(Math.floor(h)).padStart(2, '0')}:00`);
  };

  return (
    <div className="glass worldbar" role="toolbar" aria-label="World controls">
      <div className="worldbar-id" title={`${gen.spec?.setting ?? 'world'} · seed ${gen.seed}`}>
        <em>{gen.spec?.setting ?? 'world'}</em>
        <small>{gen.extents.sizeMeters >= 1000 ? `${(gen.extents.sizeMeters / 1000).toFixed(1)}km` : `${gen.extents.sizeMeters}m`} · seed {gen.seed}</small>
      </div>
      <div className="sep" />
      <Segmented aria="Season" value={time.season}
        options={SEASONS.map((s) => ({ value: s, label: SEASON_ICON[s] }))}
        onChange={(v) => bus.apply({ kind: 'world-time', time: { season: v } }, `${v}`)} />
      <input type="range" className="worldbar-time" min={0} max={24} step={0.25} value={hour}
        aria-label="Time of day" onChange={(e) => setHour(+e.target.value)} />
      <span className="worldbar-clock">{String(Math.floor(hour)).padStart(2, '0')}:{String(Math.round((hour % 1) * 60)).padStart(2, '0')}</span>
      <button className="iconbtn" title={time.speed > 0 ? 'Pause world time' : 'Run world time (60×)'}
        aria-label={time.speed > 0 ? 'Pause world time' : 'Run world time'}
        onClick={() => bus.apply({ kind: 'world-time', time: { speed: time.speed > 0 ? 0 : 60 } }, time.speed > 0 ? 'time paused' : 'time flowing')}>
        {time.speed > 0 ? '❚❚' : '▶'}
      </button>
      <div className="sep" />
      <Segmented aria="Weather" value={weather.state}
        options={WEATHER_STATES.map((w) => ({ value: w, label: w }))}
        onChange={(v) => bus.apply({ kind: 'world-weather', weather: { state: v } }, `${v}`)} />
      <div className="sep" />
      <Segmented aria="Fidelity" value={world.reality?.tier ?? 'R0'}
        options={[
          { value: 'R0', label: 'draft' },
          { value: 'R1', label: 'studio', title: 'path-traced near field — soft shadows + bounce light' },
          { value: 'R2', label: 'studio+', title: 'extended trace — 3× near field, deeper bounces' },
          { value: 'R3', label: 'R3', disabled: true, title: 'not wired yet' },
        ] as { value: 'R0' | 'R1' | 'R2' | 'R3'; label: string; disabled?: boolean; title?: string }[]}
        onChange={(v) => {
          if (v === 'R3') return; // declared, not wired — no fake tiers
          bus.apply({ kind: 'set-reality', settings: { tier: v } }, TIER_LABEL[v] ?? v);
        }} />
      {onPhoto && <button className="iconbtn" title="Photo — a converged frame of this view" aria-label="Take a photo" onClick={onPhoto}>📷</button>}
      <div className="sep" />
      <Segmented aria="World laws" value={lawsId}
        options={[...Object.keys(LAW_PRESETS), 'custom'].map((l) => ({ value: l, label: l }))}
        onChange={(v) => {
          if (v === 'custom') return; // 'custom' is a state, not a destination
          bus.apply({ kind: 'batch', ops: [
            { kind: 'set-laws', laws: LAW_PRESETS[v] },
            { kind: 'spec-update', patch: { laws: v } },
          ] }, `${v} laws`);
        }} />
    </div>
  );
}
