export function canMakeLightAttack(actor, attack) {
  const usedLight = actor.usedLightWeapons ?? actor.usedWeapons.filter(id => actor.attacks.some(used => used.id === id && used.light));
  return !actor.lightExtraUsed && attack.light && usedLight.some(id => id !== attack.id);
}
