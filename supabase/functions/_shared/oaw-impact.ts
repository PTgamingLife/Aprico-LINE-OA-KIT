// 更新影響: what a release touches in one member's own setup. Each release lists `impacts`
// (oaw-release.json). The member's secretary matches them against its own orbs with fixed rules
// and reports the result here (POST /impact); the update page then warns before updating when
// something will behave differently. The report holds piece types and orb names only, never
// what the owner wrote on a piece. No AI decides anything on this path.
import RELEASE from './oaw-release.json' with { type: 'json' };

type Respond = (data: unknown, status?: number) => Response;
const VERSION = /^\d{4}\.\d{2}\.\d{2}(\.\d+)?$/;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/**
 * Every impact still on record, each with the version it came with (`since`). They pile up
 * across releases so a member who skips versions is still told what the ones in between changed.
 */
export const releaseImpacts = (): any[] =>
  (Array.isArray((RELEASE as any).impacts) ? (RELEASE as any).impacts : []).map((i: any) => ({ since: RELEASE.version, ...i }));
/** Only what the newest release itself changed (what apps up to 2026.12.29 are sent). */
export const latestImpacts = () => releaseImpacts().filter((i) => i.since === RELEASE.version);

/** Versions compare part by part. An unknown `mine` counts as older than everything. */
export function newer(v: string, mine: string | null | undefined) {
  if (!VERSION.test(mine ?? '')) return true;
  const a = v.split('.').map(Number),
    b = String(mine).split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return false;
}
/** The impacts that apply to a member who now runs `current` (null: never updated, so all of them). */
export const impactsAfter = (current: string | null | undefined, impacts: any[] = releaseImpacts()) =>
  impacts.filter((i) => newer(String(i.since), current));

/** A reported item, cleaned: an impact id of this release, its effect, and where it applies. */
export function cleanItems(v: unknown, impacts: any[] = releaseImpacts()) {
  const known = new Map(impacts.map((i) => [i.id, i]));
  return (Array.isArray(v) ? v : [])
    .flatMap((it: any) => {
      const impact = known.get(it?.id);
      if (!impact) return [];
      const where = (Array.isArray(it.where) ? it.where : [])
        .filter((w: any) => [1, 2, 3].includes(w?.slot))
        .slice(0, 3)
        .map((w: any) => ({
          slot: w.slot as number,
          name: str(w.name, 12),
          pieces: (Array.isArray(w.pieces) ? w.pieces : []).map((p: unknown) => str(p, 8)).filter(Boolean).slice(0, 9),
        }));
      // The effect and the words come from the release, not from the report.
      return [{ id: impact.id as string, effect: impact.effect as string, text: String(impact.text), where }];
    })
    .slice(0, 20);
}

/** POST /impact from the member's secretary. */
export async function impactRoute(db: any, grant: { project_id: string }, body: any, respond: Respond) {
  if (body?.version !== RELEASE.version) return respond({ ok: true, ignored: 'not_latest' });
  const from = VERSION.test(body.from ?? '') ? body.from : '';
  const { error } = await db.from('line_oa_kit_update_impacts').upsert({
    project_id: grant.project_id,
    version: RELEASE.version,
    from_version: from,
    items: cleanItems(body.items),
    updated_at: new Date().toISOString(),
  });
  return error ? respond({ error: 'impact_unavailable' }, 503) : respond({ ok: true });
}

/**
 * For the update page. `checked` is false when the secretary has not reported for this
 * release yet (an app from before the check existed, or tonight's run has not happened).
 */
export async function plannedImpacts(db: any, projectId: string, current: string | null = null) {
  const impacts = impactsAfter(current);
  if (!impacts.length) return { checked: true, items: [] };
  const { data } = await db
    .from('line_oa_kit_update_impacts')
    .select('items')
    .eq('project_id', projectId)
    .eq('version', RELEASE.version)
    .maybeSingle();
  // The report may list more than applies (an app that cannot filter by version): keep what does.
  if (data) return { checked: true, items: cleanItems(data.items, impacts) };
  // Not checked: show everything the release may change, so nothing is hidden.
  return { checked: false, items: impacts.map((i) => ({ id: i.id, effect: i.effect, text: String(i.text), where: [] })) };
}
