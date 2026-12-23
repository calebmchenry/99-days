export const densities = { sparse: 6, normal: 12, dense: 18 };

export function generateTrees(tier, density, random = Math.random) {
  const target = densities[density] * tier ** 2;
  let best = [];
  // A few early placements can block the final tree in dense forests.
  for (let i = 0; i < 5 && best.length < target; i++) {
    const trees = scatter(tier, target, random);
    if (trees.length > best.length) best = trees;
  }
  return best;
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
