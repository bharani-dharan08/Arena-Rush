import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createArenaTextures, type ArenaTextureSet } from './arenaTextures.ts';
import { createBoxerRig, type ArticulatedBoxerRig } from './fighterRig.ts';
import { createChampionshipBelt, type ChampionshipBeltMesh } from './championshipBelt.ts';
import {
  VictoryCutsceneDirector,
  type VictoryCutsceneConfig,
  type VictoryCutsceneFrame,
} from './victoryCutscene.ts';
import type {
  ConfirmedHitEvent,
  FighterId,
  MatchStateSnapshot,
} from '../shared/protocol.ts';

export type CameraMode =
  | 'title'
  | 'broadcast'
  | 'p1'
  | 'p2'
  | 'ko_replay'
  | 'closeup'
  | 'victory_cutscene';
export type GraphicsPreset = 'low' | 'standard' | 'high';

interface PooledParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
  gravity: number;
  color: THREE.Color;
}

interface CrowdFlashGlint {
  mesh: THREE.Mesh;
  timer: number;
  duration: number;
  nextCooldown: number;
}

const PARTICLE_POOL_SIZE = 140;
const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _camTargetPos = new THREE.Vector3();
const _camTargetLook = new THREE.Vector3();
const _camCurrentLook = new THREE.Vector3(0, 1.28, 0);
const _beltAnchorPos = new THREE.Vector3();
const _beltAnchorQuat = new THREE.Quaternion();
const _beltStartPos = new THREE.Vector3();
const _beltStartQuat = new THREE.Quaternion();
const _beltWaistPos = new THREE.Vector3();
const _beltWaistQuat = new THREE.Quaternion();

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/**
 * Merges two simple geometries (e.g., spectator torso + head) into a single BufferGeometry
 * for efficient InstancedMesh crowd rendering with realistic human head-and-shoulders silhouettes.
 */
