import { check } from '../../shared/errors.mjs';
import { conditionSourcesOf, conditionSpeedZero, hasCondition, isIncapacitated } from '../../shared/conditions.mjs';
import { spellClimbSpeed, spellFlySpeed, spellSpeed } from '../spell-conditions.mjs';

// The rules of movement shared by the ordinary move of a turn and by the special
// moves of reactions. There is no map: only the feet are counted.
export const movementModes = ['walk', 'fly', 'climb', 'swim'];
export const speedIn = (f, mode) => mode === 'fly' ? spellFlySpeed(f) : mode === 'climb' ? spellClimbSpeed(f) : mode === 'swim' ? f.swimSpeed > 0 ? spellSpeed({ ...f, speed: f.swimSpeed }) : 0 : spellSpeed(f);
// Feet available in this turn in one way of moving, with every Dash.
export const turnLimit = (f, mode) => speedIn(f, mode) + (mode === 'fly' ? f.extraFlyMove ?? 0 : mode === 'climb' ? f.extraClimbMove ?? 0 : f.extraMove ?? 0);
export const canMove = f => f.hp > 0 && !conditionSpeedZero(f) && !['paralyzed', 'petrified', 'unconscious', 'stunned'].some(kind => hasCondition(f, kind) && isIncapacitated(f));

// What a stretch costs: crawling, dragging and Difficult Terrain each add their feet.
export function moveCost(b, f, body) {
  const { feet, terrainFeet: terrain = 0, movementMode: mode = 'walk', draggedIds: dragged = [] } = body;
  check(!conditionSpeedZero(f), 'Szybkość wynosi 0 i nie może wzrosnąć.');
  check(Number.isInteger(feet) && feet >= 1 && feet <= 999, 'Podaj długość ruchu w stopach.');
  check(movementModes.includes(mode), 'Wybierz sposób poruszania się.');
  check(Array.isArray(dragged) && new Set(dragged).size === dragged.length && dragged.every(id => b.fighters.some(t => t.id === id && conditionSourcesOf(t, 'grappled').some(e => e.sourceId === f.id))), 'Możesz przeciągać tylko pochwycone przez siebie cele.');
  check(Number.isInteger(terrain) && terrain >= 0 && terrain <= feet && (!f.zoneDifficultTerrain || body.terrainFeet !== undefined), 'MG musi określić liczbę stóp trudnego terenu (0 do długości ruchu).');
  check(mode !== 'swim' || f.swimSpeed > 0, 'Brak szybkości pływania.');
  check(mode !== 'climb' || spellClimbSpeed(f) > 0, 'Brak dostępnej szybkości wspinaczki.');
  check(mode !== 'fly' || spellFlySpeed(f) > 0, 'Brak dostępnej szybkości lotu.');
  check(!f.aloft || mode === 'fly' || body.confirmedGrounded === true, 'MG musi potwierdzić lądowanie przed ruchem po ziemi.');
  return { mode, cost: feet * (1 + (hasCondition(f, 'prone') ? 1 : 0) + (dragged.length && body.confirmedDragExempt !== true ? 1 : 0)) + terrain };
}
