import type { RageProfile } from '../../../shared/barbarian.mjs';
import type { Weapon } from '../../api';
import type { MonsterStatBlock } from './monster-library';
export type Attack = { pact?: boolean; pactEligible?: boolean; reach?: number; range?: number; longRange?: number; chooseRange?: boolean; description?: string; roots?: boolean; melee?: boolean; ability?: string; finesse?: boolean; strengthBonus?: number; strengthDamageBonus?: number; strengthLightDamageBonus?: number; lightDamageBonus?: number; id: string; name: string; bonus: number; dice: number; sides: number; damageBonus: number; type: string; extraDamage?: NonNullable<Weapon['extraDamage']> & { modifier?: number }; light: boolean; offHand?: boolean; nick?: boolean; poleStrike?: boolean; mastery?: string | null; disadvantage?: boolean };
// A decision that the battle is waiting for, see server/reactions/questions.mjs.
export type Choice = { value: string | number; label: string };
export type FieldValue = string | boolean | string[] | Record<string, string> | undefined;
export type QuestionField = { id: string; label: string } & ({ type: 'dice'; count: number; sides: number } | { type: 'select'; options: Choice[]; value: string | number | null } | { type: 'check'; value: boolean }
  | { type: 'text' } | { type: 'number'; min: number; max: number } | { type: 'targets'; options: { value: string; label: string }[]; min: number; max: number; value: string[] }
  | { type: 'shares'; total: number; options: { value: string; label: string; max: number }[] });
// What a creature can use now, see server/battle/abilities.mjs.
export type Ability = { id: string; name: string; cost: string; text: string; uses?: string; due?: string; button: string; fields: QuestionField[]; send: Record<string, unknown> & { kind: string } };
// What the attacker may add to a hit, see server/riders.mjs.
export type Rider = { id: string; label: string; text: string; uses?: string; dice?: [number, number]; type?: string; types?: { value: string; label: string }[]; option?: string };
export type QuestionOption = { id: string; name: string; cost?: string; text?: string; chance?: number; recommended?: boolean; fields?: QuestionField[] };
export type DamagePending = { epicOverwhelming?: boolean; frenzyDice?: number; brutal?: boolean; divineFury?: boolean; sizeModifier?: number; sneakAttack?: { dice: number; withAdvantage: boolean; allyIds: string[] }; bonusDice?: { id: string; label: string; count: number; sides: number; type?: string }[]; riders?: Rider[]; kind: 'damage'; hit?: { melee?: boolean }; actorId: string; targetId: string; attack: Attack; critical: boolean };
export type AttackQuestion = { kind: 'attack'; to: string; targetId: string; attackIds: string[]; melee: boolean; advantage: boolean; hint?: { advantage: boolean; disadvantage: boolean } };
export type SaveQuestion = { kind: 'save'; to: string; ability: string; dc: number | null; condition?: string | null; advantage: boolean; disadvantage: boolean };
export type RollQuestion = { kind: 'roll'; to: string; roll: 'attack' | 'save' | 'check'; ability: string | null; skill?: string; death?: boolean; advantage: boolean; disadvantage: boolean; bonus: number; dice: 1 | 2 };
export type CheckQuestion = { kind: 'check'; to: string; skill: string; dc: number | null; bonus: number | null; advantage: boolean; disadvantage: boolean };
export type CastQuestion = { kind: 'cast'; to: string; spells: string[]; targetId?: string; paid?: { level: number; source: string } };
export type MoveQuestion = { kind: 'move'; to: string; limits: Partial<Record<MovementMode, number>>; used: number; required?: boolean };
export type Question = { key: string; title: string; detail?: string; pass?: boolean; about?: string; mine: boolean; absent?: boolean; gmMay?: boolean; thrown?: Record<string, number | number[] | Record<string, number[]>> } & (
  { kind: 'choice'; to: string | null; options: QuestionOption[] } | { kind: 'facts'; to?: null; facts: string[] } | { kind: 'order'; to: string | null; items: { id: string; name: string }[] }
  | { kind: 'form'; to: string | null; fields: QuestionField[] } | { kind: 'damage'; to: string; pending: DamagePending } | AttackQuestion | RollQuestion | SaveQuestion | CheckQuestion | CastQuestion | MoveQuestion);
