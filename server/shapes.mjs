// A participant takes other values for a time and gets its own back. Wild Shape and
// Polymorph share this, so a new transformation only has to say which values change.
export function putOn(f, key, values, data = {}) {
  // Shield adds to the Armor Class until the next turn, whatever the shape.
  const shield = f.shieldAC || 0, original = Object.fromEntries(Object.keys(values).map(name => [name, f[name] ?? null]));
  if (shield && original.ac != null) original.ac -= shield;
  Object.assign(f, values, shield && values.ac != null && { ac: values.ac + shield });
  f[key] = { ...data, original };
}
// What a creature is by itself. Under a form nothing of it works, but its time goes on,
// so whatever can run out is kept and ended here, and never comes back with the creature.
export const own = f => f.form?.original ?? f;
export function takeOff(f, key) {
  if (!f[key]) return;
  Object.assign(f, f[key].original);
  if (f.shieldAC && f.ac != null) f.ac += f.shieldAC;
  f[key] = null;
}
