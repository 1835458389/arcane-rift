import * as THREE from 'three';
import {
  FOUNTAIN_POSITIONS,
  JUNGLE_CAMPS,
  LANE_WAYPOINTS,
  MAP_OBSTACLES,
  MAP_SIZE,
  NEXUS_POSITIONS,
  RIVER_SANCTUMS,
  SHADOW_BUSHES,
  TELEPORT_GATES,
} from '../data/mapConfig';
import type { MatchEngine } from '../engine/MatchEngine';
import type { HeroRuntimeState, Team } from '../types/game';
import {
  animateHeroRig,
  createHeroMesh,
  createMinionMesh,
  createMonsterMesh,
  type HeroVisualAssembly,
} from './HeroMeshFactory';
import {
  createBridgeMedallionTexture,
  createEnvironmentTexture,
  createLaneFlagstoneTexture,
  createMasonryTexture,
  createMeadowTexture,
  createSanctuaryMedallionTexture,
  createSoftGlowTexture,
  createWaterTexture,
} from './ProceduralTextures';
import { VFXManager } from './VFXManager';

interface CachedBarDom {
  root: HTMLElement;
  lvlEl?: HTMLElement;
  nameEl?: HTMLElement;
  trackEl?: HTMLElement;
  trailEl?: HTMLElement;
  hpEl: HTMLElement;
  shieldEl?: HTMLElement;
  mpEl?: HTMLElement;
  badgeEl?: HTMLElement;
  lastName?: string;
  lastLvl?: string;
  lastHpClass?: string;
  lastBadge?: string;
  lastExecute?: boolean;
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (canvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) return false;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '')
      : String(gl.getParameter(gl.RENDERER) ?? '');
    return /swiftshader|llvmpipe|software/i.test(renderer);
  } catch {
    return false;
  }
}

export class WorldRenderer {
  public readonly host: HTMLElement;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer | null = null;
  public readonly vfx: VFXManager;
  public readonly isSoftwareGL: boolean;

  private readonly raycaster = new THREE.Raycaster();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private readonly orderStoneMat = new THREE.MeshStandardMaterial({
    color: 0x5d7698,
    metalness: 0.34,
    roughness: 0.44,
  });
  private readonly abyssStoneMat = new THREE.MeshStandardMaterial({
    color: 0x7c4a55,
    metalness: 0.34,
    roughness: 0.44,
  });
  private readonly towerGoldMat = new THREE.MeshStandardMaterial({
    color: 0xe6b94c,
    metalness: 0.78,
    roughness: 0.24,
  });

  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private readonly glowTex: THREE.CanvasTexture | null = createSoftGlowTexture();

  private heroMeshes = new Map<string, HeroVisualAssembly>();
  private minionMeshes = new Map<string, THREE.Group>();
  private monsterMeshes = new Map<string, THREE.Group>();
  private towerMeshes = new Map<
    string,
    {
      group: THREE.Group;
      crystal: THREE.Mesh;
      halo?: THREE.Mesh;
      glowSprite?: THREE.Sprite | null;
      glowBaseScale: number;
      plates: THREE.Mesh[];
      ring: THREE.Mesh;
      laser: THREE.Line;
    }
  >();
  private sanctumMeshes = new Map<
    string,
    { crystal: THREE.Mesh; ring: THREE.Mesh; glowSprite: THREE.Sprite | null }
  >();
  private relicMeshes = new Map<string, THREE.Mesh>();
  private plantMeshes = new Map<string, THREE.Group>();
  private gateRings: THREE.Mesh[] = [];
  private projectileMeshes = new Map<string, THREE.Mesh>();
  private hazardMeshes = new Map<string, THREE.Mesh>();
  private pingMeshes = new Map<string, THREE.Mesh>();
  private moveMarker: THREE.Mesh;
  private moveRippleRing: THREE.Mesh;
  private targetLockRing: THREE.Mesh;
  private hoverTargetRing: THREE.Mesh;
  private lastMoveSeq = 0;
  private moveRippleAge = 1;
  private hoveredTarget: { x: number; z: number; radius: number } | null = null;

  private waterTex: THREE.CanvasTexture | null = null;
  private fireflies: THREE.Points | null = null;
  private cameraFocus = new THREE.Vector3(-90, 0, 90);
  private cameraOverride: { x: number; z: number } | null = null;
  private zoomFactor = 1.0;
  private introTimer = 1.25;
  private elapsed = 0;

  private overlayLayer: HTMLElement | null = null;
  private barPool = new Map<string, CachedBarDom>();
  private floatPool = new Map<string, HTMLElement>();
  private readonly projVec = new THREE.Vector3();
  private boundWheel: (e: WheelEvent) => void;

  constructor(host: HTMLElement) {
    this.host = host;
    this.isSoftwareGL = detectSoftwareWebGL();
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x162638);
    this.scene.fog = new THREE.FogExp2(0x162638, 0.002);

    const w = host.clientWidth || window.innerWidth;
    const h = host.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(44, w / h, 0.5, 320);
    this.camera.position.set(this.cameraFocus.x, 24.5, this.cameraFocus.z + 19.5);
    this.camera.lookAt(this.cameraFocus);

