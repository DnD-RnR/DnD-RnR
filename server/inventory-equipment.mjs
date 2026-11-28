const check = (ok, message) => { if (!ok) throw new Error(message); };

export function inActiveCombat(db, characterId) {
  return Boolean(db.prepare(`SELECT 1 FROM session_battles b JOIN game_sessions s ON s.id = b.session_id
    JOIN json_each(b.data, '$.fighters') f ON json_extract(f.value, '$.characterId') = ?
    WHERE s.ended_at IS NULL AND json_extract(b.data, '$.active') = 1 LIMIT 1`).get(characterId));
}

export function planEquipmentChange(db, characterId, { itemId, change, grip, slot }, { combat = false, weaponOnly = false } = {}) {
  check(Number.isSafeInteger(itemId) && itemId > 0, 'Wybierz przedmiot z ekwipunku postaci.');
  const item = db.prepare(`SELECT i.id, i.name, i.equipped, i.slot, i.grip, i.weapon_id AS weaponId,
    a.category AS armorCategory, w.type AS weaponType, w.properties AS weaponProperties
    FROM character_items i LEFT JOIN armor_catalog a ON a.id = i.armor_id
    LEFT JOIN weapon_catalog w ON w.id = i.weapon_id WHERE i.character_id = ? AND i.id = ?`).get(characterId, itemId);
  check(item, 'Nie znaleziono przedmiotu w ekwipunku postaci.');
  check(['equip', 'unequip'].includes(change), 'Wybierz dobycie lub schowanie przedmiotu.');
  check(!weaponOnly || item.weaponId, 'Przy ataku możesz dobyć lub schować wyłącznie broń.');
  check(!combat || !item.armorCategory || item.armorCategory === 'shield', 'Zakładanie i zdejmowanie pancerza trwa co najmniej minutę. Zmień pancerz poza walką.');
  const plan = { item, characterId, change, combat };
  if (change === 'unequip') {
    check(!combat || item.equipped, 'Przedmiot jest już schowany.');
    return plan;
  }

  let targetSlot = item.slot, targetGrip = item.grip;
  if (item.armorCategory) {
    targetSlot = item.armorCategory === 'shield' ? 'off-hand' : 'armor';
    check(item.slot === 'backpack' || item.slot === targetSlot, 'Ten przedmiot może być założony tylko w przeznaczonym dla niego slocie.');
  } else if (item.weaponId) {
    const properties = JSON.parse(item.weaponProperties);
    const ranged = item.weaponType === 'dystansowa';
    const twoHanded = properties.some(property => property.startsWith('dwuręczna'));
    const versatile = properties.some(property => property.startsWith('wszechstronna'));
    check(combat || !ranged || slot !== 'off-hand', 'Broń dystansowa trafia do slotu broni dystansowej.');
    targetSlot = ranged ? 'belt' : slot === 'off-hand' ? 'off-hand' : 'main-hand';
    targetGrip = ranged ? 'none' : grip === 'two' ? 'two' : 'one';
    check(targetSlot !== 'off-hand' || !twoHanded && targetGrip === 'one', 'W drugiej ręce możesz trzymać broń jednoręczną.');
    check(ranged || !twoHanded || targetGrip === 'two', 'Ta broń wymaga dwóch rąk.');
    check(targetGrip !== 'two' || twoHanded || versatile, 'Ta broń nie może być trzymana w dwóch rękach.');
    if (!combat && !ranged) {
      const otherSlot = targetSlot === 'off-hand' ? 'main-hand' : 'off-hand';
      const other = db.prepare(`SELECT w.type, w.properties, i.grip FROM character_items i JOIN weapon_catalog w ON w.id = i.weapon_id
        WHERE i.character_id = ? AND i.slot = ? AND i.equipped = 1 AND i.id <> ?`).get(characterId, otherSlot, item.id);
      const otherLight = other?.type === 'wręczna' && other.grip !== 'two' && JSON.parse(other.properties).includes('lekka');
      if (targetSlot === 'off-hand') check(properties.includes('lekka') && otherLight, 'Najpierw załóż w głównej ręce lekką broń wręcz, która nie jest dwuręczna.');
      else if (other && targetGrip !== 'two') check(properties.includes('lekka') && otherLight, 'Przy broni w drugiej ręce główna broń również musi być lekka i wręczna.');
    }
  } else {
    check(item.slot !== 'backpack', 'Ten przedmiot jest przeznaczony do plecaka.');
    if (item.slot.startsWith('ring-') && ['ring-left', 'ring-right'].includes(slot)) targetSlot = slot;
  }

  if (combat) {
    check(!item.equipped || item.slot !== targetSlot || item.grip !== targetGrip, 'Przedmiot jest już wyposażony w ten sposób.');
    const equipped = db.prepare('SELECT slot, grip FROM character_items WHERE character_id = ? AND equipped = 1 AND id <> ?').all(characterId, item.id);
    check(!equipped.some(other => other.slot === targetSlot), 'Najpierw schowaj lub zdejmij przedmiot zajmujący ten slot.');
    if (targetSlot === 'main-hand' && targetGrip === 'two') check(!equipped.some(other => other.slot === 'off-hand'), 'Do dobycia tej broni potrzebujesz obu rąk.');
    if (targetSlot === 'off-hand') check(!equipped.some(other => other.slot === 'main-hand' && other.grip === 'two'), 'Druga ręka jest zajęta przez broń trzymaną oburącz.');
  }
  return { ...plan, targetSlot, targetGrip };
}

export function applyEquipmentChange(db, { item, characterId, change, combat, targetSlot, targetGrip }) {
  if (change === 'unequip') {
    db.prepare('UPDATE character_items SET equipped = 0 WHERE id = ?').run(item.id);
    return;
  }
  if (!combat) {
    const slotChange = item.weaponId || item.armorCategory ? ", slot = 'backpack'" : '';
    const clear = db.prepare(`UPDATE character_items SET equipped = 0${slotChange} WHERE character_id = ? AND slot = ?`);
    clear.run(characterId, targetSlot);
    if (targetSlot === 'main-hand' && targetGrip === 'two') clear.run(characterId, 'off-hand');
  }
  db.prepare('UPDATE character_items SET equipped = 1, slot = ?, grip = ? WHERE id = ?').run(targetSlot, targetGrip, item.id);
}
