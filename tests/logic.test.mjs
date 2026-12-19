import assert from 'node:assert/strict';
import { phaseAt, canAfford, spend, formatClock, isValidSave } from '../src/logic.js';
import { CONFIG } from '../src/config.js';
import { BUILDINGS } from '../src/data/buildings.js';

// phases (300s day: morning 45 / day 150 / evening 45 / night 60)
assert.equal(phaseAt(0, CONFIG.phases).id, 'morning');
assert.equal(phaseAt(44, CONFIG.phases).id, 'morning');
assert.equal(phaseAt(45, CONFIG.phases).id, 'day');
assert.equal(phaseAt(195, CONFIG.phases).id, 'evening');
assert.equal(phaseAt(240, CONFIG.phases).id, 'night');
assert.equal(phaseAt(299, CONFIG.phases).id, 'night');

// building costs: campfire wood5/stone5 (confirmed), house wood20/stone10 (provisional)
assert.deepEqual(BUILDINGS.campfire.cost, { wood: 5, stone: 5 });
assert.deepEqual(BUILDINGS.house.cost, { wood: 20, stone: 10 });
const inv = { wood: 25, stone: 15 };
assert.equal(canAfford(inv, BUILDINGS.campfire.cost), true);
assert.equal(spend(inv, BUILDINGS.campfire.cost), true);
assert.deepEqual(inv, { wood: 20, stone: 10 });
assert.equal(spend(inv, BUILDINGS.house.cost), true);
assert.deepEqual(inv, { wood: 0, stone: 0 });
assert.equal(spend(inv, BUILDINGS.campfire.cost), false);
assert.deepEqual(inv, { wood: 0, stone: 0 }); // failed spend changes nothing

// clock display
assert.equal(formatClock(0, 300), '06:00');
assert.equal(formatClock(150, 300), '18:00');

// save validation / serialization round-trip
const save = {
  schemaVersion: CONFIG.schemaVersion, day: 2, time: 100, totalTime: 400,
  inventory: { wood: 3, stone: 4 },
  player: { x: 100, y: 200 }, residents: [{ id: 'haru', x: 1, y: 2 }],
  buildings: { campfire: true, house: false }, nodes: [], seenIntro: true,
};
assert.equal(isValidSave(JSON.parse(JSON.stringify(save)), CONFIG.schemaVersion), true);
assert.equal(isValidSave(null, CONFIG.schemaVersion), false);
assert.equal(isValidSave({ ...save, schemaVersion: 999 }, CONFIG.schemaVersion), false);
assert.equal(isValidSave({ ...save, inventory: { wood: 'x', stone: 1 } }, CONFIG.schemaVersion), false);

console.log('logic tests: all passed');