    try {
      const renderer = new THREE.WebGLRenderer({
        antialias: !this.isSoftwareGL,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(this.isSoftwareGL ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.setSize(w, h);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.24;
      if (!this.isSoftwareGL) {
        try {
          renderer.shadowMap.enabled = true;
          renderer.shadowMap.type = THREE.PCFShadowMap;
          renderer.shadowMap.autoUpdate = false;
        } catch {
          // Ignore shadow map capability issues in restricted contexts
        }
      }
      host.innerHTML = '';
      host.appendChild(renderer.domElement);
      this.renderer = renderer;
    } catch {
      this.renderer = null;
    }

    // Procedural sky/sun/canyon PBR reflection map so metallic steel, gold filigree & towers gleam richly
    const envTex = createEnvironmentTexture();
    if (envTex) {
      if (this.renderer && !this.isSoftwareGL) {
        try {
          const pmrem = new THREE.PMREMGenerator(this.renderer);
          this.envRenderTarget = pmrem.fromEquirectangular(envTex);
          this.scene.environment = this.envRenderTarget.texture;
          pmrem.dispose();
        } catch {
          this.scene.environment = envTex;
        }
      } else {
        this.scene.environment = envTex;
      }
      if ('environmentIntensity' in this.scene) {
        (this.scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = 0.92;
      }
    }

    if (typeof document !== 'undefined') {
      this.orderStoneMat.map = createMasonryTexture('#5c7394', '#e5b84b');
      this.orderStoneMat.needsUpdate = true;
      this.abyssStoneMat.map = createMasonryTexture('#774853', '#e5b84b');
      this.abyssStoneMat.needsUpdate = true;
    }

    this.vfx = new VFXManager(this.scene);

    this.moveMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.78, 24),
      new THREE.MeshBasicMaterial({
        color: 0x4ade80,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.moveMarker.rotation.x = -Math.PI / 2;
    this.moveMarker.visible = false;
    this.scene.add(this.moveMarker);

    this.moveRippleRing = new THREE.Mesh(
      new THREE.RingGeometry(0.65, 0.88, 24),
      new THREE.MeshBasicMaterial({
        color: 0x86efac,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.moveRippleRing.rotation.x = -Math.PI / 2;
    this.moveRippleRing.visible = false;
    this.scene.add(this.moveRippleRing);

    this.targetLockRing = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 1.04, 8),
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.targetLockRing.rotation.x = -Math.PI / 2;
    this.targetLockRing.visible = false;
    this.scene.add(this.targetLockRing);

    this.hoverTargetRing = new THREE.Mesh(
      new THREE.RingGeometry(0.88, 1.0, 24),
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.hoverTargetRing.rotation.x = -Math.PI / 2;
    this.hoverTargetRing.visible = false;
    this.scene.add(this.hoverTargetRing);

    this.boundWheel = (e: WheelEvent) => {
      e.preventDefault();
      this.zoomFactor = Math.max(0.7, Math.min(1.4, this.zoomFactor + (e.deltaY > 0 ? 0.07 : -0.07)));
    };
    this.host.addEventListener('wheel', this.boundWheel, { passive: false });

    this.setupLights();
    this.buildStaticTerrain();
    if (this.renderer && this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.needsUpdate = true;
    }
  }

  private addGlowHalo(
    parent: THREE.Object3D,
    color: number,
    size: number,
    x: number,
    y: number,
    z: number,
    opacity = 0.72
  ): THREE.Sprite | null {
    if (!this.glowTex) return null;
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.glowTex,
        color,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    sprite.scale.set(size, size, 1);
    sprite.position.set(x, y, z);
    parent.add(sprite);
    return sprite;
  }

  public attachOverlayLayer(layer: HTMLElement): void {
    this.overlayLayer = layer;
  }

  public resize(): void {
    const w = this.host.clientWidth || window.innerWidth;
    const h = this.host.clientHeight || window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    if (this.renderer) {
      this.renderer.setSize(w, h);
    }
  }

  public setCameraOverride(pos: { x: number; z: number } | null): void {
    this.cameraOverride = pos;
  }

  public getCameraFocus(): { x: number; z: number } {
    return { x: this.cameraFocus.x, z: this.cameraFocus.z };
  }

  public setHoveredTarget(target: { x: number; z: number; radius: number } | null): void {
    this.hoveredTarget = target;
  }

  public screenToWorldXZ(clientX: number, clientY: number): { x: number; z: number } | null {
    const rect = this.host.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.groundPlane, hit)) {
      return { x: hit.x, z: hit.z };
    }
    return null;
  }

  private setupLights(): void {
    const hemi = new THREE.HemisphereLight(0xcbe8ff, 0x35543e, 1.48);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff4d6, 1.85);
    sun.position.set(55, 85, 45);
    sun.castShadow = !this.isSoftwareGL;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 260;
    sun.shadow.camera.left = -125;
    sun.shadow.camera.right = 125;
    sun.shadow.camera.top = 125;
    sun.shadow.camera.bottom = -125;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x7dd3fc, 0.72);
    rim.position.set(-70, 38, -70);
    this.scene.add(rim);

    // Warm camera-side fill so stone plinths, Nexus columns & hero cuirasses keep crisp readability
    const fill = new THREE.DirectionalLight(0xffe7c2, 0.56);
    fill.position.set(-32, 42, 78);
    this.scene.add(fill);
  }

  private buildStaticTerrain(): void {
    // 1. Sunlit Emerald Canyon Meadow
    const meadowTex = createMeadowTexture();
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(MAP_SIZE + 44, MAP_SIZE + 44),
      new THREE.MeshLambertMaterial({ map: meadowTex })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.04;
    ground.receiveShadow = !this.isSoftwareGL;
    this.scene.add(ground);

    // 2. Carved Flagstone 3 Lanes + Burnished Gold Kerbs + Plazas
    const laneTex = createLaneFlagstoneTexture();
    const laneMat = new THREE.MeshLambertMaterial({ map: laneTex });
    const kerbMat = new THREE.MeshStandardMaterial({ color: 0xb08b43, roughness: 0.45, metalness: 0.55 });

    const buildLaneSegment = (ax: number, az: number, bx: number, bz: number, width: number) => {
      const len = Math.hypot(bx - ax, bz - az);
      const yaw = Math.atan2(bx - ax, bz - az);

      const kerb = new THREE.Mesh(new THREE.BoxGeometry(width + 0.9, 0.05, len + width * 0.48), kerbMat);
      kerb.position.set((ax + bx) / 2, 0.015, (az + bz) / 2);
      kerb.rotation.y = yaw;
      this.scene.add(kerb);

      const seg = new THREE.Mesh(new THREE.BoxGeometry(width, 0.08, len + width * 0.44), laneMat);
      seg.position.set((ax + bx) / 2, 0.035, (az + bz) / 2);
      seg.rotation.y = yaw;
      seg.receiveShadow = !this.isSoftwareGL;
      this.scene.add(seg);
    };

    for (const lane of ['TOP', 'MID', 'BOT'] as const) {
      const wps = LANE_WAYPOINTS[lane];
      for (let i = 0; i < wps.length - 1; i++) {
        buildLaneSegment(wps[i].x, wps[i].z, wps[i + 1].x, wps[i + 1].z, 9.2);
      }
    }

    // Center Mid Crossing Ornate Stone Bridge Plaza over River
    const bridgeMedallionTex = createBridgeMedallionTexture();
    const bridgeTopMatParams: THREE.MeshStandardMaterialParameters = {
      color: bridgeMedallionTex ? 0xffffff : 0x6c7688,
      roughness: 0.56,
      metalness: 0.28,
    };
    if (bridgeMedallionTex) bridgeTopMatParams.map = bridgeMedallionTex;
    const bridgeTopMat = new THREE.MeshStandardMaterial(bridgeTopMatParams);
    const bridgeSideMat = new THREE.MeshStandardMaterial({
      color: 0x4b5568,
      roughness: 0.62,
      metalness: 0.34,
    });
    const centerPlaza = new THREE.Mesh(
      new THREE.CylinderGeometry(9.2, 10.0, 0.22, 8),
      [bridgeSideMat, bridgeTopMat, bridgeSideMat]
    );
    centerPlaza.position.set(0, 0.11, 0);
    centerPlaza.receiveShadow = !this.isSoftwareGL;
    this.scene.add(centerPlaza);

    // Bridge Parapet Lantern Pillars flanking Mid River Crossing
    const parapetMat = new THREE.MeshStandardMaterial({ color: 0x5d697c, roughness: 0.5, metalness: 0.35 });
    for (const [bx, bz] of [
      [-7.8, -4.6],
      [-4.6, -7.8],
      [7.8, 4.6],
      [4.6, 7.8],
    ]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.62, 2.5, 8), parapetMat);
      post.position.set(bx, 1.25, bz);
      const orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.36, 0),
        new THREE.MeshBasicMaterial({ color: 0xfacc15 })
      );
      orb.position.set(bx, 2.85, bz);
      this.scene.add(post, orb);
      this.addGlowHalo(this.scene, 0xfacc15, 2.6, bx, 2.85, bz, 0.68);
    }

