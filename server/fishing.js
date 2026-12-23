// Species are ordered by quality. Each row gives percentages for one forest tier.
const species = ['Bluegill', 'Perch', 'Bass', 'Trout', 'Salmon', 'Sturgeon'];
const weights = [
  [60, 28, 10,  2,  0,  0],
  [35, 35, 20,  8,  2,  0],
  [15, 25, 32, 20,  7,  1],
  [ 5, 12, 25, 32, 21,  5],
  [ 0,  5, 12, 28, 35, 20],
];

export function rollFish(tier, random = Math.random) {
  let roll = random() * 100;
  for (const [index, weight] of weights[tier - 1].entries()) {
    roll -= weight;
    if (roll < 0) return { species: species[index], quality: index + 1 };
  }
}

export function generatePonds(tiers, obstacles, random = Math.random) {
  const ponds = [];
  for (let tier = 1; tier <= tiers; tier++) {
    const inner = Math.max(11, (tier - 1) * 30);
    const outer = tier * 30;
    let remaining = tier * 2;
    for (let attempt = 0; attempt < 500 && remaining; attempt++) {
      const angle = random() * Math.PI * 2;
      const radius = 3.5 + random() * 1.5;
      const distance = inner + radius + random() * (outer - inner - radius * 2);
      const x = Math.cos(angle) * distance;
      const z = Math.sin(angle) * distance;
      // Keep logs on dry ground and leave a walking path between banks.
      if (obstacles.some(t => Math.hypot(x - t.x, z - t.z) < radius + 2)) continue;
      if (ponds.some(p => Math.hypot(x - p.x, z - p.z) < radius + p.radius + 2)) continue;
      ponds.push({ x, z, radius, tier });
      remaining--;
    }
  }
  return ponds;
}

export function cast(ponds, player, x, z, time) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return;
  if (Math.hypot(player.x - x, player.z - z) > 9.01) return;
  const pond = ponds.find(p => Math.hypot(x - p.x, z - p.z) <= p.radius);
  if (!pond) return;
  return { x, z, pond, biteAt: time + 2000 + Math.random() * 4000 };
}
