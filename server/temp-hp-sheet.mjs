import { knownSource, sealed } from '../shared/temp-hp.mjs';

// The Temporary Hit Points on the sheet, with their source, so that both survive a
// battle. Every save of the resources by this version is counted, see saveResources.
// Saves that are not counted come from an earlier version, put back for a while: it
// changes the pool and leaves the source as it was.
const uncounted = (db, id) => db.prepare("SELECT COALESCE(json_extract(data, '$.version'), 0) - COALESCE(json_extract(data, '$.saved'), 0) AS saves FROM character_spell_resources WHERE character_id = ?").get(id)?.saves ?? 0;
const mark = (db, id, tempHp) => `${tempHp}/${uncounted(db, id)}`;

export function storeTempHp(db, id, stats, { tempHp, tempHpSource }) {
  stats.values.tempHp = tempHp;
  if (tempHp > 0 && tempHpSource) stats.tempHpSource = sealed(tempHpSource, mark(db, id, tempHp)); else delete stats.tempHpSource;
}
export const sheetSource = (db, id, stats) => stats?.tempHpSource && knownSource(stats.tempHpSource, mark(db, id, stats.values.tempHp));
