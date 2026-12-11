import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

const matProps = { roughness: 0.72, metalness: 0.05 };

function Limb({ args, position, rotation, color }) {
  return (
    <mesh position={position} rotation={rotation} castShadow>
      <capsuleGeometry args={args} />
      <meshStandardMaterial color={color} {...matProps} />
    </mesh>
  );
}

/** Стилизиран волейболен манекен: ready / block / spike. */
export default function Mannequin3D({
  color = "#d7dde5",
  pose = "ready",
  selected = false,
  showBall = false,
}) {
  const group = useRef(null);
  const bounce = useRef(0);

  useFrame((_, dt) => {
    if (!group.current) return;
    if (pose === "block" || pose === "spike") {
      bounce.current += dt * 2.2;
      const lift = Math.sin(bounce.current) * 0.03;
      group.current.position.y = lift;
    } else {
      group.current.position.y = 0;
    }
  });

  const layout = useMemo(() => {
    if (pose === "block") {
      return {
        rootY: 0.95,
        torso: [0, 0.55, 0],
        head: [0, 1.15, 0.02],
        legL: [-0.14, 0.28, 0.02, [0.12, 0, 0]],
        legR: [0.14, 0.28, 0.02, [-0.12, 0, 0]],
        armL: [-0.28, 1.35, 0.05, [0.15, 0, 0.45]],
        armR: [0.28, 1.35, 0.05, [-0.15, 0, -0.45]],
        armArgs: [0.07, 0.28, 6],
      };
    }
    if (pose === "spike") {
      return {
        rootY: 1.05,
        torso: [0, 0.55, 0],
        head: [0, 1.15, 0.04],
        legL: [-0.16, 0.32, 0.08, [0.35, 0.2, 0]],
        legR: [0.12, 0.22, -0.05, [-0.55, -0.1, 0]],
        armL: [-0.32, 0.85, 0.12, [0.8, 0.2, 0.4]],
        armR: [0.18, 1.45, 0.1, [-0.2, 0.3, -0.1]],
        armArgs: [0.07, 0.3, 6],
        ball: [0.28, 1.85, 0.35],
      };
    }
    // ready / defense crouch
    return {
      rootY: 0,
      torso: [0, 0.72, 0.04],
      head: [0, 1.18, 0.08],
      legL: [-0.16, 0.34, 0.08, [0.55, 0.15, 0]],
      legR: [0.16, 0.34, 0.08, [-0.55, -0.15, 0]],
      armL: [-0.34, 0.78, 0.22, [1.05, 0.25, 0.35]],
      armR: [0.34, 0.78, 0.22, [1.05, -0.25, -0.35]],
      armArgs: [0.065, 0.22, 6],
    };
  }, [pose]);

  return (
    <group ref={group} position={[0, layout.rootY, 0]}>
      {/* torso */}
      <mesh position={layout.torso} castShadow>
        <capsuleGeometry args={[0.18, 0.42, 6, 10]} />
        <meshStandardMaterial color={color} {...matProps} />
      </mesh>
      {/* head */}
      <mesh position={layout.head} castShadow>
        <sphereGeometry args={[0.16, 16, 16]} />
        <meshStandardMaterial color={color} {...matProps} />
      </mesh>
      <Limb
        args={[0.08, 0.28, 6]}
        position={[layout.legL[0], layout.legL[1], layout.legL[2]]}
        rotation={layout.legL[3]}
        color={color}
      />
      <Limb
        args={[0.08, 0.28, 6]}
        position={[layout.legR[0], layout.legR[1], layout.legR[2]]}
        rotation={layout.legR[3]}
        color={color}
      />
      <Limb
        args={layout.armArgs}
        position={[layout.armL[0], layout.armL[1], layout.armL[2]]}
        rotation={layout.armL[3]}
        color={color}
      />
      <Limb
        args={layout.armArgs}
        position={[layout.armR[0], layout.armR[1], layout.armR[2]]}
        rotation={layout.armR[3]}
        color={color}
      />
      {(showBall || pose === "spike") && layout.ball ? (
        <mesh position={layout.ball} castShadow>
          <sphereGeometry args={[0.12, 16, 16]} />
          <meshStandardMaterial color="#f4f4f5" roughness={0.45} />
        </mesh>
      ) : null}
      {selected ? (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
          <ringGeometry args={[0.42, 0.52, 32]} />
          <meshBasicMaterial color="#14b8a6" transparent opacity={0.85} />
        </mesh>
      ) : (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]} receiveShadow>
          <circleGeometry args={[0.28, 24]} />
          <meshBasicMaterial color="#0f172a" transparent opacity={0.18} />
        </mesh>
      )}
    </group>
  );
}

export function clampToCourt(x, z) {
  return {
    x: THREE.MathUtils.clamp(x, -4.35, 4.35),
    z: THREE.MathUtils.clamp(z, -8.85, 8.85),
  };
}