function buildSpectatorSilhouetteGeometry(): THREE.BufferGeometry {
  const parts: Array<{ geo: THREE.BufferGeometry; y: number; sx: number; sy: number; sz: number }> = [
    // Shoulders & upper torso
    { geo: new THREE.CylinderGeometry(0.16, 0.21, 0.34, 8), y: 0.0, sx: 1.25, sy: 1.0, sz: 0.72 },
    // Head
    { geo: new THREE.SphereGeometry(0.115, 8, 6), y: 0.28, sx: 0.92, sy: 1.08, sz: 0.96 },
  ];

  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  let vertexOffset = 0;

  for (const part of parts) {
    const nonIndexed = part.geo.index ? part.geo : part.geo;
    const posAttr = nonIndexed.getAttribute('position');
    const normAttr = nonIndexed.getAttribute('normal');
    for (let i = 0; i < posAttr.count; i++) {
      positions.push(
        posAttr.getX(i) * part.sx,
        posAttr.getY(i) * part.sy + part.y,
        posAttr.getZ(i) * part.sz,
      );
      normals.push(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
    }
    const idxAttr = nonIndexed.getIndex();
    if (idxAttr) {
      for (let i = 0; i < idxAttr.count; i++) {
        indices.push(idxAttr.getX(i) + vertexOffset);
      }
    }
    vertexOffset += posAttr.count;
    part.geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setIndex(indices);
  merged.computeVertexNormals();
  return merged;
}

export class BoxingArenaScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: ArenaTextureSet;
  private fighters: [ArticulatedBoxerRig, ArticulatedBoxerRig];
  private championshipBelt!: ChampionshipBeltMesh;
  private particleMesh: THREE.InstancedMesh;
  private particles: PooledParticle[] = [];
  private particleCursor = 0;
  private hemiLight!: THREE.HemisphereLight;
  private keyLight!: THREE.DirectionalLight;
  private warmPoolLight!: THREE.PointLight;
  private championSpotLight!: THREE.SpotLight;
  private volumetricCones: THREE.Mesh[] = [];
  private flashGlints: CrowdFlashGlint[] = [];

  private victoryDirector: VictoryCutsceneDirector | null = null;
  private lastCutsceneFrame: VictoryCutsceneFrame | null = null;
  private cutsceneOnFrame: ((frame: VictoryCutsceneFrame) => void) | null = null;
  private cutsceneOnComplete: (() => void) | null = null;
  private cutsceneUiEmitTimer = 0;
  private cutsceneGlintTimer = 0;
  private holdFinishedCutscene = false;
  private preCutsceneCameraMode: CameraMode = 'broadcast';

  private isSoftwareGl: boolean;
  private frameId = 0;
  private disposed = false;
  private lastFrameTs = 0;
  private elapsedSec = 0;
  private fpsAvg = 60;

  private cameraMode: CameraMode = 'title';
  private reducedMotion = false;
  private reducedEffects = false;
  private graphicsPreset: GraphicsPreset = 'standard';
  private shakeTrauma = 0;
  private hitImpulseX = 0;
  private hitImpulseY = 0;
  private currentState: MatchStateSnapshot;
  private onTickCallback: ((dt: number) => void) | null = null;

  private resizeObserver: ResizeObserver;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private extraGeos: THREE.BufferGeometry[] = [];
  private extraMats: THREE.Material[] = [];
  private extraTextures: THREE.Texture[] = [];

  constructor(
    container: HTMLElement,
    initialState: MatchStateSnapshot,
    options?: {
      reducedMotion?: boolean;
      reducedEffects?: boolean;
      graphicsPreset?: GraphicsPreset;
    },
  ) {
    this.container = container;
    this.currentState = initialState;
    this.reducedMotion = Boolean(options?.reducedMotion);
    this.reducedEffects = Boolean(options?.reducedEffects);
    this.graphicsPreset = options?.graphicsPreset ?? 'standard';
    this.isSoftwareGl = detectSoftwareGl();

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 240);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && this.graphicsPreset !== 'low',
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setSize(width, height);
    this.applyQualityPixelRatio();
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && this.graphicsPreset !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'arena-webgl-canvas');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#06080d');
    this.scene.fog = new THREE.FogExp2('#06080d', 0.032);

    // Subtle studio reflection environment for leather gloves, brushed steel, and skin sheen
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRenderTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.24;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 85);
    this.camera.position.set(-1.15, 2.48, 5.75);
    _camCurrentLook.set(-0.62, 1.24, 0);
    this.camera.lookAt(_camCurrentLook);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createArenaTextures(maxAniso);

    this.buildLighting();
    this.buildVegasPpvArena();

    const castShadows = !this.isSoftwareGl && this.graphicsPreset !== 'low';
    this.fighters = [
      createBoxerRig(
        initialState.fighters[0].fighterId,
        initialState.fighters[0].gloveId,
        this.textures,
        castShadows,
        maxAniso,
      ),
      createBoxerRig(
        initialState.fighters[1].fighterId,
        initialState.fighters[1].gloveId,
        this.textures,
        castShadows,
        maxAniso,
      ),
    ];
    this.fighters[0].root.position.set(initialState.fighters[0].x, 0, initialState.fighters[0].z);
    this.fighters[1].root.position.set(initialState.fighters[1].x, 0, initialState.fighters[1].z);
    this.scene.add(this.fighters[0].root);
    this.scene.add(this.fighters[1].root);

    this.championshipBelt = createChampionshipBelt(this.textures, castShadows);
    this.scene.add(this.championshipBelt.root);

    // Pooled InstancedMesh sweat-mist & restrained impact-flash droplets (zero GC inside render loop)
    const particleGeo = this.trackGeo(new THREE.OctahedronGeometry(0.028, 0));
    const particleMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.85,
      }),
    );
    this.particleMesh = new THREE.InstancedMesh(particleGeo, particleMat, PARTICLE_POOL_SIZE);
    this.particleMesh.frustumCulled = false;
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.25,
        scale: 0,
        gravity: 9.8,
        color: new THREE.Color(0xf8fafc),
      });
      _mat4.makeScale(0, 0, 0);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, new THREE.Color(0xf8fafc));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.particleMesh);

    this.applyEffectsVisibility();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.lastFrameTs = performance.now();
    this.tick();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.extraGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.extraMats.push(m);
    return m;
  }

  private applyQualityPixelRatio(): void {
    const cap =
      this.isSoftwareGl || this.graphicsPreset === 'low'
        ? 1
        : this.graphicsPreset === 'standard'
          ? 1.5
          : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
  }

  private applyEffectsVisibility(): void {
    const showAtmosphere = !this.reducedEffects && this.graphicsPreset !== 'low';
    this.volumetricCones.forEach((cone, idx) => {
      // Keep only the subtle primary center spotlight cone when reduced effects or low preset
      cone.visible = idx === 0 ? true : showAtmosphere;
    });
    if (!showAtmosphere) {
      this.flashGlints.forEach((g) => {
        g.mesh.visible = false;
      });
    }
  }

  public setGraphicsPreset(preset: GraphicsPreset): void {
    this.graphicsPreset = preset;
    this.applyQualityPixelRatio();
    const shadowsEnabled = !this.isSoftwareGl && preset !== 'low';
    this.renderer.shadowMap.enabled = shadowsEnabled;
    if (this.keyLight) {
      this.keyLight.castShadow = shadowsEnabled;
      const mapSize = preset === 'high' ? 2048 : 1024;
      if (this.keyLight.shadow.mapSize.width !== mapSize) {
        this.keyLight.shadow.mapSize.set(mapSize, mapSize);
        this.keyLight.shadow.map?.dispose();
        this.keyLight.shadow.map = null;
      }
    }
    this.applyEffectsVisibility();
  }

  public setReducedMotion(enabled: boolean): void {
    this.reducedMotion = enabled;
    this.victoryDirector?.setReducedMotion(enabled);
    if (enabled) {
      this.shakeTrauma = 0;
      this.hitImpulseX = 0;
      this.hitImpulseY = 0;
    }
  }

  public setReducedEffects(enabled: boolean): void {
    this.reducedEffects = enabled;
    this.applyEffectsVisibility();
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
  }

  public setOnTick(cb: ((dt: number) => void) | null): void {
    this.onTickCallback = cb;
  }

  public setMatchState(state: MatchStateSnapshot): void {
    this.currentState = state;
  }

  public getFps(): number {
    return Math.round(this.fpsAvg);
  }

  public async loadFighterGlb(slot: 0 | 1, url: string): Promise<boolean> {
    return this.fighters[slot].loadExternalGlb(url);
  }

  public previewFighters(p1: FighterId, p1Glove: string, p2: FighterId, p2Glove: string): void {
    this.fighters[0].applyAppearance(p1, p1Glove);
    this.fighters[1].applyAppearance(p2, p2Glove);
  }

  public startVictoryCutscene(
    config: VictoryCutsceneConfig,
    callbacks?: {
      onFrame?: (frame: VictoryCutsceneFrame) => void;
      onComplete?: () => void;
      seekSec?: number;
    },
  ): void {
    this.preCutsceneCameraMode =
      this.cameraMode === 'victory_cutscene' ? this.preCutsceneCameraMode : this.cameraMode;
    this.victoryDirector = new VictoryCutsceneDirector({
      ...config,
      reducedMotion: config.reducedMotion ?? this.reducedMotion,
    });
    this.cutsceneOnFrame = callbacks?.onFrame ?? null;
    this.cutsceneOnComplete = callbacks?.onComplete ?? null;
    this.cutsceneUiEmitTimer = 0;
    this.cutsceneGlintTimer = 0;
    this.holdFinishedCutscene = false;
    this.cameraMode = 'victory_cutscene';
    this.shakeTrauma = 0;
    this.hitImpulseX = 0;
    this.hitImpulseY = 0;

    // Tint belt corner gems to match the champion's corner (Cyan for P1, Violet for P2)
    this.championshipBelt.setCornerColor(config.winnerSlot === 1 ? 0x22d3ee : 0x9b7bf7);

    if (typeof callbacks?.seekSec === 'number' && Number.isFinite(callbacks.seekSec)) {
      this.seekVictoryCutscene(callbacks.seekSec);
    } else {
      const initialFrame = this.victoryDirector.evaluate(0);
      this.lastCutsceneFrame = initialFrame;
      this.applyCutsceneFrame(initialFrame, 0.016, false);
      this.cutsceneOnFrame?.(initialFrame);
    }
  }

  public seekVictoryCutscene(sec: number): void {
    if (!this.victoryDirector) return;
    const frame = this.victoryDirector.seek(sec);
    this.lastCutsceneFrame = frame;
    this.holdFinishedCutscene = frame.finished;
    // Settle champion bones & position immediately to the seeked beat for crisp scrubbing/inspection
    this.applyCutsceneFrame(frame, 3.0, true);
    this.cutsceneOnFrame?.(frame);
  }

  public skipVictoryCutscene(): void {
    if (!this.victoryDirector) return;
    const finalFrame = this.victoryDirector.skip();
    this.lastCutsceneFrame = finalFrame;
    this.holdFinishedCutscene = true;
    this.applyCutsceneFrame(finalFrame, 2.5, true);
    this.cutsceneOnFrame?.(finalFrame);
    const done = this.cutsceneOnComplete;
    this.cutsceneOnComplete = null;
    done?.();
  }

  public stopVictoryCutscene(): void {
    this.victoryDirector = null;
    this.lastCutsceneFrame = null;
    this.cutsceneOnFrame = null;
    this.cutsceneOnComplete = null;
    this.holdFinishedCutscene = false;
    this.championshipBelt.root.visible = false;
    if (this.cameraMode === 'victory_cutscene') {
      this.cameraMode = this.preCutsceneCameraMode;
    }
    this.restoreArenaLighting();
  }

  public isVictoryCutsceneActive(): boolean {
    return Boolean(this.victoryDirector?.isActive());
  }

  public triggerImpactFeedback(hit: ConfirmedHitEvent): void {
    if (!this.reducedMotion) {
      const impulseScale = this.reducedEffects ? 0.4 : 1.0;
      const traumaAdd =
        (hit.blocked
          ? 0.09
          : hit.counter
            ? 0.44
            : hit.weight === 'heavy'
              ? 0.36
              : hit.weight === 'medium'
                ? 0.22
                : 0.12) * impulseScale;
      this.shakeTrauma = Math.min(0.85, this.shakeTrauma + traumaAdd);
      this.hitImpulseX = (hit.attackerSlot === 1 ? 1 : -1) * (hit.weight === 'heavy' ? 0.09 : 0.045) * impulseScale;
      this.hitImpulseY = (hit.weight === 'heavy' ? -0.04 : -0.02) * impulseScale;
    }

    const density = this.reducedEffects
      ? 0.25
      : this.graphicsPreset === 'low'
        ? 0.45
        : this.graphicsPreset === 'high'
          ? 1.15
          : 0.9;

    // 1. Fine sweat mist spray on clean landed strikes (authentic broadcast boxing photography)
    const sweatCount = hit.blocked
      ? Math.round(3 * density)
      : Math.round((hit.weight === 'heavy' ? 16 : hit.weight === 'medium' ? 10 : 5) * density);

    for (let i = 0; i < sweatCount; i++) {
      const p = this.particles[this.particleCursor];
      const slotIndex = this.particleCursor;
      this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;
      p.active = true;
      p.x = hit.impactX + (Math.random() - 0.5) * 0.08;
      p.y = hit.impactY + (Math.random() - 0.5) * 0.06;
      p.z = hit.impactZ + (Math.random() - 0.5) * 0.08;
      const spreadAngle = Math.random() * Math.PI * 2;
      const horizSpeed = 1.4 + Math.random() * (hit.weight === 'heavy' ? 3.2 : 2.1);
      p.vx = Math.cos(spreadAngle) * horizSpeed;
      p.vy = 0.75 + Math.random() * 1.9;
      p.vz = Math.sin(spreadAngle) * horizSpeed;
      p.life = 0;
      p.maxLife = 0.24 + Math.random() * 0.22;
      p.scale = 0.48 + Math.random() * 0.42;
      p.gravity = 9.6;
      // Subtle translucent-feeling warm-ivory sweat droplets
      p.color.setHex(hit.blocked ? 0x94a3b8 : 0xe8edf5);
      this.particleMesh.setColorAt(slotIndex, p.color);
    }

    // 2. Restrained championship highlight flash glints on clean heavy or counter hits
    if (!hit.blocked && (hit.counter || hit.weight !== 'light')) {
      const glintCount = Math.max(2, Math.round((hit.counter ? 8 : 5) * density));
      const glintHex = hit.counter ? 0x67e8f9 : 0xfde68a;
      for (let i = 0; i < glintCount; i++) {
        const p = this.particles[this.particleCursor];
        const slotIndex = this.particleCursor;
        this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;
        p.active = true;
        p.x = hit.impactX;
        p.y = hit.impactY;
        p.z = hit.impactZ;
        const theta = Math.random() * Math.PI * 2;
        const spd = 2.0 + Math.random() * 2.6;
        p.vx = Math.cos(theta) * spd;
        p.vy = 0.3 + Math.random() * 1.4;
        p.vz = Math.sin(theta) * spd;
        p.life = 0;
        p.maxLife = 0.14 + Math.random() * 0.1;
        p.scale = hit.counter ? 0.92 : 0.72;
        p.gravity = 4.0;
        p.color.setHex(glintHex);
        this.particleMesh.setColorAt(slotIndex, p.color);
      }
    }

    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private buildLighting(): void {
    // 1. Cool arena hemisphere ambient fill (keeps shadows dark & dimensional, never flat grey)
    this.hemiLight = new THREE.HemisphereLight(0x7ca2cf, 0x10131c, 0.65);
    this.scene.add(this.hemiLight);

    // 2. Primary shadow-casting warm Vegas tungsten overhead directional key
    this.keyLight = new THREE.DirectionalLight(0xffebd0, 2.55);
    this.keyLight.position.set(1.6, 9.8, 3.4);
    this.keyLight.castShadow = !this.isSoftwareGl && this.graphicsPreset !== 'low';
    const mapSize = this.graphicsPreset === 'high' ? 2048 : 1024;
    this.keyLight.shadow.mapSize.set(mapSize, mapSize);
    this.keyLight.shadow.camera.near = 2.5;
    this.keyLight.shadow.camera.far = 20;
    const d = 5.2;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.024;
    this.scene.add(this.keyLight);

    // 3. Soft front-angle broadcast fill so fighter facial expressions & chest contours read cleanly
    const broadcastFill = new THREE.DirectionalLight(0xcbdcf5, 0.62);
    broadcastFill.position.set(-2.4, 3.8, 6.2);
    this.scene.add(broadcastFill);

    // 4. Focused warm overhead tungsten pool directly over ring center
    this.warmPoolLight = new THREE.PointLight(0xffdca3, 15, 15, 1.55);
    this.warmPoolLight.position.set(0, 5.6, 0);
    this.scene.add(this.warmPoolLight);

    // 5. Restrained Cyan (P1) & Violet (P2) corner rim accents for clean silhouette separation
    const cyanRim = new THREE.PointLight(0x22d3ee, 5.2, 10.5, 1.75);
    cyanRim.position.set(-4.3, 2.6, -2.6);
    this.scene.add(cyanRim);

    const violetRim = new THREE.PointLight(0x9b7bf7, 5.2, 10.5, 1.75);
    violetRim.position.set(4.3, 2.6, 2.6);
    this.scene.add(violetRim);

    // 6. Dedicated Vegas PPV Championship Spotlight (activated during victory celebration cutscene)
    this.championSpotLight = new THREE.SpotLight(0xffe7b8, 0, 14, Math.PI / 5.2, 0.62, 1.35);
    this.championSpotLight.position.set(0.35, 6.1, 2.4);
    this.championSpotLight.target.position.set(0, 1.25, 0.15);
    this.scene.add(this.championSpotLight);
    this.scene.add(this.championSpotLight.target);
  }

  private restoreArenaLighting(): void {
    this.hemiLight.intensity = 0.65;
    this.warmPoolLight.intensity = 15;
    this.championSpotLight.intensity = 0;
  }

  private spawnVictoryGlints(origin: THREE.Vector3, count: number): void {
    if (this.reducedEffects || this.graphicsPreset === 'low') return;
    const palette = [0xfde68a, 0xebc25b, 0xfff7dc];
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      const slotIndex = this.particleCursor;
      this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;
      p.active = true;
      p.x = origin.x + (Math.random() - 0.5) * 0.62;
      p.y = origin.y + (Math.random() - 0.35) * 0.44;
      p.z = origin.z + (Math.random() - 0.5) * 0.38;
      p.vx = (Math.random() - 0.5) * 0.55;
      p.vy = 0.32 + Math.random() * 0.62;
      p.vz = (Math.random() - 0.5) * 0.45;
      p.life = 0;
      p.maxLife = 0.72 + Math.random() * 0.55;
      p.scale = 0.44 + Math.random() * 0.36;
      p.gravity = 0.85;
      p.color.setHex(palette[i % palette.length]);
      this.particleMesh.setColorAt(slotIndex, p.color);
    }
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private applyCutsceneFrame(frame: VictoryCutsceneFrame, dt: number, snapCamera: boolean): void {
    const winnerIdx = frame.winnerSlot === 1 ? 0 : 1;
    const winnerRig = this.fighters[winnerIdx];

    this.fighters[0].updateVictoryCutscene(
      frame,
      frame.winnerSlot === 1,
      this.currentState.fighters[0],
      dt,
    );
    this.fighters[1].updateVictoryCutscene(
      frame,
      frame.winnerSlot === 2,
      this.currentState.fighters[1],
      dt,
    );

    // Dramatic Vegas PPV spotlight ramp focusing golden light on the champion & championship belt
    const focus = frame.spotlightFocus;
    this.hemiLight.intensity = THREE.MathUtils.lerp(0.65, 0.32, focus);
    this.warmPoolLight.intensity = THREE.MathUtils.lerp(15, 22, focus);
    this.championSpotLight.intensity = focus * 32;
    this.championSpotLight.target.position.set(
      winnerRig.root.position.x,
      frame.beltMode === 'hoisted' ? 1.65 : 1.18,
      winnerRig.root.position.z + 0.12,
    );
    this.championSpotLight.target.updateMatrixWorld();

    // Position & articulate the 3D World Championship Belt cleanly across all 4 beats
    if (frame.beltMode === 'hidden') {
      this.championshipBelt.root.visible = false;
    } else {
      this.championshipBelt.root.visible = true;
      winnerRig.getWaistWorldAnchor(_beltWaistPos, _beltWaistQuat);

      if (frame.beltMode === 'presenting') {
        // Belt glides gracefully at waist height from front ringside onto the champion's waist
        _beltStartPos.set(
          winnerRig.root.position.x,
          0.96,
          winnerRig.root.position.z + 1.15,
        );
        _beltStartQuat.identity();
        this.championshipBelt.root.position.lerpVectors(
          _beltStartPos,
          _beltWaistPos,
          frame.beltTransition,
        );
        this.championshipBelt.root.quaternion
          .copy(_beltStartQuat)
          .slerp(_beltWaistQuat, frame.beltTransition);
        const s = THREE.MathUtils.lerp(1.08, 1.02, frame.beltTransition);
        this.championshipBelt.root.scale.setScalar(s);
        this.championshipBelt.setCurl(0.18 + frame.beltTransition * 0.8);
      } else if (frame.beltMode === 'hoisted') {
        // Champion hoists the gleaming gold belt skyward between both gloved hands
        winnerRig.getHandsMidpointWorldAnchor(_beltAnchorPos, _beltAnchorQuat);
        // Seat the belt cleanly atop & slightly forward of the raised gloves so side plates never clip palm bars
        _beltAnchorPos.y += 0.035;
        _beltAnchorPos.z += 0.1;
        this.championshipBelt.root.position.lerpVectors(
          _beltWaistPos,
          _beltAnchorPos,
          frame.beltTransition,
        );
        this.championshipBelt.root.quaternion
          .copy(_beltWaistQuat)
          .slerp(_beltAnchorQuat, frame.beltTransition);
        const s = THREE.MathUtils.lerp(1.02, 1.16, frame.beltTransition);
        this.championshipBelt.root.scale.setScalar(s);
        // Unfold leather wings wide as the belt rises overhead for iconic PPV hero silhouette
        this.championshipBelt.setCurl(0.96 - frame.beltTransition * 0.88);
      } else {
        // Beat 4: Championship belt buckled securely backward around the champion's waist in hero pose
        winnerRig.getHandsMidpointWorldAnchor(_beltAnchorPos, _beltAnchorQuat);
        this.championshipBelt.root.position.lerpVectors(
          _beltAnchorPos,
          _beltWaistPos,
          frame.beltTransition,
        );
        this.championshipBelt.root.quaternion
          .copy(_beltAnchorQuat)
          .slerp(_beltWaistQuat, frame.beltTransition);
        this.championshipBelt.root.scale.setScalar(1.04);
        this.championshipBelt.setCurl(0.08 + frame.beltTransition * 0.9);
      }
    }

    if (snapCamera) {
      _camTargetPos.set(
        winnerRig.root.position.x + frame.cameraOffset.x,
        frame.cameraOffset.y,
        winnerRig.root.position.z + frame.cameraOffset.z,
      );
      _camTargetLook.set(
        winnerRig.root.position.x,
        frame.cameraLookHeight,
        winnerRig.root.position.z,
      );
      this.camera.position.copy(_camTargetPos);
      _camCurrentLook.copy(_camTargetLook);
      this.camera.lookAt(_camCurrentLook);
    }
  }

  private buildVegasPpvArena(): void {
    // --- 1. Dark Polished Concrete Stadium Floor ---
    const floorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x090c12,
        roughness: 0.85,
        metalness: 0.12,
      }),
    );
    const arenaFloor = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(62, 62)),
      floorMat,
    );
    arenaFloor.rotation.x = -Math.PI / 2;
    arenaFloor.position.y = -0.98;
    arenaFloor.receiveShadow = true;
    this.scene.add(arenaFloor);

    // --- 2. Elevated Championship Boxing Ring Platform & Branded Apron Skirt ---
    const apronMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.textures.apronAlbedo,
        bumpMap: this.textures.fabricBump,
        bumpScale: 0.01,
        roughness: 0.82,
        metalness: 0.06,
      }),
    );
    const darkUnderMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0b0e16,
        roughness: 0.9,
        metalness: 0.1,
      }),
    );
    const goldTrimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xc89d4c,
        bumpMap: this.textures.metalBump,
        bumpScale: 0.004,
        roughness: 0.34,
        metalness: 0.78,
      }),
    );
    const steelMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x525e70,
        bumpMap: this.textures.metalBump,
        bumpScale: 0.008,
        roughness: 0.28,
        metalness: 0.88,
      }),
    );
    const darkTrussMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x161b26,
        roughness: 0.42,
        metalness: 0.82,
      }),
    );

    // Ring base box with branded apron mapped cleanly on all 4 vertical sides
    const ringBase = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(7.6, 0.94, 7.6)),
      [apronMat, apronMat, darkUnderMat, darkUnderMat, apronMat, apronMat],
    );
    ringBase.position.y = -0.50;
    ringBase.receiveShadow = true;
    this.scene.add(ringBase);

    // Subtle champagne-gold edge molding framing the canvas deck
    const deckTrim = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(7.66, 0.048, 7.66)),
      goldTrimMat,
    );
    deckTrim.position.y = -0.045;
    this.scene.add(deckTrim);

    // --- 3. Matte Scuffed Duck-Canvas Mat (surface top flush at y = 0.0) ---
    const matMaterial = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.textures.canvasAlbedo,
        bumpMap: this.textures.canvasBump,
        bumpScale: 0.014,
        roughnessMap: this.textures.canvasRoughness,
        roughness: 0.9,
        metalness: 0.02,
      }),
    );
    const canvasMat = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(7.42, 0.04, 7.42)),
      matMaterial,
    );
    canvasMat.position.y = -0.02;
    canvasMat.receiveShadow = true;
    this.scene.add(canvasMat);

    // --- 4. Four Corner Posts, Sculpted Corner Bolsters & Turnbuckle Hardware ---
    const cornerConfigs: Array<{ x: number; z: number; padHex: number; isFighterCorner: boolean }> = [
      { x: -3.48, z: -3.48, padHex: 0x169db5, isFighterCorner: true }, // P1 Cyan corner (refined broadcast tone)
      { x: 3.48, z: 3.48, padHex: 0x7c5cd6, isFighterCorner: true }, // P2 Violet corner
      { x: -3.48, z: 3.48, padHex: 0x222938, isFighterCorner: false }, // Neutral corner
      { x: 3.48, z: -3.48, padHex: 0x222938, isFighterCorner: false }, // Neutral corner
    ];

    const postGeo = this.trackGeo(new THREE.CylinderGeometry(0.082, 0.094, 2.52, 18));
    const capGeo = this.trackGeo(new THREE.CylinderGeometry(0.095, 0.095, 0.05, 18));
    const bolsterGeo = this.trackGeo(new THREE.CapsuleGeometry(0.11, 0.94, 8, 16));
    const bolsterBandGeo = this.trackGeo(new THREE.CylinderGeometry(0.114, 0.114, 0.045, 16));
    const turnbuckleRodGeo = this.trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.36, 8));
    const turnbuckleCoverGeo = this.trackGeo(new THREE.CylinderGeometry(0.036, 0.034, 0.22, 12));

    const ropeHeights = [0.36, 0.68, 1.0, 1.32];

    for (const c of cornerConfigs) {
      const group = new THREE.Group();
      group.position.set(c.x, 0, c.z);

      // Steel structural post grounded down into the arena floor
      const post = new THREE.Mesh(postGeo, steelMat);
      post.position.y = 0.30;
      post.castShadow = !this.isSoftwareGl && this.graphicsPreset !== 'low';
      group.add(post);

      const postCap = new THREE.Mesh(capGeo, goldTrimMat);
      postCap.position.y = 1.56;
      group.add(postCap);

      // Inward-facing padded corner bolster
      const inX = c.x > 0 ? -1 : 1;
      const inZ = c.z > 0 ? -1 : 1;
      const padMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: c.padHex,
          bumpMap: this.textures.gloveBump,
          bumpScale: 0.008,
          roughness: 0.44,
          metalness: 0.08,
        }),
      );
      const bolster = new THREE.Mesh(bolsterGeo, padMat);
      bolster.position.set(inX * 0.16, 0.84, inZ * 0.16);
      bolster.castShadow = !this.isSoftwareGl && this.graphicsPreset !== 'low';
      group.add(bolster);

      // Championship gold top/bottom bolster strap bands
      for (const by of [0.36, 1.32]) {
        const band = new THREE.Mesh(bolsterBandGeo, goldTrimMat);
        band.position.set(inX * 0.16, by, inZ * 0.16);
        group.add(band);
      }

      // Steel turnbuckle tension hooks & padded covers for all 4 rope tiers
      for (const rh of ropeHeights) {
        // Horizontal turnbuckle connecting along X axis
        const rodX = new THREE.Mesh(turnbuckleRodGeo, steelMat);
        rodX.rotation.z = Math.PI / 2;
        rodX.position.set(inX * 0.18, rh, inZ * 0.12);
        group.add(rodX);

        const covX = new THREE.Mesh(turnbuckleCoverGeo, padMat);
        covX.rotation.z = Math.PI / 2;
        covX.position.set(inX * 0.26, rh, inZ * 0.12);
        group.add(covX);

        // Horizontal turnbuckle connecting along Z axis
        const rodZ = new THREE.Mesh(turnbuckleRodGeo, steelMat);
        rodZ.rotation.x = Math.PI / 2;
        rodZ.position.set(inX * 0.12, rh, inZ * 0.18);
        group.add(rodZ);

        const covZ = new THREE.Mesh(turnbuckleCoverGeo, padMat);
        covZ.rotation.x = Math.PI / 2;
        covZ.position.set(inX * 0.12, rh, inZ * 0.26);
        group.add(covZ);
      }

      this.scene.add(group);
    }

    // --- 5. Four-Tier Tensioned Championship Boxing Ropes + Vertical Center Spacers ---
    const ropeColors = [0x1e2533, 0xcbd5e1, 0xc89d4c, 0xf1f5f9];
    const ropeLength = 6.24;
    const ropeGeo = this.trackGeo(new THREE.CylinderGeometry(0.026, 0.026, ropeLength, 12));
    const spacerGeo = this.trackGeo(new THREE.BoxGeometry(0.055, 1.02, 0.032));
    const spacerMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.72,
        metalness: 0.05,
      }),
    );

    ropeHeights.forEach((h, idx) => {
      const ropeMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: ropeColors[idx],
          bumpMap: this.textures.fabricBump,
          bumpScale: 0.008,
          roughness: 0.56,
          metalness: idx === 2 ? 0.35 : 0.08,
        }),
      );

      for (const zSide of [-3.36, 3.36]) {
        const r = new THREE.Mesh(ropeGeo, ropeMat);
        r.rotation.z = Math.PI / 2;
        r.position.set(0, h, zSide);
        this.scene.add(r);
      }
      for (const xSide of [-3.36, 3.36]) {
        const r = new THREE.Mesh(ropeGeo, ropeMat);
        r.rotation.x = Math.PI / 2;
        r.position.set(xSide, h, 0);
        this.scene.add(r);
      }
    });

    // Vertical woven rope spacers at mid-span on all 4 sides
    for (const zSide of [-3.36, 3.36]) {
      for (const sx of [-1.25, 1.25]) {
        const spacer = new THREE.Mesh(spacerGeo, spacerMat);
        spacer.position.set(sx, 0.84, zSide);
        this.scene.add(spacer);
      }
    }
    for (const xSide of [-3.36, 3.36]) {
      for (const sz of [-1.25, 1.25]) {
        const spacer = new THREE.Mesh(spacerGeo, spacerMat);
        spacer.rotation.y = Math.PI / 2;
        spacer.position.set(xSide, 0.84, sz);
        this.scene.add(spacer);
      }
    }

    // --- 6. Steel Corner Ring Steps & Ringside Broadcast / Judges Tables ---
    const buildRingSteps = (x: number, z: number, rotY: number) => {
      const stepsGroup = new THREE.Group();
      stepsGroup.position.set(x, -0.98, z);
      stepsGroup.rotation.y = rotY;
      for (let i = 0; i < 3; i++) {
        const tread = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(0.95, 0.24, 0.34)),
          steelMat,
        );
        tread.position.set(0, 0.12 + i * 0.26, 0.55 - i * 0.28);
        stepsGroup.add(tread);
      }
      this.scene.add(stepsGroup);
    };
    buildRingSteps(-3.95, 2.7, -Math.PI / 2);
    buildRingSteps(3.95, -2.7, Math.PI / 2);

    // Ringside broadcast & official judges desks flanking the back & sides
    const deskMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0f1420,
        roughness: 0.72,
        metalness: 0.18,
      }),
    );
    const monitorScreenMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.35,
      }),
    );
    const deskGeo = this.trackGeo(new THREE.BoxGeometry(5.6, 0.76, 0.68));
    const monitorGeo = this.trackGeo(new THREE.BoxGeometry(0.42, 0.24, 0.03));

    const deskPositions: Array<{ x: number; z: number; rotY: number }> = [
      { x: 0, z: -5.35, rotY: 0 },
      { x: -5.35, z: 0, rotY: Math.PI / 2 },
      { x: 5.35, z: 0, rotY: -Math.PI / 2 },
    ];
    for (const dp of deskPositions) {
      const dg = new THREE.Group();
      dg.position.set(dp.x, -0.6, dp.z);
      dg.rotation.y = dp.rotY;
      const table = new THREE.Mesh(deskGeo, deskMat);
      dg.add(table);
      const trim = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(5.64, 0.035, 0.7)),
        goldTrimMat,
      );
      trim.position.y = 0.37;
      dg.add(trim);
      for (const mx of [-1.6, 0, 1.6]) {
        const mon = new THREE.Mesh(monitorGeo, monitorScreenMat);
        mon.position.set(mx, 0.5, 0.08);
        mon.rotation.x = -0.25;
        dg.add(mon);
      }
      this.scene.add(dg);
    }

    // --- 7. Overhead Vegas PPV Box-Truss Lighting Rig & Spotlight Fixtures ---
    const trussY = 6.35;
    const chordGeo = this.trackGeo(new THREE.BoxGeometry(9.4, 0.14, 0.14));
    const braceGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.58, 0.08));
    const fixtureGeo = this.trackGeo(new THREE.CylinderGeometry(0.12, 0.18, 0.28, 12));
    const lensGeo = this.trackGeo(new THREE.CircleGeometry(0.15, 12));
    const lensMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xfff3d9 }));
    const cableGeo = this.trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 5.5, 6));

    // Upper & lower square truss box chords
    for (const dy of [-0.28, 0.28]) {
      for (const z of [-4.5, 4.5]) {
        const b = new THREE.Mesh(chordGeo, darkTrussMat);
        b.position.set(0, trussY + dy, z);
        this.scene.add(b);
      }
      for (const x of [-4.5, 4.5]) {
        const b = new THREE.Mesh(chordGeo, darkTrussMat);
        b.rotation.y = Math.PI / 2;
        b.position.set(x, trussY + dy, 0);
        this.scene.add(b);
      }
    }

    // Cross-bracing struts & visible overhead spotlight fixtures
    for (let i = -3; i <= 3; i++) {
      const posVal = i * 1.3;
      for (const side of [-4.5, 4.5]) {
        const braceZ = new THREE.Mesh(braceGeo, darkTrussMat);
        braceZ.position.set(posVal, trussY, side);
        this.scene.add(braceZ);

        const braceX = new THREE.Mesh(braceGeo, darkTrussMat);
        braceX.position.set(side, trussY, posVal);
        this.scene.add(braceX);
      }
    }

    // 16 directed spotlight housings around the truss perimeter
    const lampOffsets = [-2.8, -0.95, 0.95, 2.8];
    const addSpotFixture = (x: number, z: number) => {
      const fGroup = new THREE.Group();
      fGroup.position.set(x, trussY - 0.42, z);
      fGroup.lookAt(0, 0.8, 0);
      const body = new THREE.Mesh(fixtureGeo, darkTrussMat);
      body.rotation.x = Math.PI / 2;
      fGroup.add(body);
      const lens = new THREE.Mesh(lensGeo, lensMat);
      lens.position.z = 0.145;
      fGroup.add(lens);
      this.scene.add(fGroup);
    };
    for (const v of lampOffsets) {
      addSpotFixture(v, -4.5);
      addSpotFixture(v, 4.5);
      addSpotFixture(-4.5, v);
      addSpotFixture(4.5, v);
    }

    // Suspension hoist cables up into the arena ceiling
    for (const cx of [-4.4, 4.4]) {
      for (const cz of [-4.4, 4.4]) {
        const cable = new THREE.Mesh(cableGeo, steelMat);
        cable.position.set(cx, trussY + 3.0, cz);
        this.scene.add(cable);
      }
    }

    // --- 8. Suspended 4-Sided Vegas PPV Stadium Jumbotron ---
    const jumboScreenMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.textures.jumbotronAlbedo,
      }),
    );
    const jumboBody = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(5.6, 1.55, 5.6)),
      [
        jumboScreenMat,
        jumboScreenMat,
        darkTrussMat,
        darkTrussMat,
        jumboScreenMat,
        jumboScreenMat,
      ],
    );
    jumboBody.position.set(0, 7.85, 0);
    this.scene.add(jumboBody);

    const jumboGoldCap = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(5.72, 0.08, 5.72)),
      goldTrimMat,
    );
    jumboGoldCap.position.set(0, 7.06, 0);
    this.scene.add(jumboGoldCap);

    // --- 9. Soft Overhead Spotlight Atmospheric Wash (zero harsh geometric cone edges) ---
    const hazeCanvas = document.createElement('canvas');
    hazeCanvas.width = 64;
    hazeCanvas.height = 256;
    const hCtx = hazeCanvas.getContext('2d')!;
    const hGrad = hCtx.createLinearGradient(0, 0, 0, 256);
    hGrad.addColorStop(0, 'rgba(255,255,255,0.0)');
    hGrad.addColorStop(0.12, 'rgba(255,255,255,0.38)');
    hGrad.addColorStop(0.5, 'rgba(255,255,255,0.14)');
    hGrad.addColorStop(1, 'rgba(255,255,255,0.0)');
    hCtx.fillStyle = hGrad;
    hCtx.fillRect(0, 0, 64, 256);
    const hazeAlpha = new THREE.CanvasTexture(hazeCanvas);
    this.extraTextures.push(hazeAlpha);

    const centerCone = new THREE.Mesh(
      this.trackGeo(new THREE.ConeGeometry(5.6, 6.8, 36, 1, true)),
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xffebd0,
          alphaMap: hazeAlpha,
          transparent: true,
          opacity: 0.048,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      ),
    );
    centerCone.position.set(0, 3.45, 0);
    this.scene.add(centerCone);
    this.volumetricCones.push(centerCone);

    // --- 10. Deep Multi-Tiered Vegas Stadium Bowl + Champagne Gold Fascia ---
    const tierWallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x090c14,
        roughness: 0.94,
        metalness: 0.06,
        side: THREE.BackSide,
      }),
    );
    const tierLedgeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x131824,
        roughness: 0.78,
        metalness: 0.2,
      }),
    );
    const fasciaGoldMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xb98f41,
        transparent: true,
        opacity: 0.42,
        side: THREE.BackSide,
      }),
    );

    const stadiumTiers = [
      { radius: 9.6, height: 1.5, y: -0.25 },
      { radius: 12.6, height: 2.4, y: 0.6 },
      { radius: 16.0, height: 3.6, y: 1.85 },
      { radius: 19.6, height: 4.4, y: 3.4 },
    ];

    for (let ti = 0; ti < stadiumTiers.length; ti++) {
      const t = stadiumTiers[ti];
      const wall = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(t.radius, t.radius, t.height, 48, 1, true)),
        tierWallMat,
      );
      wall.position.y = t.y;
      this.scene.add(wall);

      const ledge = new THREE.Mesh(
        this.trackGeo(new THREE.RingGeometry(t.radius - 0.14, t.radius + 2.8, 48)),
        tierLedgeMat,
      );
      ledge.rotation.x = -Math.PI / 2;
      ledge.position.y = t.y + t.height * 0.5;
      this.scene.add(ledge);

      if (ti === 1 || ti === 2) {
        const fascia = new THREE.Mesh(
          this.trackGeo(
            new THREE.CylinderGeometry(t.radius - 0.08, t.radius - 0.08, 0.12, 48, 1, true),
          ),
          fasciaGoldMat,
        );
        fascia.position.y = t.y + t.height * 0.5 - 0.08;
        this.scene.add(fascia);
      }
    }

    // --- 11. Varied Seated Stadium Audience (Head+Shoulders InstancedMesh) ---
    const crowdCount = 260;
    const crowdGeo = this.trackGeo(buildSpectatorSilhouetteGeometry());
    const crowdMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.04,
      }),
    );
    const crowdMesh = new THREE.InstancedMesh(crowdGeo, crowdMat, crowdCount);
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();

    // Realistic dark evening-attire Vegas fight-night palette
    const attirePalette = [
      0x141926,
      0x1a1e2e,
      0x231a24,
      0x182128,
      0x22201d,
      0x141720,
      0x252836,
    ];

    const crowdRings = [
      { radius: 10.4, y: 0.72, count: 60 },
      { radius: 13.4, y: 2.02, count: 80 },
      { radius: 16.9, y: 3.85, count: 120 },
    ];

    let cIdx = 0;
    for (let ring = 0; ring < crowdRings.length; ring++) {
      const cfg = crowdRings[ring];
      for (let s = 0; s < cfg.count && cIdx < crowdCount; s++) {
        const jitterA = (((s * 37 + ring * 19) % 100) / 100 - 0.5) * 0.03;
        const angle = (s / cfg.count) * Math.PI * 2 + ring * 0.17 + jitterA;
        const radJitter = (((s * 23 + ring * 11) % 100) / 100 - 0.5) * 0.6;
        const scaleH = 0.88 + ((s * 17 + ring * 31) % 24) / 100;
        const scaleW = 0.88 + ((s * 29 + ring * 7) % 22) / 100;
        dummy.position.set(
          Math.cos(angle) * (cfg.radius + radJitter),
          cfg.y + (scaleH - 1) * 0.12,
          Math.sin(angle) * (cfg.radius + radJitter),
        );
        dummy.lookAt(0, cfg.y, 0);
        dummy.scale.set(scaleW, scaleH, scaleW);
        dummy.updateMatrix();
        crowdMesh.setMatrixAt(cIdx, dummy.matrix);

        const palHex = attirePalette[(s + ring * 3) % attirePalette.length];
        const shade = 0.78 + ((s * 13 + ring * 23) % 35) / 100;
        tint.setHex(palHex).multiplyScalar(shade);
        crowdMesh.setColorAt(cIdx, tint);
        cIdx++;
      }
    }
    crowdMesh.instanceMatrix.needsUpdate = true;
    if (crowdMesh.instanceColor) crowdMesh.instanceColor.needsUpdate = true;
    crowdMesh.computeBoundingSphere();
    this.scene.add(crowdMesh);

    // --- 12. Subtle Arena Camera Flash Glints in Upper Seating (Fight-Night Photography) ---
    const flashGeo = this.trackGeo(new THREE.SphereGeometry(0.11, 6, 6));
    const flashMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf8fafc,
        transparent: true,
        opacity: 0.78,
      }),
    );
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(flashGeo, flashMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.flashGlints.push({
        mesh,
        timer: 0,
        duration: 0.09,
        nextCooldown: 0.8 + i * 0.7,
      });
    }
  }

  private updateCrowdFlashes(dt: number): void {
    if (this.reducedEffects || this.graphicsPreset === 'low') return;
    for (const g of this.flashGlints) {
      if (g.mesh.visible) {
        g.timer += dt;
        if (g.timer >= g.duration) {
          g.mesh.visible = false;
          g.timer = 0;
          g.nextCooldown = 1.6 + Math.random() * 3.4;
        }
      } else {
        g.nextCooldown -= dt;
        if (g.nextCooldown <= 0) {
          const angle = Math.random() * Math.PI * 2;
          const tier = Math.random() > 0.45 ? 16.5 : 13.1;
          const y = tier > 15 ? 4.1 + Math.random() * 1.0 : 2.2 + Math.random() * 0.6;
          g.mesh.position.set(Math.cos(angle) * tier, y, Math.sin(angle) * tier);
          g.mesh.visible = true;
          g.timer = 0;
        }
      }
    }
  }

  private updateCamera(dt: number): void {
    const f1 = this.currentState.fighters[0];
    const f2 = this.currentState.fighters[1];
    const midX = (f1.x + f2.x) * 0.5;
    const midZ = (f1.z + f2.z) * 0.5;
    const sep = Math.hypot(f2.x - f1.x, f2.z - f1.z);

    if (this.cameraMode === 'title') {
      // Hero Vegas PPV title composition: sculpted boxers illuminated right-of-center above front ropes
      const orbitSpeed = this.reducedMotion ? 0.025 : 0.09;
      const angle = Math.sin(this.elapsedSec * orbitSpeed) * 0.16 - 0.14;
      _camTargetPos.set(Math.sin(angle) * 5.2 - 0.52, 2.45, Math.cos(angle) * 5.2);
      _camTargetLook.set(-0.62, 1.18, 0);
    } else if (this.cameraMode === 'closeup') {
      // Unobstructed inside-the-ropes championship close-up showcasing faces, musculature, satin trunks & gloves
      const dist = THREE.MathUtils.clamp(sep + 1.08, 2.15, 2.95);
      _camTargetPos.set(midX + 0.15, 1.48, Math.min(3.05, midZ + dist));
      _camTargetLook.set(midX, 1.24, midZ);
    } else if (this.cameraMode === 'p1' || this.cameraMode === 'p2') {
      const mine = this.cameraMode === 'p1' ? f1 : f2;
      const opp = this.cameraMode === 'p1' ? f2 : f1;
      const dx = opp.x - mine.x;
      const dz = opp.z - mine.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = dx / len;
      const nz = dz / len;
      const sideX = -nz;
      const sideZ = nx;
      _camTargetPos.set(
        mine.x - nx * 2.42 + sideX * 0.62,
        2.02,
        mine.z - nz * 2.42 + sideZ * 0.62,
      );
      _camTargetLook.set(opp.x, 1.34, opp.z);
    } else if (this.cameraMode === 'victory_cutscene' && this.lastCutsceneFrame) {
      const winnerRig = this.fighters[this.lastCutsceneFrame.winnerSlot === 1 ? 0 : 1];
      _camTargetPos.set(
        winnerRig.root.position.x + this.lastCutsceneFrame.cameraOffset.x,
        this.lastCutsceneFrame.cameraOffset.y,
        winnerRig.root.position.z + this.lastCutsceneFrame.cameraOffset.z,
      );
      _camTargetLook.set(
        winnerRig.root.position.x,
        this.lastCutsceneFrame.cameraLookHeight,
        winnerRig.root.position.z,
      );
    } else if (this.cameraMode === 'ko_replay') {
      const angle = this.elapsedSec * 0.72;
      _camTargetPos.set(
        midX + Math.sin(angle) * 3.15,
        1.78,
        midZ + Math.cos(angle) * 3.15,
      );
      _camTargetLook.set(midX, 0.96, midZ);
    } else {
      // Televised Vegas PPV broadcast angle: elevated clearly above front ropes so both full bodies read cleanly
      const zoom = THREE.MathUtils.clamp(3.95 + sep * 0.64, 4.35, 6.65);
      _camTargetPos.set(midX * 0.62, 2.58 + sep * 0.12, midZ * 0.42 + zoom);
      _camTargetLook.set(midX, 1.18, midZ);
    }

    const damp = 1 - Math.exp(-(this.cameraMode === 'victory_cutscene' ? 4.4 : 6.8) * dt);
    this.camera.position.lerp(_camTargetPos, damp);
    _camCurrentLook.lerp(_camTargetLook, damp);

    // Restrained directional impact impulse & micro-shake on heavy punches
    if (!this.reducedMotion && (this.shakeTrauma > 0.005 || Math.abs(this.hitImpulseX) > 0.002)) {
      const shake = this.shakeTrauma * this.shakeTrauma;
      this.camera.position.x += this.hitImpulseX + (Math.random() * 2 - 1) * 0.14 * shake;
      this.camera.position.y += this.hitImpulseY + (Math.random() * 2 - 1) * 0.1 * shake;
      this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.8);
      const decay = Math.exp(-12 * dt);
      this.hitImpulseX *= decay;
      this.hitImpulseY *= decay;
    } else {
      this.shakeTrauma = 0;
      this.hitImpulseX = 0;
      this.hitImpulseY = 0;
    }

    this.camera.lookAt(_camCurrentLook);
  }

  private updateParticles(dt: number): void {
    let dirty = false;
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      dirty = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _mat4.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, _mat4);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.02, p.y + p.vy * dt);
      p.z += p.vz * dt;
      const t = 1 - p.life / p.maxLife;
      const sc = p.scale * t;
      _pos.set(p.x, p.y, p.z);
      _scale.set(sc, sc, sc);
      _mat4.compose(_pos, _quat, _scale);
      this.particleMesh.setMatrixAt(i, _mat4);
    }
    if (dirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private afterDraw(cb: () => void): void {
    if (this.disposed) return;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastFrameTs) / 1000;
    this.lastFrameTs = now;
    if (rawDt > 0.001) {
      const instantFps = Math.min(144, 1 / rawDt);
      this.fpsAvg = this.fpsAvg * 0.92 + instantFps * 0.08;
    }
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    this.elapsedSec += dt;

    if (this.onTickCallback) {
      this.onTickCallback(dt);
    }

    if (this.victoryDirector && (this.victoryDirector.isActive() || this.holdFinishedCutscene)) {
      const wasActive = this.victoryDirector.isActive();
      const frame = wasActive
        ? this.victoryDirector.step(dt)
        : this.victoryDirector.evaluate(0);
      this.lastCutsceneFrame = frame;
      this.applyCutsceneFrame(frame, dt, false);

      // Slow-motion champagne-gold shimmer glints framing the championship belt
      if (wasActive && (frame.beltMode === 'presenting' || frame.beltMode === 'hoisted')) {
        this.cutsceneGlintTimer += dt;
        if (this.cutsceneGlintTimer >= 0.16) {
          this.cutsceneGlintTimer = 0;
          this.spawnVictoryGlints(
            this.championshipBelt.root.position,
            frame.beltMode === 'hoisted' ? 3 : 2,
          );
        }
      }

      // Step particles & camera flashes in true slow motion while cutscene plays
      this.updateParticles(dt * frame.timeScale);
      this.updateCrowdFlashes(dt * (wasActive ? 1.85 : 0.75));
      this.updateCamera(dt);

      if (wasActive) {
        this.cutsceneUiEmitTimer += dt;
        if (
          frame.enteredBeltPresentation ||
          frame.enteredBeltHoist ||
          frame.finished ||
          this.cutsceneUiEmitTimer >= 0.06
        ) {
          this.cutsceneUiEmitTimer = 0;
          this.cutsceneOnFrame?.(frame);
        }
        if (frame.finished) {
          this.holdFinishedCutscene = true;
          const done = this.cutsceneOnComplete;
          this.cutsceneOnComplete = null;
          done?.();
        }
      }
    } else {
      this.championshipBelt.root.visible = false;
      this.fighters[0].updateFromState(this.currentState.fighters[0], dt, this.elapsedSec);
      this.fighters[1].updateFromState(this.currentState.fighters[1], dt, this.elapsedSec);
      this.updateParticles(dt);
      this.updateCrowdFlashes(dt);
      this.updateCamera(dt);
    }

    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 320);
    const height = Math.max(this.container.clientHeight, 240);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.fighters[0].dispose();
    this.fighters[1].dispose();
    this.championshipBelt.dispose();
    this.textures.dispose();
    this.envRenderTarget?.dispose();
    this.extraGeos.forEach((g) => g.dispose());
    this.extraMats.forEach((m) => m.dispose());
    this.extraTextures.forEach((t) => t.dispose());
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
