// Character templates are data, separate from simulation code, so the roster can grow.
// Colours / appearance notes for the initial three come from the character spec.
export const CHARACTERS = {
  player_saori: {
    id: 'player_saori', name: '沙織', role: 'プレイヤー', roleIcon: '🎒',
    skin: '#EFD0AE', clothes: '#C18A82', hair: '#A17F72', accent: '#8A6A5E',
    hairStyle: 'bob', hat: null, backpack: '#7D8B74',
  },
  haru: {
    id: 'haru', name: 'ハル', role: '大工', roleIcon: '🪓', resource: 'wood', toolIcon: '🪓',
    skin: '#EFD0AE', clothes: '#B49A7A', hair: '#7A5C43', accent: '#6E7F63',
    hairStyle: 'short', hat: '#8A6F52', backpack: null,
    lines: {
      intro: 'はぁ！はぁ！やっとこの古い草原に逃げてきたけど、本当に木と石以外何もないね…。まずは火を起こそう！',
      campfire: '火がついた！ これで夜も少し安心だね。',
      house: 'やった！もう雨に怯えなくていいね',
    },
  },
  mei: {
    id: 'mei', name: 'メイ', role: '石工', roleIcon: '⛏️', resource: 'stone', toolIcon: '⛏️',
    skin: '#EFD0AE', clothes: '#8FA8A7', hair: '#5E6E72', accent: '#71898B',
    hairStyle: 'bob', hat: '#71898B', backpack: null,
    lines: {
      intro: '石ならあっちにもあるよ。少しずつ集めようね',
      campfire: 'あたたかいね。ここが、わたしたちの拠点になるんだね。',
      house: 'ふふ、やっとゆっくり眠れそう',
    },
  },
};
export const INITIAL_RESIDENT_IDS = ['haru', 'mei'];
