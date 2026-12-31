export function listWeapons(db) {
  return db.prepare(`SELECT id, name, category, type, damage, damage_type AS damageType,
    range, weight, cost, properties, mastery FROM weapon_catalog ORDER BY category, type, name, id`).all()
    .map(weapon => ({ ...weapon, properties: JSON.parse(weapon.properties) }));
}
