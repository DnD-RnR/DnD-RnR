// How often a battle with reactions stops to ask somebody, on synthetic data and in
// memory: node scripts/perf/reaction-questions.mjs [--battles=20] [--always] [--together] [--every-round] [--still]
// "always" asks about every legal reaction, also a useless one; with "together" the
// GM has said once that everybody sees everybody within 30 feet, with "every-round"
// says it again at the start of each round. Everybody moves in every turn, which ends
// what is known about them; with "still" nobody moves. The dice and the
// choices come from a seed, so two versions of the code meet the same battles.
import { battleFixture } from '../../server/test-fixtures/battle.mjs';
import { damageDice } from '../../server/test-fixtures/reactions.mjs';

const option = (name, fallback) => process.argv.find(argument => argument.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const battles = Number(option('battles', 20)), always = process.argv.includes('--always'), everyRound = process.argv.includes('--every-round'), together = everyRound || process.argv.includes('--together'), still = process.argv.includes('--still'), rounds = 5;
let seed = 1;
// mulberry32
const random = () => { let t = seed += 0x6D2B79F5; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const die = sides => 1 + Math.floor(random() * sides), one = list => list[Math.floor(random() * list.length)];
const party = [
  { name: 'Czarodziejka', class: 'Czarodziej (Wizard)', subclass: 'Evoker', values: { int: 18 }, spells: { cantrips: ['fire-bolt'], book: ['shield', 'counterspell', 'fireball'], prepared: ['shield', 'counterspell', 'fireball'] } },
  { name: 'Bard', class: 'Bard', subclass: 'College of Lore', values: { cha: 18 }, spells: { cantrips: [], prepared: [] } },
  { name: 'Wojowniczka', class: 'Wojownik (Fighter)', subclass: 'Battle Master', values: { str: 18 }, traits: { maneuvers: ['riposte', 'parry', 'precision-attack'] } },
  { name: 'Kapłan', class: 'Kleryk (Cleric)', subclass: 'Light Domain', values: { wis: 18 }, spells: { cantrips: ['sacred-flame'], prepared: [] } },
];
const counted = {}, add = (key, by = 1) => { counted[key] = (counted[key] ?? 0) + by; };
const names = { choice: 'decyzje o reakcji', facts: 'potwierdzenia MG', roll: 'rzut po deklaracji', save: 'rzut obronny', attack: 'atak w reakcji', damage: 'obrażenia w reakcji' };

function play(number) {
  seed = number * 1000;
  const { db, call, gm } = battleFixture();
  party.forEach((member, i) => {
    const id = i + 1;
    if (id > 2) db.exec(`INSERT INTO users (id,username,name,password,role) VALUES (${id + 10},'p${id}','P${id}','unused','player'); INSERT INTO characters (id,user_id,name,class,level) VALUES (${id},${id + 10},'x','Bard',7); INSERT INTO game_members (id,game_id,character_id,status) VALUES (${id},1,${id},'accepted'); INSERT INTO session_participants VALUES (1,${id},1); INSERT INTO character_statistics (character_id,data) SELECT ${id}, data FROM character_statistics WHERE character_id = 2;`);
    if (id > 1) db.prepare("INSERT INTO character_items (character_id,name,quantity,slot,equipped,weapon_id) VALUES (?,'Miecz',1,'main-hand',1,'longsword')").run(id);
    db.prepare('UPDATE characters SET name = ?, class = ?, subclass = ?, level = 7 WHERE id = ?').run(member.name, member.class, member.subclass, id);
    const stats = JSON.parse(db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id).data);
    Object.assign(stats.values, { hp: 60, maxHp: 60, dex: 14 }, member.values);
    Object.assign(stats.traits ??= {}, member.traits);
    if (member.spells) stats.spells.selections = member.spells;
    db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = ?').run(JSON.stringify(stats), id);
  });
  const need = result => { if (result.status !== 200) throw new Error(result.error); return result; };
  const users = Object.fromEntries(db.prepare('SELECT id, user_id FROM characters').all().map(c => [c.id, { id: c.user_id, role: 'player' }]));
  const order = Array.from({ length: 8 }, (_, i) => i + 1).map(n => [random(), n]).sort(([a], [b]) => a - b).map(([, n]) => n);
  need(call('start', { fighters: [...party.map((_, i) => ({ memberId: i + 1, initiative: order[i] })), { enemyId: 'srd521-mage', enemySource: 'srd', initiative: order[4] }, ...Array.from({ length: 3 }, (_, i) => ({ enemyId: 'ogre', initiative: order[5 + i] }))] }));
  const raw = () => JSON.parse(db.prepare('SELECT data FROM session_battles').get().data);
  const edit = change => { const b = raw(); change(b); db.prepare('UPDATE session_battles SET data = ?').run(JSON.stringify(b)); };
  edit(b => b.fighters.forEach(f => { if (f.characterId) { f.ac = 16; f.askAlways = always; } }));
  if (together) need(call('act', { kind: 'close-together', feet: 30 }, gm));
  const who = f => f?.characterId ? users[f.characterId] : gm;
  // One thing somebody does, with everything it leads to.
  const act = (kind, body, user) => {
    let result = need(call('act', body, user)), asked = 0; add(`działania: ${kind}`);
    while (result.battle.flow) {
      const b = need(call('', {}, gm)).battle, question = b.flow.questions[0], f = b.fighters.find(f => f.id === question.to);
      add(names[question.kind] ?? question.kind);
      for (const what of question.kind === 'choice' ? question.options.map(option => `${option.name}${option.helps === false ? ' (nic nie zmieni)' : ''}`) : question.kind === 'facts' ? [question.title.replace(/^[^:]*: /, 'MG: ') + ' — ' + question.facts.map(fact => fact.replace(/Czarodziejka|Bard|Wojowniczka|Kapłan|Mage|Ogre/g, '…')).join(' ')] : []) add(`o co: ${what}`);
      if (question.kind !== 'roll') asked++;
      result = need(call('act', { kind: 'flow-answer', flowId: b.flow.id, key: question.key, ...answer(question) }, who(f)));
    }
    if (asked) add(`z pytaniem: ${kind}`); add(`pytania: ${kind}`, asked);
    return result.battle;
  };
  const values = fields => Object.fromEntries((fields ?? []).map(field => [field.id, field.type === 'dice' ? Array.from({ length: field.count }, () => die(field.sides)) : field.value]));
  const answer = question => {
    if (question.kind === 'choice') { const use = question.options.find(option => option.helps !== false); return use && random() < 0.6 ? { option: use.id, values: values(use.fields) } : { pass: true }; }
    if (question.kind === 'facts') return { yes: true };
    if (question.kind === 'form') return { values: values(question.fields) };
    if (question.kind === 'attack') return { action: { attackId: question.attackIds[0], roll: die(20), roll2: die(20), attack: { name: 'Cios', bonus: 6, dice: 2, sides: 8, damageBonus: 4, type: 'obuchowe' } } };
    if (question.kind === 'damage') return { action: damageDice(question.pending, die) };
    if (['roll', 'save', 'check'].includes(question.kind)) return { action: { roll: die(20), roll2: die(20), bonus: 0 } };
    return { pass: true };
  };
  const settle = () => {
    for (let b = raw(); b.pending?.kind === 'damage'; b = raw()) act('obrażenia', { kind: 'damage', ...damageDice(b.pending, die) }, who(b.fighters.find(f => f.id === b.pending.actorId)));
    edit(b => { b.pending = null; for (const f of b.fighters) { f.hp = f.maxHp; f.concentrationDC = null; f.concentrationChecks = []; f.deathFailures = 0; } });
  };
  const turns = raw().fighters.length * rounds;
  for (let i = 0; i < turns; i++) {
    if (everyRound && i && i % raw().fighters.length === 0) need(call('act', { kind: 'close-together', feet: 30 }, gm));
    const b = raw(), f = b.fighters[b.turn], foes = b.fighters.filter(t => Boolean(t.characterId) !== Boolean(f.characterId)), target = one(foes), user = who(f);
    if (!still) act('ruch', { kind: 'move', feet: 10, leaves: random() < 0.2 ? [one(foes).id] : [] }, gm === user ? gm : user);
    const later = raw().rollsLater?.[f.id]?.includes('attack');
    const blow = { kind: 'attack', slot: 'action', targetId: target.id, attackRange: 'melee', ...(later ? { rollLater: true } : { roll: die(20), roll2: die(20) }) };
    if (f.name === 'Mage') act('czar potwora', { kind: 'monster-cast', actorId: f.id, spellId: 'fireball', slot: 'action', level: 3, confirmedResources: true, usesSlot: true }, gm);
    else if (f.characterId) act('atak gracza', { ...blow, attackId: f.attacks.find(attack => attack.melee).id }, user);
    else act('atak potwora', { ...blow, attack: { id: 'club', name: 'Maczuga', bonus: 6, dice: 2, sides: 8, damageBonus: 4, type: 'obuchowe' } }, gm);
    settle();
    need(call('next', {}, gm));
    while (raw().flow) { const now = need(call('', {}, gm)).battle, question = now.flow.questions[0]; add(names[question.kind] ?? question.kind); need(call('act', { kind: 'flow-answer', flowId: now.flow.id, key: question.key, ...answer(question) }, who(now.fighters.find(f => f.id === question.to)))); }
  }
  add('tury', turns);
  db.close();
}
for (let number = 1; number <= battles; number++) play(number);
const per = (key, whole) => Number(((counted[key] ?? 0) / whole).toFixed(2));
console.log(JSON.stringify({ tryb: `${always ? 'pytaj zawsze' : 'domyślny'}${everyRound ? ', wszyscy blisko siebie co rundę' : together ? ', raz wszyscy blisko siebie' : ''}${still ? ', bez ruchu' : ''}`, walki: battles, rundy: rounds * battles, 'na rundę (8 uczestników)': Object.fromEntries(Object.values(names).map(name => [name, per(name, rounds * battles)])),
  'działania z co najmniej jednym pytaniem': Object.fromEntries(Object.keys(counted).filter(key => key.startsWith('działania: ')).map(key => [key.slice(11), `${Math.round(100 * (counted[`z pytaniem: ${key.slice(11)}`] ?? 0) / counted[key])}% z ${counted[key]}`])),
  'na rundę, o co': Object.fromEntries(Object.entries(counted).filter(([key]) => key.startsWith('o co: ')).sort(([, a], [, b]) => b - a).map(([key, n]) => [key.slice(6), Number((n / rounds / battles).toFixed(2))])) }, null, 2));
