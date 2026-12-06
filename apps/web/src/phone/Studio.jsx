import { Canvas, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { makeChar, disposeChar, pose } from '../common/chars.js';

function Toy({ character }) {
  const j = useMemo(() => makeChar(character), [character.archetypeId, character.primaryColor, character.accentColor, character.accessory]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => disposeChar(j), [j]);
  const g = useRef();
  useFrame(({ clock }) => {
    const t = clock.elapsedTime; g.current.rotation.y = Math.sin(t * 0.6) * 0.6;
    pose(j, { aL: 0.4 + Math.sin(t * 2) * 0.15, aR: 0.4 + Math.sin(t * 2 + 1) * 0.15, crouch: (Math.sin(t * 1.3) + 1) * 0.05 });
    if (j.scarf) j.scarf.rotation.y = Math.sin(t * 3) * 0.25;
  });
  return <group ref={g}><primitive object={j.root} /></group>;
}

/** Turntable preview of one character in the phone's studio. */
export default function Studio({ character }) {
  return (
    <Canvas dpr={[1, 2]} camera={{ position: [0, 1.45, 6], fov: 30 }} onCreated={({ camera }) => camera.lookAt(0, 1.2, 0)}>
      <hemisphereLight args={['#c9d2ff', '#2a1f18', 0.9]} />
      <spotLight position={[2, 5, 3]} intensity={60} angle={0.6} penumbra={0.6} />
      <directionalLight position={[-3, 2, 2]} intensity={0.8} />
      <Toy character={character} />
      <mesh rotation-x={-Math.PI / 2} position-y={0.0}><circleGeometry args={[0.75, 40]} /><meshStandardMaterial color={character.primaryColor} roughness={0.6} /></mesh>
    </Canvas>
  );
}
