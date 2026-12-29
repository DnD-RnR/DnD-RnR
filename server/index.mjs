import { RuleError, ruleMessage } from '../shared/errors.mjs';
import { handleGames } from './games.mjs';
import { handleAdvancement } from './advancement.mjs';
import { handleSpellResources } from './spell-resources.mjs';
import { characterTimedEffects } from './timed-effects.mjs';
import { handleBattles } from './battles.mjs';
import { handleMonsters } from './monsters.mjs';
import { createGameEvents } from './game-events.mjs';
import { handleGameSessions } from './game-sessions.mjs';
import { handleItems, itemDefinition } from './items.mjs';
import { applyEquipmentChange, planEquipmentChange } from './inventory-equipment.mjs';
import { accountInBattle, inActiveCombat } from './active-battle.mjs';
import { handleWeapons } from './weapons.mjs';
import { handleArmors } from './armors.mjs';
import { handleStatistics } from './statistics.mjs';
import { handleOriginFeats } from './origin-feats.mjs';
import options from '../shared/character-options.json' with { type: 'json' };
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { hashPassword, verifyPassword } from './db.mjs';
import { openFirestoreDatabase } from './firestore.mjs';
import { weaponMasteryChoicesValid } from '../shared/weapon-mastery.mjs';
import { fightingStyleChoicesValid } from '../shared/fighting-style.mjs';
import { emptyStatistics } from './statistics.mjs';
import { consumePreviewGmLink } from './preview-gm-login.mjs';
import { logError, routeOf } from './log.mjs';

