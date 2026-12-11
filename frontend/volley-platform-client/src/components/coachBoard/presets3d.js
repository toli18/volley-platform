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
};

/**
 * Полигон в XZ върху нашето поле (z > 0).
 * Точките са [x, z] в метри.
 */
export const PRESETS = {
  none: {
    id: "none",
    label: "Без зони",
    zones: [],
    players: [
      { id: "att", role: "attacker", color: "#d7dde5", x: -2.2, z: -1.15, y: 1.55, pose: "spike" },
      { id: "blk1", role: "blocker", color: "#d7dde5", x: -1.9, z: 0.35, y: 1.35, pose: "block" },
      { id: "blk2", role: "blocker", color: "#d7dde5", x: -0.85, z: 0.35, y: 1.35, pose: "block" },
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
        // подсигуряване зад блока (център-пред)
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
        // права линия: ляво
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
        // диагонал: дясно L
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
        // дълбок заден край
        points: [
          [-4.35, 6.55],
          [4.35, 6.55],
          [4.35, 8.85],
          [-4.35, 8.85],
        ],
      },
    ],
    players: [
      { id: "att", role: "attacker", color: "#d7dde5", x: -2.35, z: -1.05, y: 1.6, pose: "spike" },
      { id: "blk1", role: "blocker", color: "#d7dde5", x: -2.05, z: 0.32, y: 1.38, pose: "block" },
      { id: "blk2", role: "blocker", color: "#d7dde5", x: -1.05, z: 0.32, y: 1.38, pose: "block" },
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
        // линия вдясно при атака от З2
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
        // диагонал вляво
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
      { id: "att", role: "attacker", color: "#d7dde5", x: 2.35, z: -1.05, y: 1.6, pose: "spike" },
      { id: "blk1", role: "blocker", color: "#d7dde5", x: 1.05, z: 0.32, y: 1.38, pose: "block" },
      { id: "blk2", role: "blocker", color: "#d7dde5", x: 2.05, z: 0.32, y: 1.38, pose: "block" },
      { id: "d1", role: "defense", color: "#7a8fa3", x: 0.25, z: 2.15, y: 0, pose: "ready", zone: "grey" },
      { id: "d2", role: "defense", color: "#68b878", x: 2.85, z: 4.35, y: 0, pose: "ready", zone: "green" },
      { id: "d3", role: "defense", color: "#d9c452", x: -2.65, z: 3.15, y: 0, pose: "ready", zone: "yellow" },
      { id: "d4", role: "defense", color: "#b85d9c", x: -0.15, z: 7.65, y: 0, pose: "ready", zone: "purple" },
    ],
  },
  receiveW: {
    id: "receiveW",
    label: "Посрещане W-форма",
    zones: [
      {
        id: "green",
        color: ZONE_COLORS.green,
        points: [
          [-4.35, 3.2],
          [-1.1, 3.2],
          [-1.1, 6.4],
          [-4.35, 6.4],
        ],
      },
      {
        id: "yellow",
        color: ZONE_COLORS.yellow,
        points: [
          [1.1, 3.2],
          [4.35, 3.2],
          [4.35, 6.4],
          [1.1, 6.4],
        ],
      },
      {
        id: "grey",
        color: ZONE_COLORS.grey,
        points: [
          [-1.1, 4.4],
          [1.1, 4.4],
          [1.1, 6.8],
          [-1.1, 6.8],
        ],
      },
      {
        id: "purple",
        color: ZONE_COLORS.purple,
        points: [
          [-4.35, 6.8],
          [4.35, 6.8],
          [4.35, 8.85],
          [-4.35, 8.85],
        ],
      },
    ],
    players: [
      { id: "srv", role: "attacker", color: "#d7dde5", x: 0, z: -7.4, y: 0, pose: "ready" },
      { id: "f1", role: "defense", color: "#d7dde5", x: -2.9, z: 2.4, y: 0, pose: "ready" },
      { id: "f2", role: "defense", color: "#d7dde5", x: 2.9, z: 2.4, y: 0, pose: "ready" },
      { id: "d1", role: "defense", color: "#68b878", x: -2.7, z: 5.1, y: 0, pose: "ready", zone: "green" },
      { id: "d2", role: "defense", color: "#7a8fa3", x: 0, z: 5.6, y: 0, pose: "ready", zone: "grey" },
      { id: "d3", role: "defense", color: "#d9c452", x: 2.7, z: 5.1, y: 0, pose: "ready", zone: "yellow" },
      { id: "d4", role: "defense", color: "#b85d9c", x: 0, z: 7.7, y: 0, pose: "ready", zone: "purple" },
    ],
  },
};

export const PRESET_OPTIONS = [
  PRESETS.attackZ4,
  PRESETS.attackZ2,
  PRESETS.receiveW,
  PRESETS.none,
];
