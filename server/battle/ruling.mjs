import { movedAway } from '../reactions/facts.mjs';
import { swapTempHp } from '../../shared/temp-hp.mjs';
import { check as requireValue } from '../../shared/errors.mjs';
import { instantDeath } from '../death-ward.mjs';
import { healingBlocked } from '../spell-conditions.mjs';
import { reflectThoughtShield } from '../warlock-features.mjs';
import { damageTypeName } from '../../shared/warlock.mjs';
import { extendRage, rageAttackDamage, rageEnemy } from '../barbarian.mjs';
import { awardInspiration, decideInspiration } from '../inspiration.mjs';
import { log } from '../battle-log.mjs';
import { emit } from '../reactions/flow.mjs';
import { hasTimedModifier } from '../../shared/timed-effects.mjs';
import { applyMonsterDefenses, defenseFromMultiplier } from '../damage-defenses.mjs';
import { draconicOriginDamageTypes, hasDraconicOrigin } from '../../shared/monster-usage.mjs';
import { int, changeReducedValues, persistVitals } from './fighters.mjs';
import { damage, spare } from './damage.mjs';
import { own } from '../shapes.mjs';

// What the GM decides or records directly, and the choices offered to a player.
export function monsterDamageOrigin({ b, body, gm, acting }) {
  const block = acting && !acting.characterId && b.monsterStatBlocks?.[acting.monsterStatBlockId];
  const type = damageTypeName(body.damageType);
  requireValue(gm && !b.pending && hasDraconicOrigin(block) && draconicOriginDamageTypes.includes(type),
    'Wybierz typ smoczego pochodzenia potwora poza rozstrzyganiem działania.');
  acting.draconicDamageType = type;
  applyMonsterDefenses(acting, block);
}

export function reducedValues({ db, b, body, gm }) {
  requireValue(gm && !b.pending && !b.fighters.some(f => f.concentrationDC), 'Obniżone wartości zapisuje MG poza rozstrzyganiem działania.');
  changeReducedValues(db, b, b.fighters.find(f => f.id === body.targetId), body);
}

export function grantInspiration({ db, b, body, gm, activeMember }) {
  const target = b.fighters.find(f => f.id === body.targetId);
  requireValue(gm && target?.characterId && activeMember(db, b.sessionId, target) && target.deathFailures < 3, 'Heroiczną inspirację przyznaje MG postaci z tej sesji.');
  const awarded = awardInspiration(db, target.characterId, body.available);
  log(b, body.available ? `MG przyznaje heroiczną inspirację. ${awarded}` : awarded);
}

export function inspirationChoice({ db, b, body, gm, canControl, activeMember }) {
  const owner = b.fighters.find(f => f.id === body.actorId);
  requireValue(owner?.characterId && activeMember(db, b.sessionId, owner) && (canControl(owner) || gm && body.kind === 'pass-inspiration'), 'Nie możesz decydować o inspiracji tej postaci.');
  log(b, decideInspiration(db, owner.characterId, body));
}

export function tempHpChoice({ db, b, body, canControl, activeMember }) {
  const target = b.fighters.find(f => f.id === body.actorId);
  requireValue(!b.pending && target?.tempHpChoice && canControl(target) && activeMember(db, b.sessionId, target), 'Wybór puli tymczasowych PW jest niedostępny.');
  swapTempHp(target);
  persistVitals(db, target);
  log(b, `${target.name}: wybiera pulę ${target.tempHp} tymczasowych PW (pule się nie sumują).`);
}

