import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls, RoundedBox } from "@react-three/drei";
import * as THREE from "three";

import Mannequin3D, { clampToCourt } from "./Mannequin3D";
import { COURT, PRESETS, PRESET_OPTIONS } from "./presets3d";

const FLOOR = "#3b5978";
const COURT_ORANGE = "#c87d4b";
const LINE = "#ffffff";
const NET_MESH = "#1e293b";
const TAPE = "#f8fafc";
const ORANGE_POST = "#e67e22";

function LineStrip({ points, width = COURT.line, y = 0.012 }) {
  const geo = useMemo(() => {
    const hw = width / 2;
    // Build a thick polyline as quads along segments
    const pts = points.map(([x, z]) => new THREE.Vector2(x, z));
    if (pts.length < 2) return new THREE.BufferGeometry();
    const positions = [];
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i];
      const b = pts[i + 1];
      const dir = new THREE.Vector2().subVectors(b, a).normalize();
      const n = new THREE.Vector2(-dir.y, dir.x).multiplyScalar(hw);
      const p0 = new THREE.Vector2().addVectors(a, n);
      const p1 = new THREE.Vector2().subVectors(a, n);
      const p2 = new THREE.Vector2().subVectors(b, n);
      const p3 = new THREE.Vector2().addVectors(b, n);
      positions.push(
        p0.x, y, p0.y,
        p1.x, y, p1.y,
        p2.x, y, p2.y,
        p0.x, y, p0.y,
        p2.x, y, p2.y,
        p3.x, y, p3.y,
      );
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    g.computeVertexNormals();
    return g;
  }, [points, width, y]);

  return (
    <mesh geometry={geo} receiveShadow>
      <meshStandardMaterial color={LINE} roughness={0.55} />
    </mesh>
  );
}

function DashedAttackExtension({ z, side }) {
  const marks = useMemo(() => {
    const out = [];
    const startX = side === "left" ? -COURT.width / 2 - 0.15 : COURT.width / 2 + 0.15;
    const dir = side === "left" ? -1 : 1;
    for (let i = 0; i < 5; i += 1) {
      const x0 = startX + dir * (i * 0.42);
      const x1 = x0 + dir * 0.22;
      out.push([
        [x0, z],
        [x1, z],
      ]);
    }
    return out;
  }, [z, side]);

  return marks.map((seg, i) => <LineStrip key={`${side}-${i}`} points={seg} width={0.04} y={0.013} />);
}

