export function generateTrees(tier, random = Math.random) {
  const target = 18 * tier ** 2;
  for (let i = 0; i < 5; i++) {
    const trees = scatter(tier, target, random);
    if (trees.length === target) return trees;
  }

  // If random placement repeatedly runs out of space, rotate evenly spaced
  // rings. Six trees per 11 m of radius keeps adjacent trunks at least 11 m apart.
  const trees = [];
  for (let ring = 1; trees.length < target; ring++) {
    const offset = random() * 2 * Math.PI;
    const count = Math.min(6 * ring, target - trees.length);
    for (let i = 0; i < count; i++) {
      const angle = offset + i * 2 * Math.PI / count;
      trees.push({ x: 11 * ring * Math.cos(angle), z: 11 * ring * Math.sin(angle) });
    }
  }
  return trees;
}

function scatter(tier, target, random) {
  const trees = [];
  // Leave room for the starting supplies and a circle of logs inside the fog.
  const outer = tier * 30 - 2;
  for (let attempt = 0; attempt < target * 200 && trees.length < target; attempt++) {
    const angle = random() * 2 * Math.PI;
    const radius = Math.sqrt(10 ** 2 + random() * (outer ** 2 - 10 ** 2));
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (trees.every(tree => Math.hypot(x - tree.x, z - tree.z) >= 10)) {
      trees.push({ x, z });
    }
  }
  return trees;
}

export function dropWood(trees, drops, owners, random = Math.random) {
  const pending = new Set();
  for (const item of drops) {
    if (item.kind === 'wood' && !owners.has(item.id)) pending.add(item.tree);
  }
  trees.forEach(({ x, z }, tree) => {
    if (pending.has(tree)) return;
    const count = 1 + Math.floor(random() * 3);
    const offset = random() * 2 * Math.PI;
    for (let i = 0; i < count; i++) {
      const angle = offset + i * 2 * Math.PI / count;
      drops.push({
        id: drops.length, kind: 'wood', tree,
        x: x + 1.2 * Math.cos(angle), z: z + 1.2 * Math.sin(angle),
      });
    }
  });
}

export function generateMounds(tiers, trees, ponds = [], random = Math.random) {
  return scatterDeposits(1, Math.min(2, tiers), trees, ponds, 'clay', random);
}

export function generateBoulders(tiers, trees, ponds, mounds, random = Math.random) {
  return scatterDeposits(2, tiers, [...trees, ...mounds], ponds, 'stone', random);
}

function scatterDeposits(first, last, obstacles, ponds, kind, random) {
  const deposits = [];
  for (let tier = first; tier <= last; tier++) {
    const inner = tier === 1 ? 9 : (tier - 1) * 30 + 2;
    const outer = tier * 30 - 2;
    let remaining = 4 * tier;
    for (let attempt = 0; attempt < 500 && remaining; attempt++) {
      const angle = random() * 2 * Math.PI;
      const radius = Math.sqrt(inner ** 2 + random() * (outer ** 2 - inner ** 2));
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const distance = other => Math.hypot(x - other.x, z - other.z);
      if (obstacles.some(other => distance(other) < 3)
          || ponds.some(pond => distance(pond) < pond.radius + 2)
          || deposits.some(other => distance(other) < 6)) continue;
      deposits.push({ id: deposits.length, x, z, [kind]: 6 });
      remaining--;
    }
  }
  return deposits;
}