// Returns the creature that caused the damage, if there was any.
export function resolve({ db, b, body, gm, before }) {
  requireValue(gm && (!b.pending || b.pending.kind === 'request' && !b.pending.warlockBond), 'Najpierw rozlicz trafienie.');
  requireValue(typeof body.note === 'string' && body.note.trim() && body.note.length <= 1000, 'Opisz rozstrzygnięcie.');
  requireValue(!body.rageTrigger || body.targetId, 'Wybierz cel rzutu podtrzymującego Szał.');
  let outcome = '', damageSourceId;
  if (body.targetId) {
    const target = b.fighters.find(f => f.id === body.targetId);
    const { effect } = body;
    requireValue(target && ['none', 'damage', 'heal', 'instant-death'].includes(effect)
      && (!['damage', 'heal'].includes(effect) || int(body.amount, 0, 9999)), 'Wybierz cel, efekt i wartość.');
    const source = b.fighters.find(f => f.id === (body.sourceId || before.pending?.actorId));
    const strengthAttack = body.rageTrigger === 'strength-attack';
    if (body.rageTrigger) {
      requireValue(source && own(source).rage && source.id !== target.id && ['attack', 'strength-attack', 'save'].includes(body.rageTrigger)
        && (strengthAttack ? effect === 'damage' : ['none', 'damage'].includes(effect)), 'Potwierdź rzut barbarzyńcy w Szale i jego cel.');
      if (rageEnemy(source, target)) extendRage(b, source);
    }
    if (effect === 'instant-death') {
      requireValue(target.deathFailures < 3, 'Cel już nie żyje.');
      const killed = instantDeath(db, target, persistVitals);
      log(b, `${target.name}: ${killed ? 'natychmiastowa śmierć bez obrażeń' : 'Death Ward neguje śmierć i kończy się'}.`);
      outcome = ' (efekt śmierci bez obrażeń)';
    } else if (effect === 'damage') {
      requireValue(body.attackKind == null || ['melee', 'ranged'].includes(body.attackKind), 'Wybierz rodzaj ataku.');
      requireValue(body.multiplier == null || [0, 0.5, 1, 2].includes(body.multiplier), 'Wybierz poprawny modyfikator obrażeń.');
      const rageBonus = strengthAttack ? rageAttackDamage(source, 'str') : 0;
      const damageType = damageTypeName(body.damageType || (before.pending?.breathWeapon ? source?.breathWeaponType : null));
      if (source) damageSourceId = source.id;
      // The GM confirms that the described attack was a melee attack.
      spare(b, target, body, true);
      damage(db, target, body.amount + rageBonus, false, damageType, false, null, {
        manual: { [damageType]: defenseFromMultiplier(body.multiplier) }, ignorePhysicalResistance: source?.epicOffense,
        // How it was dealt decides which reactions are possible, for example Parry.
        cause: { title: 'Obrażenia zapisane przez MG', sourceId: source?.id ?? null, ...(body.attackKind && { attack: true, melee: body.attackKind === 'melee' }) },
      });
      const appliedDamage = target.lastDamage.amount;
      outcome = ` (obrażenia: ${appliedDamage}${rageBonus ? `, premia Szału +${rageBonus}` : ''})`;
      if (target.thoughtShield && damageTypeName(damageType) === 'psychiczne' && appliedDamage > 0) {
        requireValue(source && source.id !== target.id, 'Thought Shield: wskaż sprawcę obrażeń psychicznych.');
        reflectThoughtShield(db, b, target, source, damageType, appliedDamage, damage, log);
      }
    } else if (effect === 'heal') {
      requireValue(!healingBlocked(target), 'Cel nie może teraz odzyskiwać PW.');
      requireValue(target.deathFailures < 3, 'Zwykłe leczenie nie przywraca życia.');
      if (source && body.amount > 0 && target.hp < target.maxHp && hasTimedModifier(source, 'voidTouch')) emit(b, { type: 'healed', healerId: source.id, targetIds: [target.id] });
      target.hp = Math.min(target.maxHp, target.hp + body.amount);
      if (target.hp > 0) { target.deathFailures = 0; target.deathSuccesses = 0; }
      persistVitals(db, target);
      outcome = ` (leczenie: ${body.amount})`;
    }
    if (body.moved === true) movedAway(b, target, { willing: false });
  }
  log(b, `GM: ${body.note}${outcome}`);
  if (!(body.continueMonsterFeature === true && body.targetId && b.pending?.monsterFeature)) b.pending = null;
  return damageSourceId;
}
