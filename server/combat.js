// Aim at torso height. Solve for the vertical launch velocity that puts
// the arrow through the dot, keeping horizontal travel at 16 m/s.
export function launch(peer, yaw, range) {
  const speed = 16;
  const gravity = 10;
  const y = peer.y + 1.2;
  const t = range / speed;
  return {
    x: peer.x, y, z: peer.z,
    vx: -Math.sin(yaw) * speed, vz: -Math.cos(yaw) * speed,
    vy: (0.85 - y) / t + gravity * t / 2, gravity,
  };
}

export function spearTarget(peer, yaw, animals) {
  let nearest = 3;
  let target;
  for (const animal of animals) {
    const dx = animal.x - peer.x;
    const dz = animal.z - peer.z;
    const d = Math.hypot(dx, dz);
    if (d <= nearest && -dx * Math.sin(yaw) - dz * Math.cos(yaw) >= d * 0.8) {
      nearest = d;
      target = animal;
    }
  }
  return target;
}

// Sample at most 16 cm apart even after a delayed timer tick.
export function advance(shot, until, animals, trees, rocks) {
  while (shot.age < until) {
    const t = shot.age = Math.min(until, shot.age + 0.01);
    const x = shot.x + shot.vx * t;
    const z = shot.z + shot.vz * t;
    const y = shot.y + shot.vy * t - shot.gravity * t * t / 2;
    const inside = (body, radius) => (x - body.x) ** 2 + (z - body.z) ** 2 <= radius ** 2;
    if (y <= 0 || (y < 2.8 && trees.some(tree => !tree.regrow && inside(tree, 0.3)))) return { hit: null };
    for (const rock of rocks) {
      const scale = rock.stone > 4 ? 1 : rock.stone > 2 ? 0.75 : 0.5;
      if (y <= 1.67 * scale && inside(rock, scale)) return { hit: null };
    }
    for (const animal of animals) {
      const height = { wolf: 1.3, bear: 1.9, deer: 3.1 }[animal.kind];
      if (y <= height && inside(animal, animal.kind === 'bear' ? 0.95 : 0.65)) return { hit: animal };
    }
  }
}
