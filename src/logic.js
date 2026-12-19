// Pure helpers shared by the game and the node tests.
export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

export function phaseAt(timeSeconds, phases) {
  for (const phase of phases) if (timeSeconds < phase.until) return phase;
  return phases[phases.length - 1];
}

export function canAfford(inventory, cost) {
  return Object.entries(cost).every(([key, amount]) => (inventory[key] || 0) >= amount);
}

export function spend(inventory, cost) {
  if (!canAfford(inventory, cost)) return false;
  for (const [key, amount] of Object.entries(cost)) inventory[key] -= amount;
  return true;
}

// Map one game day onto a 06:00 -> 06:00 clock for display only.
export function formatClock(timeSeconds, dayLengthSeconds) {
  const totalMinutes = Math.floor(((6 * 60) + (timeSeconds / dayLengthSeconds) * 24 * 60) % (24 * 60));
  const hh = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
  const mm = String(totalMinutes % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function isValidSave(data, schemaVersion) {
  if (!data || typeof data !== 'object') return false;
  if (data.schemaVersion !== schemaVersion) return false;
  if (!Number.isFinite(data.day) || !Number.isFinite(data.time)) return false;
  if (!data.inventory || !Number.isFinite(data.inventory.wood) || !Number.isFinite(data.inventory.stone)) return false;
  if (!data.player || !Number.isFinite(data.player.x) || !Number.isFinite(data.player.y)) return false;
  if (!Array.isArray(data.residents) || !data.buildings || typeof data.buildings !== 'object') return false;
  if (!Array.isArray(data.nodes)) return false;
  return true;
}
