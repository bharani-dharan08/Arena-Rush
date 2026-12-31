import * as THREE from 'three';
import type { ArenaTextureSet } from './arenaTextures.ts';

export interface ChampionshipBeltMesh {
  root: THREE.Group;
  setCornerColor: (hex: number) => void;
  /**
   * Controls articulated leather strap curvature:
   * 0 = wide taut presentation arc (for overhead two-handed hoist),
   * 1 = snug curved wrap buckled around the fighter's waist.
   */
  setCurl: (curlAmount: number) => void;
  dispose: () => void;
}

/**
 * Constructs a sculpted, articulated 3D Vegas PPV World Championship Belt
 * with pebbled black cowhide leather strap, 24K gold sculpted main medallion,
 * crown crest, world globe relief, 4 articulated side plates, and corner gems.
 */
export function createChampionshipBelt(
  textures: ArenaTextureSet,
  castShadow: boolean,
): ChampionshipBeltMesh {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // --- Luxury Championship Materials ---
  const goldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xebc25b,
      bumpMap: textures.metalBump,
      bumpScale: 0.006,
      roughness: 0.22,
      metalness: 0.92,
      emissive: 0x422d08,
      emissiveIntensity: 0.14,
    }),
  );

  const deepGoldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc29336,
      bumpMap: textures.metalBump,
      bumpScale: 0.005,
      roughness: 0.3,
      metalness: 0.86,
    }),
  );

  const enamelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0b0e16,
      roughness: 0.25,
      metalness: 0.35,
    }),
  );

  const leatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x11141c,
      bumpMap: textures.gloveBump,
      bumpScale: 0.012,
      roughness: 0.46,
      metalness: 0.08,
    }),
  );

  const gemMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x22d3ee,
      emissiveIntensity: 0.55,
      roughness: 0.12,
      metalness: 0.2,
    }),
  );

  const diamondMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xe2e8f0,
      emissiveIntensity: 0.35,
      roughness: 0.08,
      metalness: 0.3,
    }),
  );

  const root = new THREE.Group();
  root.visible = false;

  // --- 1. Center Leather Pad + Sculpted 24K Gold Center Championship Plate ---
  const centerBacking = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.24, 0.165, 0.022)),
    leatherMat,
  );
  centerBacking.castShadow = castShadow;
  root.add(centerBacking);

  // Main beveled octagonal gold shield plate
  const mainPlate = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.098, 0.104, 0.018, 8)),
    goldMat,
  );
  mainPlate.rotation.x = Math.PI / 2;
  mainPlate.rotation.y = Math.PI / 8;
  mainPlate.scale.set(1.16, 1.0, 0.92);
  mainPlate.position.z = 0.015;
  mainPlate.castShadow = castShadow;
  root.add(mainPlate);

  // Recessed obsidian championship enamel ring inside gold shield
  const enamelRing = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.072, 0.072, 0.012, 24)),
    enamelMat,
  );
  enamelRing.rotation.x = Math.PI / 2;
  enamelRing.scale.set(1.1, 1.0, 0.88);
  enamelRing.position.z = 0.02;
  root.add(enamelRing);

  // Raised gold inner globe emblem & championship band
  const globeDome = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.044, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5)),
    goldMat,
  );
  globeDome.rotation.x = Math.PI / 2;
  globeDome.scale.set(1.0, 0.55, 1.0);
  globeDome.position.z = 0.024;
  root.add(globeDome);

  const equatorRibbon = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.148, 0.026, 0.012)),
    deepGoldMat,
  );
  equatorRibbon.position.set(0, 0, 0.032);
  root.add(equatorRibbon);

  // Sculpted 3-peak championship crown crest atop main plate
  const crownBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.105, 0.02, 0.014)),
    goldMat,
  );
  crownBase.position.set(0, 0.088, 0.019);
  root.add(crownBase);

  const peakGeo = trackGeo(new THREE.ConeGeometry(0.016, 0.032, 4));
  for (const [px, py, sc] of [
    [-0.034, 0.108, 0.85],
    [0, 0.114, 1.1],
    [0.034, 0.108, 0.85],
  ] as const) {
    const peak = new THREE.Mesh(peakGeo, goldMat);
    peak.position.set(px, py, 0.019);
    peak.scale.setScalar(sc);
    root.add(peak);
  }

  // Faceted corner jewels (tinted to Winner's Corner Cyan/Violet) + diamond studs
  const gemGeo = trackGeo(new THREE.OctahedronGeometry(0.011, 0));
  for (const [gx, gy] of [
    [-0.072, 0.048],
    [0.072, 0.048],
    [-0.072, -0.048],
    [0.072, -0.048],
  ] as const) {
    const gem = new THREE.Mesh(gemGeo, gemMat);
    gem.position.set(gx, gy, 0.027);
    root.add(gem);
  }

  const studGeo = trackGeo(new THREE.SphereGeometry(0.0055, 8, 6));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const stud = new THREE.Mesh(studGeo, diamondMat);
    stud.position.set(Math.cos(a) * 0.084, Math.sin(a) * 0.068, 0.025);
    root.add(stud);
  }

  // --- 2. Articulated Flanking Leather Wings + Gold Side Plates + Rear Strap Tips ---
  const sidePlate1Geo = trackGeo(new THREE.BoxGeometry(0.092, 0.095, 0.014));
  const sidePlate2Geo = trackGeo(new THREE.BoxGeometry(0.074, 0.074, 0.012));
  const sideEmblemGeo = trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.01, 14));
  const snapGeo = trackGeo(new THREE.CylinderGeometry(0.0065, 0.0065, 0.008, 8));

  const buildWingChain = (side: 1 | -1) => {
    // Inner wing pivot attached to left/right edge of center backing
    const innerPivot = new THREE.Group();
    innerPivot.position.set(side * 0.115, 0, 0);
    root.add(innerPivot);

    const innerStrap = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.16, 0.125, 0.018)),
      leatherMat,
    );
    innerStrap.position.set(side * 0.08, 0, 0);
    innerStrap.castShadow = castShadow;
    innerPivot.add(innerStrap);

    // Subtle gold edge trim bars on inner strap
    for (const ty of [-0.058, 0.058]) {
      const trim = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.155, 0.009, 0.02)),
        deepGoldMat,
      );
      trim.position.set(side * 0.08, ty, 0.001);
      innerPivot.add(trim);
    }

    // Primary side gold plate
    const plate1 = new THREE.Mesh(sidePlate1Geo, goldMat);
    plate1.position.set(side * 0.078, 0, 0.012);
    plate1.castShadow = castShadow;
    innerPivot.add(plate1);

    const p1Inset = new THREE.Mesh(sideEmblemGeo, enamelMat);
    p1Inset.rotation.x = Math.PI / 2;
    p1Inset.position.set(side * 0.078, 0, 0.016);
    innerPivot.add(p1Inset);

    const p1Gem = new THREE.Mesh(gemGeo, gemMat);
    p1Gem.scale.setScalar(0.8);
    p1Gem.position.set(side * 0.078, 0, 0.022);
    innerPivot.add(p1Gem);

    // Mid wing pivot
    const midPivot = new THREE.Group();
    midPivot.position.set(side * 0.156, 0, 0);
    innerPivot.add(midPivot);

    const midStrap = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.15, 0.108, 0.016)),
      leatherMat,
    );
    midStrap.position.set(side * 0.074, 0, 0);
    midPivot.add(midStrap);

    // Secondary side gold plate
    const plate2 = new THREE.Mesh(sidePlate2Geo, deepGoldMat);
    plate2.position.set(side * 0.068, 0, 0.01);
    midPivot.add(plate2);

    // Outer strap tail with brass snap rivets
    const outerPivot = new THREE.Group();
    outerPivot.position.set(side * 0.146, 0, 0);
    midPivot.add(outerPivot);

    const tailStrap = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.17, 0.092, 0.014)),
      leatherMat,
    );
    tailStrap.position.set(side * 0.084, 0, 0);
    outerPivot.add(tailStrap);

    for (const sx of [0.05, 0.095, 0.135]) {
      for (const sy of [-0.022, 0.022]) {
        const snap = new THREE.Mesh(snapGeo, goldMat);
        snap.rotation.x = Math.PI / 2;
        snap.position.set(side * sx, sy, 0.008);
        outerPivot.add(snap);
      }
    }

    return { innerPivot, midPivot, outerPivot };
  };

  const leftWing = buildWingChain(1);
  const rightWing = buildWingChain(-1);

  const setCurl = (curlAmount: number) => {
    const c = Math.max(0, Math.min(1, curlAmount));
    // Curl 0 = wide taut overhead arc; Curl 1 = wrapped backward (-Z) snugly around the waist
    const innerRot = 0.1 + c * 0.56;
    const midRot = 0.08 + c * 0.66;
    const outerRot = 0.06 + c * 0.64;

    leftWing.innerPivot.rotation.y = innerRot;
    leftWing.midPivot.rotation.y = midRot;
    leftWing.outerPivot.rotation.y = outerRot;

    rightWing.innerPivot.rotation.y = -innerRot;
    rightWing.midPivot.rotation.y = -midRot;
    rightWing.outerPivot.rotation.y = -outerRot;
  };

  setCurl(0.5);

  return {
    root,
    setCornerColor(hex: number) {
      gemMat.color.setHex(hex);
      gemMat.emissive.setHex(hex);
    },
    setCurl,
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
