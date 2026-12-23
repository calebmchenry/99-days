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
