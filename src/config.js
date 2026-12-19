// Provisional / tunable values for Ver.0.1. Confirmed values are noted inline.
export const CONFIG = {
  saveKey: 'mochi-apocalypse-save-v1',
  schemaVersion: 1,
  world: { width: 920, height: 1240 },
  // Provisional: one full day is 300 seconds (morning 45 / day 150 / evening 45 / night 60).
  dayLengthSeconds: 300,
  phases: [
    { id: 'morning', label: '朝', until: 45 },
    { id: 'day', label: '昼', until: 195 },
    { id: 'evening', label: '夕方', until: 240 },
    { id: 'night', label: '夜', until: 300 },
  ],
  startTimeSeconds: 18, // morning, so the opening dialogue is in soft light
  playerSpeed: 168,
  npcSpeed: 92,
  gatherRange: 118,
  playerGatherCooldownSeconds: 0.42,
  npcGatherSeconds: 2.4, // provisional
  nodeYield: 5, // provisional: hits before a tree/rock is depleted
  nodeRespawnSeconds: 45, // provisional; prevents resource dead-ends
  autosaveSeconds: 5,
  maxDevicePixelRatio: 2,
  base: { x: 460, y: 650 },
  campfireSlot: { x: 460, y: 650 },
  houseSlot: { x: 460, y: 405 },
};
