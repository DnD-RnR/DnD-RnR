import { check } from '../shared/errors.mjs';
import { isIncapacitated } from '../shared/conditions.mjs';
import { legendaryMaximum, monsterFeatureRemaining, monsterFeatures } from '../shared/monster-usage.mjs';

// A character has a card only in the shape of a beast.
const blockFor = (b, f) => b.monsterStatBlocks?.[f.monsterStatBlockId];

export function openLegendaryWindow(b, current) {
  const eligible = b.fighters.some(f => {
    const block = blockFor(b, f);
    return f.id !== current.id && f.hp > 0 && !isIncapacitated(f) && block?.legendaryActions?.actions?.length &&
      (f.monsterLegendarySpent ?? 0) < legendaryMaximum(block, f.monsterInLair);
  });
  if (eligible) b.legendaryWindow = { usedIds: [] };
  return eligible;
}

export function handleMonsterUsage(b, body, gm, log, canControl = () => false) {
  if (!['monster-feature', 'monster-recharge'].includes(body.kind)) return false;
  const actor = b.fighters.find(f => f.id === body.actorId);
  check((gm || (actor?.summon || actor?.form) && canControl(actor)) && !b.pending, 'MG może użyć zdolności po rozstrzygnięciu bieżącego działania.');
  const block = actor && blockFor(b, actor);
  check(block && actor.hp > 0, 'Wybierz żywego potwora z kartą bestiariusza.');
  const feature = monsterFeatures(block).find(feature => feature.id === body.featureId);
  check(feature, 'Wybierz zdolność z karty potwora.');
  check(!/^Multiattack\b/i.test(feature.name), 'Multiattack rozpocznij w panelu działań potwora.');
  check(b.reactionsEnabled !== false || feature.slot !== 'reaction', 'Reakcje są tymczasowo wyłączone.');
  const current = b.fighters[b.turn];
  const usage = monsterFeatureRemaining(feature, actor, block);
  actor.monsterFeatureUses ??= {};
  if (body.kind === 'monster-recharge') {
    actor.monsterRechargeChecked ??= [];
    check(!b.legendaryWindow && actor.id === current.id && !actor.action && !actor.bonus && !actor.moved &&
      usage.needsRecharge && !actor.monsterRechargeChecked.includes(feature.id) && Number.isInteger(body.roll) && body.roll >= 1 && body.roll <= 6,
      'Rzuć k6 raz za tę zdolność na początku tury potwora.');
    actor.monsterRechargeChecked.push(feature.id);
    const threshold = Number.parseInt(feature.recharge, 10);
    const recharged = body.roll >= threshold;
    if (recharged) delete actor.monsterFeatureUses[feature.id];
    log(b, `${actor.name}: ${feature.name} · k6 ${body.roll} · ${recharged ? 'odnowiona' : 'nieodnowiona'}.`);
    return true;
  }
  check(usage.remaining !== 0 && !usage.needsRecharge, 'Zdolność nie ma dostępnych użyć.');
  const { slot } = feature;
  if (slot === 'legendary') {
    check(!isIncapacitated(actor) && b.legendaryWindow && actor.id !== current.id && !b.legendaryWindow.usedIds.includes(actor.id) && usage.legendary > 0,
      'Akcja legendarna wymaga wolnego użycia tuż po turze innej istoty.');
    b.legendaryWindow.usedIds.push(actor.id);
    actor.monsterLegendarySpent = (actor.monsterLegendarySpent ?? 0) + 1;
  } else {
    check(!b.legendaryWindow, 'Najpierw zamknij okno akcji legendarnych.');
    if (slot === 'trait') check(body.confirmedTrigger === true, 'Potwierdź wyzwalacz cechy.');
    else {
      check(!isIncapacitated(actor) && !actor[slot] && (slot === 'reaction' ? body.confirmedTrigger === true : actor.id === current.id),
        'Zdolność wymaga wolnej akcji właściwego rodzaju i spełnionego wyzwalacza.');
      actor[slot] = feature.name;
    }
  }
  if (feature.uses_per_day || feature.recharge) actor.monsterFeatureUses[feature.id] = (actor.monsterFeatureUses[feature.id] ?? 0) + 1;
  if (feature.recharge && actor.id === current.id) {
    actor.monsterRechargeChecked ??= [];
    if (!actor.monsterRechargeChecked.includes(feature.id)) actor.monsterRechargeChecked.push(feature.id);
  }
  b.pending = { kind: 'request', actorId: actor.id, description: `${feature.name}: ${feature.description}`, monsterFeature: feature.name };
  log(b, `${actor.name}: ${feature.name}.`);
  return true;
}
