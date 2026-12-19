import * as THREE from 'three';
import type { EngineVFXEvent } from '../engine/MatchEngine';
import { createBeamGradientTexture, createSoftGlowTexture } from './ProceduralTextures';

interface ActiveVFX {
  mesh: THREE.Object3D;
  mat?: THREE.MeshBasicMaterial | THREE.SpriteMaterial;
  age: number;
  duration: number;
  startScale: number;
  endScale: number;
  scaleYStart?: number;
  scaleYEnd?: number;
  startY?: number;
  endY?: number;
  vx?: number;
  vy?: number;
  vz?: number;
  gravity?: number;
  spinSpeed?: number;
  baseOpacity?: number;
  sharedGeo?: boolean;
}

const MAX_ACTIVE_VFX = 180;

export class VFXManager {
  private readonly scene: THREE.Scene;
  private active: ActiveVFX[] = [];
  private aimGroup: THREE.Group;
  private aimArrowMesh: THREE.Mesh;
  private aimCircleMesh: THREE.Mesh;
  private aimRangeRing: THREE.Mesh;

  // Shared reusable primitive geometries for zero-allocation particle bursts
  private readonly geoSpark = new THREE.OctahedronGeometry(0.18, 0);
  private readonly geoRingThin = new THREE.RingGeometry(0.76, 1.0, 32);
  private readonly geoRingWide = new THREE.RingGeometry(0.42, 1.0, 32);
  private readonly geoDisc = new THREE.CircleGeometry(1.0, 24);
  private readonly geoArc = new THREE.RingGeometry(0.62, 1.0, 24, 1, 0, Math.PI * 1.28);
  private readonly geoArcCore = new THREE.RingGeometry(0.78, 0.94, 24, 1, 0.08, Math.PI * 1.12);
  private readonly geoPillar = new THREE.CylinderGeometry(0.78, 1.02, 1.0, 20, 1, true);
  private readonly geoStarBar = new THREE.PlaneGeometry(2.6, 0.32);
  private readonly glowTex = createSoftGlowTexture();
  private readonly beamTex = createBeamGradientTexture();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.aimGroup = new THREE.Group();
    this.aimGroup.visible = false;

