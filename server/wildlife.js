// Each successive 30 m annulus has more animals per square meter.
const rings = [
  { count: 0, bears: 0 },
  { count: 4, bears: 0 },
  { count: 10, bears: 0 },
  { count: 21, bears: 7 },
  { count: 36, bears: 27 },
];
export const mapTier = rings.length;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function spawnAnimals(trees, random = Math.random) {
  const animals = [];
  for (const [index, ring] of rings.entries()) {
    const inner = index * 30 + 3;
    const outer = index * 30 + 27;
    let bears = ring.bears;
    for (let i = 0; i < ring.count; i++) {
      const bear = random() < bears / (ring.count - i);
      if (bear) bears--;
      for (let attempt = 0; attempt < 100; attempt++) {
        const angle = random() * 2 * Math.PI;
        const radius = Math.sqrt(inner ** 2 + random() * (outer ** 2 - inner ** 2));
        const home = { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius };
        if (animals.some(a => distance(a, home) < 12) || trees.some(t => distance(t, home) < 2)) continue;
        animals.push({
          id: animals.length, kind: bear ? 'bear' : 'wolf', ...home, home, nextHit: 0,
        });
        break;
      }
    }
  }
  return animals;
}

// Both species are slower than a running player. Retreating past the
// territory boundary breaks pursuit, even if another player stays nearby.
export function stepAnimals(animals, players, now, delta) {
  let damaged = false;
  for (const animal of animals) {
    const bear = animal.kind === 'bear';
    const limit = bear ? 90 : 30;
    let nearest = 10;
    let target;
    for (const player of players) {
      if (!player.health || Math.hypot(player.x, player.z) < limit) continue;
      const d = distance(animal, player);
      if (d < nearest && distance(animal.home, player) <= 15) {
        nearest = d;
        target = player;
      }
    }
    animal.target = target?.id;
    if (target && nearest <= (bear ? 2 : 1.5)) {
      if (now >= animal.nextHit) {
        target.health = Math.max(0, target.health - (bear ? 25 : 10));
        animal.nextHit = now + 1500;
        damaged = true;
      }
      continue;
    }
    const goal = target ?? animal.home;
    const d = distance(goal, animal);
    if (!d) continue;
    const fraction = Math.min(1, delta * (bear ? 3.3 : 4.3) / d);
    animal.x += (goal.x - animal.x) * fraction;
    animal.z += (goal.z - animal.z) * fraction;
    // A straight chase between two points in a ring can cut across its inner edge.
    const radius = Math.hypot(animal.x, animal.z);
    if (radius < limit) {
      animal.x *= limit / radius;
      animal.z *= limit / radius;
    }
  }
  return damaged;
}

export function nearbyAnimals(animals, player) {
  return animals.filter(a => distance(a, player) < 18)
    .map(({ id, kind, x, z, target }) => ({ id, kind, x, z, chasing: target === player.id }));
}

// One roaming deer per session. Missed checks never queue up additional hunts.
export class NightHunt {
  deer = null;
  lastCheck = 0;

  escape(id) {
    if (this.deer?.target === id) {
      this.deer.target = undefined;
      this.deer.remaining = 16;
    }
  }

  step(players, now, delta, nightStart, safeRadius, trees, ponds, gentle = false, edge = mapTier * 30) {
    if (nightStart === null) {
      this.deer = null;
      return false;
    }
    if (gentle) {
      // Even a group staying by the fire gets to meet the deer.
      const time = (now - nightStart) / 1000;
      this.deer = {
        id: -1, kind: 'deer', gentle: true,
        x: 6 * Math.sin(time * 0.22), z: -6 + Math.cos(time * 0.22),
      };
      return false;
    }
    if (this.deer?.gentle) this.deer = null;
    const check = nightStart + Math.floor((now - nightStart) / 15000) * 15000;
    if (check > nightStart && check > this.lastCheck) {
      this.lastCheck = check;
      if (!this.deer) {
        const exposed = players.filter(p => p.health && p.exposed);
        if (exposed.length) {
          const target = exposed[Math.floor(Math.random() * exposed.length)];
          this.deer = spawnDeer(target, safeRadius, trees, ponds, edge);
          return false;
        }
      }
    }
    const deer = this.deer;
    if (!deer) return false;
    const target = players.find(p => p.id === deer.target && p.health && p.exposed);
    if (!target) {
      if (deer.target !== undefined) this.escape(deer.target);
      const stride = Math.min(deer.remaining, delta * 8);
      const radius = Math.hypot(deer.x, deer.z);
      deer.x += (radius ? deer.x / radius : 1) * stride;
      deer.z += (radius ? deer.z / radius : 0) * stride;
      deer.remaining -= stride;
      if (!deer.remaining) this.deer = null;
      return false;
    }

    const d = distance(deer, target);
    if (d <= 1.6) {
      if (now < deer.nextHit) return false;
      target.health = Math.max(0, target.health - 20);
      deer.nextHit = now + 1500;
      if (!target.health) this.escape(target.id);
      return true;
    }
    const fraction = Math.min(1, delta * 6 / d);
    deer.x += (target.x - deer.x) * fraction;
    deer.z += (target.z - deer.z) * fraction;
    const radius = Math.hypot(deer.x, deer.z);
    if (radius < safeRadius) {
      deer.x *= safeRadius / radius;
      deer.z *= safeRadius / radius;
    }
    return false;
  }
}

function spawnDeer(target, safeRadius, trees, ponds, edge) {
  // Prefer the forest side so the route back to camp stays open.
  const outward = Math.atan2(target.z, target.x);
  const deer = { id: -1, kind: 'deer', target: target.id, nextHit: 0 };
  for (let i = 0; i < 24; i++) {
    const angle = outward + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / 12;
    const point = { x: target.x + 10 * Math.cos(angle), z: target.z + 10 * Math.sin(angle) };
    const radius = Math.hypot(point.x, point.z);
    if (radius <= safeRadius || radius > edge) continue;
    Object.assign(deer, point);
    if (!trees.some(t => distance(t, point) < 1) &&
        !ponds.some(p => distance(p, point) < p.radius + 0.5)) break;
  }
  return deer;
}
