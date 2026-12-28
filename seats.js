// Sayt qaytargan poyezdlar ro‘yxatidan kuzatuvga mos bo‘sh joylarni topadi (sahifa chizilishini kutmaydi)
const CAR = { plaskart: /pla(s|ts|tz|c)kart/i, kupe: /kupe/i, sv: /^sv$|lyuks/i, 'o.rindiq': /rindiq/i };
const SEATED = ['ekonom', 'biznes', 'vip'];
const price = t => +t.tariff || 0;

function carSeats(car, cfg, levels) {
  const tariffs = car.tariffs || [];
  if (CAR['o.rindiq'].test(car.type)) {
    // O‘rindiqli vagonda har bir tarifning o‘z joy soni bor
    let list = tariffs;
    if (SEATED.includes(cfg.cls)) {
      list = levels.length > 1
        ? list.filter(t => price(t) === levels[cfg.cls === 'ekonom' ? 0 : cfg.cls === 'biznes' ? 1 : levels.length - 1])
        : list.filter(t => String(t.classServiceType).startsWith(cfg.cls === 'ekonom' ? '2' : '1'));
    }
    if (cfg.max) list = list.filter(t => price(t) <= cfg.max);
    return list.reduce((s, t) => s + (+t.freeSeats || 0), 0);
  }
  // Plaskart/kupe/SV: tarifdagi freeSeats 0 keladi, haqiqiy son vagonning o‘zida
  if (cfg.max && tariffs.length && Math.min(...tariffs.map(price)) > cfg.max) return 0;
  const d = car.seatDetail || {};
  if (cfg.berth === 'low') return (+d.down || 0) + (+d.lateralDn || 0);
  if (cfg.berth === 'up') return (+d.up || 0) + (+d.lateralUp || 0);
  return +car.freeSeats || 0;
}

export function findSeats(trains, cfg) {
  const want = String(cfg.train || '').trim().toUpperCase();
  const date = cfg.date ? String(cfg.date).split('-').reverse().join('.') : '';
  const need = cfg.part ? 1 : +cfg.n || 1;
  const found = [];
  for (const t of trains || []) {
    if (date && !String(t.departureDate).startsWith(date)) continue;
    if (want && !String(t.number).toUpperCase().includes(want)) continue;
    if (cfg.kind && !new RegExp(cfg.kind, 'i').test(`${t.type} ${t.brand}`)) continue;
    const cars = t.cars || [];
    const levels = [...new Set(cars.filter(c => CAR['o.rindiq'].test(c.type)).flatMap(c => (c.tariffs || []).map(price)))].sort((a, b) => a - b);
    const re = CAR[SEATED.includes(cfg.cls) ? 'o.rindiq' : cfg.cls];
    const list = cars.filter(c => !re || re.test(c.type))
      .map(c => ({ type: c.type, free: carSeats(c, cfg, levels) }))
      .filter(c => c.free > 0);
    const total = list.reduce((s, c) => s + c.free, 0);
    if (total >= need) found.push({ number: t.number, time: String(t.departureDate).slice(11), total, cars: list });
  }
  return found;
}

// Xabar faqat joy yangi chiqqanda yoki ko‘payganda beriladi (har tekshiruvda takrorlanmaydi)
export function newSeats(found, seen) {
  const fresh = [], next = {};
  for (const t of found) {
    next[t.number] = t.total;
    if (!(seen[t.number] >= t.total)) fresh.push(t);
  }
  return { fresh, next };
}

export const seatText = (list, route) => `Joy topildi!${route ? ` ${route}.` : ''} ` +
  list.slice(0, 3).map(t => `${t.number} (${t.time}): ${t.cars.map(c => `${c.type} ${c.free}`).join(', ')}`).join('; ') +
  (list.length > 3 ? ` va yana ${list.length - 3} ta poyezd` : '');
