/** Пресети за 3D тактическа дъска: зони + позиции (метри, център на мрежата = 0). */

export const COURT = {
  width: 9,
  half: 9,
  attack: 3,
  line: 0.05,
  freeZone: 3.2,
};

export const ZONE_COLORS = {
  grey: "#8a99a8",
  green: "#68b878",
  yellow: "#d9c452",
  purple: "#b85d9c",
  cover: "#7a8fa3",
  lane1: "#68b878",
  lane2: "#7a8fa3",
  lane3: "#d9c452",
  lane4: "#c4a35a",
  lane5: "#b85d9c",
};

const WHITE = "#d7dde5";

/** 5 вертикални коридора върху нашето поле (z > 0). */
function fiveLanes({ z0 = 0.4, z1 = 8.85 } = {}) {
  const left = -4.35;
  const right = 4.35;
  const n = 5;
  const w = (right - left) / n;
  const colors = [
    ZONE_COLORS.lane1,
    ZONE_COLORS.lane2,
    ZONE_COLORS.lane3,
    ZONE_COLORS.lane4,
    ZONE_COLORS.lane5,
  ];
  return colors.map((color, i) => {
    const x0 = left + i * w;
    const x1 = left + (i + 1) * w;
    return {
      id: `lane${i + 1}`,
      color,
      points: [
        [x0, z0],
        [x1, z0],
        [x1, z1],
        [x0, z1],
      ],
    };
  });
}

/**
 * Полигон в XZ върху нашето поле (z > 0).
 * Точките са [x, z] в метри.
 * Противник: z < 0. Наше поле: z > 0.
 */
