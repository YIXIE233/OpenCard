/**
 * Tip registry: every tip registers only its key here; copy lives in the
 * locale `tips` section. Adding one = one key here plus one line per language.
 */
export const tipKeys = [
  'fourRingLogo',
  'welcomeCoverWall',
  'customLanguagePack',
  'replayTutorial',
] as const;

export type TipKey = (typeof tipKeys)[number];

/**
 * Pseudo-randomly pick a tip, avoiding the previous one: the same tip twice
 * in a row looks stuck. `random` is injectable for deterministic tests.
 */
export function pickTipKey(previous: TipKey | null, random: () => number = Math.random): TipKey {
  const remaining = tipKeys.filter(key => key !== previous);
  const pool = remaining.length > 0 ? remaining : tipKeys;
  const index = Math.min(pool.length - 1, Math.max(0, Math.floor(random() * pool.length)));
  return pool[index]!;
}