function ZonePolygon({ points, color, opacity = 0.72 }) {
  const geom = useMemo(() => {
    const shape = new THREE.Shape();
    // ShapeGeometry е в XY; след rotateX(-90°) y → -z, затова подаваме -z.
    points.forEach(([x, z], i) => {
      if (i === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    });
    shape.closePath();
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    return g;
  }, [points]);

  const edge = useMemo(() => [...points, points[0]], [points]);

  return (
    <group>
      <mesh geometry={geom} position={[0, 0.018, 0]} receiveShadow>
        <meshStandardMaterial
          color={color}
          transparent
          opacity={opacity}
          roughness={0.85}
          depthWrite={false}
        />
      </mesh>
      <LineStrip points={edge} width={0.035} y={0.025} />
    </group>
  );
}

function VolleyballCourt({ zones }) {
  const w = COURT.width;
  const half = COURT.half;
  const attack = COURT.attack;
  const free = COURT.freeZone;

  return (
    <group>
      {/* free zone / hall floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow>
        <planeGeometry args={[w + free * 2, half * 2 + free * 2]} />
        <meshStandardMaterial color={FLOOR} roughness={0.92} />
      </mesh>

      {/* opponent half (z < 0) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, -half / 2]} receiveShadow>
        <planeGeometry args={[w, half]} />
        <meshStandardMaterial color={COURT_ORANGE} roughness={0.88} />
      </mesh>

      {/* our half base (under zones) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, half / 2]} receiveShadow>
        <planeGeometry args={[w, half]} />
        <meshStandardMaterial color={COURT_ORANGE} roughness={0.88} />
      </mesh>

      {/* perimeter */}
      <LineStrip
        points={[
          [-w / 2, -half],
          [w / 2, -half],
          [w / 2, half],
          [-w / 2, half],
          [-w / 2, -half],
        ]}
      />
      {/* center / net line */}
      <LineStrip
        points={[
          [-w / 2, 0],
          [w / 2, 0],
        ]}
      />
      {/* attack lines */}
      <LineStrip
        points={[
          [-w / 2, -attack],
          [w / 2, -attack],
        ]}
      />
      <LineStrip
        points={[
          [-w / 2, attack],
          [w / 2, attack],
        ]}
      />

      <DashedAttackExtension z={attack} side="left" />
      <DashedAttackExtension z={attack} side="right" />
      <DashedAttackExtension z={-attack} side="left" />
      <DashedAttackExtension z={-attack} side="right" />

      {zones.map((z) => (
        <ZonePolygon key={z.id} points={z.points} color={z.color} />
      ))}
    </group>
  );
}

function NetAssembly() {
  const netW = COURT.width + 0.2;
  const netH = 1.0;
  const netY = 1.43;
  const postH = 2.55;

  const meshGeo = useMemo(() => {
    // sparse grid for net look
    const g = new THREE.PlaneGeometry(netW - 0.12, netH, 18, 10);
    return g;
  }, [netW, netH]);

  return (
    <group>
      {/* posts */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[(COURT.width / 2 + 0.18) * s, postH / 2, 0]} castShadow>
          <cylinderGeometry args={[0.07, 0.07, postH, 16]} />
          <meshStandardMaterial color={ORANGE_POST} roughness={0.45} />
        </mesh>
      ))}

      {/* side tapes */}
      {[-1, 1].map((s) => (
        <mesh key={`tape-${s}`} position={[(COURT.width / 2 - 0.02) * s, netY, 0]} castShadow>
          <boxGeometry args={[0.06, netH + 0.08, 0.04]} />
          <meshStandardMaterial color={ORANGE_POST} />
        </mesh>
      ))}

      {/* antennas */}
      {[-1, 1].map((s) => (
        <group key={`ant-${s}`} position={[(COURT.width / 2 - 0.02) * s, netY + netH / 2 + 0.4, 0]}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <mesh key={i} position={[0, i * 0.14 - 0.35, 0]}>
              <cylinderGeometry args={[0.018, 0.018, 0.13, 8]} />
              <meshStandardMaterial color={i % 2 === 0 ? "#ef4444" : "#f8fafc"} />
            </mesh>
          ))}
        </group>
      ))}

      {/* net mesh */}
      <mesh position={[0, netY, 0]} geometry={meshGeo}>
        <meshStandardMaterial
          color={NET_MESH}
          transparent
          opacity={0.55}
          side={THREE.DoubleSide}
          wireframe
        />
      </mesh>

      {/* top / bottom white tapes */}
      <mesh position={[0, netY + netH / 2, 0]} castShadow>
        <boxGeometry args={[netW, 0.07, 0.05]} />
        <meshStandardMaterial color={TAPE} roughness={0.4} />
      </mesh>
      <mesh position={[0, netY - netH / 2, 0]} castShadow>
        <boxGeometry args={[netW, 0.055, 0.045]} />
        <meshStandardMaterial color={TAPE} roughness={0.4} />
      </mesh>

      {/* referee stand right */}
      <group position={[COURT.width / 2 + 1.05, 0, 0.15]}>
        <RoundedBox args={[0.85, 1.55, 0.7]} radius={0.06} position={[0, 0.78, 0]} castShadow>
          <meshStandardMaterial color="#2f4f6f" roughness={0.7} />
        </RoundedBox>
        <RoundedBox args={[0.95, 0.12, 0.8]} radius={0.04} position={[0, 1.58, 0]} castShadow>
          <meshStandardMaterial color={ORANGE_POST} roughness={0.5} />
        </RoundedBox>
        <mesh position={[0.28, 1.0, 0.36]} castShadow>
          <torusGeometry args={[0.16, 0.035, 10, 20]} />
          <meshStandardMaterial color={ORANGE_POST} />
        </mesh>
        <mesh position={[-0.22, 0.55, 0.36]}>
          <circleGeometry args={[0.12, 20]} />
          <meshStandardMaterial color={ORANGE_POST} />
        </mesh>
      </group>
    </group>
  );
}

