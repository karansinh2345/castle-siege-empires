/* =====================================================================
 * CASTLE SIEGE: EMPIRES
 * Core Engine — Structural Architecture Outline
 * ---------------------------------------------------------------------
 * This file is INTENTIONALLY skeletal. No game logic is implemented —
 * only class responsibilities, constructor shapes, and method
 * signatures, so we agree on the architecture before writing real code.
 *
 * DESIGN PHILOSOPHY
 * - Data-driven, not inheritance-driven: we do NOT create 8 subclasses
 *   of Unit (IndianElephant, RomanLegionnaire, ...). One generic Unit
 *   class is configured at spawn time from a civilization's JSON data
 *   (see civilizations-data.json). This keeps adding a 9th civilization
 *   or rebalancing an existing one a DATA change, not a CODE change.
 * - Civ-specific "flavor" (fire arrows, testudo, trampling elephants...)
 *   is implemented as an Ability/Trait system (Strategy pattern), not
 *   as special-case branches inside Unit. Each unit lists ability keys
 *   in its data; AbilityRegistry resolves those keys to effect handlers
 *   that hook into combat/update events.
 * - Two game loops live inside one Game state machine: a slow
 *   management loop (Stronghold-style: build, gather, upgrade) and a
 *   fast auto-battle loop (Grow Empire-style: lanes, waves, stats
 *   resolve automatically). Battlefield/CombatResolver only exist
 *   while state === 'BATTLE'.
 * ===================================================================== */
 
 
/* ---------------------------------------------------------------------
 * 1. GAME — top-level orchestrator & finite state machine
 * ------------------------------------------------------------------- */
class Game {
  constructor(canvasEl, config) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
 
    // Finite state machine: 'MENU' | 'CIV_SELECT' | 'BUILD_PHASE' |
    // 'BATTLE_PHASE' | 'VICTORY' | 'DEFEAT' | 'PAUSED'
    this.state = 'MENU';
 
    // Core subsystems (composition, not inheritance)
    this.eventBus = new EventBus();
    this.assetManager = new AssetManager();
    this.civRegistry = new CivilizationRegistry();     // loads civ JSON
    this.abilityRegistry = new AbilityRegistry();       // ability-key -> handler
    this.unitFactory = new UnitFactory(this.civRegistry, this.abilityRegistry);
    this.buildingFactory = new BuildingFactory(this.civRegistry);
 
    this.player = null;          // PlayerProfile (persistent progression)
    this.resourceManager = null; // ResourceManager (this run's economy)
    this.battlefield = null;     // only instantiated during BATTLE_PHASE
    this.waveManager = null;
    this.renderer = new Renderer(this.ctx);
    this.uiManager = new UIManager(this.eventBus);
 
    this._lastTimestamp = 0;
  }
 
  /** Boot sequence: load assets + civ JSON, restore PlayerProfile, show menu. */
  async init() { /* ... */ }
 
  /** Called once, starts requestAnimationFrame loop. */
  start() { /* ... */ }
 
  /** Master loop: computes dt, delegates to update()/render() per state. */
  _tick(timestamp) { /* ... */ }
 
  /** Routes to _updateBuildPhase / _updateBattlePhase based on this.state. */
  update(dt) { /* ... */ }
 
  render() { /* ... */ }
 
  // --- state transitions ---
  startNewRun(civId) { /* create ResourceManager, Battlefield seed, etc. */ }
  enterBuildPhase() { /* ... */ }
  enterBattlePhase(waveConfig) { /* instantiate Battlefield + WaveManager */ }
  resolveBattleOutcome(result) { /* award gold, hand off to UpgradeManager */ }
  gameOver(didWin) { /* ... */ }
}
 
 
/* ---------------------------------------------------------------------
 * 2. ENTITY — base class for anything that exists on the battlefield
 *    or build grid (units, buildings, projectiles, resource nodes).
 * ------------------------------------------------------------------- */
