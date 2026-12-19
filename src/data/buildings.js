// Building definitions. Campfire cost is confirmed in the spec;
// the communal-house cost is a provisional value from the screen prototype.
export const BUILDINGS = {
  campfire: {
    id: 'campfire', name: '焚き火', icon: '🔥',
    description: '最初の灯り。夜の拠点があたたかくなる。',
    cost: { wood: 5, stone: 5 }, provisionalCost: false,
  },
  house: {
    id: 'house', name: '共同住宅', icon: '🏠',
    description: '屋根なしの3部屋とベッド。みんなで雨をしのげる家。',
    cost: { wood: 20, stone: 10 }, provisionalCost: true,
    requires: 'campfire',
  },
};
export const BUILDING_ORDER = ['campfire', 'house'];
