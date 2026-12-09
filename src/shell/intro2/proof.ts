// PROOF BEAT — §2 5a, behind CAPABILITIES.proofBeat (+?proof=1 for
// probes). Stays OFF: the engine doesn't hit the Master Directive
// realism bar on the Medium tier yet. When enabled, the REAL
// ImagineEngine builds the sentence — no video, no pre-baked asset —
// and the mounted group comes from the real SceneSpec→mesh path
// (buildScene + nodeGroup). The elapsed time is measured live; if it
// isn't measured, it isn't shown (§2A rule 3).

import type { THREE } from '../../space/render';

export interface ProofHandle {
  /** run a sentence through the real engine; returns measured ms +
      the mounted group (positioned by the caller) */
  build(text: string): Promise<{ group: InstanceType<THREE['Group']>; ms: number } | null>;
}

export function createProof(): ProofHandle {
  let engine: import('../../state/engine').ImagineEngine | null = null;
  return {
    async build(text) {
      try {
        const [{ ImagineEngine }, { buildScene }, { nodeGroup, three }] = await Promise.all([
          import('../../state/engine'), import('../../space/scene'), import('../../space/render'),
        ]);
        engine ??= new ImagineEngine();
        const T = await three();
        const t0 = performance.now();
        engine.type(text);
        await new Promise((r) => setTimeout(r, 40)); // intents settle into the working world
        const world = await new Promise<import('../../core/types').WorldState>((res) => {
          const off = engine!.subscribe((s) => { off(); res(s.world); });
        });
        const ms = performance.now() - t0;
        const spec = buildScene(world);
        if (!spec.nodes.length) return null;
        const group = new T.Group();
        for (const n of spec.nodes) group.add(await nodeGroup(T, n, spec));
        return { group, ms };
      } catch {
        return null;   // honest: no build, no fake object
      }
    },
  };
}