class Entity {
  constructor({ id, x, y, width, height, team, spriteKey }) {
    this.id = id;                 // unique instance id
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
    this.team = team;             // 'player' | 'enemy'
    this.spriteKey = spriteKey;   // resolved via AssetManager + civ theme
    this.isDead = false;
  }
 
  update(dt) { /* overridden by subclasses */ }
  render(ctx, renderer) { /* overridden by subclasses; draws via Renderer helpers */ }
 
  getBounds() { /* AABB for collision / range checks */ }
  destroy() { this.isDead = true; }
}
 
 
/* ---------------------------------------------------------------------
 * 3. UNIT — any mobile combatant (melee, ranged, cavalry, hybrid).
 *    Configured entirely from data; no civ-specific subclasses.
 * ------------------------------------------------------------------- */
class Unit extends Entity {
  constructor(entityArgs, statsData, abilities) {
    super(entityArgs);
 
    // Base stats — copied from civ JSON unit definition, then modified
    // by Civilization economy/unit modifiers and UpgradeManager tiers.
    this.maxHp = statsData.hp;
    this.hp = statsData.hp;
    this.attack = statsData.attack;
    this.armor = statsData.armor;
    this.range = statsData.range;         // in lane-distance units
    this.speed = statsData.speed;         // movement units/sec
    this.attackSpeed = statsData.attackSpeed; // attacks/sec
    this.role = statsData.role;           // 'infantry'|'ranged'|'cavalry'|'siege'|'hybrid'
    this.populationCost = statsData.populationCost;
 
    this.abilities = abilities;           // resolved Ability instances (see AbilityRegistry)
    this.lane = null;                     // assigned lane index on Battlefield
    this.target = null;                   // current Entity being engaged
    this.state = 'IDLE';                  // 'IDLE'|'MOVING'|'ATTACKING'|'DEAD'
    this._attackCooldown = 0;
  }
 
  update(dt, battlefieldContext) {
    // 1. state machine: acquire target -> move into range -> attack -> repeat
    // 2. delegates per-tick ability hooks: this.abilities.forEach(a => a.onUpdate(this, dt))
  }
 
  findTarget(battlefieldContext) { /* nearest enemy Entity in same lane within aggro range */ }
  moveToward(target, dt) { /* ... */ }
  canAttack(target) { /* range + cooldown check */ }
  attack(target) {
    // base damage formula (illustrative only — real balancing happens in
    // CombatResolver so all combat math lives in one place):
    //   dmg = max(1, this.attack - target.armor)
    // abilities may modify dmg via onAttack(this, target, dmgContext) hooks
  }
  takeDamage(amount, source) { /* subtract hp, fire onDamaged ability hooks */ }
  die() { this.state = 'DEAD'; this.abilities.forEach(a => a.onDeath?.(this)); this.destroy(); }
}
 
 
/* ---------------------------------------------------------------------
 * 4. BUILDING — static structures: walls, towers, production, barracks.
 * ------------------------------------------------------------------- */
class Building extends Entity {
  constructor(entityArgs, buildingData) {
    super(entityArgs);
 
    this.buildingType = buildingData.id;     // 'wall' | 'tower' | 'barracks' | ...
    this.category = buildingData.category;   // 'core' | 'economy' | 'military'
    this.maxHp = buildingData.hp;
    this.hp = buildingData.hp;
    this.tier = 1;                            // upgraded via UpgradeManager
    this.garrison = [];                       // units stationed inside (towers/keeps)
 
    // Only relevant for production buildings:
    this.producesResource = buildingData.producesResource ?? null; // 'gold'|'wood'|'stone'|null
    this.productionRate = buildingData.productionRate ?? 0;
 
    // Only relevant for military buildings:
    this.trainableUnitIds = buildingData.trainableUnitIds ?? [];
  }
 
  update(dt, resourceManager) {
    // production buildings tick resource generation into resourceManager
  }
 