export type Flow = { id: string; again?: boolean; canUndo: boolean; log: string[]; waitingFor: string[]; questions: Question[] };
export type MovementMode = 'walk' | 'fly' | 'climb' | 'swim';
export type Summon = { ownerId: string; characterId: number; companionId: string | null; kind: 'familiar' | 'homunculus' | 'construct' | 'spirit' | 'other'; form?: string; via?: string; level?: number; boon?: string; damageType?: string | null };
export type Companion = { id: string; kind: 'familiar' | 'homunculus' | 'construct' | 'spirit'; via: string; form: string; name: string; level: number; away: boolean; hp: number; maxHp: number; tempHp: number; ac: number; speed: number; spirit?: string; boon?: string; travel?: string; movement: Record<string, number>; statBlock: MonsterStatBlock | null };
export type Pool = { id: string; label: string; max: number; remaining: number; rest: 'short' | 'long'; die?: number; manual?: boolean };
type StoredSpell = { spellId: string; name?: string; seconds: number };
export type Combatant = { auraSave?: { bonus: number; name: string }; auraCourage?: boolean; cunningAction?: boolean; reactionList?: { id: string; name: string; muted: boolean; always?: boolean }[]; askAlways?: boolean; ready?: { triggerId?: string | null; trigger: string; response: 'attack' | 'move' | 'spell' | 'action'; action?: string; description?: string; spell?: { name: string; level: number } }; summon?: Summon; order?: string; masterId?: string; marks?: { kind: string; name?: string; ownerId: string; until?: string; ac?: number }[]; masteryEffects?: string[]; masterySap?: string[]; masterySlow?: string[]; vexTargets?: Record<string, number>; completedTurns?: number; fighter?: { tacticalMaster?: boolean }; treeGift?: { sourceId: string } | null; tempHpChoice?: { amount: number; treeGift: { sourceId: string } | null }; knockedOut?: object | true | null; swimSpeed?: number; brutalEffects?: { kind: string; sourceId: string; endRound: number }[]; epicBoons?: string[]; barbarianPresence?: { sourceId: string; endRound: number }; barbarianFears?: { id: string; dc: number; lastSave?: string }[]; divineForm?: { endRound: number }; zealotDiceSpent?: number; barbarianDamageEvent?: { sourceId: string; amount: number };  species?: string; speciesEffects?: Record<string, { form?: string; expiresAt: number }>;  darkvision?: number; climbSpeed?: number; extraClimbMove?: number; falling?: boolean; fallLiquid?: boolean; fallWaterTried?: boolean; fallWaterSuccess?: boolean; counterspellDC?: number | null; zoneConditions?: { kind: string; zoneId: string }[]; zoneDifficultTerrain?: boolean; size?: string | null; canHover?: boolean; aloft?: boolean; flightNeedsReview?: boolean; extraFlyMove?: number; hasteActionUsed?: boolean; exhaustion?: number; seenInvisibleIds?: string[]; conditionSources?: import('../../../shared/conditions.mjs').ConditionSource[]; manualConditions?: string[]; visibleConditions?: string[]; prone?: boolean;
  timedEffects?: import('../../../shared/timed-effects.mjs').TimedEffect[];
  spellConditions?: { kind: string; sourceId: string; expiresRound: number; concentrationKey?: string; lastSaveRound?: number; dc?: number; save?: string }[];
  creatureType?: 'Humanoid' | null;
  warlockBond?: { targetId?: string; targetName: string; expiresAt: number; combat?: boolean } | null; thoughtShield?: boolean; warlockResistance?: string | null;
  hex?: { targetId: string; ability: string; eldritch: boolean; expiresAt: number; name: string };
  psiMax?: number; psiUses?: number; psiSides?: number; psiInt?: number | null; psiStrikeUsed?: boolean; telekineticMovementAvailable?: boolean;
  attackRollMade?: boolean; recklessActive?: boolean;
  reductions?: { stat: string; label: string; amount: number }[]; rageProfile?: RageProfile; rageUses?: number; rage?: { fanaticalUsed?: boolean; animal?: string; power?: string; expiresRound: number } | null; rageRecoveryOffered?: boolean; relentlessRagePending?: { dc: number } | null; incapacitated?: boolean; unconscious?: boolean;
  spellcasting?: SpellcastingState; concentration?: string | null; concentrationDC?: number | null; concentrationChecks?: number[];
  vowOfEnmity?: { targetId: string; expiresRound: number; transferAvailable: boolean } | null;
  mockery?: { expiresRound: number } | null; protectedBy?: string[];
  hidden?: boolean; damageTaken?: number; attackDisadvantage?: boolean;
  monsterStatBlockId?: string;
  monsterInLair?: boolean; monsterFeatureUses?: Record<string, number>; monsterLegendarySpent?: number; monsterRechargeChecked?: string[];
  lightExtraUsed?: boolean; usedLightWeapons?: string[]; objectInteractionUsed?: boolean; wildShape?: object | null; form?: { id: string; name: string; spell: string; suspended?: string[]; raging?: boolean } | null; fastHands?: boolean; surgeAction?: string | null;
  actionSurgeUses?: number; actionSurgeUsedThisTurn?: boolean; surgeAttacksLeft?: number; surgeAttackSpellsUsed?: number[];
  attackSpellLevel?: number | null; attackSpellWizard?: boolean; attackSpellsUsed?: number[];
  canBondPact?: boolean; pactAttackOnly?: string; monkMartialArts?: boolean; monkFocus?: number; monkFocusMax?: number; monkFlurryAttacks?: number; monkBonusAttacksLeft?: number;
  monsterMultiattack?: { description: string; groups: AttackGroup[] | null } | null;
  draconicDamageType?: string;
  multiattack?: { groups: AttackGroup[] | null; manual: number };
  id: string; name: string; memberId?: number; characterId?: number; ownerId?: number;
  initiative: number; level?: number; classLevels?: Record<string, number>; hp: number; maxHp: number; tempHp: number; tempHpSource?: { name: string }; ac: number | null; speed: number;
  secondWindUses?: number; secondWindMax?: number; adrenalineRushUses?: number; adrenalineRushMax?: number; relentlessEnduranceAvailable?: boolean;
  breathWeaponUses?: number; breathWeaponMax?: number; breathWeaponDamage?: number; breathWeaponType?: string | null; breathWeaponDC?: number | null;
  goliathAncestry?: { id: string; label: string } | null; giantAncestry?: { id: string; label: string } | null; giantAncestryUses?: number; giantAncestryMax?: number; largeFormAvailable?: boolean;
  draconicFlightAvailable?: boolean; flying?: boolean; flySpeed?: number; damageResistance?: string | null;
  saves: Record<string, number | null>; notes: string; attacks: Attack[]; maxAttacks: number;
  action: string; bonus: string; reaction: string; moved: number; disengaged?: boolean; pounceMoved?: number; extraMove: number;
  attacksLeft: number; usedWeapons: string[]; dodge: boolean; deathSuccesses: number; deathFailures: number;
};
export type SpellZone = { restrainedIds?: string[]; startMemberIds?: string[]; startFireEligible?: boolean; fireTriggered?: string; webAnchored?: boolean; fires?: Array<{ id: string; label: string; memberIds: string[]; endRound: number; expired?: boolean }>; excludedIds?: string[]; wallIds?: string[]; wallShape?: string; wallSide?: string; id: string; spellId: string; name: string; sourceId: string; sourceName: string; level: number; dc: number | null; spec: SpellEffect; memberIds: string[]; lastMovedRound: number; createdRound?: number; moveReady?: string | null; shapeLockedIds?: string[]; needsPlacement?: boolean; triggered: Record<string, string> };
export type RepeatSpell = { id: string; sourceId: string; spellId: string; name: string; createdRound: number; spec: SpellEffect; contactIds: string[]; objectName?: string; targetName?: string; needsConfirmation?: boolean };
type AttackGroup = { count: number; ids: string[] };
// Decisions about equal initiative that are still open. A player gets only `players`.
export type InitiativeSwap = { actorId: string; targetId?: string };
export type InitiativeTie = { initiative: number; players?: boolean; gm?: boolean };
export type Combat = {
  grazeOffer?: { actorId: string; targetId: string; amount: number; melee: boolean } | null;
  attackHints?: Record<string, { advantage: boolean; disadvantage: boolean }>;
  cleave?: { actorId: string; attackId: string; targetId: string } | null;
  reactionsEnabled?: boolean;
  // A scene outside a battle: no initiative and no turns.
  scene?: boolean;
  // The GM has said that everybody sees everybody within so many feet.
  // Only for the GM: what was said about everybody, and whom it no longer covers.
  closeTogether?: { feet: number; moved: string[] };
  flow?: Flow;
  // Kinds of d20 rolls that somebody may want to change before the dice are thrown.
  rollsLater?: Record<string, ('attack' | 'save' | 'check')[]>;
  monsterStatBlocks?: Record<string, MonsterStatBlock>;
  initiativeSwaps?: InitiativeSwap[];
  initiativeTies?: InitiativeTie[];
  legendaryWindow?: { usedIds: string[] } | null;
  repeatSpells?: RepeatSpell[];
  spellZones?: SpellZone[];
  delayedSpellDamage?: Array<{ id: string; sourceId: string; sourceName: string; targetId: string; spellId: string; spellName: string; dice: number; sides: number; type: string; round: number }>;
  fiendDefeats?: Array<{ id: string; targetName: string; sourceId?: string; candidates: string[]; granted: string[] }>;
  slotCasters?: string[];
  startedAt?: number;
  defeatedMonsters?: Array<{ id: string; name: string; damageTaken?: number }>;
  summary?: { endedAt: number; rounds: number; defeatedMonsterCount: number; remainingMonsterCount: number; knockedOutMonsterCount?: number };
  version: number; sessionId: number; active: boolean; round: number; turn: number;
  fighters: Combatant[]; log: string[];
  pending: null | SpellPending | { kind: 'dispel'; actorId: string; targetId?: string; level: number; ability: number; effects: Array<{ key: string; name: string; level: number }> } | { kind: 'sanctuary'; actorId: string; targetId: string; dc: number | null; stage: 'save' | 'choice'; visited: string[] } | { kind: 'waiting'; actorId: string } | DamagePending
    | { kind: 'request'; actorId: string; slot?: 'action' | 'bonus' | 'reaction'; description: string; roll?: number; breathWeapon?: boolean; warlockBond?: boolean; monsterFeature?: string; targetId?: string; dc?: number };
};
export type CombatResponse = { battle: Combat | null; gm: boolean; controlledIds: string[]; absentIds?: string[]; abilities?: Record<string, Ability[]> };
export type SpellEffect = { repelling?: boolean; mayAgree?: boolean; choice?: string; choicePerTarget?: boolean; withCaster?: boolean; clericVitality?: number; turnUndead?: boolean; searDamage?: boolean; weaponTopple?: boolean; willingOnly?: boolean; binding?: 'entangle' | 'web'; noEndDamage?: boolean; difficultTerrain?: boolean; optionalSave?: boolean; effectOptions?: string[]; requiresSight?: boolean; repeatable?: boolean; heatMetal?: boolean; optionalTarget?: boolean; stationary?: boolean; aura?: boolean; wall?: boolean; moveSlot?: 'action' | 'bonus'; moveDistance?: number; noInitialDamage?: boolean; noEntryDamage?: boolean; separateCollision?: boolean; zone?: boolean; missHalf?: boolean; delayed?: { dice: number; sides: number; perLevel?: number }; components?: Array<{ dice: number; sides: number; type: string; perLevel?: number }>; darts?: boolean; exclusions?: boolean; maxTargets?: number; targetsPerLevel?: number; mode: 'counterspell' | 'dispel' | 'attack' | 'save' | 'heal' | 'shield' | 'temp-hp' | 'condition' | 'timed' | 'timed-save' | 'timed-condition' | 'restore-condition'; conditionOptions?: string[]; projectiles?: number; projectilesPerLevel?: number; cantripBeams?: boolean; gmNote?: string; self?: boolean; humanoid?: boolean; extraTargets?: boolean; successRider?: boolean; rider?: string; dice: number; sides: number; area?: boolean; bonus?: number; ability?: boolean; cantrip?: boolean; perLevel?: number; half?: boolean; save?: string; type?: string };
export type SpellChoice = { featureCast?: string; school?: string; classes?: string[]; castingTime?: string; ritualOnly?: boolean; id: string; name: string; level: number; spellcastingAbility: string; ability: number | null; attack: number | null; dc: number | null; action: 'action' | 'bonus' | 'reaction' | null; effect: SpellEffect | null; arcanum: boolean; arcanumRemaining: boolean; originFreeCast?: boolean; signatureFreeCast?: boolean; naturalRecoveryFreeCast?: boolean; speciesFreeRemaining?: number; speciesFreeMaximum?: number; legacyFreeCast?: boolean; legacySpell?: boolean; description?: string; upgrade?: string; range?: string; duration?: string; url: string };
type Ally = { id: number; name: string; reason: string | null; inspired: boolean };
export type SpareInspiration = { source: string; allies: { id: number; name: string }[] };
export type InspiringMagic = { allies: Ally[] };
export type Song = { open: false } | { open: true; limit: number; allies: Ally[]; instruments: { id: string; label: string; owned: boolean }[] };
export type SpellcastingState = { level?: number; shape?: { spell: string; name: string }; abilities?: Ability[]; cleric?: { interventionAvailable: boolean; greaterIntervention: boolean } | null; paladin?: { vow: boolean; channelDivinityRemaining: number; channelDivinityMax: number }; pools?: Pool[]; arcaneWard?: { hp: number; max: number } | null; cosmicOmen?: 'weal' | 'woe' | null; hpDebts?: number[][]; stolenSpells?: StoredSpell[]; lostSpells?: StoredSpell[]; companions?: Companion[]; invocations?: string[]; maneuvers?: string[]; bard?: { max: number; remaining: number; die: number; mantle?: boolean; font?: boolean } | null; druid?: { max: number; uses: number; wildShape?: object | null }; song?: Song | null; spareInspiration?: SpareInspiration | null; inspiringMagic?: InspiringMagic | null; understandingOfDeath?: boolean; knowledgeFromTheDead?: boolean; tireless?: { bonus: number | null; max: number; remaining: number } | null; resting?: { kind: 'short' | 'long'; stopped: boolean } | null; knockedOut?: boolean; fastCraftOpen?: boolean; hitDice?: { open: boolean; remaining: number | null; total: number; die: number | null; hp: number | null; maxHp: number | null; con: number | null; missing: string[] }; conditions?: string[]; effectiveStats?: { darkvision?: number; climbSpeed?: number; flySpeed?: number; size?: string | null; hp: number | null; maxHp: number | null; ac: number | null; speed: number | null }; activeEffects?: import('../../../shared/timed-effects.mjs').TimedEffect[]; concentration?: string | null; warlock?: import('../../../shared/warlock.mjs').WarlockProfile; psiWarrior?: import('../../../shared/psi-warrior.mjs').PsiResources; barbarian?: RageProfile & { uses: number; relentlessDC: number; recoveryAvailable: boolean }; slots: Array<{ level: number; total: number; remaining: number; source: string }>; spells: SpellChoice[]; ability: number | null; attack: number | null; dc: number | null; error: string | null; resourceVersion: number; species?: { name?: string; level?: number; maxAdrenalineRush?: number; adrenalineRushUses?: number; heroicInspirationAvailable?: boolean; healingHandsAvailable?: boolean; revelationAvailable?: boolean; stonecunningRemaining?: number; largeFormAvailable?: boolean; draconicFlightAvailable?: boolean; rockGnome?: boolean; effects?: Record<string, { expiresAt: number }>; gnomeDevices?: Array<{ id: string; description: string; expiresAt: number }> } };
export type SpellPending = { fanaticalTargetId?: string; reactive?: boolean; reactiveSource?: { id: string; name?: string; spellConditions: Array<{kind: string}> }; heatSaves?: Array<{ id: string; canDrop: boolean; resolved?: boolean }>; repeatSpellId?: string; zoneId?: string; zoneEvent?: boolean; delayedDamageId?: string; sourceId?: string; missed?: boolean; hexDice?: number; kind: 'spell'; actorId: string; spellId?: string; spellName: string; stage: 'attack' | 'save' | 'effect' | 'heat-save'; spec: SpellEffect; targets: Array<{ id: string; saved?: boolean; defenseReady?: boolean; defenses?: Record<string, { immune: boolean; resistant: boolean; vulnerable: boolean }>; multiplier?: number }>; critical?: boolean; dc: number | null; attackBonus: number };
