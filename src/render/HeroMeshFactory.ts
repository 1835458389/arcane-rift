import * as THREE from 'three';
import type { HeroRuntimeState, JungleCampKind, MinionType, Team } from '../types/game';
import {
  createBeamGradientTexture,
  createHeroArmorTexture,
  createSoftGlowTexture,
} from './ProceduralTextures';

export interface HeroVisualAssembly {
  root: THREE.Group;
  hipsGroup: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftElbowPivot: THREE.Group;
  rightElbowPivot: THREE.Group;
  weaponPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  leftKneePivot: THREE.Group;
  rightKneePivot: THREE.Group;
  capePivot: THREE.Group;
  capeTailPivot: THREE.Group;
  haloGroup?: THREE.Group;
  spiritSwords: THREE.Mesh[];
  buffRing: THREE.Mesh;
  teamRing: THREE.Mesh;
  facingPointer: THREE.Mesh | null;
  passiveMarkOrbs: THREE.Mesh[];
  homeguardRing: THREE.Mesh;
  slashTrail: THREE.Mesh;
  recallBeam: THREE.Mesh;
  materials: THREE.MeshStandardMaterial[];
  baseEmissive: Array<{ hex: number; intensity: number }>;
  stridePhase: number;
  visualFacing: number;
  facingInitialized: boolean;
  turnVelocity: number;
  moveBlend: number;
  capePhase: number;
  wasAirborne: boolean;
  landingSquash: number;
  pose: Record<string, number>;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  if (dt <= 0) return current;
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function shortestAngleDelta(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function makeMat(
  materials: THREE.MeshStandardMaterial[],
  baseEmissive: Array<{ hex: number; intensity: number }>,
  color: number,
  metal = 0.45,
  rough = 0.45,
  emissive = 0x000000,
  emissiveIntensity = 0,
  map?: THREE.CanvasTexture | null
): THREE.MeshStandardMaterial {
  const params: THREE.MeshStandardMaterialParameters = {
    color,
    metalness: metal,
    roughness: rough,
    emissive,
    emissiveIntensity,
    transparent: true,
    opacity: 1,
  };
  if (map) {
    params.map = map;
  }
  const m = new THREE.MeshStandardMaterial(params);
  materials.push(m);
  baseEmissive.push({ hex: emissive, intensity: emissiveIntensity });
  return m;
}

export function createHeroMesh(definitionId: string, team: Team, isPlayer: boolean): HeroVisualAssembly {
  const root = new THREE.Group();
  const hipsGroup = new THREE.Group();
  const torsoGroup = new THREE.Group();
  const headGroup = new THREE.Group();
  const leftArmPivot = new THREE.Group();
  const rightArmPivot = new THREE.Group();
  const leftElbowPivot = new THREE.Group();
  const rightElbowPivot = new THREE.Group();
  const weaponPivot = new THREE.Group();
  const leftLegPivot = new THREE.Group();
  const rightLegPivot = new THREE.Group();
  const leftKneePivot = new THREE.Group();
  const rightKneePivot = new THREE.Group();
  const capePivot = new THREE.Group();
  const capeTailPivot = new THREE.Group();
  const materials: THREE.MeshStandardMaterial[] = [];
  const baseEmissive: Array<{ hex: number; intensity: number }> = [];
  const spiritSwords: THREE.Mesh[] = [];
  const passiveMarkOrbs: THREE.Mesh[] = [];

  const teamColor = isPlayer ? 0x22c55e : team === 'ORDER' ? 0x38bdf8 : 0xef4444;
  const accentTrailColor =
    definitionId === 'valen'
      ? 0xfacc15
      : definitionId === 'morgath'
        ? 0xef4444
        : definitionId === 'seraphina'
          ? 0x38bdf8
          : definitionId === 'kaelen'
            ? 0xf97316
            : definitionId === 'aurelia'
              ? 0xfef08a
              : 0x2dd4bf;

  // Ground contact shadow (grounds heroes cleanly even without real shadow maps)
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1.24, 24),
    new THREE.MeshBasicMaterial({ color: 0x050b12, transparent: true, opacity: 0.52, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.04;
  root.add(shadow);

  // Team Ring
  const teamRing = new THREE.Mesh(
    new THREE.RingGeometry(1.08, 1.32, 32),
    new THREE.MeshBasicMaterial({
      color: teamColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: isPlayer ? 0.96 : 0.76,
      depthWrite: false,
    })
  );
  teamRing.rotation.x = -Math.PI / 2;
  teamRing.position.y = 0.06;
  root.add(teamRing);

  // Player Directional Facing Chevron Pointer on Ground Ring
  let facingPointer: THREE.Mesh | null = null;
  if (isPlayer) {
    const ptrGeo = new THREE.ConeGeometry(0.28, 0.56, 3);
    ptrGeo.rotateX(Math.PI / 2);
    ptrGeo.translate(0, 0, 1.62);
    facingPointer = new THREE.Mesh(
      ptrGeo,
      new THREE.MeshBasicMaterial({
        color: 0x4ade80,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      })
    );
    facingPointer.position.y = 0.09;
    root.add(facingPointer);
  }

  // 3D Passive Stack Orbs (visible on targets marked by Kaelen 3-ring or Seraphina Star Mark)
  const markGeo = new THREE.OctahedronGeometry(0.18, 0);
  for (let i = 0; i < 3; i++) {
    const orb = new THREE.Mesh(
      markGeo,
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      })
    );
    orb.visible = false;
    root.add(orb);
    passiveMarkOrbs.push(orb);
  }

  // Buff Ring
  const buffRing = new THREE.Mesh(
    new THREE.RingGeometry(1.38, 1.58, 28),
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    })
  );
  buffRing.rotation.x = -Math.PI / 2;
  buffRing.position.y = 0.07;
  buffRing.visible = false;
  root.add(buffRing);

  // Homeguard Fountain Rush Speed Aura Ring
  const homeguardRing = new THREE.Mesh(
    new THREE.RingGeometry(1.32, 1.72, 24, 1, 0, Math.PI * 1.45),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  homeguardRing.rotation.x = -Math.PI / 2;
  homeguardRing.position.y = 0.09;
  homeguardRing.visible = false;
  root.add(homeguardRing);

  // Additive Weapon Swing Energy Arc Trail (flashes during attacks & skills)
  const slashTrail = new THREE.Mesh(
    new THREE.RingGeometry(0.95, 2.05, 24, 1, -0.3, Math.PI * 0.98),
    new THREE.MeshBasicMaterial({
      color: accentTrailColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  slashTrail.rotation.x = -Math.PI / 2;
  slashTrail.position.set(0, 0.55, 0.35);
  slashTrail.visible = false;
  torsoGroup.add(slashTrail);

  // Soft Volumetric Recall Light Pillar
  const beamTex = createBeamGradientTexture();
  const recallMatParams: THREE.MeshBasicMaterialParameters = {
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  };
  if (beamTex) recallMatParams.alphaMap = beamTex;
  const recallBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.3, 1.35, 7.6, 24, 1, true),
    new THREE.MeshBasicMaterial(recallMatParams)
  );
  recallBeam.position.y = 3.8;
  recallBeam.visible = false;
  root.add(recallBeam);

  // 14-Joint Articulated Hierarchy Positions (+1.2x heroic screen proportion scale)
  hipsGroup.position.set(0, 1.22, 0);
  hipsGroup.scale.setScalar(1.2);
  leftLegPivot.position.set(-0.22, 0.0, 0);
  rightLegPivot.position.set(0.22, 0.0, 0);
  leftKneePivot.position.set(0, -0.4, 0);
  rightKneePivot.position.set(0, -0.4, 0);
  leftLegPivot.add(leftKneePivot);
  rightLegPivot.add(rightKneePivot);

  torsoGroup.position.set(0, 0.05, 0);
  headGroup.position.set(0, 0.92, 0);
  leftArmPivot.position.set(-0.56, 0.68, 0);
  rightArmPivot.position.set(0.56, 0.68, 0);
  leftElbowPivot.position.set(0, -0.28, 0);
  rightElbowPivot.position.set(0, -0.28, 0);
  weaponPivot.position.set(0.02, -0.26, 0.08);
  leftArmPivot.add(leftElbowPivot);
  rightArmPivot.add(rightElbowPivot);
  rightElbowPivot.add(weaponPivot);

  capePivot.position.set(0, 0.72, -0.26);
  capeTailPivot.position.set(0, -0.52, -0.02);
  capePivot.add(capeTailPivot);

  let haloGroup: THREE.Group | undefined;
  const skinMat = makeMat(materials, baseEmissive, 0xf3dbc6, 0.05, 0.62);

  const addArticulatedLegs = (
    thighMat: THREE.MeshStandardMaterial,
    bootMat: THREE.MeshStandardMaterial,
    kneeMat: THREE.MeshStandardMaterial = bootMat
  ) => {
    for (const [legPivot, kneePivot] of [
      [leftLegPivot, leftKneePivot],
      [rightLegPivot, rightKneePivot],
    ] as const) {
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.42, 10), thighMat);
      thigh.position.y = -0.2;
      legPivot.add(thigh);

      const kneeGuard = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), kneeMat);
      kneeGuard.position.set(0, -0.4, 0.04);
      legPivot.add(kneeGuard);

      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.115, 0.4, 10), thighMat);
      shin.position.y = -0.19;
      kneePivot.add(shin);

      // Sculpted armored greave + rounded toe cap
      const bootCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.125, 0.22, 10), bootMat);
      bootCuff.position.set(0, -0.46, 0.01);
      const bootToe = new THREE.Mesh(new THREE.SphereGeometry(0.135, 10, 8), bootMat);
      bootToe.scale.set(0.95, 0.72, 1.48);
      bootToe.position.set(0, -0.51, 0.12);
      kneePivot.add(bootCuff, bootToe);
    }
  };

  const addWaistFaulds = (beltMat: THREE.MeshStandardMaterial, plateMat: THREE.MeshStandardMaterial) => {
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.4, 0.16, 10), beltMat);
    belt.position.y = 0.08;
    torsoGroup.add(belt);
    for (const side of [-1, 1]) {
      const tasset = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 0.32), plateMat);
      tasset.position.set(side * 0.36, -0.06, 0.02);
      tasset.rotation.z = side * -0.18;
      torsoGroup.add(tasset);
    }
  };

  const addArticulatedArms = (
    upperMat: THREE.MeshStandardMaterial,
    forearmMat: THREE.MeshStandardMaterial,
    pauldronMat?: THREE.MeshStandardMaterial,
    pauldronTrimMat?: THREE.MeshStandardMaterial
  ) => {
    for (const [armPivot, elbowPivot, side] of [
      [leftArmPivot, leftElbowPivot, -1],
      [rightArmPivot, rightElbowPivot, 1],
    ] as const) {
      if (pauldronMat) {
        const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), pauldronMat);
        pauldron.scale.set(1.15, 0.85, 1.08);
        armPivot.add(pauldron);
        if (pauldronTrimMat) {
          const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.04, 6, 14), pauldronTrimMat);
          rim.rotation.y = Math.PI / 2;
          rim.position.set(side * 0.08, -0.04, 0);
          armPivot.add(rim);
        }
      }
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.11, 0.32, 8), upperMat);
      upper.position.y = -0.15;
      armPivot.add(upper);

      const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.105, 8, 6), forearmMat);
      elbow.position.y = -0.28;
      armPivot.add(elbow);

      const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.095, 0.29, 8), forearmMat);
      forearm.position.y = -0.14;
      elbowPivot.add(forearm);

      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.095, 8, 6), skinMat);
      hand.position.y = -0.28;
      elbowPivot.add(hand);
    }
  };

  const addArticulatedCape = (
    width: number,
    mat: THREE.MeshStandardMaterial,
    trimMat?: THREE.MeshStandardMaterial
  ) => {
    const upper = new THREE.Mesh(new THREE.BoxGeometry(width, 0.56, 0.07), mat);
    upper.position.set(0, -0.26, -0.02);
    capePivot.add(upper);

    const lower = new THREE.Mesh(new THREE.BoxGeometry(width * 1.12, 0.64, 0.06), mat);
    lower.position.set(0, -0.31, 0);
    capeTailPivot.add(lower);

    if (trimMat) {
      const hem = new THREE.Mesh(new THREE.BoxGeometry(width * 1.14, 0.09, 0.08), trimMat);
      hem.position.set(0, -0.6, 0);
      capeTailPivot.add(hem);
    }
  };

  if (definitionId === 'valen') {
    const steelTex = createHeroArmorTexture('#3b4860', '#e5b84b', 'PLATE');
    const steelMat = makeMat(materials, baseEmissive, 0xd8e0ec, 0.72, 0.3, 0x000000, 0, steelTex);
    const goldMat = makeMat(materials, baseEmissive, 0xe8ba4e, 0.88, 0.22, 0x8a6112, 0.32);
    const capeMat = makeMat(
      materials,
      baseEmissive,
      team === 'ORDER' ? 0x2563eb : 0xb91c1c,
      0.18,
      0.65,
      0x000000,
      0,
      createHeroArmorTexture(team === 'ORDER' ? '#1d4ed8' : '#991b1b', '#eab308', 'ROBE')
    );
    addArticulatedLegs(steelMat, goldMat, goldMat);
    addWaistFaulds(goldMat, steelMat);

    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.38, 0.86, 10), steelMat);
    chest.position.y = 0.44;
    torsoGroup.add(chest);
    const breastplate = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.54, 0.5), goldMat);
    breastplate.position.set(0, 0.54, 0.06);
    torsoGroup.add(breastplate);
    const gorget = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.075, 6, 14), goldMat);
    gorget.rotation.x = Math.PI / 2;
    gorget.position.y = 0.86;
    torsoGroup.add(gorget);

    const helm = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 0.5, 8), steelMat);
    helm.position.y = 0.25;
    headGroup.add(helm);
    const crest = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.54, 5), goldMat);
    crest.position.set(0, 0.62, -0.02);
    crest.rotation.x = -0.18;
    headGroup.add(crest);
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.09, 0.1),
      makeMat(materials, baseEmissive, 0xfef08a, 0.2, 0.2, 0xfacc15, 1.15)
    );
    visor.position.set(0, 0.27, 0.24);
    headGroup.add(visor);

    addArticulatedArms(steelMat, steelMat, goldMat, steelMat);

    // Ornate Sun-Tower Shield on Left Forearm
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.24, 0.88), steelMat);
    shield.position.set(-0.2, -0.06, 0.26);
    shield.rotation.y = 0.26;
    leftElbowPivot.add(shield);
    const shieldBoss = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.24, 0),
      makeMat(materials, baseEmissive, 0xfef08a, 0.3, 0.2, 0xf59e0b, 0.95)
    );
    shieldBoss.position.set(-0.3, -0.06, 0.28);
    leftElbowPivot.add(shieldBoss);

    // Sunforged Greatsword with glowing edge
    const hilt = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.14), goldMat);
    hilt.position.set(0, 0, 0.16);
    weaponPivot.add(hilt);
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.15, 0.12, 1.72),
      makeMat(materials, baseEmissive, 0xf8fafc, 0.92, 0.14, 0xf59e0b, 0.55)
    );
    blade.position.set(0, 0, 0.98);
    weaponPivot.add(blade);
    const bladeTip = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.36, 4), goldMat);
    bladeTip.rotation.x = Math.PI / 2;
    bladeTip.position.set(0, 0, 1.98);
    weaponPivot.add(bladeTip);

    addArticulatedCape(0.88, capeMat, goldMat);
  } else if (definitionId === 'morgath') {
    const darkTex = createHeroArmorTexture('#1f2433', '#dc2626', 'LEATHER');
    const darkMat = makeMat(materials, baseEmissive, 0xcbd5e1, 0.35, 0.58, 0x000000, 0, darkTex);
    const crimsonMat = makeMat(materials, baseEmissive, 0xe11d48, 0.55, 0.32, 0xef4444, 0.55);
    const bladeMat = makeMat(materials, baseEmissive, 0xf8fafc, 0.92, 0.14, 0xef4444, 0.95);
    addArticulatedLegs(darkMat, darkMat, crimsonMat);
    addWaistFaulds(crimsonMat, darkMat);

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.31, 0.84, 8), darkMat);
    torso.position.y = 0.43;
    torsoGroup.add(torso);
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.09, 6, 14), crimsonMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 0.82;
    torsoGroup.add(scarf);

    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.39, 0.68, 8), darkMat);
    hood.position.set(0, 0.34, -0.02);
    hood.rotation.x = 0.2;
    headGroup.add(hood);
    const eyes = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.08, 0.14),
      makeMat(materials, baseEmissive, 0xfb923c, 0.1, 0.2, 0xf97316, 1.45)
    );
    eyes.position.set(0, 0.25, 0.23);
    headGroup.add(eyes);

    addArticulatedArms(darkMat, darkMat, darkMat, crimsonMat);

    // Twin Glowing Shadow Daggers with crossguards
    const offGuard = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.08), crimsonMat);
    offGuard.position.set(-0.04, -0.24, 0.1);
    leftElbowPivot.add(offGuard);
    const offDagger = new THREE.Mesh(new THREE.ConeGeometry(0.11, 1.12, 4), bladeMat);
    offDagger.rotation.x = Math.PI / 2;
    offDagger.position.set(-0.04, -0.24, 0.56);
    leftElbowPivot.add(offDagger);

    const mainGuard = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.08), crimsonMat);
    mainGuard.position.set(0.02, 0, 0.1);
    weaponPivot.add(mainGuard);
    const mainDagger = new THREE.Mesh(new THREE.ConeGeometry(0.11, 1.18, 4), bladeMat);
    mainDagger.rotation.x = Math.PI / 2;
    mainDagger.position.set(0.02, 0, 0.56);
    weaponPivot.add(mainDagger);

    addArticulatedCape(0.56, crimsonMat, darkMat);
  } else if (definitionId === 'seraphina') {
    const robeTex = createHeroArmorTexture('#1d365c', '#38bdf8', 'ROBE');
    const robeMat = makeMat(materials, baseEmissive, 0xe2e8f0, 0.35, 0.45, 0x0c4a6e, 0.18, robeTex);
    const goldMat = makeMat(materials, baseEmissive, 0xe8bc52, 0.85, 0.22, 0x854d0e, 0.2);
    const astralMat = makeMat(materials, baseEmissive, 0x38bdf8, 0.25, 0.14, 0x38bdf8, 1.15);
    addArticulatedLegs(robeMat, goldMat, goldMat);

    const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.94, 12), robeMat);
    skirt.position.y = 0.16;
    torsoGroup.add(skirt);
    const bodice = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.64, 10), goldMat);
    bodice.position.y = 0.56;
    torsoGroup.add(bodice);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 10), skinMat);
    head.position.y = 0.24;
    headGroup.add(head);
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.29, 12, 10),
      makeMat(materials, baseEmissive, 0xe2e8f0, 0.15, 0.45, 0x38bdf8, 0.15)
    );
    hair.position.set(0, 0.28, -0.06);
    headGroup.add(hair);
    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.04, 8, 18), goldMat);
    crown.position.y = 0.46;
    crown.rotation.x = Math.PI / 2.4;
    headGroup.add(crown);

    // Floating Astral Astrolabe Halo
    haloGroup = new THREE.Group();
    haloGroup.position.set(0, 0.74, -0.34);
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.055, 8, 28), astralMat);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.04, 6, 20), goldMat);
    haloGroup.add(ring1, ring2);
    torsoGroup.add(haloGroup);

    addArticulatedArms(robeMat, robeMat, goldMat, astralMat);

    const handOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), astralMat);
    handOrb.position.set(-0.04, -0.26, 0.24);
    leftElbowPivot.add(handOrb);

    const staffPole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.45, 8), goldMat);
    staffPole.position.set(0.02, 0.28, 0.18);
    staffPole.rotation.x = 0.25;
    weaponPivot.add(staffPole);
    const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), astralMat);
    orb.position.set(0.02, 1.44, 0.5);
    weaponPivot.add(orb);

    addArticulatedCape(0.74, robeMat, goldMat);
  } else if (definitionId === 'kaelen') {
    const leatherTex = createHeroArmorTexture('#523a2c', '#f97316', 'LEATHER');
    const leatherMat = makeMat(materials, baseEmissive, 0xe5d4c8, 0.25, 0.65, 0x000000, 0, leatherTex);
    const cinderMat = makeMat(materials, baseEmissive, 0xf97316, 0.55, 0.25, 0xea580c, 0.95);
    const bootMat = makeMat(materials, baseEmissive, 0x261e1a, 0.35, 0.6);
    addArticulatedLegs(leatherMat, bootMat, cinderMat);
    addWaistFaulds(bootMat, leatherMat);

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.34, 0.86, 8), leatherMat);
    torso.position.y = 0.43;
    torsoGroup.add(torso);
    const bandolier = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.16, 0.46), cinderMat);
    bandolier.position.set(0, 0.5, 0);
    bandolier.rotation.z = 0.35;
    torsoGroup.add(bandolier);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), skinMat);
    head.position.y = 0.22;
    headGroup.add(head);
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.56, 8), leatherMat);
    hood.position.set(0, 0.33, -0.03);
    hood.rotation.x = 0.15;
    headGroup.add(hood);
    const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.1), cinderMat);
    goggles.position.set(0, 0.26, 0.22);
    headGroup.add(goggles);

    addArticulatedArms(leatherMat, leatherMat, bootMat, cinderMat);

    const bracer = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, 0.2), cinderMat);
    bracer.position.set(0, -0.14, 0.04);
    leftElbowPivot.add(bracer);

    // Heavy Cinder Crossbow with glowing bolt rail
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 1.2), bootMat);
    stock.position.set(-0.08, 0.04, 0.46);
    weaponPivot.add(stock);
    const bowArc = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.12, 0.16), cinderMat);
    bowArc.position.set(-0.08, 0.05, 0.92);
    weaponPivot.add(bowArc);

    addArticulatedCape(0.7, makeMat(materials, baseEmissive, 0x332721, 0.15, 0.8), cinderMat);
  } else if (definitionId === 'aurelia') {
    const ivoryTex = createHeroArmorTexture('#f2ece1', '#eab308', 'ROBE');
    const ivoryMat = makeMat(materials, baseEmissive, 0xffffff, 0.22, 0.48, 0x000000, 0, ivoryTex);
    const goldMat = makeMat(materials, baseEmissive, 0xeab308, 0.86, 0.22, 0xca8a04, 0.45);
    const dawnMat = makeMat(materials, baseEmissive, 0x67e8f9, 0.25, 0.18, 0x38bdf8, 0.95);
    addArticulatedLegs(ivoryMat, goldMat, goldMat);

    const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.6, 0.92, 12), ivoryMat);
    skirt.position.y = 0.16;
    torsoGroup.add(skirt);
    const armor = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.64, 10), goldMat);
    armor.position.y = 0.56;
    torsoGroup.add(armor);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 10), skinMat);
    head.position.y = 0.24;
    headGroup.add(head);
    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.045, 8, 22), goldMat);
    crown.position.y = 0.58;
    crown.rotation.x = Math.PI / 2;
    headGroup.add(crown);

    // Radiant Multi-Feather Wing Crests
    haloGroup = new THREE.Group();
    haloGroup.position.set(0, 0.62, -0.34);
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.84, 1.04, 0.08), goldMat);
      wing.position.set(side * 0.6, 0.12, 0);
      wing.rotation.z = side * -0.44;
      const innerWing = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.72, 0.09), dawnMat);
      innerWing.position.set(side * 0.48, -0.05, 0.03);
      innerWing.rotation.z = side * -0.35;
      haloGroup.add(wing, innerWing);
    }
    torsoGroup.add(haloGroup);

    addArticulatedArms(ivoryMat, ivoryMat, goldMat, dawnMat);

    const tome = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.44, 0.14), goldMat);
    tome.position.set(-0.08, -0.18, 0.24);
    leftElbowPivot.add(tome);

    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.38, 8), goldMat);
    staff.position.set(0.02, 0.28, 0.16);
    staff.rotation.x = 0.2;
    weaponPivot.add(staff);
    const sunRing = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.055, 8, 18), dawnMat);
    sunRing.position.set(0.02, 1.42, 0.42);
    weaponPivot.add(sunRing);

    addArticulatedCape(0.76, ivoryMat, goldMat);
  } else {
    // Lingxiao: Celestial Swordmaster
    const robeTex = createHeroArmorTexture('#f1f5f9', '#0284c7', 'ROBE');
    const robeWhite = makeMat(materials, baseEmissive, 0xffffff, 0.22, 0.44, 0x000000, 0, robeTex);
    const azureMat = makeMat(materials, baseEmissive, 0x0ea5e9, 0.35, 0.4, 0x0369a1, 0.25);
    const goldMat = makeMat(materials, baseEmissive, 0xe8bc52, 0.86, 0.2, 0x854d0e, 0.24);
    const spiritBladeMat = makeMat(materials, baseEmissive, 0x5eead4, 0.45, 0.15, 0x14b8a6, 1.1);
    addArticulatedLegs(azureMat, goldMat, goldMat);
    addWaistFaulds(goldMat, azureMat);

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.34, 0.86, 10), robeWhite);
    torso.position.y = 0.43;
    torsoGroup.add(torso);
    const sash = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.18, 0.46), azureMat);
    sash.position.set(0, 0.52, 0.02);
    sash.rotation.z = -0.35;
    torsoGroup.add(sash);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 10), skinMat);
    head.position.y = 0.24;
    headGroup.add(head);
    const hair = new THREE.Mesh(
      new THREE.ConeGeometry(0.26, 0.66, 8),
      makeMat(materials, baseEmissive, 0x0f172a, 0.2, 0.55)
    );
    hair.position.set(0, 0.42, -0.15);
    hair.rotation.x = -0.62;
    headGroup.add(hair);
    const topknot = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.2, 8), goldMat);
    topknot.position.y = 0.52;
    headGroup.add(topknot);

    addArticulatedArms(robeWhite, azureMat, goldMat, spiritBladeMat);

    const talisman = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), spiritBladeMat);
    talisman.position.set(-0.02, -0.26, 0.18);
    leftElbowPivot.add(talisman);

    // Main Turquoise-Gold Rune Longsword
    const hilt = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.09, 0.12), goldMat);
    hilt.position.set(0, 0, 0.14);
    weaponPivot.add(hilt);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 1.88), spiritBladeMat);
    blade.position.set(0, 0, 1.06);
    weaponPivot.add(blade);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.3, 4), spiritBladeMat);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(0, 0, 2.12);
    weaponPivot.add(tip);

    // 3 Orbiting Spirit Swords
    for (let i = 0; i < 3; i++) {
      const sb = new THREE.Mesh(new THREE.ConeGeometry(0.095, 1.2, 4), spiritBladeMat);
      sb.rotation.x = Math.PI;
      torsoGroup.add(sb);
      spiritSwords.push(sb);
    }

    addArticulatedCape(0.7, azureMat, goldMat);
  }

  // Soft additive weapon energy glow sprite
  const glowTex = createSoftGlowTexture();
  if (glowTex) {
    const glowSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: accentTrailColor,
        transparent: true,
        opacity: 0.68,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const tipZ = definitionId === 'seraphina' || definitionId === 'aurelia' ? 0.45 : 1.05;
    const tipY = definitionId === 'seraphina' || definitionId === 'aurelia' ? 1.42 : 0.04;
    glowSprite.position.set(0, tipY, tipZ);
    glowSprite.scale.set(1.15, 1.15, 1);
    weaponPivot.add(glowSprite);
  }

  hipsGroup.add(leftLegPivot, rightLegPivot, torsoGroup);
  torsoGroup.add(headGroup, leftArmPivot, rightArmPivot, capePivot);
  root.add(hipsGroup);

  return {
    root,
    hipsGroup,
    torsoGroup,
    headGroup,
    leftArmPivot,
    rightArmPivot,
    leftElbowPivot,
    rightElbowPivot,
    weaponPivot,
    leftLegPivot,
    rightLegPivot,
    leftKneePivot,
    rightKneePivot,
    capePivot,
    capeTailPivot,
    haloGroup,
    spiritSwords,
    buffRing,
    teamRing,
    facingPointer,
    passiveMarkOrbs,
    homeguardRing,
    slashTrail,
    recallBeam,
    materials,
    baseEmissive,
    stridePhase: Math.random() * Math.PI * 2,
    visualFacing: 0,
    facingInitialized: false,
    turnVelocity: 0,
    moveBlend: 0,
    capePhase: Math.random() * Math.PI * 2,
    wasAirborne: false,
    landingSquash: 0,
    pose: {
      hipsY: 1.22,
      hipsRotZ: 0,
      torsoX: 0,
      torsoY: 0,
      torsoZ: 0,
      headX: 0,
      headY: 0,
      lLegX: -0.12,
      lLegZ: 0.04,
      lKneeX: 0.18,
      rLegX: 0.14,
      rLegZ: -0.04,
      rKneeX: 0.16,
      lArmX: 0,
      lArmY: 0,
      lArmZ: 0.1,
      lElbowX: -0.35,
      rArmX: 0,
      rArmY: 0,
      rArmZ: -0.1,
      rElbowX: -0.35,
      weaponX: 0,
      weaponY: 0,
      weaponZ: 0,
    },
  };
}