  upgrade(nextTierData) { /* raise hp/productionRate, deduct cost via ResourceManager */ }
  garrisonUnit(unit) { /* ... */ }
  takeDamage(amount, source) { /* siege math differs from unit combat (armor vs siege bonus) */ }
}
 
 
/* ---------------------------------------------------------------------
 * 5. CIVILIZATION — pure data wrapper (NOT a battlefield entity).
 *    One instance per civ, hydrated from civilizations-data.json.
 *    Everything civ-specific (visuals, economy curve, unit roster,
 *    building roster, unique mechanic) is read from here.
 * ------------------------------------------------------------------- */
class Civilization {
  constructor(civJsonEntry) {
    this.id = civJsonEntry.id;
    this.name = civJsonEntry.name;
    this.tagline = civJsonEntry.tagline;
    this.theme = civJsonEntry.theme;             // palette, architectureStyle, motif
    this.economy = civJsonEntry.economy;         // rates, modifiers, uniqueMechanic
    this.wall = civJsonEntry.wall;                // healthMultiplier, baseArmor
    this.units = civJsonEntry.units;              // { tier1: [...], tier2: [...], tier3: [...] }
    this.buildings = civJsonEntry.buildings;      // { core: [...], economy: [...], military: [...] }
    this.specialAbilities = civJsonEntry.specialAbilities;
  }
 
  getUnitData(unitId) { /* flat lookup across tiers */ }
  getBuildingData(buildingId) { /* flat lookup across categories */ }
  applyEconomyModifiers(resourceManager) { /* sets rate multipliers on start */ }
}
 
/** Loads civilizations-data.json once, exposes Civilization instances by id. */
class CivilizationRegistry {
  constructor() { this._civs = new Map(); }
  async loadFromJson(url) { /* fetch + new Civilization(entry) per key, cache in _civs */ }
  get(civId) { return this._civs.get(civId); }
  list() { return [...this._civs.values()]; }
}
 
 
/* =====================================================================
 * 6. SUPPORTING SYSTEMS
 *    (kept thin/stubbed here — each earns its own file once we move
 *    past architecture. Listed so it's clear how Game wires them up.)
 * ===================================================================== */
 
/** Central pub/sub so subsystems don't hold direct references to each other. */
class EventBus {
  on(eventName, handler) { /* ... */ }
  off(eventName, handler) { /* ... */ }
  emit(eventName, payload) { /* ... */ }
}
 
/** Loads/caches sprite sheets & sfx, namespaced per civilization theme. */
class AssetManager {
  async loadCivAssets(civId, theme) { /* ... */ }
  getSprite(spriteKey) { /* ... */ }
}
 
/** Per-run economy: current gold/wood/stone, tick-based production, spend rules. */
class ResourceManager {
  constructor(startingResources, rateModifiers) {
    this.gold = startingResources.gold;
    this.wood = startingResources.wood;
    this.stone = startingResources.stone;
    this.rateModifiers = rateModifiers; // from Civilization.economy
  }
  tick(dt, productionBuildings) { /* sum building output * rateModifiers, apply uniqueMechanic hooks */ }
  canAfford(cost) { /* ... */ }
  spend(cost) { /* ... */ }
  earn(resourceType, amount) { /* ... */ }
}
 
/** Horizontal lanes; holds live Unit/Building references during battle; resolves engagements. */
class Battlefield {
  constructor(laneCount) { this.lanes = Array.from({ length: laneCount }, () => ({ playerUnits: [], enemyUnits: [] })); }
  addUnit(unit, laneIndex) { /* ... */ }
  removeUnit(unit) { /* ... */ }
  getEnemiesInLane(laneIndex, team) { /* ... */ }
  update(dt, combatResolver) { /* iterates lanes, delegates engagement resolution */ }
}
 