const digest = (value) => createHash('sha256').update(value).digest('hex');
function characterError(body) {
  const { userId, name, characterClass, level, species, background, subclass } = body;
  const selectedClass = options.classes.find(entry => entry.name === characterClass);
  if (!Number.isSafeInteger(userId) || typeof name !== 'string' || !name.trim() || name.length > 80 || !Number.isInteger(level) || level < 1 || level > 20) return 'Wybierz gracza, podaj imię (do 80 znaków) i poziom 1–20.';
  if (!selectedClass || !options.species.includes(species) || !options.backgrounds.includes(background)) return 'Wybierz klasę, gatunek i pochodzenie z list D&D 2024.';
  if (level < 3 ? subclass !== '' : !selectedClass.subclasses.includes(subclass)) return 'Podklasa musi pasować do klasy i jest wybierana od 3. poziomu.';
  return null;
}
const publicUser = ({ id, username, name, role }) => ({ id, username, name, role });
export function createApp(db, origin = process.env.APP_ORIGIN || 'http://127.0.0.1:5173', { previewGmLogin = false } = {}) {
  const metricsInstance = randomBytes(8).toString('hex');
  let requestCount = 0;
  const attempts = new Map();
  const gameEvents = createGameEvents(db);
  const dummyHash = hashPassword(randomBytes(32).toString('hex'));
  const allowedOrigins = new Set([origin]);
  if (!process.env.APP_ORIGIN && origin === 'http://127.0.0.1:5173') allowedOrigins.add('http://localhost:5173');
  return createServer(async (req, res) => {
    requestCount++;
    const started = performance.now();
    res.once('finish', () => {
      if (process.env.DND_METRICS === '1') console.log(JSON.stringify({
        event: 'api_request', instance: metricsInstance, requestCount, method: req.method,
        route: routeOf(req.url),
        status: res.statusCode, durationMs: Math.round(performance.now() - started),
        database: db.metrics?.(),
      }));
      // Firestore notifies every instance after commit, including scripts.
      // SQLite-only stores use this local signal instead.
      if (!db.watchChanges && req.method === 'POST' && res.statusCode >= 200 && res.statusCode < 300) gameEvents.publish();
    });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    let respond;
    let requestBody;
    // Reserve once per HTTP request, even when Firestore retries execute().
    let loginAttempt;
    let loginSucceeded = false;
    // Do not report success (or send cookies) until Firestore commits.
    const send = (status, data) => { respond = () => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(data)); }; };
    const cookie = (value, age) => res.setHeader('Set-Cookie', `session=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
    const startSession = (account, previousToken, now) => {
      db.prepare('DELETE FROM sessions WHERE token = ? OR expires <= ?').run(digest(previousToken), now);
      const session = randomBytes(32).toString('hex');
      const maxAge = 8 * 60 * 60;
      db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(digest(session), account.id, now + maxAge * 1000);
      cookie(session, maxAge);
      return send(200, { user: publicUser(account) });
    };
    const execute = async () => {
      respond = undefined;
      loginSucceeded = false;
      res.removeHeader('Set-Cookie');
      const path = new URL(req.url, 'http://localhost').pathname;
      if (!['GET', 'POST'].includes(req.method)) return send(405, { error: 'Niedozwolona metoda.' });
      if (req.method === 'POST' && !allowedOrigins.has(req.headers.origin)) return send(403, { error: 'Niedozwolone źródło żądania.' });
      let body = {};
      if (req.method === 'POST' && requestBody !== undefined) body = structuredClone(requestBody);
      else if (req.method === 'POST') {
        if (!req.headers['content-type']?.startsWith('application/json')) return send(415, { error: 'Wymagany format JSON.' });
        // Vercel Functions pre-parse JSON requests and consume the request stream.
        // Support that form as well as the raw Node HTTP stream used locally.
        if (req.body !== undefined) {
          const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
          if (Buffer.byteLength(raw, 'utf8') > 65536) return send(413, { error: 'Za duże żądanie.' });
          try { body = typeof req.body === 'string' ? JSON.parse(raw) : req.body; }
          catch { return send(400, { error: 'Niepoprawne dane.' }); }
        } else {
          const chunks = [];
          let bodySize = 0;
          for await (const chunk of req) {
            const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            bodySize += buffer.length;
            if (bodySize > 65536) return send(413, { error: 'Za duże żądanie.' });
            chunks.push(buffer);
          }
          try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
          catch { return send(400, { error: 'Niepoprawne dane.' }); }
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: 'Niepoprawne dane.' });
        // The incoming stream can be consumed only once; transaction retries
        // must validate the same request against the latest committed state.
        requestBody = structuredClone(body);
      }
      const token = req.headers.cookie?.split(';').map(v => v.trim()).find(v => v.startsWith('session='))?.slice(8) || '';
      if (path === '/api/preview-login') {
        if (!previewGmLogin || req.method !== 'POST') return send(404, { error: 'Nie znaleziono tej strony.' });
        const now = Date.now();
        const account = consumePreviewGmLink(db, origin, body.token, now);
        if (!account) return send(401, { error: 'Link wygasł lub został już użyty.' });
        return startSession(account, token, now);
      }
      const user = db.prepare('SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id WHERE token = ? AND expires > ?').get(digest(token), Date.now());
      if (path === '/api/login' && req.method === 'POST') {
        const ip = req.socket.remoteAddress;
        const now = Date.now();
        for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key);
        const attempt = attempts.get(ip) || { count: 0, until: now + 15 * 60 * 1000 };
        if (!loginAttempt) {
          if (attempt.count >= 10) return send(429, { error: 'Za dużo prób. Spróbuj ponownie za 15 minut.' });
          attempt.count++; attempts.set(ip, attempt); loginAttempt = attempt;
        }
        if (typeof body.username !== 'string' || typeof body.password !== 'string' || body.password.length > 128) return send(400, { error: 'Podaj login i hasło.' });
        const found = db.prepare('SELECT * FROM users WHERE username = ?').get(body.username.trim().toLowerCase());
        const valid = await verifyPassword(body.password, found?.password || await dummyHash);
        if (!found || !valid) return send(401, { error: 'Nieprawidłowy login lub hasło.' });
        loginSucceeded = true;
        return startSession(found, token, now);
      }
      if (!user) return send(401, { error: 'Zaloguj się, aby kontynuować.' });
      if (path === '/api/sync/events' && req.method === 'GET') {
        const session = db.prepare('SELECT expires FROM sessions WHERE token = ?').get(digest(token));
        const client = { userId: user.id, token: digest(token), expiresAt: session.expires };
        respond = () => gameEvents.subscribe(req, res, client);
        return;
      }
      const snapshotRoute = path.match(/^\/api\/games\/([1-9]\d*)\/snapshot$/);
      if (snapshotRoute && req.method === 'GET') {
        let status, snapshot, items, armors;
        handleGames(db, user, `/api/games/${snapshotRoute[1]}`, 'GET', {}, (code, data) => { status = code; snapshot = data; });
        if (status !== 200) return send(status, snapshot);
        handleItems(db, user, '/api/items', 'GET', {}, (_code, data) => { items = data.items; });
        handleArmors(db, user, '/api/armors', 'GET', {}, (_code, data) => { armors = data.armors; });
        return send(200, { ...snapshot, items, armors });
      }
      if (handleAdvancement(db, user, path, req.method, body, send)) return;
      if (handleWeapons(db, user, path, req.method, body, send)) return;
      if (handleOriginFeats(db, user, path, req.method, body, send)) return;
      if (handleArmors(db, user, path, req.method, body, send)) return;
      const eventsRoute = path.match(/^\/api\/games\/([1-9]\d*)\/events$/);
      if (eventsRoute && req.method === 'GET') {
        const gameId = Number(eventsRoute[1]);
        if (user.role !== 'gm' || !db.prepare('SELECT id FROM games WHERE id = ? AND gm_id = ?').get(gameId, user.id)) return send(404, { error: 'Nie znaleziono gry.' });
        const client = { gameId, userId: user.id, token: digest(token) };
        client.fingerprint = gameEvents.fingerprint(client);
        respond = () => gameEvents.subscribe(req, res, client);
        return;
      }
      if (path === '/api/me' && req.method === 'GET') return send(200, { user: publicUser(user) });
      if (path === '/api/logout' && req.method === 'POST') {
        db.prepare('DELETE FROM sessions WHERE token = ?').run(digest(token)); cookie('', 0); return send(200, { ok: true });
      }
      if (handleGameSessions(db, user, path, req.method, body, send)) return;
      if (handleMonsters(db, user, path, req.method, body, send)) return;
      if (handleBattles(db, user, path, req.method, body, send)) return;
      if (handleSpellResources(db, user, path, req.method, body, send)) return;
      if (handleGames(db, user, path, req.method, body, send)) return;
      if (handleItems(db, user, path, req.method, body, send)) return;
      if (handleStatistics(db, user, path, req.method, body, send)) return;
      if (path === '/api/characters' && req.method === 'POST') {
        if (!['player', 'gm'].includes(user.role)) return send(403, { error: 'Administrator tworzy postacie w panelu administracji.' });
        if (body.userId !== undefined && body.userId !== user.id) return send(403, { error: 'Możesz tworzyć postacie tylko na swoim koncie.' });
        if (user.role === 'player' && body.level !== 1) return send(400, { error: 'Gracz może utworzyć postać tylko na poziomie 1.' });
        const character = { ...body, userId: user.id };
        const validationError = characterError(character);
        if (validationError) return send(400, { error: validationError });
        const { name, characterClass, level, species, background, subclass } = character;
        const weaponMastery = body.weaponMastery ?? [];
        if (!weaponMasteryChoicesValid({ class: characterClass, level }, weaponMastery)) return send(400, { error: 'Wybierz poprawne bronie do Weapon Mastery.' });
        if (!fightingStyleChoicesValid({ class: characterClass, level }, body.fightingStyle ?? '')) return send(400, { error: 'Wybierz poprawny atut Fighting Style.' });
        const result = db.prepare('INSERT INTO characters (user_id, name, class, level, species, background, subclass) VALUES (?, ?, ?, ?, ?, ?, ?)').run(user.id, name.trim(), characterClass, level, species, background, subclass);
        const stats = emptyStatistics();
        stats.choices = { weaponMastery, fightingStyle: body.fightingStyle ?? '' };
          if (characterClass.includes('Fighter')) stats.fighterChoices = { styleLevel: level };
        db.prepare('INSERT INTO character_statistics (character_id, data) VALUES (?, ?)').run(Number(result.lastInsertRowid), JSON.stringify(stats));
        return send(201, { id: Number(result.lastInsertRowid) });
      }
      if (path === '/api/characters' && req.method === 'GET') return send(200, { characters: db.prepare(`
        SELECT c.id, c.name, c.class, c.level, c.species, c.background, c.subclass, g.name AS gameName,
          EXISTS(SELECT 1 FROM character_advancements a WHERE a.character_id=c.id AND json_extract(a.data, '$.status')='pending') AS pendingAdvancement,
          s.id AS activeSessionId, CASE WHEN p.member_id IS NOT NULL THEN 1 ELSE 0 END AS participating
        FROM characters c
        LEFT JOIN game_members m ON m.character_id = c.id AND m.status = 'accepted'
        LEFT JOIN games g ON g.id = m.game_id
        LEFT JOIN game_sessions s ON s.game_id = g.id AND s.ended_at IS NULL
        LEFT JOIN session_participants p ON p.session_id = s.id AND p.member_id = m.id
        WHERE c.user_id = ?`).all(user.id).map(({ pendingAdvancement, ...character }) => pendingAdvancement ? { ...character, pendingAdvancement } : character) });
      const recipientsRoute = path.match(/^\/api\/characters\/([1-9]\d*)\/recipients$/);
      if (recipientsRoute && req.method === 'GET') {
        const characterId = Number(recipientsRoute[1]);
        if (!db.prepare('SELECT id FROM characters WHERE id = ? AND user_id = ?').get(characterId, user.id)) return send(404, { error: 'Nie znaleziono postaci.' });
        return send(200, { characters: db.prepare('SELECT id, name FROM characters WHERE id != ? ORDER BY name, id').all(characterId) });
      }
      const inventoryRoute = path.match(/^\/api\/characters\/([1-9]\d*)\/inventory(?:\/([1-9]\d*)\/(equip|unequip|delete|transfer))?$/);
      if (inventoryRoute) {
        const [, rawCharacterId, rawItemId, action] = inventoryRoute;
        const characterId = Number(rawCharacterId);
        if (!db.prepare('SELECT id FROM characters WHERE id = ? AND user_id = ?').get(characterId, user.id)) return send(404, { error: 'Nie znaleziono postaci.' });
        if (!action && req.method === 'GET') {
          const items = db.prepare(`SELECT i.id, i.name, i.description, i.quantity, i.slot, i.equipped, i.grip, i.weight, i.cost, COALESCE(i.source_id, c.source_id) AS sourceId,
            i.armor_id AS armorId, a.category AS armorCategory,
            w.id AS weaponId, w.category AS weaponCategory, w.type AS weaponType, w.damage AS weaponDamage, w.damage_type AS weaponDamageType,
            w.range AS weaponRange, w.properties AS weaponProperties, w.mastery AS weaponMastery
            FROM character_items i LEFT JOIN weapon_catalog w ON w.id = i.weapon_id
            LEFT JOIN armor_catalog a ON a.id = i.armor_id
            LEFT JOIN item_catalog c ON c.id = i.catalog_item_id
            WHERE i.character_id = ? ORDER BY i.id DESC`).all(characterId);
          return send(200, { ...(inActiveCombat(db, characterId) && { inCombat: true }), items: items.map(item => ({
            id: item.id, name: item.name, description: item.description, quantity: item.quantity,
            slot: item.slot, equipped: item.equipped, quantityUnit: itemDefinition(item.sourceId)?.quantityUnit,
            ...(item.weight !== null || item.cost ? { weight: item.weight, cost: item.cost } : {}),
            ...(item.armorId ? { armor: { id: item.armorId, category: item.armorCategory } } : {}),
            ...(item.weaponId ? { grip: item.grip, weapon: {
              id: item.weaponId, category: item.weaponCategory, type: item.weaponType, damage: item.weaponDamage,
              damageType: item.weaponDamageType, range: item.weaponRange,
              properties: JSON.parse(item.weaponProperties), mastery: item.weaponMastery,
              extraDamage: itemDefinition(item.sourceId)?.extraDamage,
            } } : {}),
          })) });
        }
        if (action && req.method === 'POST') {
          const itemId = Number(rawItemId);
          const item = db.prepare('SELECT id FROM character_items WHERE id = ? AND character_id = ?').get(itemId, characterId);
          if (!item) return send(404, { error: 'Nie znaleziono przedmiotu.' });
          if (inActiveCombat(db, characterId)) return send(409, { error: 'W trakcie walki zmieniaj noszony ekwipunek w panelu swojej tury.' });
          if (action === 'transfer') {
            const { recipientId, quantity } = body;
            if (!Number.isSafeInteger(recipientId) || recipientId === characterId || !Number.isInteger(quantity) || quantity < 1 || quantity > 9999) return send(400, { error: 'Wybierz inną postać i podaj poprawną ilość w liczbach całkowitych.' });
            db.exec('BEGIN IMMEDIATE');
            try {
              const source = db.prepare('SELECT * FROM character_items WHERE id = ? AND character_id = ?').get(itemId, characterId);
              if (!source || source.equipped || quantity > source.quantity) {
                db.exec('ROLLBACK');
                return send(409, { error: 'Przedmiot musi być w plecaku w wybranej ilości. Odśwież ekwipunek.' });
              }
              if (!db.prepare('SELECT id FROM characters WHERE id = ?').get(recipientId)) {
                db.exec('ROLLBACK');
                return send(404, { error: 'Postać odbiorcy już nie istnieje.' });
              }
              if (quantity === source.quantity) {
                db.prepare('UPDATE character_items SET character_id = ? WHERE id = ?').run(recipientId, itemId);
              } else {
                db.prepare('UPDATE character_items SET quantity = quantity - ? WHERE id = ?').run(quantity, itemId);
                db.prepare(`INSERT INTO character_items (character_id, name, description, quantity, slot, equipped, weapon_id, armor_id, grip, weight, cost, source_id, catalog_item_id)
                  VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`).run(recipientId, source.name, source.description, quantity, source.slot, source.weapon_id, source.armor_id, source.grip, source.weight, source.cost, source.source_id, source.catalog_item_id);
              }
              db.exec('COMMIT');
            } catch (error) { db.exec('ROLLBACK'); throw error; }
          }
          if (action === 'delete') db.prepare('DELETE FROM character_items WHERE id = ? AND character_id = ?').run(itemId, characterId);
          if (action === 'equip' || action === 'unequip') {
            let plan;
            try { plan = planEquipmentChange(db, characterId, { ...body, itemId, change: action }); }
            catch (error) { return send(400, { error: ruleMessage(error) }); }
            db.exec('SAVEPOINT inventory_equipment');
            try {
              applyEquipmentChange(db, plan);
              if (action === 'equip' && plan.item.armorCategory && plan.item.armorCategory !== 'shield') characterTimedEffects(db, characterId);
              db.exec('RELEASE inventory_equipment');
            } catch (error) { db.exec('ROLLBACK TO inventory_equipment; RELEASE inventory_equipment'); throw error; }
          }
          return send(200, { ok: true });
        }
        return send(405, { error: 'Niedozwolona metoda.' });
      }
      if (path.startsWith('/api/admin/')) {
        if (user.role !== 'admin') return send(403, { error: 'Dostęp tylko dla administratora.' });
        const target = path.match(/^\/api\/admin\/(players|characters)\/([1-9]\d*)\/(update|delete)$/);
        if (target && req.method === 'POST') {
          const [, kind, rawId, action] = target;
          const id = Number(rawId);
          if (!Number.isSafeInteger(id)) return send(400, { error: 'Niepoprawny identyfikator.' });
          const record = kind === 'players'
            ? db.prepare("SELECT id FROM users WHERE id = ? AND role IN ('player', 'gm')").get(id)
            : db.prepare('SELECT id FROM characters WHERE id = ?').get(id);
          if (!record) return send(404, { error: 'Nie znaleziono zasobu.' });
          if (action === 'delete') {
            const fighting = kind === 'players' ? accountInBattle(db, id)
              : inActiveCombat(db, id) ? 'Ta postać bierze udział w trwającej walce. Najpierw zakończcie walkę.' : null;
            if (fighting) return send(409, { error: fighting });
            if (kind === 'players') {
              db.exec('BEGIN');
              try {
                db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
                db.prepare('DELETE FROM characters WHERE user_id = ?').run(id);
                db.prepare('DELETE FROM users WHERE id = ?').run(id);
                db.exec('COMMIT');
              } catch (error) { db.exec('ROLLBACK'); throw error; }
            } else db.prepare('DELETE FROM characters WHERE id = ?').run(id);
            return send(200, { ok: true });
          }
          if (kind === 'players') {
            const { name, password } = body;
            const username = typeof body.username === 'string' ? body.username.toLowerCase() : body.username;
            if (typeof username !== 'string' || !/^[a-z0-9._-]{3,40}$/.test(username) || typeof name !== 'string' || !name.trim() || name.length > 80 || (password !== undefined && (typeof password !== 'string' || (password !== '' && (password.length < 6 || password.length > 128))))) return send(400, { error: 'Podaj poprawny login, imię (do 80 znaków) i opcjonalne hasło (6–128 znaków).' });
            const hashed = password ? await hashPassword(password) : null;
            try {
              db.exec('BEGIN');
              db.prepare('UPDATE users SET username = ?, name = ?, password = COALESCE(?, password) WHERE id = ?').run(username, name.trim(), hashed, id);
              if (hashed) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
              db.exec('COMMIT');
            } catch (error) {
              db.exec('ROLLBACK');
              if (error.errcode === 2067 || String(error.code).includes('CONSTRAINT')) return send(409, { error: 'Ten login jest już zajęty.' });
              throw error;
            }
          } else {
            const { userId, name, characterClass, level, species, background, subclass } = body;
            const validationError = characterError(body);
            if (validationError) return send(400, { error: validationError });
          const weaponMastery = body.weaponMastery ?? [];
          if (!weaponMasteryChoicesValid({ class: characterClass, level }, weaponMastery)) return send(400, { error: 'Wybierz poprawne bronie do Weapon Mastery.' });
          if (!fightingStyleChoicesValid({ class: characterClass, level }, body.fightingStyle ?? '')) return send(400, { error: 'Wybierz poprawny atut Fighting Style.' });
            if (!db.prepare("SELECT id FROM users WHERE id = ? AND role IN ('player', 'gm')").get(userId)) return send(400, { error: 'Nie znaleziono gracza.' });
            // The battle keeps its own copy of the owner, class and level.
            if (inActiveCombat(db, id)) {
              const current = db.prepare('SELECT * FROM characters WHERE id = ?').get(id);
              if (current.user_id !== userId || current.class !== characterClass || current.level !== level || current.species !== species
                || current.background !== background || current.subclass !== subclass) return send(409, { error: 'Ta postać bierze udział w trwającej walce. Teraz możesz zmienić tylko jej imię.' });
            }
            db.prepare('DELETE FROM game_members WHERE character_id = ? AND EXISTS (SELECT 1 FROM characters WHERE id = ? AND user_id != ?)').run(id, id, userId);
            const priorCharacter = db.prepare('SELECT class, level FROM characters WHERE id = ?').get(id);
            if (priorCharacter?.class.includes('Fighter')) {
              const storedStats = db.prepare('SELECT data FROM character_statistics WHERE character_id = ?').get(id);
              if (storedStats) {
                const stats = JSON.parse(storedStats.data);
                if (!stats.fighterChoices) {
                  stats.fighterChoices = { styleLevel: priorCharacter.level };
                  db.prepare('UPDATE character_statistics SET data = ? WHERE character_id = ?').run(JSON.stringify(stats), id);
                }
              }
            }
            db.prepare('UPDATE characters SET user_id = ?, name = ?, class = ?, level = ?, species = ?, background = ?, subclass = ? WHERE id = ?').run(userId, name.trim(), characterClass, level, species, background, subclass, id);
          }
          return send(200, { ok: true });
        }
        if (path === '/api/admin/characters' && req.method === 'GET') return send(200, { characters: db.prepare('SELECT id, user_id AS userId, name, class, level, species, background, subclass FROM characters ORDER BY id DESC').all() });
        if (path === '/api/admin/gms' && req.method === 'GET') return send(200, { players: db.prepare("SELECT id, username, name, role FROM users WHERE role = 'gm' ORDER BY id DESC").all() });
        if (path === '/api/admin/players' && req.method === 'GET') return send(200, { players: db.prepare("SELECT id, username, name, role FROM users WHERE role = 'player' ORDER BY id DESC").all() });
        if (path === '/api/admin/players' && req.method === 'POST') {
          const { name, password, role = 'player' } = body;
          const username = typeof body.username === 'string' ? body.username.toLowerCase() : body.username;
          if (!['player', 'gm'].includes(role)) return send(400, { error: 'Wybierz konto gracza lub GM.' });
          if (typeof username !== 'string' || !/^[a-z0-9._-]{3,40}$/.test(username) || typeof name !== 'string' || !name.trim() || name.length > 80 || typeof password !== 'string' || password.length < 6 || password.length > 128) return send(400, { error: 'Login: 3–40 znaków a-z, 0-9, . _ -. Imię: 1–80 znaków. Hasło: 6–128 znaków.' });
          if (db.prepare('SELECT id FROM users WHERE username = ?').get(username)) return send(409, { error: 'Ten login jest już zajęty.' });
          const hashed = await hashPassword(password);
          try {
            const result = db.prepare("INSERT INTO users (username, name, password, role) VALUES (?, ?, ?, ?)").run(username, name.trim(), hashed, role);
            return send(201, { user: { id: Number(result.lastInsertRowid), username, name: name.trim(), role } });
          } catch (error) { if (String(error.code).includes('CONSTRAINT')) return send(409, { error: 'Ten login jest już zajęty.' }); throw error; }
        }
        if (path === '/api/admin/characters' && req.method === 'POST') {
          const { userId, name, characterClass, level, species, background, subclass } = body;
            const validationError = characterError(body);
            if (validationError) return send(400, { error: validationError });
          const weaponMastery = body.weaponMastery ?? [];
          if (!weaponMasteryChoicesValid({ class: characterClass, level }, weaponMastery)) return send(400, { error: 'Wybierz poprawne bronie do Weapon Mastery.' });
          if (!db.prepare("SELECT id FROM users WHERE id = ? AND role IN ('player', 'gm')").get(userId)) return send(400, { error: 'Nie znaleziono gracza.' });
          const result = db.prepare('INSERT INTO characters (user_id, name, class, level, species, background, subclass) VALUES (?, ?, ?, ?, ?, ?, ?)').run(userId, name.trim(), characterClass, level, species, background, subclass);
          const stats = emptyStatistics();
          stats.choices = { weaponMastery, fightingStyle: body.fightingStyle ?? '' };
          if (characterClass.includes('Fighter')) stats.fighterChoices = { styleLevel: level };
          db.prepare('INSERT INTO character_statistics (character_id, data) VALUES (?, ?)').run(Number(result.lastInsertRowid), JSON.stringify(stats));
          return send(201, { ok: true });
        }
      }
      send(404, { error: 'Nie znaleziono zasobu.' });
    };
    try {
      if (db.run) await db.run(execute);
      else await execute();
      if (loginSucceeded && loginAttempt) {
        const ip = req.socket.remoteAddress;
        loginAttempt.count--;
        if (!loginAttempt.count && attempts.get(ip) === loginAttempt) attempts.delete(ip);
      }
      respond?.();
    } catch (error) {
      const refused = error instanceof RuleError;
      const requestId = randomBytes(4).toString('hex');
      if (!refused) logError('api_error', error, { requestId, method: req.method, route: routeOf(req.url) });
      if (!res.headersSent) {
        res.removeHeader('Set-Cookie');
        if (refused) send(409, { error: error.message });
        else {
          // A defect will fail again; an unavailable database usually recovers.
          const defect = !db.run || error instanceof TypeError || error instanceof RangeError || error instanceof ReferenceError || error?.code === 'ERR_SQLITE_ERROR';
          const advice = req.method === 'GET' ? 'Spróbuj ponownie za chwilę.' : 'Sprawdź, czy zmiana została zapisana, zanim spróbujesz ponownie.';
          send(defect ? 500 : 503, { error: `Błąd serwera. ${advice} Kod zgłoszenia: ${requestId}.`, requestId });
        }
        respond();
      }
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = await openFirestoreDatabase();
  createApp(db).listen(Number(process.env.PORT || 3001), '127.0.0.1', () => console.log('API: http://127.0.0.1:' + (process.env.PORT || 3001)));
}