function DragPlayer({
  player,
  selected,
  onSelect,
  onMove,
  dragEnabled,
  controlsRef,
}) {
  const { camera, gl } = useThree();
  const dragging = useRef(false);
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), []);
  const hit = useMemo(() => new THREE.Vector3(), []);
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const pointer = useMemo(() => new THREE.Vector2(), []);

  const project = (clientX, clientY) => {
    const rect = gl.domElement.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    if (raycaster.ray.intersectPlane(plane, hit)) {
      return clampToCourt(hit.x, hit.z);
    }
    return null;
  };

  const setOrbit = (enabled) => {
    if (controlsRef?.current) controlsRef.current.enabled = enabled;
  };

  useEffect(() => {
    if (!dragEnabled) return undefined;

    const onMovePtr = (e) => {
      if (!dragging.current) return;
      const p = project(e.clientX, e.clientY);
      if (p) onMove(player.id, p.x, p.z);
    };
    const onUp = () => {
      if (!dragging.current) return;
      dragging.current = false;
      setOrbit(true);
    };
    window.addEventListener("pointermove", onMovePtr);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMovePtr);
      window.removeEventListener("pointerup", onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, gl, dragEnabled, player.id, onMove]);

  const yLift = player.y || 0;

  return (
    <group
      position={[player.x, yLift, player.z]}
      onPointerDown={(e) => {
        e.stopPropagation();
        onSelect(player.id);
        if (!dragEnabled) return;
        dragging.current = true;
        setOrbit(false);
        e.target.setPointerCapture?.(e.pointerId);
      }}
    >
      <group scale={[1.38, 1.38, 1.38]}>
        <Mannequin3D
          color={player.color}
          pose={player.pose || "ready"}
          selected={selected}
          showBall={player.role === "attacker" && (player.pose === "spike" || player.showBall)}
        />
      </group>
    </group>
  );
}

function Scene({
  zones,
  players,
  selectedId,
  onSelect,
  onMove,
  controlsRef,
}) {
  return (
    <>
      <color attach="background" args={["#2a4058"]} />
      <ambientLight intensity={0.75} />
      <directionalLight
        castShadow
        intensity={1.15}
        position={[6, 14, 8]}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
      />
      <hemisphereLight args={["#e2e8f0", "#3b5978", 0.35]} />

      <VolleyballCourt zones={zones} />
      <NetAssembly />

      {players.map((pl) => (
        <DragPlayer
          key={pl.id}
          player={pl}
          selected={selectedId === pl.id}
          onSelect={onSelect}
          onMove={onMove}
          dragEnabled
          controlsRef={controlsRef}
        />
      ))}

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enablePan
        minPolarAngle={0.45}
        maxPolarAngle={Math.PI / 2.25}
        minDistance={6}
        maxDistance={22}
        target={[-0.4, 0.9, 2.2]}
      />
    </>
  );
}

export default function CoachBoard3D({ className = "" }) {
  const [presetId, setPresetId] = useState("attackZ4");
  const [zones, setZones] = useState(() => PRESETS.attackZ4.zones);
  const [players, setPlayers] = useState(() =>
    PRESETS.attackZ4.players.map((p) => ({ ...p })),
  );
  const [selectedId, setSelectedId] = useState(null);
  const [fade, setFade] = useState(1);
  const controlsRef = useRef(null);

  const applyPreset = (id) => {
    const preset = PRESETS[id] || PRESETS.attackZ4;
    setPresetId(preset.id);
    setFade(0.35);
    window.setTimeout(() => {
      setZones(preset.zones.map((z) => ({ ...z, points: z.points.map((p) => [...p]) })));
      setPlayers(preset.players.map((p) => ({ ...p })));
      setSelectedId(null);
      setFade(1);
    }, 160);
  };

  const onMove = (id, x, z) => {
    setPlayers((prev) => prev.map((p) => (p.id === id ? { ...p, x, z } : p)));
  };

  return (
    <div className={`coachBoard3d ${className}`.trim()} style={{ opacity: fade, transition: "opacity 160ms ease" }}>
      <div className="coachBoard3d__toolbar">
        <label className="coachBoard3d__preset">
          <span>Пресет</span>
          <select value={presetId} onChange={(e) => applyPreset(e.target.value)}>
            {PRESET_OPTIONS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <span className="coachBoard3d__hint">Влачи фигурите · въртене с мишката</span>
      </div>
      <div className="coachBoard3d__canvas">
        <Canvas
          shadows
          dpr={[1, 1.75]}
          camera={{ position: [-5.2, 6.4, 11.8], fov: 36, near: 0.1, far: 80 }}
          gl={{ antialias: true }}
        >
          <Suspense fallback={null}>
            <Scene
              zones={zones}
              players={players}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onMove={onMove}
              controlsRef={controlsRef}
            />
          </Suspense>
        </Canvas>
      </div>
    </div>
  );
}
