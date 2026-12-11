// Feature flags — localStorage wins, build-time env is the default.
// The hybrid image pipeline is entirely behind `imagine.hybrid`;
// off means the product behaves exactly as it did before.

export function hybridEnabled(): boolean {
  try {
    const flag = localStorage.getItem('imagine.hybrid');
    if (flag !== null) return flag === '1';
  } catch { /* node/tests — off */ }
  return ((import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_IMAGINE_HYBRID) === '1';
}

/** construction-intelligence engine — plan pipeline, staged
    models, experiment runner. Defaults OFF; node tests and
    scripts can flip it via globalThis.__IMAGINE_CONSTRUCT. */
export function constructEnabled(): boolean {
  const g = globalThis as { __IMAGINE_CONSTRUCT?: boolean };
  if (g.__IMAGINE_CONSTRUCT !== undefined) return g.__IMAGINE_CONSTRUCT;
  return ((import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_IMAGINE_CONSTRUCT) === '1';
}

/** Master Phase 12 — the shared-world gate. A LIVE shared space
    (invite link, ?space= join, presence, op sync) exists only after
    the safety / moderation / age-appropriateness safeguards pass a
    review the FOUNDER signs off — the flag is a typed boolean the
    founder's build sets (`VITE_IMAGINE_SHARED_WORLD=1`) or a test
    flips (`globalThis.__IMAGINE_SHARED_WORLD`). Default OFF.
    Deliberately NOT localStorage: an approval this heavy doesn't
    ride a toggle anyone can flip. The read-only share copy is a
    different affordance and stays open. */
export function sharedWorldApproved(): boolean {
  const g = globalThis as { __IMAGINE_SHARED_WORLD?: boolean };
  if (g.__IMAGINE_SHARED_WORLD !== undefined) return g.__IMAGINE_SHARED_WORLD;
  return ((import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_IMAGINE_SHARED_WORLD) === '1';
}

/** settle delay before a draft image job fires after a mutation */
export function hybridSettleMs(): number {
  try {
    const v = +(localStorage.getItem('imagine.hybrid.settle') ?? '');
    return Number.isFinite(v) && v >= 0 ? v : 1500;
  } catch { return 1500; }
}