    this.aimArrowMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.8, 1),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.5,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.aimArrowMesh.rotation.x = -Math.PI / 2;

    this.aimCircleMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.84, 1.0, 36),
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.aimCircleMesh.rotation.x = -Math.PI / 2;

    this.aimRangeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.96, 1.0, 48),
      new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.aimRangeRing.rotation.x = -Math.PI / 2;

    this.aimGroup.add(this.aimArrowMesh, this.aimCircleMesh, this.aimRangeRing);
    this.scene.add(this.aimGroup);
  }

  public showAimTelegraph(
    originX: number,
    originZ: number,
    targetX: number,
    targetZ: number,
    targeting: 'DIRECTION' | 'AREA' | 'SELF',
    range: number,
    radius: number,
    isCancelHovered: boolean
  ): void {
    this.aimGroup.visible = true;
    const color = isCancelHovered ? 0xef4444 : 0x38bdf8;
    (this.aimArrowMesh.material as THREE.MeshBasicMaterial).color.setHex(color);
    (this.aimCircleMesh.material as THREE.MeshBasicMaterial).color.setHex(
      isCancelHovered ? 0xef4444 : 0xfacc15
    );

    this.aimRangeRing.visible = targeting !== 'SELF';
    this.aimRangeRing.position.set(originX, 0.12, originZ);
    this.aimRangeRing.scale.set(range, range, 1);

    if (targeting === 'SELF') {
      this.aimArrowMesh.visible = false;
      this.aimCircleMesh.visible = true;
      this.aimCircleMesh.position.set(originX, 0.14, originZ);
      this.aimCircleMesh.scale.set(radius, radius, 1);
      return;
    }

    if (targeting === 'DIRECTION') {
      this.aimCircleMesh.visible = false;
      this.aimArrowMesh.visible = true;
      const dx = targetX - originX;
      const dz = targetZ - originZ;
      const angle = Math.atan2(dx, dz);
      this.aimArrowMesh.position.set(
        originX + Math.sin(angle) * (range * 0.5),
        0.14,
        originZ + Math.cos(angle) * (range * 0.5)
      );
      this.aimArrowMesh.rotation.set(-Math.PI / 2, 0, angle);
      this.aimArrowMesh.scale.set(Math.max(1.2, radius * 0.72), range, 1);
      return;
    }

    this.aimArrowMesh.visible = false;
    this.aimCircleMesh.visible = true;
    const dx = targetX - originX;
    const dz = targetZ - originZ;
    const dist = Math.hypot(dx, dz);
    const clamped = Math.min(dist, range);
    const nx = dist > 0.01 ? dx / dist : 0;
    const nz = dist > 0.01 ? dz / dist : 1;
    this.aimCircleMesh.position.set(originX + nx * clamped, 0.15, originZ + nz * clamped);
    this.aimCircleMesh.scale.set(radius, radius, 1);
  }

  public hideAimTelegraph(): void {
    this.aimGroup.visible = false;
  }

  private pushVfx(fx: ActiveVFX): void {
    if (this.active.length >= MAX_ACTIVE_VFX) {
      const oldest = this.active.shift();
      if (oldest) this.disposeEntry(oldest);
    }
    this.scene.add(fx.mesh);
    this.active.push(fx);
  }

  private spawnGlowSprite(
    x: number,
    y: number,
    z: number,
    color: number,
    startScale: number,
    endScale: number,
    duration: number,
    opacity = 0.9
  ): void {
    if (!this.glowTex) return;
    const mat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x, y, z);
    this.pushVfx({
      mesh: sp,
      mat,
      age: 0,
      duration,
      startScale,
      endScale,
      startY: y,
      endY: y + 0.35,
      baseOpacity: opacity,
      sharedGeo: true,
    });
  }

  private spawnVolumetricPillar(
    x: number,
    z: number,
    color: number,
    startRadius: number,
    endRadius: number,
    heightStart: number,
    heightEnd: number,
    duration: number,
    opacity = 0.72
  ): void {
    const params: THREE.MeshBasicMaterialParameters = {
      color,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    };
    if (this.beamTex) params.alphaMap = this.beamTex;
    const mat = new THREE.MeshBasicMaterial(params);
    const pillar = new THREE.Mesh(this.geoPillar, mat);
    pillar.position.set(x, heightStart * 0.5, z);
    this.pushVfx({
      mesh: pillar,
      mat,
      age: 0,
      duration,
      startScale: startRadius,
      endScale: endRadius,
      scaleYStart: heightStart,
      scaleYEnd: heightEnd,
      spinSpeed: 2.2,
      baseOpacity: opacity,
      sharedGeo: true,
    });
  }

  private spawnSparkBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    color: number,
    speed: number,
    duration: number,
    gravity = 16,
    scale = 1.0
  ): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xffffff : color,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.geoSpark, mat);
      mesh.position.set(x, y, z);
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
      const spd = speed * (0.6 + Math.random() * 0.65);
      this.pushVfx({
        mesh,
        mat,
        age: 0,
        duration: duration * (0.75 + Math.random() * 0.4),
        startScale: scale * (0.85 + Math.random() * 0.5),
        endScale: 0.05,
        vx: Math.cos(ang) * spd,
        vy: speed * (0.35 + Math.random() * 0.65),
        vz: Math.sin(ang) * spd,
        gravity,
        spinSpeed: 10,
        baseOpacity: 0.95,
        sharedGeo: true,
      });
    }
  }

  private spawnFlatRing(
    geo: THREE.BufferGeometry,
    x: number,
    y: number,
    z: number,
    color: number,
    startScale: number,
    endScale: number,
    duration: number,
    opacity = 0.88,
    spinSpeed = 0
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    this.pushVfx({
      mesh,
      mat,
      age: 0,
      duration,
      startScale,
      endScale,
      spinSpeed,
      baseOpacity: opacity,
      sharedGeo: true,
    });
  }

  public spawnFromEvent(ev: EngineVFXEvent): void {
    if (ev.type === 'HIT_SPARK') {
      this.spawnGlowSprite(ev.x, 1.3, ev.z, ev.color, 0.9, ev.radius * 2.0, 0.18, 0.9);
      this.spawnFlatRing(this.geoRingThin, ev.x, 0.2, ev.z, ev.color, 0.3, ev.radius, 0.22, 0.72);
      this.spawnSparkBurst(ev.x, 1.25, ev.z, ev.radius > 1.5 ? 7 : 5, ev.color, 7.5, 0.3, 18, 0.95);
      return;
    }

    if (ev.type === 'CRIT_BURST') {
      this.spawnGlowSprite(ev.x, 1.45, ev.z, 0xfef08a, 1.4, 3.8, 0.26, 0.98);
      for (const rotZ of [0.4, -0.4, Math.PI / 2 + 0.4]) {
        const mat = new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          transparent: true,
          opacity: 0.96,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const bar = new THREE.Mesh(this.geoStarBar, mat);
        bar.position.set(ev.x, 1.45, ev.z);
        bar.rotation.set(-Math.PI / 4, rotZ, rotZ);
        this.pushVfx({
          mesh: bar,
          mat,
          age: 0,
          duration: 0.22,
          startScale: 0.55,
          endScale: 1.55,
          baseOpacity: 0.96,
          sharedGeo: true,
        });
      }
      this.spawnFlatRing(this.geoRingThin, ev.x, 0.22, ev.z, ev.color, 0.4, ev.radius * 1.15, 0.3, 0.92);
      this.spawnSparkBurst(ev.x, 1.35, ev.z, 10, ev.color, 10.5, 0.38, 18, 1.25);
      return;
    }

    if (ev.type === 'LEVEL_UP') {
      this.spawnVolumetricPillar(ev.x, ev.z, ev.color, ev.radius * 0.44, ev.radius * 0.78, 6.2, 8.8, 0.82, 0.42);
      this.spawnGlowSprite(ev.x, 1.5, ev.z, 0xfef08a, 1.6, 3.8, 0.52, 0.62);
      this.spawnFlatRing(this.geoRingWide, ev.x, 0.22, ev.z, 0xfef08a, 0.6, ev.radius * 1.32, 0.7, 0.88);
      this.spawnSparkBurst(ev.x, 0.9, ev.z, 10, 0xfacc15, 5.2, 0.76, -6, 1.05);
      return;
    }

    if (ev.type === 'HEAL_PULSE') {
      this.spawnGlowSprite(ev.x, 1.4, ev.z, 0x4ade80, 1.2, 3.0, 0.45, 0.7);
      this.spawnFlatRing(this.geoRingWide, ev.x, 0.2, ev.z, 0x4ade80, 0.5, ev.radius * 1.15, 0.5, 0.78);
      this.spawnSparkBurst(ev.x, 0.8, ev.z, 6, 0x86efac, 3.2, 0.65, -7, 0.85);
      return;
    }

    if (ev.type === 'HOMEGUARD_TRAIL') {
      const mat = new THREE.MeshBasicMaterial({
        color: ev.color,
        transparent: true,
        opacity: 0.62,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const chevron = new THREE.Mesh(this.geoArcCore, mat);
      const angle = Math.atan2(ev.dirX ?? 0, ev.dirZ ?? 1);
      chevron.rotation.set(-Math.PI / 2, 0, angle + Math.PI * 0.45);
      chevron.position.set(ev.x, 0.28, ev.z);
      this.pushVfx({
        mesh: chevron,
        mat,
        age: 0,
        duration: 0.34,
        startScale: 0.95,
        endScale: 1.75,
        baseOpacity: 0.62,
        sharedGeo: true,
      });
      return;
    }

    if (ev.type === 'DEATH') {
      this.spawnGlowSprite(ev.x, 1.5, ev.z, ev.color, 1.8, 5.2, 0.42, 0.95);
      this.spawnFlatRing(this.geoRingWide, ev.x, 0.24, ev.z, ev.color, 0.5, ev.radius * 1.25, 0.58, 0.92);
      this.spawnFlatRing(this.geoDisc, ev.x, 0.26, ev.z, 0xffffff, 0.4, ev.radius * 0.75, 0.22, 0.8);
      this.spawnSparkBurst(ev.x, 1.2, ev.z, 14, ev.color, 9.5, 0.62, 12, 1.35);
      return;
    }

    if (ev.type === 'TOWER_EXPLODE') {
      this.spawnGlowSprite(ev.x, 3.8, ev.z, 0xfef08a, 3.5, 11.0, 0.62, 0.95);
      this.spawnFlatRing(this.geoRingWide, ev.x, 0.3, ev.z, ev.color, 1.2, ev.radius * 1.2, 0.8, 0.95);
      this.spawnFlatRing(this.geoRingThin, ev.x, 0.34, ev.z, 0xfef08a, 0.8, ev.radius * 1.5, 0.62, 0.92);
      this.spawnVolumetricPillar(ev.x, ev.z, 0xfacc15, 2.2, 5.2, 10.0, 15.0, 0.72, 0.85);
      this.spawnSparkBurst(ev.x, 3.2, ev.z, 18, ev.color, 14.5, 0.85, 22, 1.75);
      return;
    }

    if (ev.type === 'METEOR') {
      this.spawnFlatRing(this.geoRingThin, ev.x, 0.18, ev.z, ev.color, ev.radius, ev.radius * 1.12, 0.85, 0.88);
      this.spawnFlatRing(this.geoDisc, ev.x, 0.16, ev.z, ev.color, ev.radius * 0.25, ev.radius, 0.62, 0.28);

      const meteorMat = new THREE.MeshBasicMaterial({ color: ev.color, transparent: true, opacity: 0.96 });
      const meteor = new THREE.Mesh(new THREE.DodecahedronGeometry(1.55, 0), meteorMat);
      meteor.position.set(ev.x, 18, ev.z);
      this.pushVfx({
        mesh: meteor,
        mat: meteorMat,
        age: 0,
        duration: 0.58,
        startScale: 1.0,
        endScale: 1.55,
        startY: 18,
        endY: 0.45,
        spinSpeed: 8,
        baseOpacity: 0.96,
      });
      this.spawnSparkBurst(ev.x, 1.1, ev.z, 12, ev.color, 11, 0.65, 16, 1.3);
      return;
    }

    if (ev.type === 'SWORD_FALL' || ev.type === 'ARROW_FALL') {
      const isSword = ev.type === 'SWORD_FALL';
      const bladeMat = new THREE.MeshBasicMaterial({ color: ev.color, transparent: true, opacity: 0.95 });
      const blade = new THREE.Mesh(
        isSword ? new THREE.ConeGeometry(0.35, 4.0, 4) : new THREE.CylinderGeometry(0.09, 0.09, 2.7, 6),
        bladeMat
      );
      blade.rotation.x = Math.PI;
      blade.position.set(ev.x, 12, ev.z);
      this.pushVfx({
        mesh: blade,
        mat: bladeMat,
        age: 0,
        duration: 0.3,
        startScale: 1,
        endScale: 1,
        startY: 12,
        endY: 1.0,
        baseOpacity: 0.95,
      });
      this.spawnFlatRing(this.geoRingThin, ev.x, 0.18, ev.z, ev.color, 0.25, 1.25, 0.32, 0.72);
      return;
    }

    if (ev.type === 'OMNISLASH' || ev.type === 'SPIRIT_SLASH' || ev.type === 'CLEAVE') {
      const angle = Math.atan2(ev.dirX ?? 0, ev.dirZ ?? 1);
      const rotZ = angle - Math.PI * 0.62 + (ev.type === 'OMNISLASH' ? Math.random() * 6 : 0);

      // Outer colored energy blade crescent
      const outerMat = new THREE.MeshBasicMaterial({
        color: ev.color,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const arc = new THREE.Mesh(this.geoArc, outerMat);
      arc.rotation.set(-Math.PI / 2, 0, rotZ);
      arc.position.set(ev.x, 1.2, ev.z);
      this.pushVfx({
        mesh: arc,
        mat: outerMat,
        age: 0,
        duration: 0.28,
        startScale: Math.max(1.25, ev.radius * 0.72),
        endScale: ev.radius * 1.22,
        baseOpacity: 0.92,
        sharedGeo: true,
      });

      // White-hot inner edge
      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const coreArc = new THREE.Mesh(this.geoArcCore, coreMat);
      coreArc.rotation.set(-Math.PI / 2, 0, rotZ);
      coreArc.position.set(ev.x, 1.24, ev.z);
      this.pushVfx({
        mesh: coreArc,
        mat: coreMat,
        age: 0,
        duration: 0.2,
        startScale: Math.max(1.2, ev.radius * 0.7),
        endScale: ev.radius * 1.15,
        baseOpacity: 0.95,
        sharedGeo: true,
      });

      if (ev.type !== 'CLEAVE' || ev.radius >= 3.2) {
        this.spawnSparkBurst(ev.x, 1.2, ev.z, 6, ev.color, 8.2, 0.28, 14, 0.95);
      }
      return;
    }

    if (ev.type === 'DASH') {
      const mat = new THREE.MeshBasicMaterial({
        color: ev.color,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const streak = new THREE.Mesh(new THREE.PlaneGeometry(1.65, ev.radius), mat);
      const angle = Math.atan2(ev.dirX ?? 0, ev.dirZ ?? 1);
      streak.rotation.set(-Math.PI / 2, 0, angle);
      streak.position.set(ev.x, 0.34, ev.z);
      this.pushVfx({ mesh: streak, mat, age: 0, duration: 0.36, startScale: 1, endScale: 0.75, baseOpacity: 0.75 });
      this.spawnSparkBurst(ev.x, 0.85, ev.z, 5, ev.color, 5.5, 0.3, 10, 0.8);
      return;
    }

    const isMajorZone = ev.type === 'SANCTUM' || ev.type === 'HYMN' || ev.type === 'GRAVITY';
    const dur = isMajorZone ? 1.05 : 0.48;
    this.spawnFlatRing(
      this.geoRingWide,
      ev.x,
      0.22,
      ev.z,
      ev.color,
      ev.type === 'GRAVITY' ? ev.radius : Math.max(0.55, ev.radius * 0.3),
      ev.type === 'GRAVITY' ? 0.3 : ev.radius,
      dur,
      0.88
    );
    if (isMajorZone) {
      this.spawnVolumetricPillar(ev.x, ev.z, ev.color, ev.radius * 0.62, ev.radius * 0.96, 5.2, 7.6, 0.72, 0.56);
      this.spawnGlowSprite(ev.x, 1.5, ev.z, ev.color, ev.radius * 0.65, ev.radius * 1.4, 0.52, 0.72);
      this.spawnSparkBurst(ev.x, 1.0, ev.z, 9, ev.color, 7.5, 0.55, 8, 1.15);
    } else if (ev.type === 'FLASH' || ev.type === 'PLANT_BURST') {
      this.spawnGlowSprite(ev.x, 1.2, ev.z, ev.color, 1.2, 3.6, 0.35, 0.85);
      this.spawnSparkBurst(ev.x, 1.0, ev.z, 8, ev.color, 8.0, 0.42, 12, 1.1);
    }
  }

  private disposeEntry(fx: ActiveVFX): void {
    this.scene.remove(fx.mesh);
    if (!fx.sharedGeo) {
      const m = fx.mesh as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    }
    if (fx.mat) {
      fx.mat.dispose();
    } else {
      const mat = (fx.mesh as THREE.Mesh).material as THREE.Material | undefined;
      mat?.dispose();
    }
  }

  public update(dt: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const fx = this.active[i];
      fx.age += dt;
      const t = Math.min(1, fx.age / fx.duration);

      if (fx.vx !== undefined && fx.vy !== undefined && fx.vz !== undefined) {
        fx.mesh.position.x += fx.vx * dt;
        fx.mesh.position.y += fx.vy * dt;
        fx.mesh.position.z += fx.vz * dt;
        fx.vy -= (fx.gravity ?? 16) * dt;
      } else if (fx.startY !== undefined && fx.endY !== undefined) {
        fx.mesh.position.y = fx.startY + (fx.endY - fx.startY) * t;
      }

      if (fx.spinSpeed) {
        fx.mesh.rotation.y += fx.spinSpeed * dt;
      }

      const scale = fx.startScale + (fx.endScale - fx.startScale) * t;
      if (fx.scaleYStart !== undefined && fx.scaleYEnd !== undefined) {
        const sy = fx.scaleYStart + (fx.scaleYEnd - fx.scaleYStart) * t;
        fx.mesh.scale.set(scale, sy, scale);
      } else if (fx.vx !== undefined || fx.startY !== undefined) {
        fx.mesh.scale.set(scale, scale, scale);
      } else {
        fx.mesh.scale.set(scale, scale, 1);
      }

      const mat = fx.mat ?? ((fx.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial);
      if (mat && 'opacity' in mat) {
        mat.opacity = (fx.baseOpacity ?? 0.9) * (1 - t);
      }

      if (fx.age >= fx.duration) {
        this.disposeEntry(fx);
        this.active.splice(i, 1);
      }
    }
  }
}
