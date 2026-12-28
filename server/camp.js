// Game time is measured in whole seconds since Start. Count actual nights
// separately from expedition progress so bonuses never skip a night event.
export const daySeconds = 180;
export const cycleSeconds = daySeconds + 90;
export const bench = { x: -2, z: 3.5, radius: 3 };
export const oven = { x: -3, z: -2 };
export const recipes = [
  { id: 'map', tier: 1, wood: 1 },
  { id: 'fishing_pole', tier: 1, wood: 2 },
  { id: 'bandage', tier: 1, wood: 1 },
  { id: 'wall', tier: 1, wood: 2, place: true },
  { id: 'trap', tier: 1, wood: 1, stone: 1, place: true },
  { id: 'garden', tier: 1, wood: 3, place: true },
  { id: 'shelter', tier: 1, wood: 4, place: true },
  { id: 'upgrade', tier: 1, wood: 3, stone: 1 },
  { id: 'bed', tier: 2, wood: 4 },
  { id: 'pickaxe', tier: 2, wood: 2, stone: 1 },
  { id: 'shovel', tier: 2, wood: 1, stone: 1 },
  { id: 'brick_oven', tier: 2, stone: 1, clay: 4 },
  { id: 'upgrade_3', tier: 2, wood: 4, stone: 2 },
  { id: 'spear', tier: 3, wood: 2, stone: 1 },
  { id: 'bow', tier: 3, wood: 3 },
  { id: 'arrows', tier: 3, wood: 1, stone: 1, count: 6 },
];

// Four logs per pine. Each upgrade costs another 2, 3, 4, then 5 whole trees.
const upgrades = [8, 20, 36, 56];
const milestones = [1, 3, 10, 25, 50, 75, 99];
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const radius = point => Math.hypot(point.x, point.z);

export class Camp {
  constructor(short = false) {
    this.short = short;
    this.fuel = 0;
    this.logs = 0;
    this.meals = 0;
    this.bandages = 2;
    this.gear = [];
    this.structures = [];
    this.nextStructure = 1;
    this.nights = 0;
    this.days = 0;
    this.rescued = 0;
    this.cooked = 0;
    this.chests = 0;
    this.milestone = 0;
    this.raiders = [];
    this.nextRaider = -2;
  }

  get tier() { return 1 + upgrades.filter(count => this.logs >= count).length; }
  get capacity() { return 270 + 45 * (this.tier - 1); }
  get ringRadius() { return 9 + this.tier; }
  get safeRadius() { return this.fuel ? this.ringRadius : 0; }
  get edge() { return 30 * this.tier; }
  get event() {
    if (!this.nights) return 'deer';
    return ['pack', 'rain', 'raid'][this.nights % 3];
  }
  get sheltered() { return this.structures.some(s => s.kind === 'shelter'); }
  get won() { return this.short ? this.nights >= 3 : this.days >= 99; }
  get chops() { return this.gear.includes('Iron axe') ? 2 : 3; }

  snapshot(bed) {
    return {
      fuel: this.fuel, capacity: this.capacity, logs: this.logs,
      nextTier: upgrades[this.tier - 1] ?? 0, chops: this.chops,
      meals: this.meals, bandages: this.bandages, gear: this.gear,
      structures: this.structures, sheltered: this.sheltered,
      short: this.short, nights: this.nights, days: this.days,
      gain: 1 + Number(bed) + this.rescued, milestone: this.milestone,
      rescued: this.rescued, cooked: this.cooked, chests: this.chests, event: this.event,
    };
  }

  safe(point) { return this.fuel > 0 && radius(point) <= this.safeRadius; }

  feed() {
    this.logs++;
    this.fuel = Math.min(this.capacity, this.fuel + 90);
  }

  cook(quality, baking) {
    this.meals += 2 + Math.floor(quality / 3) + Number(baking);
    if (this.gear.includes('Lucky creel')) this.meals++;
    this.cooked++;
  }

  eat(player) {
    if (!this.meals || (player.hunger === 100 && player.health === 100)) return false;
    this.meals--;
    player.hunger = Math.min(100, player.hunger + 60);
    player.health = Math.min(100, player.health + 10);
    return true;
  }