export const PRESETS = {
  none: {
    id: "none",
    label: "Без зони",
    zones: [],
    players: [
      { id: "att", role: "attacker", color: WHITE, x: -2.2, z: -1.15, y: 1.55, pose: "spike" },
      { id: "blk1", role: "blocker", color: WHITE, x: -1.9, z: 0.35, y: 1.35, pose: "block" },
      { id: "blk2", role: "blocker", color: WHITE, x: -0.85, z: 0.35, y: 1.35, pose: "block" },
      { id: "d1", role: "defense", color: "#7a8fa3", x: -0.35, z: 2.35, y: 0, pose: "ready", zone: "grey" },
      { id: "d2", role: "defense", color: "#68b878", x: -2.7, z: 4.6, y: 0, pose: "ready", zone: "green" },
      { id: "d3", role: "defense", color: "#d9c452", x: 2.55, z: 3.4, y: 0, pose: "ready", zone: "yellow" },
      { id: "d4", role: "defense", color: "#b85d9c", x: 0.15, z: 7.55, y: 0, pose: "ready", zone: "purple" },
    ],
  },
  attackZ4: {
    id: "attackZ4",
    label: "Защита атака от Зона 4",
    zones: [
      {
        id: "grey",
        color: ZONE_COLORS.grey,
        points: [
          [-1.55, 0.35],
          [1.35, 0.35],
          [1.35, 3.05],
          [-1.55, 3.05],
        ],
      },
      {
        id: "green",
        color: ZONE_COLORS.green,
        points: [
          [-4.35, 0.35],
          [-1.55, 0.35],
          [-1.55, 6.55],
          [-4.35, 6.55],
        ],
      },
      {
        id: "yellow",
        color: ZONE_COLORS.yellow,
        points: [
          [1.35, 0.35],
          [4.35, 0.35],
          [4.35, 6.55],
          [2.35, 6.55],
          [2.35, 3.05],
          [1.35, 3.05],
        ],
      },
      {
        id: "purple",
        color: ZONE_COLORS.purple,
        points: [
          [-4.35, 6.55],
          [4.35, 6.55],
          [4.35, 8.85],
          [-4.35, 8.85],
        ],
      },
    ],
    // Противник: САМО белият нападател. Наше: 2 блока + 4 защити.
    players: [
      { id: "att", role: "attacker", color: WHITE, x: -2.35, z: -1.05, y: 1.6, pose: "spike" },
      { id: "blk1", role: "blocker", color: WHITE, x: -2.05, z: 0.32, y: 1.38, pose: "block" },
      { id: "blk2", role: "blocker", color: WHITE, x: -1.05, z: 0.32, y: 1.38, pose: "block" },
      { id: "d1", role: "defense", color: "#7a8fa3", x: -0.25, z: 2.15, y: 0, pose: "ready", zone: "grey" },
      { id: "d2", role: "defense", color: "#68b878", x: -2.85, z: 4.35, y: 0, pose: "ready", zone: "green" },
      { id: "d3", role: "defense", color: "#d9c452", x: 2.65, z: 3.15, y: 0, pose: "ready", zone: "yellow" },
      { id: "d4", role: "defense", color: "#b85d9c", x: 0.2, z: 7.65, y: 0, pose: "ready", zone: "purple" },
    ],
  },
  attackZ2: {
    id: "attackZ2",
    label: "Защита атака от Зона 2",
    zones: [
      {
        id: "grey",
        color: ZONE_COLORS.grey,
        points: [
          [-1.25, 0.35],
          [1.65, 0.35],
          [1.65, 3.05],
          [-1.25, 3.05],
        ],
      },
      {
        id: "green",
        color: ZONE_COLORS.green,
        points: [
          [1.65, 0.35],
          [4.35, 0.35],
          [4.35, 6.55],
          [1.65, 6.55],
        ],
      },
      {
        id: "yellow",
        color: ZONE_COLORS.yellow,
        points: [
          [-4.35, 0.35],
          [-1.25, 0.35],
          [-1.25, 6.55],
          [-4.35, 6.55],
        ],
      },
      {
        id: "purple",
        color: ZONE_COLORS.purple,
        points: [
          [-4.35, 6.55],
          [4.35, 6.55],
          [4.35, 8.85],
          [-4.35, 8.85],
        ],
      },
    ],
    players: [
      { id: "att", role: "attacker", color: WHITE, x: 2.35, z: -1.05, y: 1.6, pose: "spike" },
      { id: "blk1", role: "blocker", color: WHITE, x: 1.05, z: 0.32, y: 1.38, pose: "block" },
      { id: "blk2", role: "blocker", color: WHITE, x: 2.05, z: 0.32, y: 1.38, pose: "block" },
      { id: "d1", role: "defense", color: "#7a8fa3", x: 0.25, z: 2.15, y: 0, pose: "ready", zone: "grey" },
      { id: "d2", role: "defense", color: "#68b878", x: 2.85, z: 4.35, y: 0, pose: "ready", zone: "green" },
      { id: "d3", role: "defense", color: "#d9c452", x: -2.65, z: 3.15, y: 0, pose: "ready", zone: "yellow" },
      { id: "d4", role: "defense", color: "#b85d9c", x: -0.15, z: 7.65, y: 0, pose: "ready", zone: "purple" },
    ],
  },
  receiveW: {
    id: "receiveW",
    label: "Посрещане W-форма",
    zones: fiveLanes({ z0: 0.45, z1: 8.85 }),
    players: [
      // 1 сервис в противниковото поле
      { id: "srv", role: "attacker", color: WHITE, x: 0.2, z: -8.35, y: 0, pose: "ready", showBall: true },
      // разпределител до мрежата (зона 2/3)
      { id: "set", role: "defense", color: WHITE, x: 1.15, z: 0.85, y: 0, pose: "ready" },
      // W: 3 напред (~3.5–4 m от мрежата)
      { id: "wL", role: "defense", color: ZONE_COLORS.lane1, x: -3.15, z: 3.55, y: 0, pose: "ready" },
      { id: "wC", role: "defense", color: ZONE_COLORS.lane3, x: 0.0, z: 3.85, y: 0, pose: "ready" },
      { id: "wR", role: "defense", color: ZONE_COLORS.lane5, x: 3.15, z: 3.55, y: 0, pose: "ready" },
      // W: 2 назад (зона 5 / 1)
      { id: "wBL", role: "defense", color: ZONE_COLORS.lane2, x: -2.05, z: 6.85, y: 0, pose: "ready" },
      { id: "wBR", role: "defense", color: ZONE_COLORS.lane4, x: 2.05, z: 6.85, y: 0, pose: "ready" },
    ],
  },
};

export const PRESET_OPTIONS = [
  PRESETS.attackZ4,
  PRESETS.attackZ2,
  PRESETS.receiveW,
  PRESETS.none,
];