export function animateHeroRig(
  rig: HeroVisualAssembly,
  hero: HeroRuntimeState,
  dt: number,
  elapsed: number
): void {
  rig.root.position.set(hero.x, hero.airborneY, hero.z);

  // Dead collapse animation
  if (!hero.alive) {
    const collapse = clamp(1 - hero.deathAnimTimer, 0, 1);
    rig.hipsGroup.rotation.x = damp(rig.hipsGroup.rotation.x, -collapse * (Math.PI / 2), 14, dt);
    rig.hipsGroup.position.y = damp(rig.hipsGroup.position.y, 1.22 * (1 - collapse * 0.72), 14, dt);
    rig.slashTrail.visible = false;
    rig.homeguardRing.visible = false;
    if (rig.facingPointer) rig.facingPointer.visible = false;
    return;
  }
  if (rig.facingPointer) rig.facingPointer.visible = true;

  // Smooth exponential yaw turning & lean-into-turn momentum
  if (!rig.facingInitialized) {
    rig.visualFacing = hero.facing;
    rig.facingInitialized = true;
  }
  const angleDelta = shortestAngleDelta(rig.visualFacing, hero.facing);
  const yawLambda = hero.animState === 'ATTACK' || hero.animState.startsWith('SKILL') ? 28 : 18;
  rig.visualFacing += angleDelta * (dt > 0 ? 1 - Math.exp(-yawLambda * dt) : 0);
  const instTurnRate = dt > 0.002 ? angleDelta / Math.max(0.012, dt) : 0;
  rig.turnVelocity = damp(rig.turnVelocity, clamp(instTurnRate, -8, 8), 12, dt);

  rig.hipsGroup.rotation.y = rig.visualFacing;
  if (rig.facingPointer) {
    rig.facingPointer.rotation.y = rig.visualFacing;
  }
  if (rig.recallBeam.visible) {
    rig.recallBeam.rotation.y += dt * 2.2;
  }
  rig.hipsGroup.rotation.x = hero.dash?.spinRoll
    ? (hero.dash.elapsed / Math.max(0.01, hero.dash.duration)) * Math.PI * 2
    : damp(rig.hipsGroup.rotation.x, 0, 18, dt);

  // True white Hit-Flash on ALL materials (including dark non-emissive armor), restoring cleanly
  const hitFlash = hero.hitFlashTimer > 0 ? clamp(hero.hitFlashTimer / 0.14, 0, 1) : 0;
  for (let i = 0; i < rig.materials.length; i++) {
    const mat = rig.materials[i];
    const base = rig.baseEmissive[i];
    if (hitFlash > 0) {
      mat.emissive.setHex(0xffffff);
      mat.emissiveIntensity = Math.max(base.intensity, 1.15 * hitFlash);
    } else {
      mat.emissive.setHex(base.hex);
      mat.emissiveIntensity = base.intensity;
    }
  }

  // Homeguard spinning cyan wind ring
  const hasHomeguard = hero.buffs.some((b) => b.id === 'HOMEGUARD');
  rig.homeguardRing.visible = hasHomeguard;
  if (hasHomeguard) {
    rig.homeguardRing.rotation.z += dt * 7.5;
  }

  // Weapon swing trail ribbon visible during attack & skill active frames
  const isActionPose = hero.animState !== 'IDLE' && hero.animState !== 'RUN';
  if (isActionPose && hero.animTimer > 0.04) {
    const dur = hero.animState === 'ATTACK' ? 0.28 : 0.42;
    const p = clamp(1 - hero.animTimer / dur, 0, 1);
    const alpha = Math.sin(p * Math.PI) * 0.72;
    rig.slashTrail.visible = alpha > 0.04;
    rig.slashTrail.rotation.z = -1.2 + p * 2.6;
    const trScale = hero.animState === 'SKILL_2' ? 1.55 : hero.animState === 'ATTACK' ? 1.05 : 1.28;
    rig.slashTrail.scale.set(trScale, trScale, 1);
    (rig.slashTrail.material as THREE.MeshBasicMaterial).opacity = alpha;
  } else {
    rig.slashTrail.visible = false;
  }

  // Orbiting Lingxiao spirit swords (flare out when slashing or casting)
  if (rig.spiritSwords.length > 0) {
    const stacks = hero.passiveStacks['spiritBlades'] ?? 0;
    const orbitRad = isActionPose ? 1.12 : 0.84;
    const orbitSpeed = isActionPose ? 5.2 : 2.6;
    rig.spiritSwords.forEach((sw, idx) => {
      sw.visible = idx < stacks || stacks === 0;
      const ang = elapsed * orbitSpeed + (idx / 3) * Math.PI * 2;
      sw.position.set(
        Math.cos(ang) * orbitRad,
        0.78 + Math.sin(elapsed * 3.4 + idx) * 0.16,
        Math.sin(ang) * orbitRad - 0.15
      );
      sw.rotation.z = Math.sin(ang) * 0.35;
      sw.rotation.x = Math.PI + (isActionPose ? -0.45 : 0);
    });
  }

  if (rig.haloGroup) {
    rig.haloGroup.rotation.z += dt * (isActionPose ? 3.8 : 1.5);
  }

  // Detect landing squash trigger
  const isAirborne = hero.airborneY > 0.08;
  if (rig.wasAirborne && !isAirborne) {
    rig.landingSquash = 0.24;
  }
  rig.wasAirborne = isAirborne;
  rig.landingSquash = Math.max(0, rig.landingSquash - dt);
  const squashFactor = rig.landingSquash > 0 ? Math.sin((rig.landingSquash / 0.24) * Math.PI) : 0;

  // Smooth locomotion blend (0 = contrapposto idle, 1 = athletic run stride)
  rig.moveBlend = damp(rig.moveBlend, hero.isMoving ? 1 : 0, 14, dt);
  const liveSpeed = Math.hypot(hero.vx, hero.vz);
  if (rig.moveBlend > 0.04) {
    rig.stridePhase += dt * clamp(liveSpeed * 1.48, 8.5, 22);
  }

  const m = rig.moveBlend;
  const s = Math.sin(rig.stridePhase);
  const c = Math.cos(rig.stridePhase);
  const breath = Math.sin(elapsed * 2.6);
  const breathSub = Math.cos(elapsed * 1.3);

  // Base Idle (Contrapposto)
  let tHipsY = 1.22 + breath * 0.025;
  let tHipsRotZ = clamp(-rig.turnVelocity * 0.032, -0.22, 0.22) + breathSub * 0.02;
  let tTorsoX = breath * 0.02;
  let tTorsoY = -0.14 + breathSub * 0.03;
  let tTorsoZ = 0;
  let tHeadX = -breath * 0.02;
  let tHeadY = 0.14 + clamp(rig.turnVelocity * 0.045, -0.32, 0.32);

  let tLLegX = -0.12;
  let tLLegZ = 0.05;
  let tLKneeX = 0.18;
  let tRLegX = 0.14;
  let tRLegZ = -0.05;
  let tRKneeX = 0.16;

  // Running Cycle blended in proportionally by rig.moveBlend
  if (m > 0.01) {
    const leanById =
      hero.definitionId === 'morgath'
        ? 0.28
        : hero.definitionId === 'seraphina' || hero.definitionId === 'aurelia'
          ? 0.13
          : 0.2;
    const runLLegX = s * 0.72;
    const runRLegX = -s * 0.72;
    const runLKneeX = 0.22 + Math.max(0, -Math.sin(rig.stridePhase - 0.55)) * 1.05;
    const runRKneeX = 0.22 + Math.max(0, Math.sin(rig.stridePhase - 0.55)) * 1.05;
    const bounce = Math.abs(c) * 0.11 + 0.02;

    tHipsY = tHipsY * (1 - m) + (1.22 + bounce) * m;
    tTorsoX = tTorsoX * (1 - m) + leanById * m;
    tTorsoY = tTorsoY * (1 - m) + -s * 0.22 * m;
    tHeadX = tHeadX * (1 - m) + -leanById * 0.65 * m;
    tLLegX = tLLegX * (1 - m) + runLLegX * m;
    tRLegX = tRLegX * (1 - m) + runRLegX * m;
    tLKneeX = tLKneeX * (1 - m) + runLKneeX * m;
    tRKneeX = tRKneeX * (1 - m) + runRKneeX * m;
  }

  // Seraphina astral hover poise
  if (hero.definitionId === 'seraphina') {
    tHipsY += 0.1 + Math.sin(elapsed * 3.1) * 0.06;
  }

  // Mid-air Jump / Knockup Pose & Landing Squash Cushion
  if (isAirborne) {
    tLLegX = -0.58;
    tLKneeX = 0.96;
    tRLegX = 0.42;
    tRKneeX = 0.35;
    tTorsoX += 0.12;
  } else if (squashFactor > 0.01) {
    tHipsY -= 0.18 * squashFactor;
    tLKneeX += 0.48 * squashFactor;
    tRKneeX += 0.48 * squashFactor;
    tLLegX -= 0.22 * squashFactor;
    tRLegX -= 0.22 * squashFactor;
  }

  // Default Upper-Body Pose by Hero Archetype & Locomotion
  let tLArmX = -0.1 * (1 - m) + -s * 0.58 * m + breath * 0.05;
  let tLArmY = 0;
  let tLArmZ = 0.16;
  let tLElbowX = -0.35 * (1 - m) - 0.58 * m;

  let tRArmX = 0.08 * (1 - m) + s * 0.52 * m - breath * 0.05;
  let tRArmY = 0;
  let tRArmZ = -0.16;
  let tRElbowX = -0.35 * (1 - m) - 0.52 * m;

  let tWeaponX = 0;
  let tWeaponY = 0;
  let tWeaponZ = 0;

  if (hero.definitionId === 'kaelen' && hero.animState === 'IDLE') {
    tRArmX = -0.82;
    tRElbowX = -0.38;
    tLArmX = -0.78;
    tLArmY = 0.36;
    tLElbowX = -0.45;
  } else if (hero.definitionId === 'lingxiao' && hero.animState === 'IDLE') {
    tRArmX = 0.24;
    tRElbowX = -0.22;
    tLArmX = -0.42;
    tLElbowX = -0.62;
  }

  // Hero-Specific Combat Choreography Layer (preserves legs if moving = crisp orb-walking!)
  let poseLambda = 16;

  if (hero.dash?.spinRoll) {
    // Kaelen tactical somersault tuck
    tLLegX = -0.65;
    tRLegX = -0.65;
    tLKneeX = 1.25;
    tRKneeX = 1.25;
    tLArmX = -0.95;
    tRArmX = -0.95;
    tLElbowX = -1.1;
    tRElbowX = -1.1;
    poseLambda = 28;
  } else if (hero.animState === 'ATTACK') {
    poseLambda = 28;
    const p = clamp(1 - hero.animTimer / 0.28, 0, 1);
    const swing = Math.sin(p * Math.PI);
    const wind = p < 0.28 ? -p / 0.28 : Math.sin(((p - 0.28) / 0.72) * Math.PI);
    const strikeIdx = hero.basicAttackCounter % 3;

    if (!hero.isMoving && !isAirborne) {
      // Dynamic forward combat lunge when planted
      tHipsY -= 0.07 * swing;
      tLLegX = -0.36 * swing;
      tLKneeX = 0.54 * swing;
      tRLegX = 0.32 * swing;
    }

    if (hero.definitionId === 'kaelen') {
      const recoil = Math.sin(clamp(p * 1.4, 0, 1) * Math.PI);
      tRArmX = -1.18 - 0.38 * recoil;
      tRElbowX = -0.35 + 0.25 * recoil;
      tLArmX = -1.08 - 0.25 * recoil;
      tLArmY = 0.52;
      tLElbowX = -0.42;
      tTorsoX = -0.14 * recoil;
      tWeaponX = -0.24 * recoil;
    } else if (hero.definitionId === 'morgath') {
      if (strikeIdx === 1) {
        // Offhand left dagger cross-slash
        tLArmX = -1.55 * wind;
        tLArmY = 0.85 * swing;
        tLElbowX = -0.45 * (1 - swing);
        tRArmX = 0.45 * swing;
        tTorsoY = -0.65 * swing;
      } else if (strikeIdx === 2) {
        // Twin X-scissor cross cut
        tRArmX = -1.45 * swing;
        tRArmY = -0.75 * swing;
        tLArmX = -1.45 * swing;
        tLArmY = 0.75 * swing;
        tTorsoX = 0.26 * swing;
        tWeaponZ = 0.3 * swing;
      } else {
        tRArmX = -1.55 * wind;
        tRArmY = -0.82 * swing;
        tRElbowX = -0.35 * (1 - swing);
        tTorsoY = 0.65 * swing;
      }
    } else if (hero.definitionId === 'seraphina' || hero.definitionId === 'aurelia') {
      tRArmX = -1.35 * swing;
      tRElbowX = -0.25 * (1 - swing);
      tLArmX = -1.05 * swing;
      tLElbowX = -0.25;
      tTorsoY = (strikeIdx === 1 ? -0.35 : 0.35) * swing;
      tWeaponX = 0.35 * swing;
    } else {
      // Valen & Lingxiao 3-hit sword combo
      if (strikeIdx === 1) {
        // Backhand reverse cleave
        tRArmX = -1.35 * swing;
        tRArmY = 1.05 * (p * 1.4 - 0.4);
        tRArmZ = -0.65 * swing;
        tRElbowX = -0.22;
        tTorsoY = -0.62 * swing;
        tWeaponY = 0.55 * swing;
      } else if (strikeIdx === 2) {
        // Lunging pierce / overhead sun strike
        tRArmX = -1.75 * swing;
        tRElbowX = -0.1;
        tLArmX = hero.definitionId === 'valen' ? -1.15 * swing : 0.45 * swing;
        tTorsoX = 0.25 * swing;
        tTorsoY = 0.32 * swing;
        tWeaponX = 0.68 * swing;
      } else {
        // Forehand diagonal cleave
        tRArmX = -1.65 * wind;
        tRArmY = -0.85 * swing;
        tRElbowX = -0.2;
        tLArmX = 0.48 * swing;
        tTorsoY = 0.68 * swing;
        tWeaponX = 0.42 * swing;
      }
    }
  } else if (hero.animState === 'SKILL_0') {
    poseLambda = 30;
    const p = clamp(1 - hero.animTimer / 0.42, 0, 1);
    const swing = Math.sin(p * Math.PI);

    if (hero.definitionId === 'lingxiao') {
      if (hero.comboSkill0Stage === 0) {
        // 3rd stage 360° whirlwind spin dash
        tTorsoY = p * Math.PI * 2;
        tRArmX = -1.45;
        tRArmZ = -0.95;
        tLArmX = -1.2;
        tLArmZ = 0.85;
        tWeaponY = 0.65;
        tHipsY += 0.22 * swing;
      } else if (hero.comboSkill0Stage === 2) {
        // 2nd stage reverse draw dash
        tTorsoY = -0.85 * swing;
        tTorsoX = 0.28 * swing;
        tRArmX = -1.6 * swing;
        tRArmY = 0.9 * swing;
        tWeaponX = 0.55 * swing;
      } else {
        // 1st stage iaido pierce lunge
        tTorsoY = 0.8 * swing;
        tTorsoX = 0.32 * swing;
        tRArmX = -1.55 * swing;
        tRElbowX = -0.08;
        tWeaponX = 0.72 * swing;
      }
    } else if (hero.definitionId === 'valen') {
      // Shield charge bash
      tLArmX = -1.45 * swing;
      tLArmY = 0.55 * swing;
      tLElbowX = -0.4;
      tRArmX = 0.55 * swing;
      tTorsoX = 0.35 * swing;
      tHipsY -= 0.08 * swing;
    } else if (hero.definitionId === 'morgath') {
      // Shadow blink ambush cross-cut
      tRArmX = -1.65 * swing;
      tLArmX = -1.55 * swing;
      tTorsoX = 0.32 * swing;
      tWeaponZ = 0.5 * swing;
    } else {
      tRArmX = -1.5 * swing;
      tLArmX = -0.85 * swing;
      tTorsoY = 0.5 * swing;
      tWeaponX = 0.45 * swing;
    }
  } else if (hero.animState === 'SKILL_1' || hero.animState === 'SKILL_2') {
    poseLambda = 26;
    const p = clamp(1 - hero.animTimer / 0.42, 0, 1);
    const raise = Math.sin(p * Math.PI);

    if (hero.animState === 'SKILL_1') {
      if (hero.definitionId === 'morgath' || hero.definitionId === 'lingxiao') {
        tTorsoY = p * Math.PI * 2;
        tRArmX = -1.45 * raise;
        tRArmZ = -1.1 * raise;
        tLArmX = -1.45 * raise;
        tLArmZ = 1.1 * raise;
        tHipsY += 0.16 * raise;
      } else {
        tRArmX = -2.05 * raise;
        tLArmX = -1.75 * raise;
        tLArmZ = 0.75 * raise;
        tRArmZ = -0.75 * raise;
        tHipsY += 0.18 * raise;
      }
    } else {
      // Ultimate SKILL_2
      if (hero.definitionId === 'valen' || hero.definitionId === 'lingxiao') {
        tRArmX = -2.45 * raise;
        tLArmX = -1.85 * raise;
        tRElbowX = -0.15;
        tTorsoX = p < 0.5 ? -0.25 * raise : 0.35 * (1 - p);
        tWeaponX = p > 0.5 ? 0.65 * raise : -0.35 * raise;
        tHipsY += 0.24 * raise;
      } else {
        tRArmX = -2.25 * raise;
        tLArmX = -2.05 * raise;
        tLArmZ = 0.65 * raise;
        tRArmZ = -0.65 * raise;
        tTorsoX = -0.18 * raise;
        tHipsY += 0.22 * raise;
      }
    }
  }

  // Exponentially damp all skeleton joints
  const ps = rig.pose;
  const isSpinSkill =
    (hero.animState === 'SKILL_0' && hero.definitionId === 'lingxiao' && hero.comboSkill0Stage === 0) ||
    (hero.animState === 'SKILL_1' && (hero.definitionId === 'morgath' || hero.definitionId === 'lingxiao'));
  if (!isSpinSkill) {
    ps.torsoY = shortestAngleDelta(0, ps.torsoY);
  }
  ps.hipsY = damp(ps.hipsY, tHipsY, 18, dt);
  ps.hipsRotZ = damp(ps.hipsRotZ, tHipsRotZ, 14, dt);
  ps.torsoX = damp(ps.torsoX, tTorsoX, poseLambda, dt);
  ps.torsoY = damp(ps.torsoY, tTorsoY, poseLambda, dt);
  ps.torsoZ = damp(ps.torsoZ, tTorsoZ, poseLambda, dt);
  ps.headX = damp(ps.headX, tHeadX, 16, dt);
  ps.headY = damp(ps.headY, tHeadY, 16, dt);

  ps.lLegX = damp(ps.lLegX, tLLegX, 20, dt);
  ps.lLegZ = damp(ps.lLegZ, tLLegZ, 16, dt);
  ps.lKneeX = damp(ps.lKneeX, tLKneeX, 22, dt);
  ps.rLegX = damp(ps.rLegX, tRLegX, 20, dt);
  ps.rLegZ = damp(ps.rLegZ, tRLegZ, 16, dt);
  ps.rKneeX = damp(ps.rKneeX, tRKneeX, 22, dt);

  ps.lArmX = damp(ps.lArmX, tLArmX, poseLambda, dt);
  ps.lArmY = damp(ps.lArmY, tLArmY, poseLambda, dt);
  ps.lArmZ = damp(ps.lArmZ, tLArmZ, poseLambda, dt);
  ps.lElbowX = damp(ps.lElbowX, tLElbowX, poseLambda, dt);
  ps.rArmX = damp(ps.rArmX, tRArmX, poseLambda, dt);
  ps.rArmY = damp(ps.rArmY, tRArmY, poseLambda, dt);
  ps.rArmZ = damp(ps.rArmZ, tRArmZ, poseLambda, dt);
  ps.rElbowX = damp(ps.rElbowX, tRElbowX, poseLambda, dt);

  ps.weaponX = damp(ps.weaponX, tWeaponX, poseLambda, dt);
  ps.weaponY = damp(ps.weaponY, tWeaponY, poseLambda, dt);
  ps.weaponZ = damp(ps.weaponZ, tWeaponZ, poseLambda, dt);

  // Apply to Three.js transforms
  rig.hipsGroup.position.y = ps.hipsY;
  rig.hipsGroup.rotation.z = ps.hipsRotZ;

  rig.torsoGroup.rotation.set(ps.torsoX, ps.torsoY, ps.torsoZ);
  rig.headGroup.rotation.set(ps.headX, ps.headY, 0);

  rig.leftLegPivot.rotation.set(ps.lLegX, 0, ps.lLegZ);
  rig.leftKneePivot.rotation.x = ps.lKneeX;
  rig.rightLegPivot.rotation.set(ps.rLegX, 0, ps.rLegZ);
  rig.rightKneePivot.rotation.x = ps.rKneeX;

  rig.leftArmPivot.rotation.set(ps.lArmX, ps.lArmY, ps.lArmZ);
  rig.leftElbowPivot.rotation.x = ps.lElbowX;
  rig.rightArmPivot.rotation.set(ps.rArmX, ps.rArmY, ps.rArmZ);
  rig.rightElbowPivot.rotation.x = ps.rElbowX;
  rig.weaponPivot.rotation.set(ps.weaponX, ps.weaponY, ps.weaponZ);

  // 2-Segment Travelling-Wave Cape Simulation
  rig.capePhase += dt * (3.2 + rig.moveBlend * 9.5 + (isActionPose ? 5.0 : 0));
  const targetCapeX =
    0.14 +
    rig.moveBlend * 0.4 +
    Math.sin(rig.capePhase) * (0.05 + rig.moveBlend * 0.14) +
    clamp(-hero.airborneVelY * 0.035, -0.25, 0.35);
  const targetCapeTailX = 0.08 + Math.sin(rig.capePhase - 1.15) * (0.08 + rig.moveBlend * 0.24);
  const targetCapeZ = clamp(-rig.turnVelocity * 0.045, -0.3, 0.3);

  rig.capePivot.rotation.x = damp(rig.capePivot.rotation.x, targetCapeX, 16, dt);
  rig.capePivot.rotation.z = damp(rig.capePivot.rotation.z, targetCapeZ, 12, dt);
  rig.capeTailPivot.rotation.x = damp(rig.capeTailPivot.rotation.x, targetCapeTailX, 16, dt);
}

