import { longRestPlan } from '../rest-food.mjs';
import { handleSpellResources } from '../spell-resources.mjs';

export function restRequestWithRations(db, rest, characterIds) {
  if (rest !== 'long') return { rest };
  const quantity = characterIds.length;
  const { lastInsertRowid } = db.prepare(`INSERT INTO character_items (character_id, name, quantity, slot, source_id)
    VALUES (?, 'Rations', ?, 'backpack', 'rations')`).run(characterIds[0], quantity);
  const { version } = longRestPlan(db, 1, characterIds);
  return { rest, intervalConfirmed: true, version, food: [{ itemId: Number(lastInsertRowid), quantity }] };
}

// A whole rest without interruptions: the GM starts it and finishes it. Other
// requests go through unchanged. Has the arguments of the request handler.
export function completeRest(db, user, path, method, body, send) {
  const post = request => { let result; handleSpellResources(db, user, path, method, request, (status, data) => { result = { status, data }; }); return result; };
  if (!['short', 'long'].includes(body.rest)) return handleSpellResources(db, user, path, method, body, send);
  const { rest: kind, intervalConfirmed, ...choices } = body;
  const started = post({ rest: 'start', kind, intervalConfirmed });
  if (started.status !== 200) { send(started.status, started.data); return true; }
  const { restId, step } = started.data;
  const finished = post({ ...choices, rest: 'finish', restId, step });
  if (finished.status !== 200) post({ rest: 'abandon', restId, step });
  send(finished.status, finished.data);
  return true;
}

// The same through the API. The request returns { status, ...data }.
export async function wholeRest(request, body, user) {
  const { rest: kind, intervalConfirmed, ...choices } = body, path = '/games/1/spell-rest';
  const started = await request(path, { rest: 'start', kind, intervalConfirmed }, user);
  if (started.status !== 200) return started;
  const { restId, step } = started;
  const finished = await request(path, { ...choices, rest: 'finish', restId, step }, user);
  if (finished.status !== 200) await request(path, { rest: 'abandon', restId, step }, user);
  return finished;
}
