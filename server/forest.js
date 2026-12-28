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

// Trees retain a stable index for the whole run, including while regrowing.
export function chop(tree, requiredHits, second, drops, elapsedMs, edge) {
  if (tree.regrow) return false;
  tree.hits = (tree.hits ?? 0) + 1;
  if (tree.hits < requiredHits) return true;
  delete tree.hits;
  tree.regrow = second + 540;
  for (let i = 0; i < 4; i++) {
    const angle = Math.PI / 2 * i;
    const x = tree.x + 0.85 * Math.cos(angle);
    const z = tree.z + 0.85 * Math.sin(angle);
    const scale = Math.min(1, (edge - 0.5) / Math.hypot(x, z));
    drops.push({
      id: drops.length, kind: 'wood', x: x * scale, z: z * scale,
      origin: { x: tree.x, z: tree.z, time: elapsedMs },
    });
  }
  return true;
}

export function plant(tree, second) {
  if (!tree.regrow || tree.planted) return false;
  tree.planted = true;
  tree.regrow = Math.min(tree.regrow, second + 45);
  return true;
}

export function grow(trees, second) {
  let changed = false;
  for (const tree of trees) {
    if (tree.regrow && second >= tree.regrow) {
      delete tree.regrow;
      delete tree.planted;
      changed = true;
    }
  }
  return changed;
}

// Reserve open ground before placing ponds and mineral deposits. Each new
// fire tier reveals a landmark, a lost rabbit and a smaller unmarked cache.
export function generateSites(trees, animals, random = Math.random) {
  const sites = [];
  const names = ['Pip', 'Maple', 'Moss', 'Clover'];
  const gear = ['Iron axe', 'Trail boots', 'Warm coats', 'Lucky creel'];
  for (let tier = 2; tier <= 5; tier++) {
    for (const kind of [tier % 2 ? 'tower' : 'cabin', 'rabbit', 'cache']) {
      const start = random() * Math.PI * 2;
      let best = -Infinity;
      let point;
      for (let i = 0; i < 160; i++) {
        const angle = start + i * 2.4;
        const radius = tier * 30 - 6 - i % 19;
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;
        const distance = other => Math.hypot(other.x - x, other.z - z);
        const space = Math.min(...trees.map(distance), ...animals.map(a => distance(a) - 3),
          ...sites.map(s => distance(s) - 10));
        if (space > best) {
          point = { x, z };
          best = space;
        }
        if (best > 5) break;
      }
      sites.push({
        ...point, tier, id: sites.length, kind,
        ...(kind === 'rabbit' ? { name: names[tier - 2] } :
          kind === 'cache' ? {} : { gear: gear[tier - 2] }),
      });
    }
  }
  return sites;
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
