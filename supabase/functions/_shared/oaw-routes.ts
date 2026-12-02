// Metered OAW routes that live outside oaw-api.ts (which is at its size limit): /orb and
// /review. `meter` charges the owner's quota and returns the model's JSON text; an error it
// throws is turned into a status code by oaw-api.ts, as for every other route.
import { ORB_SCHEMA, orbInput, orbInstructions, orbOutput } from './oaw-orb.ts';
import { SUGGEST_INSTRUCTIONS, SUGGEST_SCHEMA, suggestInput, suggestOutput } from './oaw-suggest.ts';
import { REVIEW_INSTRUCTIONS, REVIEW_SCHEMA, reviewInput, reviewOutput } from './oaw-review.ts';

type Respond = (data: unknown, status?: number) => Response;
type Meter = (purpose: string, input: string, instructions: string, schema: unknown, name: string, maxOutputTokens?: number, smart?: boolean) => Promise<string>;
const idOk = (id: unknown) => typeof id === 'string' && /^[A-Za-z0-9_-]{12,80}$/.test(id);

/** The response for `route`, or null when the route is not one of these. */
export async function moreRoutes(route: string, body: any, meter: Meter, respond: Respond) {
  if (route === 'orb') {
    const input = idOk(body.requestId) ? orbInput(body) : null;
    if (!input) return respond({ error: 'invalid_input' }, 400);
    // An app that waits long enough (patient) gets the model that thinks first.
    const text = await meter('orb', JSON.stringify(input), orbInstructions(body.merged === true), ORB_SCHEMA, 'oaw_orb', 1800, body.patient === true);
    const out = orbOutput(JSON.parse(text), input);
    return out ? respond(out) : respond({ error: 'orb_invalid' }, 502);
  }
  if (route === 'review') {
    const input = idOk(body.requestId) ? reviewInput(body) : null;
    if (!input) return respond({ error: 'invalid_input' }, 400);
    const out = reviewOutput(JSON.parse(await meter('review', JSON.stringify(input), REVIEW_INSTRUCTIONS, REVIEW_SCHEMA, 'oaw_review')), input);
    return out ? respond(out) : respond({ error: 'review_invalid' }, 502);
  }
  if (route === 'suggest') {
    // 用說的: which ready-made features fit the owner's words. A suggestion only.
    const input = suggestInput(body);
    if (!input) return respond({ error: 'invalid_input' }, 400);
    return respond(suggestOutput(JSON.parse(await meter('suggest', JSON.stringify(input), SUGGEST_INSTRUCTIONS, SUGGEST_SCHEMA, 'oaw_suggest')), input.target));
  }
  return null;
}