/** Spawns enemy waves over time based on difficulty curve / stage config. */
class WaveManager {
  constructor(waveConfig) { this.waveConfig = waveConfig; this.currentWave = 0; }
  update(dt, battlefield, unitFactory) { /* spawn timers -> unitFactory.createUnit(...) */ }
  isBattleComplete() { /* all waves cleared or player keep destroyed */ }
}
 
/** Single place where combat math + ability hooks are applied — keeps balancing centralized. */
class CombatResolver {
  resolveAttack(attacker, defender) {
    // base = max(1, attacker.attack - defender.armor)
    // dmg  = attacker.abilities.reduce((d, a) => a.onAttack?.(attacker, defender, d) ?? d, base)
    // defender.takeDamage(dmg, attacker)
  }
}
 
/** Maps ability keys used in civ JSON (e.g. "fireDamage", "testudoFormation")
 *  to concrete effect objects with lifecycle hooks: onSpawn/onAttack/onUpdate/onDeath. */
class AbilityRegistry {
  constructor() { this._handlers = new Map(); /* registered in bootstrap: fireDamage, trampleSplash, testudoFormation, chargeBonus, swarmBonus, hybridAttack, extremeRange, instantReplace, bushidoTraining, conquistadorPlunder */ }
  register(key, handlerFactory) { this._handlers.set(key, handlerFactory); }
  resolve(abilityKeys) { return abilityKeys.map(k => this._handlers.get(k)?.()); }
}
 
/** Reads Civilization unit data + current UpgradeManager tier, returns a live Unit instance. */
class UnitFactory {
  constructor(civRegistry, abilityRegistry) { this.civRegistry = civRegistry; this.abilityRegistry = abilityRegistry; }
  createUnit(civId, unitId, team, position) {
    // const civ = this.civRegistry.get(civId);
    // const data = civ.getUnitData(unitId);
    // const abilities = this.abilityRegistry.resolve(data.abilities);
    // return new Unit({...position, team, spriteKey: ...}, data, abilities);
  }
}
 
class BuildingFactory {
  constructor(civRegistry) { this.civRegistry = civRegistry; }
  createBuilding(civId, buildingId, team, position) { /* mirrors UnitFactory */ }
}
 
/** Persistent, cross-run progression: unlocked unit tiers, wall/economy upgrade levels, meta-gold. */
class PlayerProfile {
  constructor(save) { this.metaGold = save?.metaGold ?? 0; this.upgradeTiers = save?.upgradeTiers ?? {}; this.unlockedCivs = save?.unlockedCivs ?? ['indian']; }
  save() { /* persist to localStorage / backend */ }
}
 
/** Applies permanent upgrades (castle walls, economy rate, unit tiers) using PlayerProfile.metaGold. */
class UpgradeManager {
  constructor(playerProfile) { this.playerProfile = playerProfile; }
  getUpgradeCost(category, currentTier) { /* ... */ }
  purchaseUpgrade(category, civId) { /* deduct metaGold, bump upgradeTiers, save() */ }
  applyToRun(resourceManager, civilization) { /* apply owned tiers at run start */ }
}
 
/** Thin Canvas2D wrapper — Game/Unit/Building call into this rather than touching ctx directly. */
class Renderer {
  constructor(ctx) { this.ctx = ctx; }
  drawSprite(spriteKey, x, y, width, height) { /* ... */ }
  drawHealthBar(entity) { /* ... */ }
  clear() { /* ... */ }
}
 
/** HUD: resource bar, build menu, upgrade menu, wave counter — listens on EventBus. */
class UIManager {
  constructor(eventBus) { this.eventBus = eventBus; }
  renderHUD(resourceManager, waveManager) { /* DOM or canvas-overlay, TBD */ }
}
 
export {
  Game, Entity, Unit, Building, Civilization, CivilizationRegistry,
  EventBus, AssetManager, ResourceManager, Battlefield, WaveManager,
  CombatResolver, AbilityRegistry, UnitFactory, BuildingFactory,
  PlayerProfile, UpgradeManager, Renderer, UIManager,
};