export function createMinionMesh(type: MinionType, team: Team): THREE.Group {
  const grp = new THREE.Group();
  const primary = team === 'ORDER' ? 0x2563eb : 0xdc2626;
  const trim = team === 'ORDER' ? 0x7dd3fc : 0xfca5a5;
  const bodyMat = new THREE.MeshStandardMaterial({ color: primary, metalness: 0.45, roughness: 0.42 });
  const trimMat = new THREE.MeshStandardMaterial({
    color: trim,
    emissive: primary,
    emissiveIntensity: 0.28,
    metalness: 0.65,
    roughness: 0.28,
  });
  grp.userData.flashMat = bodyMat;

  const shadowRadius = type === 'TITAN' ? 1.6 : type === 'SIEGE' ? 1.15 : 0.72;
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(shadowRadius, 16),
    new THREE.MeshBasicMaterial({ color: 0x050b12, transparent: true, opacity: 0.45, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.04;
  grp.add(shadow);

  if (type === 'TITAN') {
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 0.85, 2.3, 8), bodyMat);
    torso.position.y = 1.65;
    grp.add(torso);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.78, 0.75), trimMat);
    head.position.y = 3.15;
    grp.add(head);
    for (const side of [-1, 1]) {
      const sh = new THREE.Mesh(new THREE.DodecahedronGeometry(0.55, 0), trimMat);
      sh.position.set(side * 1.25, 2.45, 0);
      grp.add(sh);
    }
    const weapon = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 2.5), trimMat);
    weapon.position.set(1.25, 1.6, 1.0);
    grp.add(weapon);
    return grp;
  }

  if (type === 'SIEGE') {
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.65, 1.65), bodyMat);
    chassis.position.y = 0.55;
    grp.add(chassis);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 1.5, 8), trimMat);
    barrel.rotation.x = Math.PI / 2.3;
    barrel.position.set(0, 1.0, 0.45);
    grp.add(barrel);
    for (const wx of [-0.65, 0.65]) {
      for (const wz of [-0.55, 0.55]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.16, 10), trimMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(wx, 0.28, wz);
        grp.add(wheel);
      }
    }
    return grp;
  }

  if (type === 'RANGED') {
    const robe = new THREE.Mesh(new THREE.ConeGeometry(0.46, 1.2, 8), bodyMat);
    robe.position.y = 0.6;
    grp.add(robe);
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.44, 6), trimMat);
    hood.position.y = 1.32;
    grp.add(hood);
    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.3, 6), trimMat);
    staff.position.set(0.4, 0.85, 0.22);
    grp.add(staff);
    return grp;
  }

  // MELEE Footman
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.3, 0.92, 7), bodyMat);
  torso.position.y = 0.62;
  grp.add(torso);
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), trimMat);
  helm.position.y = 1.24;
  grp.add(helm);
  const shield = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.68, 0.52), trimMat);
  shield.position.set(-0.42, 0.72, 0.2);
  grp.add(shield);
  const spear = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.35, 6), trimMat);
  spear.rotation.x = Math.PI / 2.2;
  spear.position.set(0.4, 0.75, 0.45);
  grp.add(spear);
  return grp;
}