    // Carved Stone River Corner Plazas + Lantern Posts at Top (-90,-90) & Bot (90,90) bends
    for (const [cx, cz] of [
      [-90, -90],
      [90, 90],
    ]) {
      const cornerPlaza = new THREE.Mesh(
        new THREE.CylinderGeometry(6.6, 7.3, 0.18, 8),
        [bridgeSideMat, bridgeTopMat, bridgeSideMat]
      );
      cornerPlaza.position.set(cx, 0.09, cz);
      cornerPlaza.receiveShadow = !this.isSoftwareGL;
      this.scene.add(cornerPlaza);

      const sign = cx < 0 ? -1 : 1;
      for (const [ox, oz] of [
        [cx + sign * 5.2, cz - sign * 5.2],
        [cx - sign * 5.2, cz + sign * 5.2],
      ]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.52, 2.3, 8), parapetMat);
        post.position.set(ox, 1.15, oz);
        const orb = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.32, 0),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
        );
        orb.position.set(ox, 2.6, oz);
        this.scene.add(post, orb);
        this.addGlowHalo(this.scene, 0x38bdf8, 2.2, ox, 2.6, oz, 0.62);
      }
    }

    // 3. Base High-Ground Sanctuary Courtyards (Radiant Floor Medallions + Pillars) & Fountains
    const orderMedallion = createSanctuaryMedallionTexture(true);
    const abyssMedallion = createSanctuaryMedallionTexture(false);
    for (const team of ['ORDER', 'ABYSS'] as const) {
      const basePos = NEXUS_POSITIONS[team];
      const accent = team === 'ORDER' ? 0x38bdf8 : 0xef4444;
      const tex = team === 'ORDER' ? orderMedallion : abyssMedallion;
      const stoneMat = team === 'ORDER' ? this.orderStoneMat : this.abyssStoneMat;

      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(28.5, 30.5, 0.24, 16),
        new THREE.MeshLambertMaterial({ map: tex })
      );
      pad.position.set(basePos.x, 0.08, basePos.z);
      pad.receiveShadow = !this.isSoftwareGL;
      this.scene.add(pad);

      // Ornate gold outer rim around base courtyard
      const baseTrimRing = new THREE.Mesh(
        new THREE.RingGeometry(27.2, 28.5, 40),
        new THREE.MeshBasicMaterial({ color: 0xd4a442, side: THREE.DoubleSide, transparent: true, opacity: 0.55 })
      );
      baseTrimRing.rotation.x = -Math.PI / 2;
      baseTrimRing.position.set(basePos.x, 0.22, basePos.z);
      this.scene.add(baseTrimRing);

      // Decorative Sanctuary Obelisks framing the courtyard
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + Math.PI / 6;
        const ox = basePos.x + Math.cos(ang) * 23.5;
        const oz = basePos.z + Math.sin(ang) * 23.5;
        if (Math.abs(ox) > 106 || Math.abs(oz) > 106) continue;
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.78, 4.4, 6), stoneMat);
        col.position.set(ox, 2.2, oz);
        const brazier = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.45, 0),
          new THREE.MeshBasicMaterial({ color: accent })
        );
        brazier.position.set(ox, 4.85, oz);
        this.scene.add(col, brazier);
        this.addGlowHalo(this.scene, accent, 2.6, ox, 4.85, oz, 0.65);
      }

      const ftn = FOUNTAIN_POSITIONS[team];
      const ftnDais = new THREE.Mesh(
        new THREE.CylinderGeometry(7.2, 8.2, 0.42, 16),
        new THREE.MeshStandardMaterial({ color: 0x4b5c76, metalness: 0.42, roughness: 0.36 })
      );
      ftnDais.position.set(ftn.x, 0.24, ftn.z);
      this.scene.add(ftnDais);

      const ftnRing = new THREE.Mesh(
        new THREE.RingGeometry(5.6, 6.5, 32),
        new THREE.MeshBasicMaterial({ color: accent, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
      );
      ftnRing.rotation.x = -Math.PI / 2;
      ftnRing.position.set(ftn.x, 0.48, ftn.z);
      this.scene.add(ftnRing);

      const spireX = ftn.x + (team === 'ORDER' ? -4.8 : 4.8);
      const spireZ = ftn.z + (team === 'ORDER' ? 4.8 : -4.8);
      const ftnCol = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.95, 3.2, 8), stoneMat);
      ftnCol.position.set(spireX, 1.6, spireZ);
      const ftnSpire = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.85, 0),
        new THREE.MeshBasicMaterial({ color: accent })
      );
      ftnSpire.position.set(spireX, 3.85, spireZ);
      this.scene.add(ftnCol, ftnSpire);
      this.addGlowHalo(this.scene, accent, 4.2, spireX, 3.85, spireZ, 0.78);
    }

    // 4. Luminous Scrolling Astral River
    this.waterTex = createWaterTexture();
    const riverLen = Math.hypot(186, 186);
    const riverMesh = new THREE.Mesh(
      new THREE.BoxGeometry(15, 0.06, riverLen),
      new THREE.MeshStandardMaterial({
        map: this.waterTex,
        emissive: 0x0c4a6e,
        emissiveIntensity: 0.35,
        roughness: 0.18,
        metalness: 0.55,
        transparent: true,
        opacity: 0.9,
      })
    );
    riverMesh.rotation.set(0, Math.PI / 4, 0);
    riverMesh.position.set(0, 0.02, 0);
    this.scene.add(riverMesh);

    // 5. Fortress Walls, Lane Archway Gates, Jungle Cliffs & Stylized Pine Trees
    const wallTex = createMasonryTexture('#4c5b75', '#e5b84b');
    const cliffMat = new THREE.MeshLambertMaterial({ color: 0x334237 });
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.58, metalness: 0.28 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xe6b94c, roughness: 0.3, metalness: 0.75 });
    const pineLeafMat = new THREE.MeshLambertMaterial({ color: 0x1f643e });
    const pineBrightMat = new THREE.MeshLambertMaterial({ color: 0x2c8050 });
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x5c3d28 });
    const mossMat = new THREE.MeshLambertMaterial({ color: 0x3a764c });

    for (const obs of MAP_OBSTACLES) {
      if (obs.kind !== 'BOX') continue;
      const w = (obs.halfW ?? 2) * 2;
      const d = (obs.halfD ?? 2) * 2;
      const isFortress = obs.style === 'FORTRESS_WALL';

      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(w, obs.height, d),
        isFortress ? wallMat : cliffMat
      );
      mesh.position.set(obs.x, obs.height / 2, obs.z);
      mesh.rotation.y = obs.rotationY ?? 0;
      mesh.castShadow = !this.isSoftwareGL;
      mesh.receiveShadow = !this.isSoftwareGL;
      this.scene.add(mesh);

      if (isFortress) {
        const crown = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.4, d + 0.4), goldMat);
        crown.position.set(obs.x, obs.height + 0.16, obs.z);
        crown.rotation.y = obs.rotationY ?? 0;
        this.scene.add(crown);

        // Stepped plinth base so walls ground richly into terrain
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(w + 0.85, 0.7, d + 0.85), wallMat);
        plinth.position.set(obs.x, 0.35, obs.z);
        plinth.rotation.y = obs.rotationY ?? 0;
        this.scene.add(plinth);
      } else {
        const mossCap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.4, d + 0.3), mossMat);
        mossCap.position.set(obs.x, obs.height + 0.14, obs.z);
        mossCap.rotation.y = obs.rotationY ?? 0;
        this.scene.add(mossCap);

        for (const offset of [-0.32, 0.32]) {
          const tx = obs.x + Math.cos(obs.rotationY ?? 0) * w * offset;
          const tz = obs.z - Math.sin(obs.rotationY ?? 0) * w * offset;
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.25, 1.15, 6), trunkMat);
          trunk.position.set(tx, obs.height + 0.65, tz);
          const cone1 = new THREE.Mesh(new THREE.ConeGeometry(1.25, 2.3, 7), pineLeafMat);
          cone1.position.set(tx, obs.height + 1.85, tz);
          const cone2 = new THREE.Mesh(new THREE.ConeGeometry(0.92, 1.85, 7), pineBrightMat);
          cone2.position.set(tx, obs.height + 2.9, tz);
          this.scene.add(trunk, cone1, cone2);
        }
      }
    }

    // 6 Lane Archway Gate Pillars + Flame Braziers at Base Entrances
    const gateSpots: Array<[number, number, number, number]> = [
      [-90, 62, 0x38bdf8, 0],
      [-62, 62, 0x38bdf8, Math.PI / 4],
      [-62, 90, 0x38bdf8, Math.PI / 2],
      [62, -90, 0xef4444, Math.PI / 2],
      [62, -62, 0xef4444, Math.PI / 4],
      [90, -62, 0xef4444, 0],
    ];
    for (const [gx, gz, col, rot] of gateSpots) {
      const gateGroup = new THREE.Group();
      for (const side of [-1, 1]) {
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.1, 7.2, 8), wallMat);
        pillar.position.set(side * 6.4, 3.6, 0);
        const flame = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.6, 0),
          new THREE.MeshBasicMaterial({ color: col })
        );
        flame.position.set(side * 6.4, 7.65, 0);
        gateGroup.add(pillar, flame);
        this.addGlowHalo(gateGroup, col, 3.1, side * 6.4, 7.65, 0, 0.7);
      }
      gateGroup.position.set(gx, 0, gz);
      gateGroup.rotation.y = rot;
      this.scene.add(gateGroup);
    }

    // Environmental Storytelling: Lane Lanterns, Ruined Pillars & Arcane Crystal Outcrops
    const lanternSpots: Array<[number, number, number]> = [
      [-51, 51, 0x38bdf8],
      [-31, 31, 0x38bdf8],
      [31, -31, 0xef4444],
      [51, -51, 0xef4444],
      [-83, -6, 0x38bdf8],
      [83, 6, 0xef4444],
      [-6, 83, 0x38bdf8],
      [6, -83, 0xef4444],
    ];
    for (const [lx, lz, col] of lanternSpots) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 3.6, 6), wallMat);
      post.position.set(lx, 1.8, lz);
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), new THREE.MeshBasicMaterial({ color: col }));
      gem.position.set(lx, 3.9, lz);
      this.scene.add(post, gem);
      this.addGlowHalo(this.scene, col, 2.2, lx, 3.9, lz, 0.62);
    }

    const ruinSpots: Array<[number, number, number]> = [
      [-68, -6, 0x38bdf8],
      [-6, 68, 0x38bdf8],
      [68, 6, 0xef4444],
      [6, -68, 0xef4444],
      [-56, -56, 0xfacc15],
      [56, 56, 0xfacc15],
      [-74, 48, 0x38bdf8],
      [74, -48, 0xef4444],
    ];
    for (const [rx, rz, col] of ruinSpots) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.8, 0.5, 6), cliffMat);
      base.position.set(rx, 0.25, rz);
      const brokenCol = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 2.4, 7), wallMat);
      brokenCol.position.set(rx - 0.5, 1.4, rz + 0.3);
      brokenCol.rotation.z = 0.14;
      const crystal = new THREE.Mesh(
        new THREE.ConeGeometry(0.45, 1.8, 5),
        new THREE.MeshBasicMaterial({ color: col })
      );
      crystal.position.set(rx + 0.6, 1.1, rz - 0.35);
      crystal.rotation.z = -0.22;
      this.scene.add(base, brokenCol, crystal);
    }

    // 6. Boss Colosseums & Jungle Camp Pedestals
    for (const camp of JUNGLE_CAMPS) {
      const col = camp.isBoss
        ? 0xfacc15
        : camp.kind === 'BLUE_BUFF'
          ? 0x38bdf8
          : camp.kind === 'RED_BUFF'
            ? 0xef4444
            : camp.kind === 'RIVER_SPIRIT'
              ? 0x2dd4bf
              : 0x94a3b8;
      if (camp.isBoss) {
        const floor = new THREE.Mesh(
          new THREE.CircleGeometry(7.2, 24),
          new THREE.MeshStandardMaterial({ color: 0x2d3a4f, roughness: 0.68, metalness: 0.25 })
        );
        floor.rotation.x = -Math.PI / 2;
        floor.position.set(camp.x, 0.05, camp.z);
        this.scene.add(floor);
      }
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(camp.isBoss ? 6.6 : 3.0, camp.isBoss ? 7.2 : 3.4, 28),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.45, side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(camp.x, 0.08, camp.z);
      this.scene.add(ring);
    }

    // 7. River High-Ground Sanctums
    for (const s of RIVER_SANCTUMS) {
      const ped = new THREE.Mesh(
        new THREE.CylinderGeometry(2.0, 2.5, 0.75, 8),
        new THREE.MeshStandardMaterial({ color: 0x4b5c76, metalness: 0.48, roughness: 0.35 })
      );
      ped.position.set(s.x, 0.38, s.z);
      this.scene.add(ped);

      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(1.05, 0),
        new THREE.MeshStandardMaterial({
          color: 0xcbd5e1,
          emissive: 0x475569,
          emissiveIntensity: 0.65,
          metalness: 0.35,
          roughness: 0.2,
        })
      );
      crystal.position.set(s.x, 2.5, s.z);
      this.scene.add(crystal);

      const glowSprite = this.addGlowHalo(this.scene, 0xe5b84b, 4.0, s.x, 2.5, s.z, 0.68);

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(4.2, 4.65, 36),
        new THREE.MeshBasicMaterial({
          color: 0xd4a442,
          transparent: true,
          opacity: 0.65,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(s.x, 0.08, s.z);
      this.scene.add(ring);

      this.sanctumMeshes.set(s.id, { crystal, ring, glowSprite });
    }

    // 8. Corner Rift Teleport Gates
    for (const gate of TELEPORT_GATES) {
      const grp = new THREE.Group();
      const baseRing = new THREE.Mesh(
        new THREE.RingGeometry(3.2, 4.4, 32),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72, side: THREE.DoubleSide })
      );
      baseRing.rotation.x = -Math.PI / 2;
      baseRing.position.y = 0.09;
      grp.add(baseRing);
      this.gateRings.push(baseRing);

      for (const side of [-1, 1]) {
        const obelisk = new THREE.Mesh(new THREE.BoxGeometry(0.85, 4.2, 0.85), wallMat);
        obelisk.position.set(side * 3.8, 2.1, 0);
        const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.5, 0), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
        cap.position.set(side * 3.8, 4.6, 0);
        grp.add(obelisk, cap);
      }
      grp.position.set(gate.x, 0, gate.z);
      this.scene.add(grp);
    }

    // 9. Shadow Veil Bushes (Crisp faceted low-poly canopy + splayed tall-grass tufts)
    const bushDeepMat = new THREE.MeshLambertMaterial({
      color: 0x11522c,
      emissive: 0x043528,
      emissiveIntensity: 0.28,
      flatShading: true,
    });
    const bushLeafMat = new THREE.MeshLambertMaterial({
      color: 0x1f7f44,
      emissive: 0x0a4d34,
      emissiveIntensity: 0.22,
      flatShading: true,
    });
    const bushTipMat = new THREE.MeshLambertMaterial({
      color: 0x43a858,
      emissive: 0x165b36,
      emissiveIntensity: 0.18,
      flatShading: true,
    });
    const bushPodGeo = new THREE.DodecahedronGeometry(1.18, 0);
    const bushBladeGeo = new THREE.ConeGeometry(0.42, 2.05, 4);
    const bushBaseGeo = new THREE.CircleGeometry(1.0, 18);
    const bushRimMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    for (const b of SHADOW_BUSHES) {
      const grp = new THREE.Group();
      const seed = Math.abs(Math.sin(b.x * 12.9898 + b.z * 78.233));
      const bed = new THREE.Mesh(bushBaseGeo, bushRimMat);
      bed.rotation.x = -Math.PI / 2;
      bed.position.y = 0.06;
      bed.scale.set(b.radius * 0.94, b.radius * 0.94, 1);
      grp.add(bed);

      for (let i = 0; i < 6; i++) {
        const angle = (i / 6) * Math.PI * 2 + seed * 1.4;
        const dist = b.radius * (0.44 + (i % 2) * 0.14);
        const mound = new THREE.Mesh(bushPodGeo, i % 2 === 0 ? bushDeepMat : bushLeafMat);
        mound.scale.set(0.88 + (i % 3) * 0.1, 0.56 + (i % 2) * 0.18, 0.88);
        mound.rotation.set(0.2 * (i % 3), angle * 1.3, 0.18 * (i % 2));
        mound.position.set(Math.cos(angle) * dist, 0.62, Math.sin(angle) * dist);
        grp.add(mound);

        // Outward-splayed sunlit grass blade spike around rim
        const blade = new THREE.Mesh(bushBladeGeo, i % 2 === 0 ? bushTipMat : bushLeafMat);
        blade.position.set(Math.cos(angle + 0.28) * (dist * 1.06), 0.95, Math.sin(angle + 0.28) * (dist * 1.06));
        blade.rotation.set(Math.sin(angle) * 0.36, angle, -Math.cos(angle) * 0.36);
        blade.scale.set(0.85, 0.78 + (i % 3) * 0.18, 0.85);
        grp.add(blade);
      }

      const crown = new THREE.Mesh(bushPodGeo, bushTipMat);
      crown.scale.set(1.12, 0.78, 1.06);
      crown.rotation.set(0.15, seed * Math.PI, -0.12);
      crown.position.y = 1.02;
      grp.add(crown);

      for (let k = 0; k < 3; k++) {
        const ka = (k / 3) * Math.PI * 2 + seed * 2.1;
        const tuft = new THREE.Mesh(bushBladeGeo, bushTipMat);
        tuft.position.set(Math.cos(ka) * 0.52, 1.38, Math.sin(ka) * 0.52);
        tuft.rotation.set(Math.sin(ka) * 0.24, ka, -Math.cos(ka) * 0.24);
        tuft.scale.set(0.75, 0.92, 0.75);
        grp.add(tuft);
      }

      grp.position.set(b.x, 0, b.z);
      this.scene.add(grp);
    }

    // 10. Ambient Floating Mana Firefly Motes
    const moteCount = 180;
    const positions = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 200;
      positions[i * 3 + 1] = 1.2 + Math.random() * 5.0;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 200;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.fireflies = new THREE.Points(
      moteGeo,
      new THREE.PointsMaterial({ color: 0xfef08a, size: 0.45, transparent: true, opacity: 0.72 })
    );
    this.scene.add(this.fireflies);
  }

  public syncAndRender(engine: MatchEngine, dt: number): void {
    this.elapsed += dt;
    this.introTimer = Math.max(0, this.introTimer - dt);
    this.vfx.update(dt);

    if (this.waterTex) {
      this.waterTex.offset.y -= dt * 0.42;
    }
    if (this.fireflies) {
      this.fireflies.position.y = Math.sin(this.elapsed * 0.8) * 0.35;
    }
    for (const gr of this.gateRings) {
      gr.rotation.z += dt * 1.4;
    }

    while (engine.vfxQueue.length > 0) {
      const ev = engine.vfxQueue.shift()!;
      this.vfx.spawnFromEvent(ev);
    }

    const player = engine.getPlayerHero();
    const targetX = this.cameraOverride ? this.cameraOverride.x : player.x;
    const targetZ = this.cameraOverride ? this.cameraOverride.z : player.z;
    this.cameraFocus.x += (targetX - this.cameraFocus.x) * Math.min(1, dt * 10);
    this.cameraFocus.z += (targetZ - this.cameraFocus.z) * Math.min(1, dt * 10);

    const introMix = this.introTimer > 0 ? this.introTimer / 1.25 : 0;
    const impulseZoom = 1 - engine.cameraZoomImpulse * 0.075;
    const effectiveZoom = this.zoomFactor * impulseZoom;
    const camHeight = (24.5 + introMix * 12) * effectiveZoom;
    const camBack = (19.5 + introMix * 9.5) * effectiveZoom;

    const shake = engine.screenShakeTrauma * engine.screenShakeTrauma * 1.1;
    const sx = shake > 0.01 ? (Math.random() - 0.5) * shake : 0;
    const sz = shake > 0.01 ? (Math.random() - 0.5) * shake : 0;

    this.camera.position.set(this.cameraFocus.x + sx, camHeight, this.cameraFocus.z + camBack + sz);
    this.camera.lookAt(this.cameraFocus.x + sx * 0.4, 1.0, this.cameraFocus.z + sz * 0.4);

    if (engine.moveCommandSeq !== this.lastMoveSeq) {
      this.lastMoveSeq = engine.moveCommandSeq;
      if (engine.playerMoveTarget) {
        this.moveRippleAge = 0;
        this.moveRippleRing.position.set(engine.playerMoveTarget.x, 0.14, engine.playerMoveTarget.z);
      }
    }

    if (this.moveRippleAge < 0.35) {
      this.moveRippleAge += dt;
      const t = Math.min(1, this.moveRippleAge / 0.35);
      const sc = 1.65 - t * 1.15;
      this.moveRippleRing.visible = true;
      this.moveRippleRing.scale.set(sc, sc, 1);
      (this.moveRippleRing.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.92;
    } else {
      this.moveRippleRing.visible = false;
    }

    if (engine.playerMoveTarget && player.alive) {
      this.moveMarker.visible = true;
      this.moveMarker.position.set(engine.playerMoveTarget.x, 0.12, engine.playerMoveTarget.z);
      const pulse = 0.82 + Math.sin(this.elapsed * 9) * 0.16;
      this.moveMarker.scale.set(pulse, pulse, 1);
    } else {
      this.moveMarker.visible = false;
    }

    if (engine.playerAttackTarget && player.alive) {
      const tgt = engine.resolveTargetPosition(engine.playerAttackTarget.kind, engine.playerAttackTarget.id);
      if (tgt) {
        this.targetLockRing.visible = true;
        this.targetLockRing.position.set(tgt.x, 0.13, tgt.z);
        const lockPulse = tgt.radius + 0.48 + Math.sin(this.elapsed * 8) * 0.08;
        this.targetLockRing.scale.set(lockPulse, lockPulse, 1);
        this.targetLockRing.rotation.z += dt * 2.2;
      } else {
        this.targetLockRing.visible = false;
      }
    } else {
      this.targetLockRing.visible = false;
    }

    if (this.hoveredTarget) {
      this.hoverTargetRing.visible = true;
      this.hoverTargetRing.position.set(this.hoveredTarget.x, 0.11, this.hoveredTarget.z);
      const hRad = this.hoveredTarget.radius + 0.36;
      this.hoverTargetRing.scale.set(hRad, hRad, 1);
    } else {
      this.hoverTargetRing.visible = false;
    }

    this.syncTowers(engine);
    this.syncSanctumsAndInteractables(engine);
    this.syncHeroes(engine, player, dt);
    this.syncMinions(engine, player.team, dt);
    this.syncMonsters(engine, dt);
    this.syncProjectiles(engine);
    this.syncHazards(engine);
    this.syncPings(engine);

    if (this.renderer) {
      this.renderer.render(this.scene, this.camera);
    }

    this.updateOverlayDOM(engine, player);
  }

  private syncSanctumsAndInteractables(engine: MatchEngine): void {
    for (const s of engine.sanctums) {
      const entry = this.sanctumMeshes.get(s.id);
      if (!entry) continue;
      entry.crystal.rotation.y += 0.03;
      const crystalY = 2.5 + Math.sin(this.elapsed * 2.5) * 0.22;
      entry.crystal.position.y = crystalY;
      if (entry.glowSprite) {
        entry.glowSprite.position.y = crystalY;
      }
      const cMat = entry.crystal.material as THREE.MeshStandardMaterial;
      const rMat = entry.ring.material as THREE.MeshBasicMaterial;
      const gMat = entry.glowSprite?.material as THREE.SpriteMaterial | undefined;
      if (s.owner === 'ORDER') {
        cMat.color.setHex(0x38bdf8);
        cMat.emissive.setHex(0x0284c7);
        rMat.color.setHex(0x38bdf8);
        gMat?.color.setHex(0x38bdf8);
      } else if (s.owner === 'ABYSS') {
        cMat.color.setHex(0xef4444);
        cMat.emissive.setHex(0xb91c1c);
        rMat.color.setHex(0xef4444);
        gMat?.color.setHex(0xef4444);
      } else {
        const neutralTint =
          s.capturingTeam === 'ORDER' ? 0x38bdf8 : s.capturingTeam === 'ABYSS' ? 0xef4444 : 0xe5b84b;
        cMat.color.setHex(0xcbd5e1);
        cMat.emissive.setHex(0x475569);
        rMat.color.setHex(neutralTint);
        gMat?.color.setHex(neutralTint);
      }
    }

    // Behind-Tower Healing Relics
    for (const r of engine.healingRelics) {
      let mesh = this.relicMeshes.get(r.id);
      if (!mesh) {
        mesh = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.7, 0),
          new THREE.MeshStandardMaterial({
            color: 0x4ade80,
            emissive: 0x22c55e,
            emissiveIntensity: 0.75,
            roughness: 0.2,
          })
        );
        mesh.position.set(r.x, 1.15, r.z);
        this.scene.add(mesh);
        this.relicMeshes.set(r.id, mesh);
      }
      mesh.visible = r.active;
      if (r.active) {
        mesh.rotation.y += 0.04;
        mesh.position.y = 1.15 + Math.sin(this.elapsed * 3.0) * 0.18;
      }
    }

    // Interactive Jungle Plants (Blast Cones & Scryer Blooms)
    for (const pl of engine.interactivePlants) {
      let grp = this.plantMeshes.get(pl.id);
      if (!grp) {
        grp = new THREE.Group();
        const col = pl.kind === 'BLAST_CONE' ? 0xf97316 : 0x38bdf8;
        const bud = new THREE.Mesh(
          pl.kind === 'BLAST_CONE' ? new THREE.DodecahedronGeometry(0.8, 0) : new THREE.ConeGeometry(0.75, 1.35, 6),
          new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.65, roughness: 0.3 })
        );
        bud.position.y = 0.9;
        const base = new THREE.Mesh(
          new THREE.CylinderGeometry(0.9, 1.1, 0.25, 8),
          new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.8 })
        );
        base.position.y = 0.12;
        grp.add(base, bud);
        grp.position.set(pl.x, 0, pl.z);
        this.scene.add(grp);
        this.plantMeshes.set(pl.id, grp);
      }
      grp.visible = pl.alive;
      if (pl.alive) grp.rotation.y += 0.02;
    }
  }

  private syncTowers(engine: MatchEngine): void {
    for (const twr of engine.towers) {
      let entry = this.towerMeshes.get(twr.id);
      if (!entry) {
        const group = new THREE.Group();
        const isNexus = twr.tier === 'NEXUS';
        const teamColor = twr.team === 'ORDER' ? 0x38bdf8 : 0xef4444;
        const stoneMat = twr.team === 'ORDER' ? this.orderStoneMat : this.abyssStoneMat;
        const goldMat = this.towerGoldMat;

        // Stepped Plinth
        const plinth = new THREE.Mesh(
          new THREE.CylinderGeometry(isNexus ? 4.4 : 2.6, isNexus ? 5.0 : 3.0, isNexus ? 1.2 : 0.9, 8),
          stoneMat
        );
        plinth.position.y = isNexus ? 0.6 : 0.45;
        group.add(plinth);

        // Main Column + 4 Buttresses
        const column = new THREE.Mesh(
          new THREE.CylinderGeometry(isNexus ? 2.6 : 1.55, isNexus ? 3.2 : 2.1, isNexus ? 4.5 : 5.4, 8),
          stoneMat
        );
        column.position.y = isNexus ? 3.0 : 3.2;
        column.castShadow = !this.isSoftwareGL;
        group.add(column);

        for (let b = 0; b < 4; b++) {
          const ang = (b / 4) * Math.PI * 2 + Math.PI / 4;
          const rib = new THREE.Mesh(new THREE.BoxGeometry(0.5, isNexus ? 4.8 : 4.6, 0.9), goldMat);
          rib.position.set(
            Math.cos(ang) * (isNexus ? 3.1 : 1.9),
            isNexus ? 2.4 : 2.3,
            Math.sin(ang) * (isNexus ? 3.1 : 1.9)
          );
          rib.rotation.y = -ang;
          group.add(rib);
        }

        const crystalY = isNexus ? 7.2 : 7.0;
        const crystal = new THREE.Mesh(
          new THREE.OctahedronGeometry(isNexus ? 2.1 : 1.15, 0),
          new THREE.MeshStandardMaterial({
            color: teamColor,
            emissive: teamColor,
            emissiveIntensity: 0.95,
            metalness: 0.22,
            roughness: 0.14,
          })
        );
        crystal.position.y = crystalY;
        group.add(crystal);

        const glowBaseScale = isNexus ? 7.8 : 4.6;
        const glowSprite = this.addGlowHalo(group, teamColor, glowBaseScale, 0, crystalY, 0, isNexus ? 0.78 : 0.68);

        const halo = new THREE.Mesh(new THREE.TorusGeometry(isNexus ? 3.2 : 1.85, 0.12, 8, 28), goldMat);
        halo.position.y = crystalY;
        halo.rotation.x = Math.PI / 2.6;
        group.add(halo);

        // 4 Orbiting Gold Plating Shields on Outer Towers
        const plates: THREE.Mesh[] = [];
        if (twr.tier === 'OUTER') {
          for (let p = 0; p < 4; p++) {
            const ang = (p / 4) * Math.PI * 2;
            const shield = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.35, 0.18), goldMat);
            shield.position.set(Math.cos(ang) * 2.5, 3.2, Math.sin(ang) * 2.5);
            shield.rotation.y = -ang + Math.PI / 2;
            group.add(shield);
            plates.push(shield);
          }
        }

        const ring = new THREE.Mesh(
          new THREE.RingGeometry(twr.attackRange - 0.16, twr.attackRange, 56),
          new THREE.MeshBasicMaterial({
            color: teamColor,
            transparent: true,
            opacity: 0.18,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.08;
        group.add(ring);

        const laserGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0, 7.0, 0),
          new THREE.Vector3(0, 1, 0),
        ]);
        const laser = new THREE.Line(
          laserGeo,
          new THREE.LineBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.92 })
        );
        laser.visible = false;
        this.scene.add(laser);

        group.position.set(twr.x, 0, twr.z);
        this.scene.add(group);
        entry = { group, crystal, halo, glowSprite, glowBaseScale, plates, ring, laser };
        this.towerMeshes.set(twr.id, entry);
      }

      entry.group.visible = twr.alive;
      if (!twr.alive) {
        entry.laser.visible = false;
        continue;
      }

      entry.crystal.rotation.y += 0.035;
      if (entry.halo) entry.halo.rotation.z += 0.025;
      if (entry.glowSprite) {
        const pulse = entry.glowBaseScale * (1 + Math.sin(this.elapsed * 3.0 + twr.x * 0.1) * 0.09);
        entry.glowSprite.scale.set(pulse, pulse, 1);
      }
      entry.plates.forEach((pl, idx) => {
        pl.visible = idx < twr.platings;
      });

      const rMat = entry.ring.material as THREE.MeshBasicMaterial;
      rMat.color.setHex(twr.alertHeroAggro ? 0xef4444 : twr.team === 'ORDER' ? 0x38bdf8 : 0xf97316);
      rMat.opacity = twr.alertHeroAggro ? 0.58 : 0.18;

      if (twr.currentTargetId) {
        const tgtHero = engine.heroes.find((h) => h.id === twr.currentTargetId && h.alive);
        const tgtMin = engine.minions.find((m) => m.id === twr.currentTargetId && m.alive);
        const tPos = tgtHero ?? tgtMin;
        if (tPos) {
          entry.laser.visible = true;
          const posAttr = entry.laser.geometry.getAttribute('position') as THREE.BufferAttribute;
          posAttr.setXYZ(0, twr.x, twr.tier === 'NEXUS' ? 7.2 : 7.0, twr.z);
          posAttr.setXYZ(1, tPos.x, 1.2, tPos.z);
          posAttr.needsUpdate = true;
          (entry.laser.material as THREE.LineBasicMaterial).color.setHex(
            tgtHero ? 0xff2e2e : twr.team === 'ORDER' ? 0x38bdf8 : 0xf97316
          );
        } else {
          entry.laser.visible = false;
        }
      } else {
        entry.laser.visible = false;
      }
    }
  }

  private syncHeroes(engine: MatchEngine, player: HeroRuntimeState, dt: number): void {
    for (const h of engine.heroes) {
      let mesh = this.heroMeshes.get(h.id);
      if (!mesh) {
        mesh = createHeroMesh(h.definitionId, h.team, h.isPlayer);
        this.scene.add(mesh.root);
        this.heroMeshes.set(h.id, mesh);
      }

      const visibleToPlayer = h.team === player.team || h.visibleToEnemy;
      const showBody = (h.alive || h.deathAnimTimer > 0) && visibleToPlayer;
      mesh.root.visible = showBody;
      if (!showBody) continue;

      animateHeroRig(mesh, h, dt, this.elapsed);

      const isStealthedInBush = h.inBushId !== null && !h.visibleToEnemy;
      const targetOpacity = engine.matchTime < h.untargetableUntil ? 0.35 : isStealthedInBush ? 0.52 : 1.0;
      for (const m of mesh.materials) {
        m.opacity = targetOpacity;
      }

      const hasRed = h.buffs.some((b) => b.id === 'RED_BUFF');
      const hasBlue = h.buffs.some((b) => b.id === 'BLUE_BUFF');
      mesh.buffRing.visible = h.alive && (hasRed || hasBlue);
      if (mesh.buffRing.visible) {
        (mesh.buffRing.material as THREE.MeshBasicMaterial).color.setHex(hasRed ? 0xef4444 : 0x38bdf8);
      }
      mesh.recallBeam.visible = h.alive && h.recallChanneling > 0;

      // Sync 3D orbiting passive mark pips (Kaelen silver bolt stacks / Seraphina astral marks)
      const kaelenStacks = h.team !== player.team ? (player.passiveStacks[`kaelen-${h.id}`] ?? 0) : 0;
      const seraStacks = h.team !== player.team ? (player.passiveStacks[`sera-${h.id}`] ?? 0) : 0;
      const markCount = h.alive ? Math.min(3, Math.max(kaelenStacks, seraStacks)) : 0;
      const markColor = kaelenStacks >= seraStacks ? 0xf97316 : 0x38bdf8;
      for (let i = 0; i < mesh.passiveMarkOrbs.length; i++) {
        const orb = mesh.passiveMarkOrbs[i];
        const showOrb = i < markCount;
        orb.visible = showOrb;
        if (showOrb) {
          const ang = this.elapsed * 3.8 + (i * Math.PI * 2) / Math.max(1, markCount);
          orb.position.set(Math.cos(ang) * 1.12, 1.5 + Math.sin(this.elapsed * 5 + i) * 0.1, Math.sin(ang) * 1.12);
          orb.rotation.y += dt * 4.5;
          (orb.material as THREE.MeshBasicMaterial).color.setHex(markColor);
        }
      }
    }
  }

  private stepYaw(current: number, target: number, lambda: number, dt: number): number {
    let diff = (target - current) % (Math.PI * 2);
    if (diff > Math.PI) diff -= Math.PI * 2;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return current + diff * (dt > 0 ? 1 - Math.exp(-lambda * dt) : 0);
  }

  private syncMinions(engine: MatchEngine, playerTeam: Team, dt: number): void {
    const aliveIds = new Set<string>();
    for (const m of engine.minions) {
      if (!m.alive) continue;
      aliveIds.add(m.id);
      let grp = this.minionMeshes.get(m.id);
      if (!grp) {
        grp = createMinionMesh(m.type, m.team);
        grp.rotation.y = m.facing;
        this.scene.add(grp);
        this.minionMeshes.set(m.id, grp);
      }

      grp.visible = m.team === playerTeam || m.visibleToEnemy;
      const phase = m.id.charCodeAt(m.id.length - 1) * 0.9;
      const bob = m.airborneY <= 0.02 ? Math.abs(Math.sin(this.elapsed * 9.5 + phase)) * 0.08 : 0;
      grp.position.set(m.x, m.airborneY + bob, m.z);
      grp.rotation.y = this.stepYaw(grp.rotation.y, m.facing, 14, dt);
      grp.rotation.x = m.attackCooldown > 0.55 ? 0.16 : 0;

      const flashMat = grp.userData.flashMat as THREE.MeshStandardMaterial | undefined;
      if (flashMat) {
        if ((m.hitFlashTimer ?? 0) > 0) {
          flashMat.emissive.setHex(0xffffff);
          flashMat.emissiveIntensity = 1.05;
        } else {
          flashMat.emissive.setHex(0x000000);
          flashMat.emissiveIntensity = 0;
        }
      }
    }

    for (const [id, grp] of this.minionMeshes.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(grp);
        this.minionMeshes.delete(id);
      }
    }
  }

  private syncMonsters(engine: MatchEngine, dt: number): void {
    for (const mon of engine.monsters) {
      let grp = this.monsterMeshes.get(mon.id);
      if (!grp) {
        grp = createMonsterMesh(mon.kind);
        grp.rotation.y = mon.facing;
        this.scene.add(grp);
        this.monsterMeshes.set(mon.id, grp);
      }

      grp.visible = mon.alive;
      if (mon.alive) {
        const pace = mon.isBoss ? 2.4 : 4.2;
        const bob = Math.abs(Math.sin(this.elapsed * pace + mon.patrolPhase)) * (mon.isBoss ? 0.14 : 0.1);
        grp.position.set(mon.x, bob, mon.z);
        grp.rotation.y = this.stepYaw(grp.rotation.y, mon.facing, 12, dt);
        grp.rotation.x = mon.attackCooldown > 0.55 ? 0.14 : 0;

        const flashMat = grp.userData.flashMat as THREE.MeshStandardMaterial | undefined;
        if (flashMat) {
          if ((mon.hitFlashTimer ?? 0) > 0) {
            flashMat.emissive.setHex(0xffffff);
            flashMat.emissiveIntensity = 1.1;
          } else {
            flashMat.emissive.setHex((grp.userData.baseEmissiveHex as number) ?? 0x000000);
            flashMat.emissiveIntensity = (grp.userData.baseEmissiveIntensity as number) ?? 0;
          }
        }
      }
    }
  }

  private syncProjectiles(engine: MatchEngine): void {
    const aliveIds = new Set<string>();
    for (const p of engine.projectiles) {
      if (!p.alive) continue;
      aliveIds.add(p.id);
      let mesh = this.projectileMeshes.get(p.id);
      if (!mesh) {
        mesh = new THREE.Mesh(
          p.kind === 'SKILL_DAGGER'
            ? new THREE.ConeGeometry(0.28, 1.1, 4)
            : new THREE.SphereGeometry(p.kind === 'SKILL_LINE' ? 0.52 : 0.3, 8, 6),
          new THREE.MeshBasicMaterial({ color: p.color })
        );
        this.scene.add(mesh);
        this.projectileMeshes.set(p.id, mesh);
      }
      mesh.position.set(p.x, 1.25, p.z);
      if (p.kind === 'SKILL_DAGGER') mesh.rotation.y += 0.35;
    }

    for (const [id, mesh] of this.projectileMeshes.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(mesh);
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
        this.projectileMeshes.delete(id);
      }
    }
  }

  private syncHazards(engine: MatchEngine): void {
    const aliveIds = new Set<string>();
    for (const hz of engine.hazards) {
      aliveIds.add(hz.id);
      let mesh = this.hazardMeshes.get(hz.id);
      if (!mesh) {
        const col =
          hz.kind === 'FROST_RIFT' || hz.kind === 'METEOR_DELAY' || hz.kind === 'GRAVITY_WELL'
            ? 0x38bdf8
            : hz.kind === 'ARROW_STORM'
              ? 0xf97316
              : hz.kind === 'SWORD_RAIN'
                ? 0x2dd4bf
                : hz.kind === 'ORACLE_HYMN'
                  ? 0x4ade80
                  : 0xfacc15;
        mesh = new THREE.Mesh(
          new THREE.RingGeometry(0.18, 1.0, 32),
          new THREE.MeshBasicMaterial({
            color: col,
            transparent: true,
            opacity: 0.38,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        mesh.rotation.x = -Math.PI / 2;
        mesh.scale.set(hz.radius, hz.radius, 1);
        this.scene.add(mesh);
        this.hazardMeshes.set(hz.id, mesh);
      }
      mesh.position.set(hz.x, 0.14, hz.z);
      mesh.rotation.z += 0.03;
    }

    for (const [id, mesh] of this.hazardMeshes.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(mesh);
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
        this.hazardMeshes.delete(id);
      }
    }
  }

  private syncPings(engine: MatchEngine): void {
    const aliveIds = new Set<string>();
    for (const ping of engine.pings) {
      aliveIds.add(ping.id);
      let mesh = this.pingMeshes.get(ping.id);
      if (!mesh) {
        const col =
          ping.type === 'RETREAT'
            ? 0xef4444
            : ping.type === 'BOSS'
              ? 0xf59e0b
              : ping.type === 'GATHER'
                ? 0x38bdf8
                : 0x4ade80;
        mesh = new THREE.Mesh(
          new THREE.RingGeometry(1.6, 2.5, 24),
          new THREE.MeshBasicMaterial({
            color: col,
            transparent: true,
            opacity: 0.9,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        mesh.rotation.x = -Math.PI / 2;
        this.scene.add(mesh);
        this.pingMeshes.set(ping.id, mesh);
      }
      mesh.position.set(ping.x, 0.25, ping.z);
      const scale = 0.8 + ((4.5 - ping.remaining) % 0.9) * 1.5;
      mesh.scale.set(scale, scale, 1);
    }

    for (const [id, mesh] of this.pingMeshes.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(mesh);
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
        this.pingMeshes.delete(id);
      }
    }
  }

  private updateOverlayDOM(engine: MatchEngine, player: HeroRuntimeState): void {
    if (!this.overlayLayer) return;
    const width = this.host.clientWidth || window.innerWidth;
    const height = this.host.clientHeight || window.innerHeight;
    const activeBarIds = new Set<string>();

    const project = (wx: number, wy: number, wz: number) => {
      this.projVec.set(wx, wy, wz);
      this.projVec.project(this.camera);
      if (this.projVec.z > 1) return null;
      return {
        x: (this.projVec.x * 0.5 + 0.5) * width,
        y: (-this.projVec.y * 0.5 + 0.5) * height,
      };
    };

    for (const h of engine.heroes) {
      if (!h.alive) continue;
      if (h.team !== player.team && !h.visibleToEnemy) continue;
      const pos = project(h.x, 3.45 + h.airborneY, h.z);
      if (!pos || pos.x < -70 || pos.x > width + 70 || pos.y < -50 || pos.y > height + 50) continue;

      activeBarIds.add(h.id);
      let entry = this.barPool.get(h.id);
      if (!entry) {
        const el = document.createElement('div');
        el.className = 'overhead-bar';
        el.style.width = '98px';
        el.innerHTML = `
          <div class="overhead-status-badge" style="display:none"></div>
          <div class="overhead-meta">
            <span class="overhead-lvl">1</span>
            <span class="overhead-name"></span>
          </div>
          <div class="overhead-hp-track">
            <div class="overhead-hp-trail" style="width:100%"></div>
            <div class="overhead-hp-fill"></div>
            <div class="overhead-shield-fill"></div>
          </div>
          <div class="overhead-mana-track"><div class="overhead-mana-fill"></div></div>
        `;
        this.overlayLayer.appendChild(el);
        entry = {
          root: el,
          lvlEl: el.querySelector('.overhead-lvl') as HTMLElement,
          nameEl: el.querySelector('.overhead-name') as HTMLElement,
          trailEl: el.querySelector('.overhead-hp-trail') as HTMLElement,
          hpEl: el.querySelector('.overhead-hp-fill') as HTMLElement,
          shieldEl: el.querySelector('.overhead-shield-fill') as HTMLElement,
          mpEl: el.querySelector('.overhead-mana-fill') as HTMLElement,
          badgeEl: el.querySelector('.overhead-status-badge') as HTMLElement,
        };
        this.barPool.set(h.id, entry);
      }

      entry.root.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0) translate(-50%, -100%)`;

      const lvlStr = String(h.level);
      if (entry.lastLvl !== lvlStr && entry.lvlEl) {
        entry.lastLvl = lvlStr;
        entry.lvlEl.textContent = lvlStr;
      }
      if (entry.nameEl && entry.lastName !== h.name) {
        entry.lastName = h.name;
        entry.nameEl.textContent = h.name;
      }
      const hpClass = `overhead-hp-fill ${
        h.isPlayer ? 'overhead-hp-fill--player' : h.team === 'ORDER' ? 'overhead-hp-fill--order' : 'overhead-hp-fill--abyss'
      }`;
      if (entry.lastHpClass !== hpClass) {
        entry.lastHpClass = hpClass;
        entry.hpEl.className = hpClass;
      }

      const hpPct = `${Math.max(0, Math.min(100, (h.hp / h.stats.maxHp) * 100)).toFixed(1)}%`;
      entry.hpEl.style.width = hpPct;
      if (entry.trailEl) entry.trailEl.style.width = hpPct;
      if (entry.shieldEl) {
        const shieldPct = Math.min(100, (h.shield / h.stats.maxHp) * 100);
        entry.shieldEl.style.width = `${shieldPct.toFixed(1)}%`;
      }
      if (entry.mpEl) {
        entry.mpEl.style.width = `${Math.max(0, Math.min(100, (h.mp / Math.max(1, h.stats.maxMp)) * 100)).toFixed(1)}%`;
      }

      let badgeText = '';
      if (engine.matchTime < h.cc.stunUntil) {
        badgeText = '眩晕';
      } else if (h.recallChanneling > 0) {
        badgeText = `回城 ${h.recallChanneling.toFixed(1)}s`;
      } else if (h.buffs.some((b) => b.id === 'HOMEGUARD')) {
        badgeText = '泉水加速';
      } else if (h.inBushId && !h.visibleToEnemy) {
        badgeText = '暗影隐蔽';
      }
      if (entry.badgeEl && entry.lastBadge !== badgeText) {
        entry.lastBadge = badgeText;
        if (badgeText) {
          entry.badgeEl.style.display = 'block';
          entry.badgeEl.textContent = badgeText;
        } else {
          entry.badgeEl.style.display = 'none';
        }
      }
    }

    for (const twr of engine.towers) {
      if (!twr.alive) continue;
      const pos = project(twr.x, twr.tier === 'NEXUS' ? 8.8 : 8.2, twr.z);
      if (!pos || pos.x < -80 || pos.x > width + 80 || pos.y < -40 || pos.y > height + 40) continue;
      activeBarIds.add(twr.id);
      let entry = this.barPool.get(twr.id);
      if (!entry) {
        const el = document.createElement('div');
        el.className = 'overhead-bar';
        el.style.width = twr.tier === 'NEXUS' ? '136px' : '124px';
        el.innerHTML = `
          <div class="overhead-meta"><span class="overhead-name"></span></div>
          <div class="overhead-hp-track"><div class="overhead-hp-fill"></div></div>
        `;
        this.overlayLayer.appendChild(el);
        const hpEl = el.querySelector('.overhead-hp-fill') as HTMLElement;
        hpEl.className = `overhead-hp-fill ${twr.team === 'ORDER' ? 'overhead-hp-fill--order' : 'overhead-hp-fill--abyss'}`;
        entry = {
          root: el,
          nameEl: el.querySelector('.overhead-name') as HTMLElement,
          hpEl,
        };
        this.barPool.set(twr.id, entry);
      }
      entry.root.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      const label =
        twr.tier === 'OUTER' && twr.platings > 0
          ? `${twr.name} [${twr.platings}镀]`
          : twr.backdoorShieldActive
            ? `${twr.name} [壁垒]`
            : twr.name;
      if (entry.nameEl && entry.lastName !== label) {
        entry.lastName = label;
        entry.nameEl.textContent = label;
      }
      entry.hpEl.style.width = `${((twr.hp / twr.maxHp) * 100).toFixed(1)}%`;
    }

    for (const mon of engine.monsters) {
      if (!mon.alive) continue;
      const pos = project(mon.x, mon.isBoss ? 4.4 : 2.6, mon.z);
      if (!pos || pos.x < -60 || pos.x > width + 60 || pos.y < -40 || pos.y > height + 40) continue;
      activeBarIds.add(mon.id);
      let entry = this.barPool.get(mon.id);
      if (!entry) {
        const el = document.createElement('div');
        el.className = 'overhead-bar';
        el.style.width = mon.isBoss ? '110px' : '76px';
        el.innerHTML = `
          <div class="overhead-meta"><span class="overhead-name"></span></div>
          <div class="overhead-hp-track"><div class="overhead-hp-fill overhead-hp-fill--neutral"></div></div>
        `;
        this.overlayLayer.appendChild(el);
        entry = {
          root: el,
          nameEl: el.querySelector('.overhead-name') as HTMLElement,
          hpEl: el.querySelector('.overhead-hp-fill') as HTMLElement,
        };
        if (entry.nameEl) entry.nameEl.textContent = mon.name;
        this.barPool.set(mon.id, entry);
      }
      entry.root.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      entry.hpEl.style.width = `${((mon.hp / mon.maxHp) * 100).toFixed(1)}%`;
    }

    // Compact GPU-composited Minion HP Bars with Gold Last-Hit Execute Cue
    for (const m of engine.minions) {
      if (!m.alive) continue;
      if (m.team !== player.team && !m.visibleToEnemy) continue;
      const barY = (m.type === 'TITAN' ? 3.9 : m.type === 'SIEGE' ? 2.15 : 1.95) + m.airborneY;
      const pos = project(m.x, barY, m.z);
      if (!pos || pos.x < -45 || pos.x > width + 45 || pos.y < -30 || pos.y > height + 30) continue;

      activeBarIds.add(m.id);
      let entry = this.barPool.get(m.id);
      if (!entry) {
        const el = document.createElement('div');
        el.className = 'overhead-bar overhead-bar--minion';
        el.style.width = m.type === 'TITAN' ? '74px' : m.type === 'SIEGE' ? '56px' : '44px';
        el.innerHTML = `<div class="overhead-hp-track overhead-hp-track--minion"><div class="overhead-hp-fill"></div></div>`;
        this.overlayLayer.appendChild(el);
        const trackEl = el.querySelector('.overhead-hp-track') as HTMLElement;
        const hpEl = el.querySelector('.overhead-hp-fill') as HTMLElement;
        hpEl.className = `overhead-hp-fill ${
          m.team === 'ORDER' ? 'overhead-hp-fill--order' : 'overhead-hp-fill--abyss'
        }`;
        entry = { root: el, trackEl, hpEl, lastExecute: false };
        this.barPool.set(m.id, entry);
      }

      entry.root.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      entry.hpEl.style.width = `${Math.max(0, Math.min(100, (m.hp / m.maxHp) * 100)).toFixed(1)}%`;

      const canLastHit =
        m.team !== player.team &&
        player.alive &&
        m.hp <= player.stats.attackDamage * (600 / (600 + m.armor)) * 1.05;
      if (entry.trackEl && entry.lastExecute !== canLastHit) {
        entry.lastExecute = canLastHit;
        entry.trackEl.classList.toggle('overhead-hp-track--lasthit', canLastHit);
      }
    }

    for (const [id, entry] of this.barPool.entries()) {
      if (!activeBarIds.has(id)) {
        entry.root.remove();
        this.barPool.delete(id);
      }
    }

    const activeFloats = new Set<string>();
    for (const ft of engine.floatingTexts) {
      const pos = project(ft.x, 2.7 + ft.age * 2.5, ft.z);
      if (!pos) continue;
      activeFloats.add(ft.id);
      let el = this.floatPool.get(ft.id);
      if (!el) {
        el = document.createElement('div');
        el.className = `float-dmg float-dmg--${ft.kind}`;
        el.textContent = ft.text;
        this.overlayLayer.appendChild(el);
        this.floatPool.set(ft.id, el);
      }
      const pop = ft.kind === 'crit' && ft.age < 0.14 ? 1.24 - ft.age * 1.4 : 1.0;
      el.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${pop.toFixed(2)})`;
      el.style.opacity = String(Math.max(0, 1 - ft.age / ft.duration));
    }

    for (const [id, el] of this.floatPool.entries()) {
      if (!activeFloats.has(id)) {
        el.remove();
        this.floatPool.delete(id);
      }
    }
  }

  public dispose(): void {
    this.host.removeEventListener('wheel', this.boundWheel);
    this.barPool.forEach((entry) => entry.root.remove());
    this.barPool.clear();
    this.floatPool.forEach((el) => el.remove());
    this.floatPool.clear();
    if (this.envRenderTarget) {
      this.envRenderTarget.dispose();
      this.envRenderTarget = null;
    }
    if (this.renderer) {
      this.renderer.dispose();
    }
    this.host.innerHTML = '';
  }
}