  // A clear annulus around the fixed furniture, with room to walk between builds.
  canPlace(point, obstacles) {
    return radius(point) >= 6 && radius(point) <= 11
      && this.structures.every(s => distance(point, s) >= 2.8)
      && obstacles.every(o => distance(point, o) >= (o.radius ?? 0) + 1.7);
  }

  place(kind, { x, z }) {
    const structure = { kind, id: this.nextStructure++, x, z };
    if (kind === 'wall') structure.hits = 4;
    this.structures.push(structure);
  }

  sunrise(bed) {
    const before = this.days;
    this.nights++;
    this.days = Math.min(99, before + 1 + this.rescued + Number(bed));
    this.milestone = milestones.findLast(day => day > before && day <= this.days) ?? 0;
    this.meals += 2 * this.structures.filter(s => s.kind === 'garden').length;
    this.raiders = [];
  }

  // Advance exactly one second, including the final second before dawn.
  tick(second, players) {
    const nightTime = (second - 1) % cycleSeconds + 1 - daySeconds;
    const rain = nightTime > 0 && this.event === 'rain' && !this.sheltered;
    for (const player of players) {
      if (!player.health) continue;
      if (second % 6 === 0 && player.hunger) player.hunger--;
      if (second < player.protectedUntil) continue;
      let damage = !player.hunger && second % 3 === 0 ? 1 : 0;
      if (nightTime > 0 && !this.safe(player)) {
        damage += !this.nights || this.gear.includes('Warm coats') ? 1 : 2;
      }
      player.health = Math.max(0, player.health - damage);
    }
    // The last second of fuel protects the group through that second.
    this.fuel = Math.max(0, this.fuel - (rain ? 2 : 1));
    if (nightTime > 0 && ['raid', 'pack'].includes(this.event)) {
      return this.advanceWolves(nightTime, players.filter(p => second >= (p.protectedUntil ?? 0)));
    }
    return false;
  }

  // Raids approach the fire from the north. Packs enter from the east
  // and hunt survivors. Both can be intercepted by camp defenses.
  advanceWolves(time, players) {
    const raid = this.event === 'raid';
    if (time === 10 || time === 45) {
      const side = time === 10 ? -1 : 1;
      this.raiders.push({
        id: this.nextRaider--, kind: 'wolf', x: raid ? side : 16,
        z: raid ? -16 : side, nextHit: 0, health: 2,
      });
    }
    let changed = false;
    for (const wolf of this.raiders) {
      const victim = players.filter(p => p.health && radius(p) <= 18)
        .sort((a, b) => distance(a, wolf) - distance(b, wolf))[0];
      wolf.target = victim && (!raid || distance(victim, wolf) <= 1.8) ? victim.id : undefined;
      const defense = this.structures.find(s =>
        (s.kind === 'trap' || s.kind === 'wall') && distance(wolf, s) <= 1.7);
      if (defense) {
        if (time < wolf.nextHit) continue;
        wolf.nextHit = time + 3;
        if (defense.kind === 'trap') wolf.health = 0;
        if (defense.kind === 'trap' || --defense.hits <= 0) {
          this.structures.splice(this.structures.indexOf(defense), 1);
        }
        changed = true;
      } else if (victim && distance(victim, wolf) <= 1.8) {
        if (time >= wolf.nextHit) {
          victim.health = Math.max(0, victim.health - 8);
          wolf.nextHit = time + 3;
        }
      } else if (raid && radius(wolf) <= 1.6) {
        this.fuel = Math.max(0, this.fuel - 60);
        wolf.health = 0;
        changed = true;
      } else {
        const goal = raid || !victim ? { x: 0, z: 0 } : victim;
        const fraction = Math.min(1, 1.1 / distance(wolf, goal));
        wolf.x += (goal.x - wolf.x) * fraction;
        wolf.z += (goal.z - wolf.z) * fraction;
      }
    }
    this.raiders = this.raiders.filter(w => w.health > 0);
    return changed;
  }
}