export function createMonsterMesh(kind: JungleCampKind): THREE.Group {
  const grp = new THREE.Group();
  const shadowRad =
    kind === 'ARCANE_LORD' || kind === 'ABYSSAL_DRAKE'
      ? 2.45
      : kind === 'BLUE_BUFF' || kind === 'RED_BUFF'
        ? 1.55
        : 1.0;
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(shadowRad, 18),
    new THREE.MeshBasicMaterial({ color: 0x050b12, transparent: true, opacity: 0.48, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.04;
  grp.add(shadow);

  if (kind === 'ABYSSAL_DRAKE') {
    const scaleMat = new THREE.MeshStandardMaterial({ color: 0x9a3412, emissive: 0xea580c, emissiveIntensity: 0.35, roughness: 0.4 });
    const hornMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.6, roughness: 0.3 });
    grp.userData.flashMat = scaleMat;
    grp.userData.baseEmissiveHex = 0xea580c;
    grp.userData.baseEmissiveIntensity = 0.35;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.2, 2.8, 8), scaleMat);
    body.rotation.x = Math.PI / 2.4;
    body.position.y = 2.0;
    grp.add(body);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.4, 6), scaleMat);
    head.rotation.x = Math.PI / 2;
    head.position.set(0, 3.0, 1.45);
    grp.add(head);
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.12, 1.6), hornMat);
      wing.position.set(side * 1.85, 2.6, 0);
      wing.rotation.z = side * 0.35;
      grp.add(wing);
    }
    return grp;
  }

  if (kind === 'ARCANE_LORD') {
    const armorMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, metalness: 0.7, roughness: 0.25, emissive: 0x0284c7, emissiveIntensity: 0.4 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.85, roughness: 0.2 });
    grp.userData.flashMat = armorMat;
    grp.userData.baseEmissiveHex = 0x0284c7;
    grp.userData.baseEmissiveIntensity = 0.4;
    const torso = new THREE.Mesh(new THREE.OctahedronGeometry(1.65, 0), armorMat);
    torso.position.y = 2.5;
    grp.add(torso);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.14, 8, 24), goldMat);
    halo.position.y = 2.6;
    halo.rotation.x = Math.PI / 2.5;
    grp.add(halo);
    return grp;
  }

  if (kind === 'BLUE_BUFF' || kind === 'RED_BUFF') {
    const col = kind === 'BLUE_BUFF' ? 0x0ea5e9 : 0xef4444;
    const mat = new THREE.MeshStandardMaterial({ color: 0x2d3748, roughness: 0.75 });
    const coreMat = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.9 });
    grp.userData.flashMat = mat;
    const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(1.2, 0), mat);
    torso.position.y = 1.6;
    grp.add(torso);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), coreMat);
    core.position.set(0, 1.65, 0.85);
    grp.add(core);
    for (const side of [-1, 1]) {
      const boulder = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.95, 0.75), mat);
      boulder.position.set(side * 1.35, 1.9, 0.15);
      grp.add(boulder);
    }
    return grp;
  }

  if (kind === 'RIVER_SPIRIT') {
    const spiritMat = new THREE.MeshStandardMaterial({ color: 0x2dd4bf, emissive: 0x0d9488, emissiveIntensity: 0.55, roughness: 0.3 });
    grp.userData.flashMat = spiritMat;
    grp.userData.baseEmissiveHex = 0x0d9488;
    grp.userData.baseEmissiveIntensity = 0.55;
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.78, 12, 8), spiritMat);
    shell.scale.set(1.2, 0.75, 1.3);
    shell.position.y = 0.65;
    grp.add(shell);
    return grp;
  }

  if (kind === 'GARGOYLE') {
    const stone = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.8 });
    grp.userData.flashMat = stone;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.58, 1.25, 6), stone);
    body.position.y = 0.9;
    grp.add(body);
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.7, 0.1), stone);
      wing.position.set(side * 0.75, 1.25, -0.2);
      wing.rotation.z = side * -0.4;
      grp.add(wing);
    }
    return grp;
  }

  // WOLF / BOAR quadruped
  const fur = new THREE.MeshStandardMaterial({
    color: kind === 'BOAR' ? 0x78350f : 0x475569,
    roughness: 0.75,
  });
  grp.userData.flashMat = fur;
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.68, 1.45), fur);
  body.position.y = 0.72;
  grp.add(body);
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.68, 5), fur);
  head.rotation.x = Math.PI / 2;
  head.position.set(0, 0.85, 0.95);
  grp.add(head);
  return grp;
}
