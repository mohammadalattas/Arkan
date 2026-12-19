import * as THREE from 'three';
import { ArenaBuildResult, buildArena, TOWN_CORNERS, TownCornerLayout } from './arenas';
import { soundEngine } from './audio';
import {
  animateFighterRig,
  animateFirstPersonRig,
  createFighterRig,
  createFirstPersonRig,
  FighterRig,
  FirstPersonRig,
} from './fighterMesh';
import { createArenaEnvironmentMap, createContactShadowTexture } from './textures';
import {
  AiDifficultyId,
  AimZone,
  ArenaId,
  CameraMode,
  CHARACTERS,
  CharacterId,
  CombatCallout,
  EnginePlayMode,
  FighterHUDState,
  FighterStateKind,
  FightStyleId,
  GamePhase,
  getArenaConfig,
  getCharacterConfig,
  getFightStyleConfig,
  MatchHUDState,
  MatchModeId,
  PlayerProfile,
  PvpCombatEvent,
  PvpFighterSyncState,
  RecordedMatch,
  RecordedParticipant,
  ReplayFrame,
  RoomState,
  SponsoredAd,
  TownHUDState,
  TownMinimapUnit,
  TownUnitRole,
  TownUnitSummary,
} from './types';
import { multiplayerClient } from '../services/multiplayerClient';

interface FighterActor {
  id: string;
  uid: string;
  seatIndex: number;
  characterId: CharacterId;
  name: string;
  origin: string;
  countryCode: string;
  flagImageUrl: string;
  entranceSongUrl: string;
  entranceSongTitle: string;
  portraitUrl: string;
  isPlayer: boolean;
  isRemoteHuman: boolean;
  team: number;
  rig: FighterRig;
  x: number;
  z: number;
  vx: number;
  vz: number;
  jumpY: number;
  vy: number;
  rotY: number;
  remoteTargetX: number;
  remoteTargetZ: number;
  remoteTargetY: number;
  remoteTargetRotY: number;
  hp: number;
  maxHp: number;
  style: FightStyleId;
  state: FighterStateKind;
  stateTime: number;
  stateDuration: number;
  attackHitApplied: boolean;
  attackAimHead: boolean;
  attackLimb: 'arm' | 'leg';
  consecutiveHitsTaken: number;
  hitStreakResetTimer: number;
  headshotCount: number;
  headshotResetTimer: number;
  hitFlash: number;
  isRunning: boolean;
  isBlocking: boolean;
  capturePartnerId: string | null;
  capturedPart: 'arm' | 'leg' | null;
  captureTimer: number;
  downedTimer: number;
  jumpTargetX: number;
  jumpTargetZ: number;
  jumpAimHead: boolean;
  jumpHitApplied: boolean;
  aiDecisionTimer: number;
  aiStrafeDir: number;
  aiEscapeTimer: number;
  kos: number;
  damageDealt: number;
  headshotsLanded: number;
  limbsBroken: number;
  faceStompFinishers: number;
  highestStreakDamage: number;
  role: TownUnitRole;
  ownerMasterId: string;
  cornerIndex: number;
  unitLabel: string;
  aiDifficultyOverride?: AiDifficultyId;
  pantsColorOverride?: number;
  pantsAccentOverride?: number;
  scaleOverride?: number;
  useMinionGlb?: boolean;
  skipGlb?: boolean;
  isHealing?: boolean;
  healCalloutAccum?: number;
}

interface ImpactParticle {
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
  colorHex: number;
}

export interface MatchEndSummary {
  playMode: EnginePlayMode;
  playerWon: boolean;
  winnerText: string;
  winnerReason: string;
  winnerName: string;
  winnerCountry: string;
  winnerCharacter: CharacterId;
  winnerFlagUrl: string;
  arena: ArenaId;
  mode: MatchModeId;
  durationSec: number;
  participants: RecordedParticipant[];
  replayFrames: ReplayFrame[];
  playerStats: {
    kos: number;
    damageDealt: number;
    headshotsLanded: number;
    limbsBroken: number;
    faceStompFinishers: number;
    highestStreakDamage: number;
  };
}

export interface EngineCallbacks {
  onHudUpdate: (hud: MatchHUDState) => void;
  onMatchEnd: (summary: MatchEndSummary) => void;
  onToggleScoreboard: () => void;
  onToggleControls: () => void;
  onTogglePause: () => void;
}

export interface MatchConfig {
  playerCharacter: CharacterId;
  playerStyle: FightStyleId;
  arena: ArenaId;
  mode: MatchModeId;
  difficulty?: AiDifficultyId;
}

export type TouchFightAction =
  | 'left_punch'
  | 'right_punch'
  | 'kick'
  | 'jump'
  | 'capture'
  | 'break'
  | 'stand'
  | 'run_toggle'
  | 'stop'
  | 'switch_unit';

const MAX_PARTICLES = 90;
const _vec3 = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _ptZone = new THREE.Vector3();
const _ptHead = new THREE.Vector3();
const _ptChest = new THREE.Vector3();
const _ptHips = new THREE.Vector3();
const _ptElbow = new THREE.Vector3();
const _ptStrike = new THREE.Vector3();
const _ptStrikeTip = new THREE.Vector3();
const _ptTarget = new THREE.Vector3();
const _ptTargetTop = new THREE.Vector3();
const _ptTargetBot = new THREE.Vector3();
const _ptClosestLimb = new THREE.Vector3();
const _ptClosestBody = new THREE.Vector3();
const _ptContact = new THREE.Vector3();
const _ptGrab = new THREE.Vector3();
const _segU = new THREE.Vector3();
const _segV = new THREE.Vector3();
const _segW = new THREE.Vector3();

function closestSegmentToSegmentSq(
  p1: THREE.Vector3,
  q1: THREE.Vector3,
  p2: THREE.Vector3,
  q2: THREE.Vector3,
  outC1: THREE.Vector3,
  outC2: THREE.Vector3,
): number {
  _segU.subVectors(q1, p1);
  _segV.subVectors(q2, p2);
  _segW.subVectors(p1, p2);
  const a = _segU.dot(_segU);
  const e = _segV.dot(_segV);
  const f = _segV.dot(_segW);

  let s = 0;
  let t = 0;

  if (a <= 1e-8 && e <= 1e-8) {
    outC1.copy(p1);
    outC2.copy(p2);
    return outC1.distanceToSquared(outC2);
  }
  if (a <= 1e-8) {
    t = THREE.MathUtils.clamp(f / e, 0, 1);
  } else {
    const c = _segU.dot(_segW);
    if (e <= 1e-8) {
      s = THREE.MathUtils.clamp(-c / a, 0, 1);
    } else {
      const b = _segU.dot(_segV);
      const denom = a * e - b * b;
      s = denom !== 0 ? THREE.MathUtils.clamp((b * f - c * e) / denom, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = THREE.MathUtils.clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = THREE.MathUtils.clamp((b - c) / a, 0, 1);
      }
    }
  }

  outC1.copy(p1).addScaledVector(_segU, s);
  outC2.copy(p2).addScaledVector(_segV, t);
  return outC1.distanceToSquared(outC2);
}

function detectSoftwareWebGL(): boolean {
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

interface ImpactWave {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  maxScale: number;
}

const MAX_WAVES = 8;

export class ArkanEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private keyLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private envTexture: THREE.Texture | null = null;
  private shadowTexture: THREE.CanvasTexture;

  private arenaBuild: ArenaBuildResult | null = null;
  private activeAds: SponsoredAd[] = [];
  private fighters: FighterActor[] = [];
  private fpRig: FirstPersonRig | null = null;
  private particleMesh: THREE.InstancedMesh;
  private particles: ImpactParticle[] = [];
  private impactWaves: ImpactWave[] = [];
  private aimRingMesh: THREE.Mesh;

  private config: MatchConfig = {
    playerCharacter: 'middle_eastern',
    playerStyle: 1,
    arena: 'ring',
    mode: '1v1',
    difficulty: 'medium',
  };

  private playMode: EnginePlayMode = 'solo';
  private pvpIsHost = false;
  private pvpHostClientId: string | null = null;
  private pvpSyncAccum = 0;
  private pvpSeq = 0;
  private remoteLastSeq = new Map<number, number>();

  // Replay recording & playback
  private recordedFrames: ReplayFrame[] = [];
  private recordSampleAccum = 0;
  private activeReplay: RecordedMatch | null = null;
  private replayTime = 0;
  private replayPaused = false;
  private replaySpeed = 1;

  private cameraMode: CameraMode = 'fps';
  private pointerLocked = false;
  private fpsPitch = -0.05;
  private fpsEyeY = 1.62;
  private fpsRoll = 0;

  private phase: GamePhase = 'title';
  private frameId = 0;
  private disposed = false;
  private lastTimestamp = 0;
  private elapsedTime = 0;
  private matchTime = 0;
  private hitstopTimer = 0;
  private shakeIntensity = 0;
  private crowdHype = 0.2;
  private hudEmitAccum = 0;

  private camPos = new THREE.Vector3(0, 8.5, 14.5);
  private camLookAt = new THREE.Vector3(0, 1.2, 0);

  private heldKeys = new Set<string>();
  private justPressedKeys = new Set<string>();
  private rightMouseJustPressed = false;
  private mouseNdc = new THREE.Vector2(0, 0);
  private mouseScreen = { x: 0, y: 0 };
  private raycaster = new THREE.Raycaster();
  private mouseWorldPoint = new THREE.Vector3(0, 0, 0);
  private playerAimZone: AimZone = 'body';
  private shiftPressTimestamp = -10;
  private capturePressTimestamp = -10;

  // Virtual mobile touch controls & 360° camera state
  private mobileCameraMode = false;
  private touchAutoAimHeld = false;
  private cameraTurnTargetYaw: number | null = null;
  private cameraPitchTarget: number | null = null;
  private lockedTargetId: string | null = null;
  private manualLookOverrideUntil = 0;
  private touchMove = { x: 0, y: 0 };
  private touchBlockHeld = false;
  private touchBlockJustPressed = false;
  private lastTouchActivityAt = -10;

  private callouts: CombatCallout[] = [];
  private nextCalloutId = 1;
  private matchEnded = false;
  private winnerText: string | null = null;
  private winnerReason: string | null = null;
  private winnerFlagUrl = '';
  private winnerCountryCode = 'US';
  private winnerUid = '';
  private winnerEntranceSongTitle = '';
  private playerWon: boolean | null = null;

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;
    this.renderer.setPixelRatio(this.getEffectivePixelRatio());
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight,
    );

    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const initW = container.clientWidth || window.innerWidth;
    const initH = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(
      70,
      initW / Math.max(1, initH),
      0.045,
      260,
    );
    this.camera.rotation.order = 'YXZ';
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLookAt);
    this.scene.add(this.camera);

    this.hemiLight = new THREE.HemisphereLight(0x7da2d4, 0x262220, 0.62);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffe4c4, 1.75);
    this.keyLight.position.set(12, 22, 14);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 55;
    this.keyLight.shadow.camera.left = -16;
    this.keyLight.shadow.camera.right = 16;
    this.keyLight.shadow.camera.top = 16;
    this.keyLight.shadow.camera.bottom = -16;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0x93c5fd, 0.58);
    this.rimLight.position.set(-14, 11, -15);
    this.scene.add(this.rimLight);

    this.shadowTexture = createContactShadowTexture();

    const partGeo = new THREE.OctahedronGeometry(0.11, 0);
    const partMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleMesh = new THREE.InstancedMesh(partGeo, partMat, MAX_PARTICLES);
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.4,
        scale: 1,
        colorHex: 0xf59e0b,
      });
      _dummy.position.set(0, -50, 0);
      _dummy.scale.set(0, 0, 0);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;

    const waveGeo = new THREE.RingGeometry(0.22, 0.34, 36);
    for (let i = 0; i < MAX_WAVES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(waveGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.impactWaves.push({
        active: false,
        mesh,
        mat,
        life: 0,
        maxLife: 0.32,
        maxScale: 3.5,
      });
    }

    const aimRingGeo = new THREE.RingGeometry(0.28, 0.39, 28);
    const aimRingMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.aimRingMesh = new THREE.Mesh(aimRingGeo, aimRingMat);
    this.aimRingMesh.rotation.x = -Math.PI / 2;
    this.aimRingMesh.position.y = 0.03;
    this.aimRingMesh.visible = false;
    this.scene.add(this.aimRingMesh);

    this.setupSoloScene(this.config, true);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.lastTimestamp = performance.now();
    this.scheduleNextFrame();
  }

  public setSponsoredAds(ads: SponsoredAd[]): void {
    this.activeAds = ads;
    this.arenaBuild?.setSponsoredAds(ads);
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    this.renderer.domElement.addEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.addEventListener('mousedown', this.handleMouseDown);
    this.renderer.domElement.addEventListener('contextmenu', this.handleContextMenu);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
  }

  private unbindEvents(): void {
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    this.renderer.domElement.removeEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.removeEventListener('mousedown', this.handleMouseDown);
    this.renderer.domElement.removeEventListener('contextmenu', this.handleContextMenu);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handlePointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.emitHud();
  };

  private getEffectivePixelRatio(): number {
    if (this.isSoftwareGl) return 1;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const cap = this.mobileCameraMode || Math.min(w, h) < 768 ? 1.15 : 1.5;
    return Math.min(window.devicePixelRatio || 1, cap);
  }

  private getDesiredFpsFov(isMovingFast = false): number {
    const aspect = this.camera.aspect || 1.6;
    let base = this.mobileCameraMode ? 76 : 70;
    if (aspect < 1.05) {
      // Widen vertical FOV on portrait mobile so horizontal view stays practical and arms don't fill the screen
      base = Math.min(86, 75 + (1.05 - Math.max(0.42, aspect)) * 18);
    }
    return isMovingFast ? base + 4 : base;
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    if (this.cameraMode === 'fps' && this.phase === 'playing') {
      this.camera.fov = this.getDesiredFpsFov(false);
    }
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.getEffectivePixelRatio());
    this.renderer.setSize(w, h);
  };

  private handleWindowBlur = (): void => {
    this.heldKeys.clear();
    this.justPressedKeys.clear();
    this.touchMove.x = 0;
    this.touchMove.y = 0;
    this.touchAutoAimHeld = false;
    this.touchBlockHeld = false;
    this.touchBlockJustPressed = false;
    this.cameraTurnTargetYaw = null;
    this.cameraPitchTarget = null;
    this.lockedTargetId = null;
    this.manualLookOverrideUntil = 0;
  };

  private isFreeLook360Active(): boolean {
    return this.cameraMode === 'fps' || this.mobileCameraMode;
  }

  public setMobileMode(enabled: boolean): void {
    if (this.mobileCameraMode === enabled) return;
    this.mobileCameraMode = enabled;
    this.touchAutoAimHeld = false;
    this.cameraTurnTargetYaw = null;
    this.cameraPitchTarget = null;
    this.lockedTargetId = null;
    this.manualLookOverrideUntil = 0;
    this.renderer.setPixelRatio(this.getEffectivePixelRatio());
    if (this.cameraMode === 'third') {
      this.camera.fov = enabled ? 62 : 48;
    } else {
      this.camera.fov = this.getDesiredFpsFov(false);
    }
    this.camera.updateProjectionMatrix();
    this.syncFirstPersonVisibility();
    this.emitHud();
  }

  private findTrackTarget(player: FighterActor): FighterActor | null {
    const aliveEnemies = this.fighters.filter(
      (f) =>
        f.id !== player.id &&
        f.team !== player.team &&
        f.state !== 'ko' &&
        f.role !== 'healer',
    );
    if (aliveEnemies.length === 0) {
      this.lockedTargetId = null;
      return null;
    }

    let nearest: FighterActor | null = null;
    let nearestDist = Infinity;
    let currentLocked: FighterActor | null = null;
    let currentLockedDist = Infinity;

    for (const f of aliveEnemies) {
      const d = Math.hypot(f.x - player.x, f.z - player.z);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = f;
      }
      if (f.id === this.lockedTargetId) {
        currentLocked = f;
        currentLockedDist = d;
      }
    }

    // Keep current locked target unless another enemy is clearly closer (hysteresis prevents snap-jitter)
    const chosen =
      currentLocked && nearest && currentLocked.id !== nearest.id && nearestDist + 0.75 >= currentLockedDist
        ? currentLocked
        : nearest;
    this.lockedTargetId = chosen ? chosen.id : null;
    return chosen;
  }

  public setTouchAutoAim(active: boolean): void {
    this.touchAutoAimHeld = active;
    if (!active) {
      if (!(this.mobileCameraMode && this.touchBlockHeld)) {
        this.lockedTargetId = null;
      }
      return;
    }

    if (this.phase !== 'playing') return;
    if (this.playMode !== 'solo' && this.playMode !== 'pvp') return;
    this.lastTouchActivityAt = this.elapsedTime;
    this.manualLookOverrideUntil = 0;

    const player = this.fighters.find((f) => f.isPlayer);
    if (!player || player.state === 'ko') return;

    const enemy = this.findTrackTarget(player);
    if (enemy) {
      this.cameraTurnTargetYaw = Math.atan2(enemy.x - player.x, enemy.z - player.z);
      if (enemy.state === 'downed') {
        this.cameraPitchTarget = -0.38;
      }
    }
  }

  public setTouchMove(x: number, y: number): void {
    this.lastTouchActivityAt = this.elapsedTime;
    this.touchMove.x = THREE.MathUtils.clamp(x, -1, 1);
    this.touchMove.y = THREE.MathUtils.clamp(y, -1, 1);
  }

  public applyTouchLook(dx: number, dy: number): void {
    if (this.phase !== 'playing') return;
    if (this.playMode !== 'solo' && this.playMode !== 'pvp') return;
    this.lastTouchActivityAt = this.elapsedTime;

    const player = this.fighters.find((f) => f.isPlayer);
    if (!player || player.state === 'ko') return;

    // Manual swipe immediately takes over and pauses auto-aim briefly so player retains full look freedom
    if (Math.hypot(dx, dy) > 0.55) {
      this.manualLookOverrideUntil = this.elapsedTime + 0.45;
    }
    if (Math.abs(dx) > 0.4) this.cameraTurnTargetYaw = null;
    if (Math.abs(dy) > 0.4) this.cameraPitchTarget = null;

    if (this.isFreeLook360Active()) {
      const swipeSpeed = Math.hypot(dx, dy);
      const accel = 1 + Math.min(1.5, swipeSpeed * 0.045);
      const yawSens = 0.0075 * accel;
      const pitchSens = 0.0056 * accel;
      player.rotY -= dx * yawSens;
      this.fpsPitch = THREE.MathUtils.clamp(this.fpsPitch - dy * pitchSens, -0.78, 0.72);
    } else {
      const rect = this.renderer.domElement.getBoundingClientRect();
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      this.mouseNdc.x = THREE.MathUtils.clamp(this.mouseNdc.x + (dx / w) * 2.2, -0.95, 0.95);
      this.mouseNdc.y = THREE.MathUtils.clamp(this.mouseNdc.y - (dy / h) * 2.2, -0.95, 0.95);
      this.mouseScreen.x = ((this.mouseNdc.x + 1) * 0.5) * w;
      this.mouseScreen.y = ((1 - this.mouseNdc.y) * 0.5) * h;
    }
  }

  public setTouchBlock(held: boolean): void {
    this.lastTouchActivityAt = this.elapsedTime;
    const justPressed = held && !this.touchBlockHeld;
    if (justPressed) {
      this.touchBlockJustPressed = true;
      this.shiftPressTimestamp = this.elapsedTime;
    }
    this.touchBlockHeld = held;

    if (!held) {
      if (!this.touchAutoAimHeld) {
        this.lockedTargetId = null;
      }
      return;
    }

    if (
      justPressed &&
      this.mobileCameraMode &&
      this.phase === 'playing' &&
      (this.playMode === 'solo' || this.playMode === 'pvp')
    ) {
      this.manualLookOverrideUntil = 0;
      const player = this.fighters.find((f) => f.isPlayer);
      if (player && player.state !== 'ko') {
        const enemy = this.findTrackTarget(player);
        if (enemy) {
          this.cameraTurnTargetYaw = Math.atan2(enemy.x - player.x, enemy.z - player.z);
          if (enemy.state === 'downed') {
            this.cameraPitchTarget = -0.38;
          }
        }
      }
    }
  }

  public triggerTouchAction(action: TouchFightAction): void {
    if (this.phase !== 'playing') return;
    if (this.playMode !== 'solo' && this.playMode !== 'pvp') return;
    this.lastTouchActivityAt = this.elapsedTime;

    switch (action) {
      case 'left_punch':
        this.justPressedKeys.add('KeyQ');
        break;
      case 'right_punch':
        this.justPressedKeys.add('KeyE');
        break;
      case 'kick':
        this.justPressedKeys.add('KeyF');
        break;
      case 'jump':
        this.justPressedKeys.add('Space');
        break;
      case 'capture':
        this.justPressedKeys.add('KeyC');
        this.capturePressTimestamp = this.elapsedTime;
        break;
      case 'break':
        this.justPressedKeys.add('KeyV');
        break;
      case 'stand':
        this.justPressedKeys.add('KeyR');
        break;
      case 'run_toggle':
        this.justPressedKeys.add('KeyB');
        break;
      case 'stop':
        this.justPressedKeys.add('KeyS');
        this.touchMove.x = 0;
        this.touchMove.y = 0;
        break;
      case 'switch_unit':
        this.switchTownUnit();
        break;
    }
  }

  private handlePointerMove = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouseScreen.x = e.clientX - rect.left;
    this.mouseScreen.y = e.clientY - rect.top;
    this.mouseNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouseNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    if (
      this.phase === 'playing' &&
      this.cameraMode === 'fps' &&
      (this.playMode === 'solo' || this.playMode === 'pvp')
    ) {
      const player = this.fighters.find((f) => f.isPlayer);
      if (player && player.state !== 'ko') {
        if (this.pointerLocked) {
          const sens = 0.0028;
          player.rotY -= e.movementX * sens;
          this.fpsPitch = THREE.MathUtils.clamp(this.fpsPitch - e.movementY * sens, -0.78, 0.72);
        } else {
          // Only turn yaw when dragging with mouse button so hovering/aiming does not twist off-target
          if ((e.buttons & 1) !== 0 || (e.buttons & 4) !== 0) {
            const unlockedSens = 0.0042;
            player.rotY -= e.movementX * unlockedSens;
          }
          this.fpsPitch = THREE.MathUtils.clamp(this.mouseNdc.y * 0.48, -0.68, 0.62);
        }
      }
    }
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (this.phase !== 'playing') return;
    if (this.playMode === 'spectate_live' || this.playMode === 'replay') return;
    if (this.elapsedTime - this.lastTouchActivityAt < 0.8) return;
    if (e.button === 2) {
      e.preventDefault();
      this.rightMouseJustPressed = true;
    } else if (e.button === 0 && this.cameraMode === 'fps' && !this.pointerLocked) {
      try {
        const res = this.renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      } catch {
        // Fallback unlocked FPS look still works seamlessly
      }
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    // Ignore typing in text inputs/textareas/selects
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const code = e.code;

    if (code === 'Tab') {
      e.preventDefault();
      if (!e.repeat && this.phase !== 'title') {
        this.exitPointerLockSafe();
        this.callbacks.onToggleControls();
      }
      return;
    }

    if (code === 'KeyP' && !e.repeat && this.phase !== 'title') {
      e.preventDefault();
      this.exitPointerLockSafe();
      this.callbacks.onToggleScoreboard();
      return;
    }

    if (code === 'KeyT' && !e.repeat && this.phase === 'playing' && this.config.arena === 'town') {
      e.preventDefault();
      this.switchTownUnit();
      return;
    }

    if (code === 'Escape' && !e.repeat && (this.phase === 'playing' || this.phase === 'paused')) {
      e.preventDefault();
      this.exitPointerLockSafe();
      this.callbacks.onTogglePause();
      return;
    }

    if (
      this.phase === 'playing' &&
      (code === 'Space' || code === 'ArrowUp' || code === 'ArrowDown')
    ) {
      e.preventDefault();
    }

    if (!this.heldKeys.has(code)) {
      this.justPressedKeys.add(code);
      if (code === 'ShiftLeft' || code === 'ShiftRight') {
        this.shiftPressTimestamp = this.elapsedTime;
      }
      if (code === 'KeyC') {
        this.capturePressTimestamp = this.elapsedTime;
      }
    }
    this.heldKeys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private exitPointerLockSafe(): void {
    try {
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
    } catch {
      // ignore
    }
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    if (mode === 'third') {
      this.exitPointerLockSafe();
      this.camera.fov = this.mobileCameraMode ? 62 : 48;
    } else {
      this.camera.fov = this.getDesiredFpsFov(false);
    }
    this.camera.updateProjectionMatrix();
    this.syncFirstPersonVisibility();
    this.emitHud();
  }

  public toggleCameraMode(): CameraMode {
    const next: CameraMode = this.cameraMode === 'fps' ? 'third' : 'fps';
    this.setCameraMode(next);
    return next;
  }

  private syncFirstPersonVisibility(): void {
    const canFps =
      this.phase === 'playing' &&
      this.cameraMode === 'fps' &&
      (this.playMode === 'solo' || this.playMode === 'pvp');
    const player = this.fighters.find((f) => f.isPlayer);
    if (player) {
      player.rig.bodyPivot.visible = !canFps;
      player.rig.teamRing.visible = !canFps;
    }
    if (this.fpRig) {
      this.fpRig.root.visible = canFps;
    }
    this.aimRingMesh.visible =
      this.phase === 'playing' &&
      this.cameraMode === 'third' &&
      !this.mobileCameraMode &&
      (this.playMode === 'solo' || this.playMode === 'pvp');
  }

  public previewConfig(cfg: MatchConfig): void {
    const arenaChanged = cfg.arena !== this.config.arena;
    const rosterChanged =
      cfg.playerCharacter !== this.config.playerCharacter ||
      cfg.mode !== this.config.mode ||
      cfg.playerStyle !== this.config.playerStyle;
    this.config = { ...cfg };
    if (this.phase === 'title' && (arenaChanged || rosterChanged)) {
      this.setupSoloScene(this.config, true);
    }
  }

  public refreshModels(): void {
    if (this.phase === 'title') {
      this.setupSoloScene(this.config, true);
      return;
    }
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    for (const f of this.fighters) {
      const charCfg = getCharacterConfig(f.characterId);
      const teamRingColor = f.isPlayer
        ? 0xf59e0b
        : this.config.mode === '2v2' && f.team === 0
          ? 0x10b981
          : this.config.mode === 'ffa'
            ? [0xf59e0b, 0xef4444, 0x38bdf8, 0xa855f7][f.team % 4]
            : 0xef4444;
      const oldRig = f.rig;
      this.scene.remove(oldRig.root);
      oldRig.dispose();
      const nextRig = createFighterRig(charCfg, teamRingColor, this.shadowTexture, maxAniso, {
        role: f.role,
        pantsColorOverride: f.pantsColorOverride,
        pantsAccentOverride: f.pantsAccentOverride,
        scaleOverride: f.scaleOverride,
        useMinionGlb: f.useMinionGlb,
        skipGlb: f.skipGlb,
      });
      nextRig.root.position.set(f.x, 0, f.z);
      nextRig.root.rotation.y = f.rotY;
      this.scene.add(nextRig.root);
      f.rig = nextRig;
    }
    const player = this.fighters.find((f) => f.isPlayer);
    if (player) {
      if (this.fpRig) {
        this.camera.remove(this.fpRig.root);
        this.fpRig.dispose();
        this.fpRig = null;
      }
      const pCharCfg = getCharacterConfig(player.characterId);
      this.fpRig = createFirstPersonRig(pCharCfg, maxAniso);
      this.camera.add(this.fpRig.root);
    }
    this.syncFirstPersonVisibility();
  }

  public switchTownUnit(targetUnitId?: string): void {
    if (this.config.arena !== 'town' || this.playMode !== 'solo' || this.phase !== 'playing') {
      return;
    }
    const current = this.fighters.find((f) => f.isPlayer);
    const ownerMasterId = current?.ownerMasterId || 'p1';
    const playerMaster = this.fighters.find((f) => f.id === ownerMasterId && f.role === 'master');
    if (!playerMaster || playerMaster.state === 'ko') {
      return;
    }

    const switchables = this.fighters.filter(
      (f) =>
        f.ownerMasterId === ownerMasterId &&
        f.state !== 'ko' &&
        (f.role === 'master' || f.role === 'attacker' || f.role === 'defender'),
    );
    if (switchables.length <= 1) return;

    let next: FighterActor | undefined;
    if (targetUnitId) {
      next = switchables.find((f) => f.id === targetUnitId);
    }
    if (!next) {
      const idx = switchables.findIndex((f) => f.id === current?.id);
      next = switchables[(idx + 1) % switchables.length];
    }
    if (!next || next.id === current?.id) return;

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    for (const f of this.fighters) {
      const nowPlayer = f.id === next.id;
      f.isPlayer = nowPlayer;
      const ringMat = f.rig.teamRing.material as THREE.MeshBasicMaterial;
      if (ringMat && ringMat.color) {
        ringMat.color.setHex(
          nowPlayer
            ? 0xf59e0b
            : f.team === playerMaster.team
              ? 0x10b981
              : 0xef4444,
        );
      }
    }

    this.lockedTargetId = null;
    this.cameraTurnTargetYaw = null;
    this.cameraPitchTarget = null;
    if (this.fpRig) {
      this.camera.remove(this.fpRig.root);
      this.fpRig.dispose();
      this.fpRig = null;
    }
    this.fpRig = createFirstPersonRig(getCharacterConfig(next.characterId), maxAniso);
    this.camera.add(this.fpRig.root);
    this.syncFirstPersonVisibility();
    this.spawnCallout(next.x, 2.0, next.z, `CONTROLLING ${next.unitLabel.toUpperCase()}`, '#10B981');
    this.emitHud();
  }

  private resetMatchCounters(): void {
    this.matchEnded = false;
    this.winnerText = null;
    this.winnerReason = null;
    this.winnerFlagUrl = '';
    this.winnerCountryCode = 'US';
    this.winnerUid = '';
    this.winnerEntranceSongTitle = '';
    this.playerWon = null;
    this.matchTime = 0;
    this.callouts = [];
    this.crowdHype = 0.5;
    this.fpsPitch = -0.04;
    this.fpsEyeY = 1.62;
    this.fpsRoll = 0;
    this.heldKeys.clear();
    this.justPressedKeys.clear();
    this.rightMouseJustPressed = false;
    this.touchMove.x = 0;
    this.touchMove.y = 0;
    this.touchAutoAimHeld = false;
    this.touchBlockHeld = false;
    this.touchBlockJustPressed = false;
    this.cameraTurnTargetYaw = null;
    this.cameraPitchTarget = null;
    this.lockedTargetId = null;
    this.manualLookOverrideUntil = 0;
    this.recordedFrames = [];
    this.recordSampleAccum = 0;
    this.activeReplay = null;
    this.replayTime = 0;
    this.replayPaused = false;
    this.replaySpeed = 1;
    this.pvpSyncAccum = 0;
    this.pvpSeq = 0;
    this.pvpHostClientId = null;
    this.remoteLastSeq.clear();
  }

  public startMatch(cfg: MatchConfig, profile?: PlayerProfile | null): void {
    this.playMode = 'solo';
    this.pvpIsHost = false;
    this.config = { ...cfg };
    this.phase = 'playing';
    this.resetMatchCounters();
    this.setupSoloScene(this.config, false, profile);

    this.camera.fov = this.cameraMode === 'fps' ? this.getDesiredFpsFov(false) : this.mobileCameraMode ? 62 : 48;
    this.camera.updateProjectionMatrix();
    this.syncFirstPersonVisibility();

    soundEngine.startCrowdAmbience();
    soundEngine.playBell();
    soundEngine.triggerCrowdCheer(0.65);

    const entranceQueue = [...this.fighters].sort((a, b) =>
      a.isPlayer === b.isPlayer ? 0 : a.isPlayer ? -1 : 1,
    );
    soundEngine.playEntranceQueue(
      entranceQueue.map((f) => ({
        url: f.entranceSongUrl,
        title: f.entranceSongTitle,
        durationMs: entranceQueue.length <= 2 ? 4800 : 3500,
      })),
    );
    this.emitHud();
  }

  public startPvpMatch(
    room: RoomState,
    localSeatIndex: number,
    isSpectator: boolean,
    isHost: boolean,
  ): void {
    this.playMode = isSpectator ? 'spectate_live' : 'pvp';
    this.pvpIsHost = isHost;
    this.config = {
      playerCharacter: room.seats[Math.max(0, localSeatIndex)]?.characterId ?? 'middle_eastern',
      playerStyle: room.seats[Math.max(0, localSeatIndex)]?.styleId ?? 1,
      arena: room.arena,
      mode: room.mode,
    };
    this.phase = 'playing';
    this.resetMatchCounters();
    this.pvpHostClientId = room.hostClientId;
    this.setupPvpScene(room, localSeatIndex, isSpectator);

    if (isSpectator) {
      this.cameraMode = 'third';
      this.camera.fov = 50;
    } else {
      this.camera.fov = this.cameraMode === 'fps' ? this.getDesiredFpsFov(false) : this.mobileCameraMode ? 62 : 48;
    }
    this.camera.updateProjectionMatrix();
    this.syncFirstPersonVisibility();

    soundEngine.startCrowdAmbience();
    soundEngine.playBell();
    soundEngine.triggerCrowdCheer(0.8);

    const entranceQueue = [...this.fighters].sort((a, b) =>
      a.isPlayer === b.isPlayer ? 0 : a.isPlayer ? -1 : 1,
    );
    soundEngine.playEntranceQueue(
      entranceQueue.map((f) => ({
        url: f.entranceSongUrl,
        title: f.entranceSongTitle,
        durationMs: entranceQueue.length <= 2 ? 4800 : 3500,
      })),
    );
    this.emitHud();
  }

  public startReplay(match: RecordedMatch): void {
    this.playMode = 'replay';
    this.pvpIsHost = false;
    this.config = {
      playerCharacter: match.participants[0]?.characterId ?? 'middle_eastern',
      playerStyle: match.participants[0]?.styleId ?? 1,
      arena: match.arena,
      mode: match.mode,
    };
    this.phase = 'playing';
    this.resetMatchCounters();
    this.activeReplay = match;
    this.cameraMode = 'third';
    this.camera.fov = 50;
    this.camera.updateProjectionMatrix();
    this.setupReplayScene(match);
    this.syncFirstPersonVisibility();

    soundEngine.startCrowdAmbience();
    soundEngine.playBell();
    this.emitHud();
  }

  public toggleReplayPause(): void {
    if (this.playMode !== 'replay') return;
    this.replayPaused = !this.replayPaused;
    this.emitHud();
  }

  public seekReplay(sec: number): void {
    if (this.playMode !== 'replay' || !this.activeReplay) return;
    const maxT = this.activeReplay.replayFrames[this.activeReplay.replayFrames.length - 1]?.t ?? 0;
    this.replayTime = THREE.MathUtils.clamp(sec, 0, maxT);
    this.applyReplayAtTime(this.replayTime);
    this.emitHud();
  }

  public setReplaySpeed(speed: number): void {
    this.replaySpeed = speed;
    this.emitHud();
  }

  public setPvpHost(isHost: boolean): void {
    this.pvpIsHost = isHost;
  }

  public syncPvpRoomState(room: RoomState, myClientId: string | null): void {
    const hostChanged =
      this.pvpHostClientId !== null && this.pvpHostClientId !== room.hostClientId;
    this.pvpHostClientId = room.hostClientId;
    this.pvpIsHost = Boolean(myClientId && room.hostClientId === myClientId);
    if (this.playMode !== 'pvp' && this.playMode !== 'spectate_live') return;
    if (hostChanged) {
      this.remoteLastSeq.clear();
    }
    for (const seat of room.seats) {
      if (seat.isAI) {
        this.remoteLastSeq.delete(seat.seatIndex);
        const fighter = this.fighters.find((f) => f.seatIndex === seat.seatIndex);
        if (fighter && !fighter.isPlayer) {
          fighter.isRemoteHuman = false;
          fighter.name = seat.displayName || fighter.name;
        }
      }
    }
  }

  public forceRemoteMatchEnd(winnerText: string, winnerReason: string): void {
    if (this.matchEnded || this.phase !== 'playing') return;
    if (this.playMode !== 'pvp' && this.playMode !== 'spectate_live') return;
    const alive = this.fighters.filter((f) => f.state !== 'ko');
    const champ = alive[0] ?? this.fighters[0];
    const player = this.fighters.find((f) => f.isPlayer);
    const winningTeam = alive.length > 0 ? alive[0].team : -1;
    const didPlayerWin = player ? winningTeam === player.team : false;

    this.sampleReplayFrame();
    this.matchEnded = true;
    this.phase = 'gameover';
    this.exitPointerLockSafe();
    this.syncFirstPersonVisibility();

    this.winnerText = winnerText || (didPlayerWin ? 'VICTORY' : 'KNOCKED OUT');
    this.winnerReason = winnerReason || `${champ?.name ?? 'Champion'} claimed the arena.`;
    this.winnerFlagUrl = champ?.flagImageUrl || '';
    this.winnerCountryCode = champ?.countryCode || 'US';
    this.winnerUid = champ?.uid || '';
    this.winnerEntranceSongTitle = champ?.entranceSongTitle || 'Arkan Arena Walkout';
    this.playerWon = this.playMode === 'spectate_live' ? null : didPlayerWin;

    if (champ) {
      this.arenaBuild?.setFighterFlags([
        {
          countryCode: champ.countryCode,
          fighterName: champ.name,
          flagImageUrl: champ.flagImageUrl,
          portraitUrl: champ.portraitUrl,
        },
        {
          countryCode: champ.countryCode,
          fighterName: `${champ.name} WINS`,
          flagImageUrl: champ.flagImageUrl,
          portraitUrl: champ.portraitUrl,
        },
      ]);
      soundEngine.playEntranceMusic(champ.entranceSongUrl, champ.entranceSongTitle, 7000);
    }

    const participants: RecordedParticipant[] = this.fighters.map((f) => ({
      id: f.id,
      uid: f.uid,
      name: f.name,
      countryCode: f.countryCode,
      characterId: f.characterId,
      styleId: f.style,
      team: f.team,
      flagImageUrl: f.flagImageUrl,
      entranceSongTitle: f.entranceSongTitle,
    }));

    this.emitHud();
    this.callbacks.onMatchEnd({
      playMode: this.playMode,
      playerWon: didPlayerWin,
      winnerText: this.winnerText,
      winnerReason: this.winnerReason,
      winnerName: champ?.name ?? 'Champion',
      winnerCountry: champ?.countryCode ?? 'US',
      winnerCharacter: champ?.characterId ?? 'middle_eastern',
      winnerFlagUrl: champ?.flagImageUrl ?? '',
      arena: this.config.arena,
      mode: this.config.mode,
      durationSec: Math.round(this.matchTime),
      participants,
      replayFrames: [...this.recordedFrames],
      playerStats: {
        kos: player?.kos ?? 0,
        damageDealt: player?.damageDealt ?? 0,
        headshotsLanded: player?.headshotsLanded ?? 0,
        limbsBroken: player?.limbsBroken ?? 0,
        faceStompFinishers: player?.faceStompFinishers ?? 0,
        highestStreakDamage: player?.highestStreakDamage ?? 0,
      },
    });
  }

  private buildPvpSyncState(f: FighterActor): PvpFighterSyncState {
    this.pvpSeq += 1;
    return {
      seatIndex: f.seatIndex,
      x: Number(f.x.toFixed(3)),
      y: Number(f.jumpY.toFixed(3)),
      z: Number(f.z.toFixed(3)),
      vx: Number(f.vx.toFixed(2)),
      vz: Number(f.vz.toFixed(2)),
      yaw: Number(f.rotY.toFixed(3)),
      seq: this.pvpSeq,
      hp: Math.ceil(f.hp),
      maxHp: f.maxHp,
      style: f.style,
      state: f.state,
      stateTimer: Number(f.stateTime.toFixed(3)),
      stateDuration: Number(f.stateDuration.toFixed(3)),
      isBlocking: f.isBlocking || f.state === 'block',
      isRunning: f.isRunning,
      isDowned: f.state === 'downed',
      isKO: f.state === 'ko',
      consecutiveHitsTaken: f.consecutiveHitsTaken,
      headshotCount: f.headshotCount,
      capturedPart: f.capturedPart,
      captureTimer: Number(f.captureTimer.toFixed(2)),
      kos: f.kos,
      damageDealt: Math.round(f.damageDealt),
      headshotsLanded: f.headshotsLanded,
      limbsBroken: f.limbsBroken,
    };
  }

  private forcePvpSyncNow(actor?: FighterActor): void {
    if (this.playMode !== 'pvp') return;
    if (actor) {
      if (actor.isPlayer || (!actor.isRemoteHuman && this.pvpIsHost)) {
        multiplayerClient.sendFighterState(this.buildPvpSyncState(actor), true);
      }
      return;
    }
    for (const f of this.fighters) {
      if (f.isPlayer || (!f.isRemoteHuman && this.pvpIsHost)) {
        multiplayerClient.sendFighterState(this.buildPvpSyncState(f), true);
      }
    }
  }

  public applyPvpSnapshot(states: PvpFighterSyncState[]): void {
    if (this.playMode !== 'pvp' && this.playMode !== 'spectate_live') return;
    for (const s of states) {
      const f = this.fighters.find((actor) => actor.seatIndex === s.seatIndex);
      if (!f) continue;
      // Do not overwrite our own locally-controlled player or host-controlled AI
      if (this.playMode === 'pvp' && (f.isPlayer || (!f.isRemoteHuman && this.pvpIsHost))) {
        continue;
      }
      if (typeof s.seq === 'number') {
        const lastSeq = this.remoteLastSeq.get(s.seatIndex);
        if (lastSeq !== undefined && s.seq <= lastSeq && lastSeq - s.seq < 120) {
          continue;
        }
        this.remoteLastSeq.set(s.seatIndex, s.seq);
      }

      const distGap = Math.hypot(s.x - f.x, s.z - f.z);
      if (distGap > 5.0) {
        f.x = s.x;
        f.z = s.z;
      }
      f.remoteTargetX = s.x;
      f.remoteTargetZ = s.z;
      f.remoteTargetY = s.y;
      f.remoteTargetRotY = s.yaw;
      f.vx = typeof s.vx === 'number' ? s.vx : 0;
      f.vz = typeof s.vz === 'number' ? s.vz : 0;
      f.hp = s.hp;
      f.maxHp = s.maxHp;
      f.style = s.style;
      if (f.state !== s.state) {
        f.state = s.state;
        f.stateTime = s.stateTimer;
        f.stateDuration = s.stateDuration;
      } else if (Math.abs(f.stateTime - s.stateTimer) > 0.14) {
        f.stateTime = s.stateTimer;
        f.stateDuration = s.stateDuration;
      }
      f.isBlocking = s.isBlocking;
      f.isRunning = s.isRunning;
      f.consecutiveHitsTaken = s.consecutiveHitsTaken;
      f.headshotCount = s.headshotCount;
      f.capturedPart = s.capturedPart;
      f.captureTimer = s.captureTimer;
      f.kos = s.kos;
      f.damageDealt = s.damageDealt;
      f.headshotsLanded = s.headshotsLanded;
      f.limbsBroken = s.limbsBroken;
    }
  }

  public applyPvpEvent(ev: PvpCombatEvent): void {
    if (this.playMode !== 'pvp' && this.playMode !== 'spectate_live') return;
    const attacker = this.fighters.find((f) => f.seatIndex === ev.attackerSeat);
    const victim = this.fighters.find((f) => f.seatIndex === ev.targetSeat);
    if (!attacker) return;

    if (ev.type === 'style' && ev.style) {
      attacker.style = ev.style;
      return;
    }
    if (!victim) return;

    const victimIsLocalAuth = victim.isPlayer || (!victim.isRemoteHuman && this.pvpIsHost);

    if (ev.type === 'hit') {
      if (victimIsLocalAuth) {
        // Apply incoming remote PvP strike directly on our authoritative fighter
        this.applyIncomingDamageOnVictim(
          attacker,
          victim,
          ev.aimZone === 'head',
          ev.attackKind === 'kick',
          ev.attackKind === 'jump_body' || ev.attackKind === 'jump_face',
          ev.attackKind === 'jump_face',
        );
        this.forcePvpSyncNow(victim);
      } else {
        // Spectators & non-victim teammates see immediate visual/audio feedback
        const isHead = ev.aimZone === 'head';
        this.spawnBurst(victim.x, isHead ? 1.6 : 1.15, victim.z, 12, isHead ? 0xf59e0b : 0xef4444);
        soundEngine.playHit(1.0, isHead);
      }
    } else if (ev.type === 'capture') {
      const limb = ev.limb ?? 'arm';
      attacker.state = 'capturing';
      attacker.stateTime = 0;
      attacker.stateDuration = 2.0;
      attacker.capturePartnerId = victim.id;
      attacker.capturedPart = limb;
      attacker.captureTimer = 2.0;

      victim.state = 'captured';
      victim.stateTime = 0;
      victim.stateDuration = 2.0;
      victim.captureTimer = 2.0;
      victim.capturePartnerId = attacker.id;
      victim.capturedPart = limb;
      soundEngine.playCaptureLock();
      this.spawnBurst((attacker.x + victim.x) * 0.5, 1.2, (attacker.z + victim.z) * 0.5, 12, 0x38bdf8);
      this.spawnCallout(
        victim.x,
        1.9,
        victim.z,
        `${limb.toUpperCase()} CAPTURED!`,
        '#38BDF8',
        victim.isPlayer ? 'PRESS [SHIFT] TO ESCAPE!' : undefined,
      );
      if (victimIsLocalAuth) {
        this.forcePvpSyncNow(victim);
      }
    } else if (ev.type === 'break') {
      const limb = ev.limb ?? 'arm';
      attacker.state = 'breaking';
      attacker.stateTime = 0;
      attacker.stateDuration = 0.55;
      attacker.capturePartnerId = null;
      attacker.capturedPart = null;
      attacker.captureTimer = 0;
      attacker.limbsBroken += 1;

      victim.hp = 0;
      victim.state = 'ko';
      victim.capturePartnerId = null;
      victim.capturedPart = null;
      victim.captureTimer = 0;
      victim.hitFlash = 1.0;
      soundEngine.playLimbBreak();
      this.spawnBurst(victim.x, 1.1, victim.z, 26, 0xef4444);
      this.spawnCallout(victim.x, 1.9, victim.z, `${limb.toUpperCase()} BROKEN!`, '#EF4444', 'INSTANT KO');
      if (victimIsLocalAuth) {
        this.forcePvpSyncNow(victim);
      }
    } else if (ev.type === 'release') {
      const attackerIsLocalAuth = attacker.isPlayer || (!attacker.isRemoteHuman && this.pvpIsHost);
      if (victimIsLocalAuth || attackerIsLocalAuth || this.playMode === 'spectate_live') {
        const releaseTarget =
          victim.capturePartnerId === attacker.id
            ? victim
            : attacker.capturePartnerId === victim.id
              ? attacker
              : victim;
        this.releaseCapture(releaseTarget, true);
        if (victimIsLocalAuth) {
          this.forcePvpSyncNow(victim);
        }
        if (attackerIsLocalAuth) {
          this.forcePvpSyncNow(attacker);
        }
      }
    }
  }

  public setPhase(phase: GamePhase): void {
    this.phase = phase;
    if (phase !== 'playing') {
      this.exitPointerLockSafe();
      this.heldKeys.clear();
      this.justPressedKeys.clear();
    }
    if (phase === 'title') {
      soundEngine.stopEntranceMusic();
      this.playMode = 'solo';
      this.camera.fov = 46;
      this.camera.updateProjectionMatrix();
      this.setupSoloScene(this.config, true);
    }
    this.syncFirstPersonVisibility();
  }

  public setPlayerStyle(style: FightStyleId): void {
    const player = this.fighters.find((f) => f.isPlayer);
    if (player && player.state !== 'ko') {
      this.switchStyle(player, style);
    }
  }

  private disposeCurrentArenaAndFighters(): void {
    if (this.arenaBuild) {
      this.scene.remove(this.arenaBuild.group);
      this.arenaBuild.dispose();
      this.arenaBuild = null;
    }
    this.fighters.forEach((f) => {
      this.scene.remove(f.rig.root);
      f.rig.dispose();
    });
    this.fighters = [];

    if (this.fpRig) {
      this.camera.remove(this.fpRig.root);
      this.fpRig.dispose();
      this.fpRig = null;
    }
  }

  private mountArena(arenaId: ArenaId): number {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.arenaBuild = buildArena(arenaId, maxAniso);
    this.scene.add(this.arenaBuild.group);
    this.arenaBuild.setSponsoredAds(this.activeAds);

    const prevEnv = this.envTexture;
    const nextEnv = createArenaEnvironmentMap(arenaId, this.renderer);
    this.envTexture = nextEnv;
    this.scene.environment = nextEnv;
    if (prevEnv) {
      prevEnv.dispose();
    }

    this.renderer.toneMappingExposure =
      arenaId === 'mall'
        ? 0.92
        : arenaId === 'beach'
          ? 0.94
          : arenaId === 'town'
            ? 0.96
            : arenaId === 'ring'
              ? 0.98
              : 0.98;

    this.scene.background = new THREE.Color(this.arenaBuild.backgroundHex);
    this.scene.fog = new THREE.Fog(
      this.arenaBuild.fogColorHex,
      this.arenaBuild.fogNear,
      this.arenaBuild.fogFar,
    );
    this.keyLight.color.setHex(this.arenaBuild.keyLightColor);
    this.keyLight.intensity = this.arenaBuild.keyLightIntensity;
    this.hemiLight.color.setHex(this.arenaBuild.hemiSkyColor);
    this.hemiLight.groundColor.setHex(this.arenaBuild.hemiGroundColor);
    this.hemiLight.intensity = this.arenaBuild.hemiIntensity;
    return maxAniso;
  }

  private createActor(params: {
    id: string;
    uid: string;
    seatIndex: number;
    charId: CharacterId;
    name: string;
    countryCode: string;
    flagImageUrl: string;
    entranceSongUrl: string;
    entranceSongTitle: string;
    isPlayer: boolean;
    isRemoteHuman: boolean;
    team: number;
    x: number;
    z: number;
    rotY: number;
    style?: FightStyleId;
    mode: MatchModeId;
    maxAniso: number;
    role?: TownUnitRole;
    ownerMasterId?: string;
    cornerIndex?: number;
    unitLabel?: string;
    maxHp?: number;
    aiDifficultyOverride?: AiDifficultyId;
    pantsColorOverride?: number;
    pantsAccentOverride?: number;
    scaleOverride?: number;
    useMinionGlb?: boolean;
    skipGlb?: boolean;
  }): FighterActor {
    const charCfg = getCharacterConfig(params.charId);
    const role: TownUnitRole = params.role ?? 'master';
    const teamRingColor = params.isPlayer
      ? 0xf59e0b
      : role === 'healer'
        ? 0x10b981
        : params.mode === '2v2' && params.team === 0
          ? 0x10b981
          : params.mode === 'ffa'
            ? [0xf59e0b, 0xef4444, 0x38bdf8, 0xa855f7][params.team % 4]
            : 0xef4444;

    const rig = createFighterRig(charCfg, teamRingColor, this.shadowTexture, params.maxAniso, {
      role,
      pantsColorOverride: params.pantsColorOverride,
      pantsAccentOverride: params.pantsAccentOverride,
      scaleOverride: params.scaleOverride,
      useMinionGlb: params.useMinionGlb,
      skipGlb: params.skipGlb,
    });
    rig.root.position.set(params.x, 0, params.z);
    rig.root.rotation.y = params.rotY;
    this.scene.add(rig.root);

    const hpMax = params.maxHp ?? 100;

    return {
      id: params.id,
      uid: params.uid,
      seatIndex: params.seatIndex,
      characterId: params.charId,
      name: params.name,
      origin: charCfg.origin,
      countryCode: params.countryCode,
      flagImageUrl: params.flagImageUrl,
      entranceSongUrl: params.entranceSongUrl,
      entranceSongTitle: params.entranceSongTitle,
      portraitUrl: charCfg.portraitUrl,
      isPlayer: params.isPlayer,
      isRemoteHuman: params.isRemoteHuman,
      team: params.team,
      rig,
      x: params.x,
      z: params.z,
      vx: 0,
      vz: 0,
      jumpY: 0,
      vy: 0,
      rotY: params.rotY,
      remoteTargetX: params.x,
      remoteTargetZ: params.z,
      remoteTargetY: 0,
      remoteTargetRotY: params.rotY,
      hp: hpMax,
      maxHp: hpMax,
      style: params.style ?? charCfg.defaultStyle,
      state: 'idle',
      stateTime: 0,
      stateDuration: 0,
      attackHitApplied: false,
      attackAimHead: false,
      attackLimb: 'arm',
      consecutiveHitsTaken: 0,
      hitStreakResetTimer: 0,
      headshotCount: 0,
      headshotResetTimer: 0,
      hitFlash: 0,
      isRunning: false,
      isBlocking: false,
      capturePartnerId: null,
      capturedPart: null,
      captureTimer: 0,
      downedTimer: 0,
      jumpTargetX: params.x,
      jumpTargetZ: params.z,
      jumpAimHead: false,
      jumpHitApplied: false,
      aiDecisionTimer: 0.4 + Math.random() * 0.5,
      aiStrafeDir: Math.random() > 0.5 ? 1 : -1,
      aiEscapeTimer: 0,
      kos: 0,
      damageDealt: 0,
      headshotsLanded: 0,
      limbsBroken: 0,
      faceStompFinishers: 0,
      highestStreakDamage: 0,
      role,
      ownerMasterId: params.ownerMasterId ?? params.id,
      cornerIndex: params.cornerIndex ?? -1,
      unitLabel: params.unitLabel ?? params.name,
      aiDifficultyOverride: params.aiDifficultyOverride,
      pantsColorOverride: params.pantsColorOverride,
      pantsAccentOverride: params.pantsAccentOverride,
      scaleOverride: params.scaleOverride,
      useMinionGlb: params.useMinionGlb,
      skipGlb: params.skipGlb,
      isHealing: false,
      healCalloutAccum: 0,
    };
  }

  private getSpawnTransforms(mode: MatchModeId): Array<[number, number, number]> {
    if (mode === '1v1') {
      return [
        [-2.6, 0.2, Math.PI / 2],
        [2.6, -0.2, -Math.PI / 2],
      ];
    }
    if (mode === '2v2') {
      return [
        [-3.0, 1.6, Math.PI / 2],
        [-3.0, -1.6, Math.PI / 2],
        [3.0, 1.6, -Math.PI / 2],
        [3.0, -1.6, -Math.PI / 2],
      ];
    }
    return [
      [-3.2, 2.8, Math.PI * 0.75],
      [3.2, 2.8, -Math.PI * 0.75],
      [-3.2, -2.8, Math.PI * 0.25],
      [3.2, -2.8, -Math.PI * 0.25],
    ];
  }

  private setupSoloScene(cfg: MatchConfig, isTitlePreview: boolean, profile?: PlayerProfile | null): void {
    this.disposeCurrentArenaAndFighters();
    const maxAniso = this.mountArena(cfg.arena);

    const playerCharCfg = getCharacterConfig(cfg.playerCharacter);
    this.fpRig = createFirstPersonRig(playerCharCfg, maxAniso);
    this.fpRig.root.visible = !isTitlePreview && this.cameraMode === 'fps';
    this.camera.add(this.fpRig.root);

    const others = CHARACTERS.filter((c) => c.id !== cfg.playerCharacter);
    const aiCountries: Record<CharacterId, string> = {
      asian: 'JP',
      african: 'GH',
      western: 'DE',
      middle_eastern: 'SA',
    };
    const spawns = this.getSpawnTransforms(cfg.mode);

    const playerName = profile?.displayName || playerCharCfg.name;
    const playerCC = profile?.countryCode || 'US';
    const playerFlag = profile && profile.flagStatus === 'active' ? profile.flagImageUrl : '';
    const playerSongUrl = profile && profile.songStatus === 'active' ? profile.entranceSongUrl : '';
    const playerSongTitle =
      profile && profile.songStatus === 'active' ? profile.entranceSongTitle : 'Arkan Arena Walkout';

    this.fighters.push(
      this.createActor({
        id: 'p1',
        uid: profile?.uid || 'local_player',
        seatIndex: 0,
        charId: cfg.playerCharacter,
        name: playerName,
        countryCode: playerCC,
        flagImageUrl: playerFlag,
        entranceSongUrl: playerSongUrl,
        entranceSongTitle: playerSongTitle,
        isPlayer: true,
        isRemoteHuman: false,
        team: 0,
        x: spawns[0][0],
        z: spawns[0][1],
        rotY: spawns[0][2],
        style: cfg.playerStyle,
        mode: cfg.mode,
        maxAniso,
      }),
    );

    const totalCount = cfg.mode === '1v1' ? 2 : 4;
    for (let i = 1; i < totalCount; i++) {
      const ch = others[(i - 1) % others.length];
      const team = cfg.mode === '2v2' ? (i < 2 ? 0 : 1) : i;
      this.fighters.push(
        this.createActor({
          id: `ai_${i}`,
          uid: `ai_${i}`,
          seatIndex: i,
          charId: ch.id,
          name: ch.name,
          countryCode: aiCountries[ch.id],
          flagImageUrl: '',
          entranceSongUrl: '',
          entranceSongTitle: 'Arkan Arena Walkout',
          isPlayer: false,
          isRemoteHuman: false,
          team,
          x: spawns[i][0],
          z: spawns[i][1],
          rotY: spawns[i][2],
          mode: cfg.mode,
          maxAniso,
        }),
      );
    }

    if (cfg.arena === 'town') {
      const masters = [...this.fighters];
      const cornerOrder =
        cfg.mode === '1v1' ? [0, 3] : cfg.mode === '2v2' ? [0, 2, 1, 3] : [0, 1, 2, 3];
      const cornerColors = [0xd97706, 0x2563eb, 0xdc2626, 0x059669];
      let nextSeat = 10;

      masters.forEach((master, mIdx) => {
        const cIdx = cornerOrder[mIdx % cornerOrder.length];
        const corner = TOWN_CORNERS[cIdx];
        const masterCharCfg = getCharacterConfig(master.characterId);
        cornerColors[cIdx] = masterCharCfg.pantsColor;

        // Place Master near their corner Dojo entrance facing town center
        master.role = 'master';
        master.ownerMasterId = master.id;
        master.cornerIndex = cIdx;
        master.unitLabel = 'Master';
        master.x = corner.masterSpawn.x;
        master.z = corner.masterSpawn.z;
        master.rotY = Math.atan2(-master.x, -master.z);
        master.rig.root.position.set(master.x, 0, master.z);
        master.rig.root.rotation.y = master.rotY;

        // 2 Attackers (men, Medium AI, half HP, start in center town square fighting opponents!)
        corner.attackerSpawns.forEach((sp, aIdx) => {
          this.fighters.push(
            this.createActor({
              id: `${master.id}_atk_${aIdx + 1}`,
              uid: `${master.uid}_atk_${aIdx + 1}`,
              seatIndex: nextSeat++,
              charId: master.characterId,
              name: `${master.name} Student ${aIdx + 1}`,
              unitLabel: `Attacker ${aIdx + 1}`,
              countryCode: master.countryCode,
              flagImageUrl: '',
              entranceSongUrl: '',
              entranceSongTitle: '',
              isPlayer: false,
              isRemoteHuman: false,
              team: master.team,
              x: sp.x,
              z: sp.z,
              rotY: Math.atan2(-sp.x, -sp.z),
              style: master.style,
              mode: cfg.mode,
              maxAniso,
              role: 'attacker',
              ownerMasterId: master.id,
              cornerIndex: cIdx,
              maxHp: 50,
              aiDifficultyOverride: 'medium',
              pantsColorOverride: masterCharCfg.pantsColor,
              pantsAccentOverride: masterCharCfg.pantsAccent,
              useMinionGlb: true,
            }),
          );
        });

        // 2 Defenders (kids, Easy AI, 0.72 scale, half HP, defend inside Dojo)
        corner.defenderSpawns.forEach((sp, dIdx) => {
          this.fighters.push(
            this.createActor({
              id: `${master.id}_def_${dIdx + 1}`,
              uid: `${master.uid}_def_${dIdx + 1}`,
              seatIndex: nextSeat++,
              charId: master.characterId,
              name: `${master.name} Kid ${dIdx + 1}`,
              unitLabel: `Defender ${dIdx + 1}`,
              countryCode: master.countryCode,
              flagImageUrl: '',
              entranceSongUrl: '',
              entranceSongTitle: '',
              isPlayer: false,
              isRemoteHuman: false,
              team: master.team,
              x: sp.x,
              z: sp.z,
              rotY: Math.atan2(-sp.x, -sp.z),
              style: master.style,
              mode: cfg.mode,
              maxAniso,
              role: 'defender',
              ownerMasterId: master.id,
              cornerIndex: cIdx,
              maxHp: 50,
              aiDifficultyOverride: 'easy',
              pantsColorOverride: masterCharCfg.pantsColor,
              pantsAccentOverride: masterCharCfg.pantsAccent,
              scaleOverride: 0.72,
              useMinionGlb: true,
            }),
          );
        });

        // 1 Hospital Security Guard (man, Hard AI, FULL HP bar, master's style & pants color)
        this.fighters.push(
          this.createActor({
            id: `${master.id}_guard`,
            uid: `${master.uid}_guard`,
            seatIndex: nextSeat++,
            charId: master.characterId,
            name: `${master.name} Guard`,
            unitLabel: 'Hospital Guard',
            countryCode: master.countryCode,
            flagImageUrl: '',
            entranceSongUrl: '',
            entranceSongTitle: '',
            isPlayer: false,
            isRemoteHuman: false,
            team: master.team,
            x: corner.guardPost.x,
            z: corner.guardPost.z,
            rotY: Math.atan2(-corner.guardPost.x, -corner.guardPost.z),
            style: master.style,
            mode: cfg.mode,
            maxAniso,
            role: 'guard',
            ownerMasterId: master.id,
            cornerIndex: cIdx,
            maxHp: 100,
            aiDifficultyOverride: 'hard',
            pantsColorOverride: masterCharCfg.pantsColor,
            pantsAccentOverride: masterCharCfg.pantsAccent,
            skipGlb: true,
          }),
        );

        // 1 Lady Healer (non-combatant standing inside Hospital healing allies)
        this.fighters.push(
          this.createActor({
            id: `${master.id}_healer`,
            uid: `${master.uid}_healer`,
            seatIndex: nextSeat++,
            charId: master.characterId,
            name: `${master.name} Healer`,
            unitLabel: 'Healer',
            countryCode: master.countryCode,
            flagImageUrl: '',
            entranceSongUrl: '',
            entranceSongTitle: '',
            isPlayer: false,
            isRemoteHuman: false,
            team: master.team,
            x: corner.healerPos.x,
            z: corner.healerPos.z,
            rotY: Math.atan2(-corner.healerPos.x, -corner.healerPos.z),
            style: master.style,
            mode: cfg.mode,
            maxAniso,
            role: 'healer',
            ownerMasterId: master.id,
            cornerIndex: cIdx,
            maxHp: 100,
            skipGlb: true,
          }),
        );
      });

      this.arenaBuild?.setTownCornerColors?.(cornerColors);
    }

    const masterFlags = this.fighters
      .filter((f) => f.role === 'master')
      .map((f) => ({
        countryCode: f.countryCode,
        fighterName: f.name,
        flagImageUrl: f.flagImageUrl,
        portraitUrl: f.portraitUrl,
      }));
    this.arenaBuild?.setFighterFlags(masterFlags);

    if (isTitlePreview) {
      this.camera.fov = 46;
      this.camera.updateProjectionMatrix();
      if (cfg.arena === 'town') {
        this.camPos.set(0, 14.5, 22);
        this.camLookAt.set(0, 1.4, 0);
      } else {
        this.camPos.set(0, 5.2, 10.6);
        this.camLookAt.set(0, 1.35, 0);
      }
    }
    this.syncFirstPersonVisibility();
  }

  private setupPvpScene(room: RoomState, localSeatIndex: number, isSpectator: boolean): void {
    this.disposeCurrentArenaAndFighters();
    const maxAniso = this.mountArena(room.arena);
    const spawns = this.getSpawnTransforms(room.mode);

    if (!isSpectator) {
      const mySeat = room.seats.find((s) => s.seatIndex === localSeatIndex) ?? room.seats[localSeatIndex];
      const myChar = getCharacterConfig(mySeat?.characterId ?? 'middle_eastern');
      this.fpRig = createFirstPersonRig(myChar, maxAniso);
      this.fpRig.root.visible = this.cameraMode === 'fps';
      this.camera.add(this.fpRig.root);
    }

    room.seats.forEach((seat, idx) => {
      const charId = seat.characterId ?? CHARACTERS[idx % 4].id;
      const styleId = seat.styleId ?? getCharacterConfig(charId).defaultStyle;
      const isLocal = !isSpectator && seat.seatIndex === localSeatIndex;
      const isRemoteHuman = !seat.isAI && !isLocal;

      this.fighters.push(
        this.createActor({
          id: `seat_${seat.seatIndex}`,
          uid: seat.uid || `seat_${seat.seatIndex}`,
          seatIndex: seat.seatIndex,
          charId,
          name: seat.displayName || getCharacterConfig(charId).name,
          countryCode: seat.countryCode || 'US',
          flagImageUrl: seat.flagImageUrl || '',
          entranceSongUrl: seat.entranceSongUrl || '',
          entranceSongTitle: seat.entranceSongTitle || 'Arkan Arena Walkout',
          isPlayer: isLocal,
          isRemoteHuman,
          team: seat.team,
          x: spawns[idx][0],
          z: spawns[idx][1],
          rotY: spawns[idx][2],
          style: styleId,
          mode: room.mode,
          maxAniso,
        }),
      );
    });

    this.arenaBuild?.setFighterFlags(
      this.fighters.map((f) => ({
        countryCode: f.countryCode,
        fighterName: f.name,
        flagImageUrl: f.flagImageUrl,
        portraitUrl: f.portraitUrl,
      })),
    );
  }

  private setupReplayScene(match: RecordedMatch): void {
    this.disposeCurrentArenaAndFighters();
    const maxAniso = this.mountArena(match.arena);
    const spawns = this.getSpawnTransforms(match.mode);

    match.participants.forEach((p, idx) => {
      const sp = spawns[idx % spawns.length];
      this.fighters.push(
        this.createActor({
          id: p.id,
          uid: p.uid,
          seatIndex: idx,
          charId: p.characterId,
          name: p.name,
          countryCode: p.countryCode,
          flagImageUrl: p.flagImageUrl,
          entranceSongUrl: '',
          entranceSongTitle: p.entranceSongTitle,
          isPlayer: false,
          isRemoteHuman: true,
          team: p.team,
          x: sp[0],
          z: sp[1],
          rotY: sp[2],
          style: p.styleId,
          mode: match.mode,
          maxAniso,
        }),
      );
    });

    this.arenaBuild?.setFighterFlags(
      this.fighters.map((f) => ({
        countryCode: f.countryCode,
        fighterName: f.name,
        flagImageUrl: f.flagImageUrl,
        portraitUrl: f.portraitUrl,
      })),
    );

    this.applyReplayAtTime(0);
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(this.tick, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTimestamp) / 1000;
    this.lastTimestamp = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    this.elapsedTime += dt;

    if (this.phase === 'title') {
      this.updateTitleShowcase(dt);
    } else if (this.phase === 'playing') {
      if (this.playMode === 'replay') {
        this.updateReplayPlayback(dt);
      } else if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      } else {
        this.updateSimulation(dt);
      }
      this.updateCamera(dt);
    } else if (this.phase === 'gameover') {
      this.updateParticles(dt);
      this.updateImpactWaves(dt);
      this.crowdHype = THREE.MathUtils.damp(this.crowdHype, 0.78, 2, dt);
      this.arenaBuild?.update(this.elapsedTime, dt, this.crowdHype);
      this.updateCamera(dt);
    }

    this.renderer.render(this.scene, this.camera);
    this.scheduleNextFrame();
  };

  private updateTitleShowcase(dt: number): void {
    const angle = this.elapsedTime * 0.24;
    const dist = 9.2;
    this.camPos.x = THREE.MathUtils.damp(this.camPos.x, Math.sin(angle) * dist, 3, dt);
    this.camPos.y = THREE.MathUtils.damp(this.camPos.y, 3.6, 3, dt);
    this.camPos.z = THREE.MathUtils.damp(this.camPos.z, Math.cos(angle) * dist, 3, dt);
    this.camLookAt.set(0, 1.32, 0);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLookAt);

    this.fighters.forEach((f, idx) => {
      animateFighterRig(f.rig, {
        state: 'idle',
        style: f.style,
        stateTime: 0,
        stateDuration: 0,
        time: this.elapsedTime + idx * 0.9,
        moveSpeed: 0,
        aimHead: false,
        hitFlash: 0,
        capturedPart: null,
        jumpY: 0,
      });
    });

    this.arenaBuild?.update(this.elapsedTime, dt, 0.25);
  }

  private updateReplayPlayback(dt: number): void {
    if (!this.activeReplay) return;
    const frames = this.activeReplay.replayFrames;
    const maxT = frames[frames.length - 1]?.t ?? 0;

    if (!this.replayPaused) {
      this.replayTime += dt * this.replaySpeed;
      if (this.replayTime >= maxT) {
        this.replayTime = maxT;
        this.replayPaused = true;
      }
    }

    this.matchTime = this.replayTime;
    this.applyReplayAtTime(this.replayTime);
    this.arenaBuild?.update(this.elapsedTime, dt, 0.45);

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.06) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  private applyReplayAtTime(timeSec: number): void {
    if (!this.activeReplay || this.activeReplay.replayFrames.length === 0) return;
    const frames = this.activeReplay.replayFrames;

    let idxA = 0;
    for (let i = 0; i < frames.length - 1; i++) {
      if (frames[i + 1].t >= timeSec) {
        idxA = i;
        break;
      }
      idxA = i;
    }
    const frameA = frames[idxA];
    const frameB = frames[Math.min(frames.length - 1, idxA + 1)];
    const span = Math.max(0.001, frameB.t - frameA.t);
    const alpha = THREE.MathUtils.clamp((timeSec - frameA.t) / span, 0, 1);

    for (const f of this.fighters) {
      const poseA = frameA.f.find((p) => p.id === f.id);
      const poseB = frameB.f.find((p) => p.id === f.id) ?? poseA;
      if (!poseA || !poseB) continue;

      f.x = THREE.MathUtils.lerp(poseA.x, poseB.x, alpha);
      f.jumpY = THREE.MathUtils.lerp(poseA.y, poseB.y, alpha);
      f.z = THREE.MathUtils.lerp(poseA.z, poseB.z, alpha);

      let diff = poseB.yaw - poseA.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      f.rotY = poseA.yaw + diff * alpha;

      f.hp = poseB.hp;
      f.style = poseB.style;
      f.state = poseB.state;
      f.isBlocking = poseB.isBlocking;
      f.rig.root.position.set(f.x, 0, f.z);
      f.rig.root.rotation.y = f.rotY;

      animateFighterRig(f.rig, {
        state: f.state,
        style: f.style,
        stateTime: (timeSec * 2.5) % 0.4,
        stateDuration: 0.4,
        time: this.elapsedTime,
        moveSpeed: Math.hypot(poseB.x - poseA.x, poseB.z - poseA.z) * 4,
        aimHead: false,
        hitFlash: 0,
        capturedPart: null,
        jumpY: f.jumpY,
      });
    }
  }

  private sampleReplayFrame(): void {
    if (this.recordedFrames.length >= 250) return;
    this.recordedFrames.push({
      t: Number(this.matchTime.toFixed(2)),
      f: this.fighters.map((f) => ({
        id: f.id,
        x: Number(f.x.toFixed(2)),
        y: Number(f.jumpY.toFixed(2)),
        z: Number(f.z.toFixed(2)),
        yaw: Number(f.rotY.toFixed(2)),
        hp: Math.ceil(f.hp),
        style: f.style,
        state: f.state,
        isBlocking: f.isBlocking || f.state === 'block',
        isDowned: f.state === 'downed',
        isKO: f.state === 'ko',
      })),
    });
  }

  private updateSimulation(dt: number): void {
    this.matchTime += dt;
    this.crowdHype = THREE.MathUtils.damp(this.crowdHype, 0.22, 1.4, dt);
    this.shakeIntensity = THREE.MathUtils.damp(this.shakeIntensity, 0, 10, dt);

    if (this.playMode === 'solo' || this.playMode === 'pvp') {
      this.updateAiming();
    }

    for (const f of this.fighters) {
      if (f.hitFlash > 0) {
        f.hitFlash = Math.max(0, f.hitFlash - dt * 5.2);
      }

      if (f.hitStreakResetTimer > 0) {
        f.hitStreakResetTimer -= dt;
        if (f.hitStreakResetTimer <= 0) {
          f.consecutiveHitsTaken = 0;
        }
      }

      if (f.headshotResetTimer > 0) {
        f.headshotResetTimer -= dt;
        if (f.headshotResetTimer <= 0) {
          f.headshotCount = 0;
        }
      }

      // Remote PvP human or Live Spectator fighter interpolation + smooth client-side extrapolation
      if (this.playMode === 'spectate_live' || (this.playMode === 'pvp' && (f.isRemoteHuman || (!f.isPlayer && !this.pvpIsHost)))) {
        const smooth = 1 - Math.exp(-24 * dt);
        const extrapDt = Math.min(dt, 0.035);
        f.remoteTargetX += f.vx * extrapDt;
        f.remoteTargetZ += f.vz * extrapDt;
        f.x = THREE.MathUtils.lerp(f.x, f.remoteTargetX, smooth);
        f.z = THREE.MathUtils.lerp(f.z, f.remoteTargetZ, smooth);
        f.jumpY = THREE.MathUtils.lerp(f.jumpY, f.remoteTargetY, smooth);
        let diff = f.remoteTargetRotY - f.rotY;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        f.rotY += diff * smooth;

        if (f.state !== 'ko' && f.state !== 'downed' && f.state !== 'idle' && f.state !== 'move' && f.state !== 'run' && f.state !== 'block') {
          f.stateTime += dt;
          if (
            (f.state === 'attack_left' ||
              f.state === 'attack_right' ||
              f.state === 'attack_kick' ||
              f.state === 'jump_attack' ||
              f.state === 'jump_back' ||
              f.state === 'standup' ||
              f.state === 'breaking' ||
              f.state === 'stunned') &&
            f.stateTime >= Math.max(0.15, f.stateDuration)
          ) {
            f.state = 'idle';
            f.stateTime = 0;
            f.jumpY = 0;
          }
        }
        continue;
      }

      if (f.state === 'ko') {
        f.vx *= 0.85;
        f.vz *= 0.85;
        // If player was controlling a Town minion that got KO'd, switch back to their Master automatically
        if (f.isPlayer && this.config.arena === 'town' && f.role !== 'master') {
          this.switchTownUnit(f.ownerMasterId);
        }
        continue;
      }

      if (f.isPlayer) {
        this.updatePlayerInput(f, dt);
      } else {
        this.updateAI(f, dt);
      }

      this.stepFighterPhysicsAndState(f, dt);
    }

    if (this.config.arena === 'town') {
      this.updateTownHealing(dt);
    }

    if (this.playMode !== 'spectate_live') {
      this.resolveFighterCollisions();
    }

    // Broadcast local PvP fighter (and AI seats if host) at 30 Hz
    if (this.playMode === 'pvp') {
      this.pvpSyncAccum += dt;
      if (this.pvpSyncAccum >= 0.033) {
        this.pvpSyncAccum = 0;
        for (const f of this.fighters) {
          if (f.isPlayer || (!f.isRemoteHuman && this.pvpIsHost)) {
            multiplayerClient.sendFighterState(this.buildPvpSyncState(f), false);
          }
        }
      }
    }

    for (const f of this.fighters) {
      f.rig.root.position.set(f.x, 0, f.z);
      f.rig.root.rotation.y = f.rotY;
      const animParams = {
        state: f.state,
        style: f.style,
        stateTime: f.stateTime,
        stateDuration: f.stateDuration,
        time: this.elapsedTime,
        moveSpeed: Math.hypot(f.vx, f.vz),
        aimHead: f.isPlayer ? this.playerAimZone === 'head' : f.attackAimHead,
        hitFlash: f.hitFlash,
        capturedPart: f.capturedPart,
        jumpY: f.jumpY,
      };
      animateFighterRig(f.rig, animParams);
      if (f.isPlayer && this.fpRig && this.cameraMode === 'fps') {
        animateFirstPersonRig(this.fpRig, {
          ...animParams,
          fpsPitch: this.fpsPitch,
          cameraAspect: this.camera.aspect,
          isMobileView: this.mobileCameraMode,
        });
        const isFast = f.isRunning && (f.state === 'run' || f.state === 'move');
        const desiredFov = this.getDesiredFpsFov(isFast);
        const nextFov = THREE.MathUtils.damp(this.camera.fov, desiredFov, 9, dt);
        if (Math.abs(nextFov - this.camera.fov) > 0.02) {
          this.camera.fov = nextFov;
          this.camera.updateProjectionMatrix();
        }
      }
    }

    // Record compact 4Hz replay frame for spectator archive
    if (this.playMode === 'solo' || this.playMode === 'pvp') {
      this.recordSampleAccum += dt;
      if (this.recordSampleAccum >= 0.25) {
        this.recordSampleAccum = 0;
        this.sampleReplayFrame();
      }
    }

    this.updateParticles(dt);
    this.updateImpactWaves(dt);
    this.arenaBuild?.update(this.elapsedTime, dt, this.crowdHype);

    this.justPressedKeys.clear();
    this.rightMouseJustPressed = false;
    this.touchBlockJustPressed = false;

    const nowMs = performance.now();
    this.callouts = this.callouts.filter((c) => nowMs - c.createdAt < 950);

    if (!this.matchEnded) {
      this.checkVictoryCondition();
    }

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.045) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  private getFighterZoneWorldPos(
    f: FighterActor,
    zone:
      | 'head'
      | 'chest'
      | 'hips'
      | 'lhand'
      | 'rhand'
      | 'lelbow'
      | 'relbow'
      | 'lfoot'
      | 'rfoot'
      | 'lknee'
      | 'rknee',
    out: THREE.Vector3,
  ): THREE.Vector3 {
    f.rig.root.updateMatrixWorld(true);
    const glb = f.rig.glbInstance;
    const pitchBiasY =
      f.isPlayer &&
      this.isFreeLook360Active() &&
      zone !== 'head' &&
      zone !== 'chest' &&
      zone !== 'hips'
        ? THREE.MathUtils.clamp(Math.sin(this.fpsPitch) * 0.36, -0.30, 0.34)
        : 0;

    if (glb && glb.hasSkeleton) {
      const usingHandFallback =
        (zone === 'lhand' && !glb.bones.leftHand) || (zone === 'rhand' && !glb.bones.rightHand);
      const usingFootFallback =
        (zone === 'lfoot' && !glb.bones.leftFoot) || (zone === 'rfoot' && !glb.bones.rightFoot);
      const bone =
        zone === 'head'
          ? glb.bones.head ?? glb.bones.neck
          : zone === 'chest'
            ? glb.bones.chest ?? glb.bones.spine
            : zone === 'hips'
              ? glb.bones.hips
              : zone === 'lelbow'
                ? glb.bones.leftForeArm ?? glb.bones.leftArm
                : zone === 'relbow'
                  ? glb.bones.rightForeArm ?? glb.bones.rightArm
                  : zone === 'lhand'
                    ? glb.bones.leftHand ?? glb.bones.leftForeArm
                    : zone === 'rhand'
                      ? glb.bones.rightHand ?? glb.bones.rightForeArm
                      : zone === 'lknee'
                        ? glb.bones.leftLeg ?? glb.bones.leftUpLeg
                        : zone === 'rknee'
                          ? glb.bones.rightLeg ?? glb.bones.rightUpLeg
                          : zone === 'lfoot'
                            ? glb.bones.leftFoot ?? glb.bones.leftLeg
                            : glb.bones.rightFoot ?? glb.bones.rightLeg;
      if (bone) {
        bone.getWorldPosition(out);
        if (zone === 'lhand' || zone === 'rhand' || zone === 'lfoot' || zone === 'rfoot') {
          const ext = usingFootFallback
            ? 0.36
            : usingHandFallback
              ? 0.25
              : 0.07;
          out.x += Math.sin(f.rotY) * ext;
          out.z += Math.cos(f.rotY) * ext;
        }
        out.y += pitchBiasY;
        return out;
      }
    }

    if (!glb) {
      if (zone === 'head') {
        out.set(0, 0.125, 0);
        f.rig.headGroup.localToWorld(out);
        return out;
      }
      if (zone === 'chest') {
        out.set(0, 0.32, 0);
        f.rig.torsoGroup.localToWorld(out);
        return out;
      }
      if (zone === 'hips') {
        out.set(0, 0.88, 0);
        f.rig.bodyPivot.localToWorld(out);
        return out;
      }
      if (zone === 'lelbow') {
        out.set(0, 0.01, -0.02);
        f.rig.leftElbow.localToWorld(out);
        out.y += pitchBiasY;
        return out;
      }
      if (zone === 'relbow') {
        out.set(0, 0.01, -0.02);
        f.rig.rightElbow.localToWorld(out);
        out.y += pitchBiasY;
        return out;
      }
      if (zone === 'lhand') {
        out.set(0, -0.32, 0.02);
        f.rig.leftElbow.localToWorld(out);
        out.y += pitchBiasY;
        return out;
      }
      if (zone === 'rhand') {
        out.set(0, -0.32, 0.02);
        f.rig.rightElbow.localToWorld(out);
        out.y += pitchBiasY;
        return out;
      }
      if (zone === 'lknee') {
        out.set(0, 0.0, 0.02);
        f.rig.leftKnee.localToWorld(out);
        out.y += pitchBiasY;
        return out;
      }
      if (zone === 'rknee') {
        out.set(0, 0.0, 0.02);
        f.rig.rightKnee.localToWorld(out);
        out.y += pitchBiasY;
        return out;
      }
      if (zone === 'lfoot') {
        out.set(0, -0.40, 0.07);
        f.rig.leftKnee.localToWorld(out);
        out.y += pitchBiasY;
        return out;
      }
      out.set(0, -0.40, 0.07);
      f.rig.rightKnee.localToWorld(out);
      out.y += pitchBiasY;
      return out;
    }

    const fwdX = Math.sin(f.rotY);
    const fwdZ = Math.cos(f.rotY);
    if (f.state === 'downed' || f.state === 'ko') {
      if (zone === 'head') return out.set(f.x - fwdX * 0.68, 0.24, f.z - fwdZ * 0.68);
      if (zone === 'chest') return out.set(f.x - fwdX * 0.22, 0.24, f.z - fwdZ * 0.22);
      if (zone === 'lfoot' || zone === 'rfoot') return out.set(f.x + fwdX * 0.66, 0.22, f.z + fwdZ * 0.66);
      return out.set(f.x, 0.24, f.z);
    }

    if (zone === 'head') return out.set(f.x, 1.62 + f.jumpY, f.z);
    if (zone === 'chest') return out.set(f.x, 1.24 + f.jumpY, f.z);
    if (zone === 'hips') return out.set(f.x, 0.88 + f.jumpY, f.z);
    if (zone === 'lelbow' || zone === 'relbow') {
      return out.set(f.x + fwdX * 0.34, 1.30 + f.jumpY + pitchBiasY, f.z + fwdZ * 0.34);
    }
    if (zone === 'lknee' || zone === 'rknee') {
      return out.set(
        f.x + fwdX * 0.42,
        (f.state === 'attack_kick' ? 1.08 : 0.48) + f.jumpY + pitchBiasY,
        f.z + fwdZ * 0.42,
      );
    }
    const isFoot = zone === 'rfoot' || zone === 'lfoot';
    const reachOffset = isFoot ? 0.80 : 0.62;
    const height = isFoot
      ? f.state === 'attack_kick'
        ? f.attackAimHead
          ? 1.52
          : 1.12
        : 0.12
      : f.attackAimHead
        ? 1.54
        : 1.22;
    return out.set(f.x + fwdX * reachOffset, height + f.jumpY + pitchBiasY, f.z + fwdZ * reachOffset);
  }

  private updateAiming(): void {
    const player = this.fighters.find((f) => f.isPlayer);
    if (!player) return;

    if (this.isFreeLook360Active()) {
      _rayOrigin.copy(this.camera.position);
      this.camera.getWorldDirection(_rayDir);

      const target = this.findAimedEnemy(player);
      if (target) {
        this.getFighterZoneWorldPos(target, 'head', _ptHead);
        this.getFighterZoneWorldPos(target, 'chest', _ptChest);
        _vec3.subVectors(_ptHead, _rayOrigin).normalize();
        _vec3B.subVectors(_ptChest, _rayOrigin).normalize();
        const dotHead = _vec3.dot(_rayDir);
        const dotBody = _vec3B.dot(_rayDir);

        if (target.state === 'downed') {
          this.playerAimZone = dotHead > 0.94 || this.fpsPitch < -0.3 ? 'head' : 'body';
        } else if (this.cameraMode === 'third') {
          this.playerAimZone =
            this.fpsPitch >= 0.04 || (dotHead > dotBody - 0.006 && this.fpsPitch > -0.04)
              ? 'head'
              : 'body';
        } else {
          this.playerAimZone = dotHead > dotBody + 0.004 || this.fpsPitch > 0.06 ? 'head' : 'body';
        }
      } else {
        this.playerAimZone = this.fpsPitch >= (this.cameraMode === 'third' ? 0.04 : -0.02) ? 'head' : 'body';
      }
      return;
    }

    this.raycaster.setFromCamera(this.mouseNdc, this.camera);
    if (this.raycaster.ray.intersectPlane(_groundPlane, this.mouseWorldPoint)) {
      const arenaCfg = getArenaConfig(this.config.arena);
      const limit = arenaCfg.radius + 1.5;
      this.mouseWorldPoint.x = THREE.MathUtils.clamp(this.mouseWorldPoint.x, -limit, limit);
      this.mouseWorldPoint.z = THREE.MathUtils.clamp(this.mouseWorldPoint.z, -limit, limit);
      this.aimRingMesh.position.set(this.mouseWorldPoint.x, 0.03, this.mouseWorldPoint.z);
    }

    const target = this.findAimedEnemy(player);
    if (target) {
      this.getFighterZoneWorldPos(target, 'head', _ptHead);
      _projVec.copy(_ptHead);
      _projVec.project(this.camera);
      const headNdcY = _projVec.y;
      if (target.state === 'downed') {
        const distToHead = Math.hypot(
          this.mouseWorldPoint.x - _ptHead.x,
          this.mouseWorldPoint.z - _ptHead.z,
        );
        this.playerAimZone = distToHead < 1.35 || this.mouseNdc.y > headNdcY ? 'head' : 'body';
      } else {
        this.playerAimZone = this.mouseNdc.y >= headNdcY - 0.06 ? 'head' : 'body';
      }
    } else {
      this.playerAimZone = this.mouseNdc.y > 0.08 ? 'head' : 'body';
    }

    const aimMat = this.aimRingMesh.material as THREE.MeshBasicMaterial;
    aimMat.color.setHex(this.playerAimZone === 'head' ? 0xef4444 : 0xf59e0b);
  }

  private isShiftHeld(): boolean {
    return (
      this.heldKeys.has('ShiftLeft') ||
      this.heldKeys.has('ShiftRight') ||
      this.touchBlockHeld
    );
  }

  private isShiftJustPressed(): boolean {
    return (
      this.justPressedKeys.has('ShiftLeft') ||
      this.justPressedKeys.has('ShiftRight') ||
      this.touchBlockJustPressed
    );
  }

  private switchStyle(f: FighterActor, style: FightStyleId): void {
    if (f.style === style) return;
    f.style = style;
    if (f.isPlayer) {
      soundEngine.playStyleSwitch(style);
      const sCfg = getFightStyleConfig(style);
      this.spawnCallout(f.x, 2.2, f.z, sCfg.name.toUpperCase(), sCfg.accentHex);
      if (this.playMode === 'pvp') {
        multiplayerClient.sendCombatEvent({
          type: 'style',
          attackerSeat: f.seatIndex,
          targetSeat: f.seatIndex,
          style,
        });
        this.forcePvpSyncNow(f);
      }
    }
  }

  private updatePlayerInput(p: FighterActor, dt: number): void {
    if (this.justPressedKeys.has('Digit1')) this.switchStyle(p, 1);
    if (this.justPressedKeys.has('Digit2')) this.switchStyle(p, 2);
    if (this.justPressedKeys.has('Digit3')) this.switchStyle(p, 3);
    if (this.justPressedKeys.has('Digit4')) this.switchStyle(p, 4);

    if (this.justPressedKeys.has('KeyB')) {
      p.isRunning = !p.isRunning;
    }

    if (p.state === 'captured') {
      if (this.isShiftJustPressed()) {
        const partner = this.fighters.find((x) => x.id === p.capturePartnerId);
        this.releaseCapture(p, true);
        if (this.playMode === 'pvp' && partner) {
          multiplayerClient.sendCombatEvent({
            type: 'release',
            attackerSeat: partner.seatIndex,
            targetSeat: p.seatIndex,
          });
        }
      }
      return;
    }

    if (p.state === 'capturing') {
      if (this.justPressedKeys.has('KeyV')) {
        this.executeLimbBreak(p);
      }
      return;
    }

    if (p.state === 'downed') {
      const shiftHeldDown = this.isShiftHeld();
      p.isBlocking = shiftHeldDown;
      const cJustDown = this.justPressedKeys.has('KeyC');
      const cHeldDown = this.heldKeys.has('KeyC');
      const syncCaptureDown =
        (shiftHeldDown && cJustDown) ||
        (this.isShiftJustPressed() && cHeldDown) ||
        (Math.abs(this.shiftPressTimestamp - this.capturePressTimestamp) < 0.24 &&
          (cJustDown || this.isShiftJustPressed()));
      if (syncCaptureDown || cJustDown) {
        if (this.tryCaptureIncomingAttack(p)) {
          return;
        }
      }
      if (this.justPressedKeys.has('KeyR')) {
        p.state = 'standup';
        p.stateTime = 0;
        p.stateDuration = 0.42;
        p.isBlocking = false;
        this.forcePvpSyncNow(p);
        soundEngine.playWhoosh(1.2);
        this.spawnCallout(p.x, 1.5, p.z, 'STAND UP', '#F59E0B');
      }
      return;
    }

    if (this.justPressedKeys.has('KeyR') && p.state === 'stunned') {
      p.state = 'idle';
      p.stateTime = 0;
    }

    if (
      p.state === 'jump_attack' ||
      p.state === 'jump_back' ||
      p.state === 'standup' ||
      p.state === 'breaking' ||
      p.state === 'stunned'
    ) {
      return;
    }

    const shiftHeld = this.isShiftHeld();
    const cJustPressed = this.justPressedKeys.has('KeyC');
    const cHeld = this.heldKeys.has('KeyC');
    const simultaneousBlockCapture =
      (shiftHeld && cJustPressed) ||
      (this.isShiftJustPressed() && cHeld) ||
      (Math.abs(this.shiftPressTimestamp - this.capturePressTimestamp) < 0.22 &&
        (cJustPressed || this.isShiftJustPressed()));

    if (simultaneousBlockCapture || (cJustPressed && p.isBlocking)) {
      if (this.tryCaptureIncomingAttack(p)) {
        return;
      }
    }

    if (this.justPressedKeys.has('KeyS') && p.isRunning) {
      p.isRunning = false;
      p.vx = 0;
      p.vz = 0;
    }
    if (
      this.justPressedKeys.has('KeyS') &&
      (p.state === 'attack_left' || p.state === 'attack_right' || p.state === 'attack_kick') &&
      p.stateTime < p.stateDuration * 0.45
    ) {
      p.state = 'idle';
      p.stateTime = 0;
      p.vx = 0;
      p.vz = 0;
      return;
    }

    const touchRecentlyActive = this.elapsedTime - this.lastTouchActivityAt < 2.0;

    // In Mobile mode, holding BLOCK or AIM locks & traces the nearest enemy while preserving swipe-look & movement freedom
    const mobileTrackActive = this.touchAutoAimHeld || (this.mobileCameraMode && this.touchBlockHeld);
    if (mobileTrackActive) {
      if (this.elapsedTime >= this.manualLookOverrideUntil) {
        const enemy = this.findTrackTarget(p);
        if (enemy) {
          this.cameraTurnTargetYaw = Math.atan2(enemy.x - p.x, enemy.z - p.z);
          if (this.touchAutoAimHeld && enemy.state === 'downed') {
            this.cameraPitchTarget = -0.38;
          }
        }
      }
    } else {
      this.lockedTargetId = null;
    }

    if (this.cameraTurnTargetYaw !== null) {
      let diff = this.cameraTurnTargetYaw - p.rotY;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const trackRate = this.touchAutoAimHeld ? 20 : this.mobileCameraMode && this.touchBlockHeld ? 13 : 22;
      if (Math.abs(diff) < 0.022) {
        p.rotY = this.cameraTurnTargetYaw;
        if (!mobileTrackActive || this.elapsedTime < this.manualLookOverrideUntil) {
          this.cameraTurnTargetYaw = null;
        }
      } else {
        p.rotY += diff * (1 - Math.exp(-trackRate * dt));
      }
    }
    if (this.cameraPitchTarget !== null) {
      const pDiff = this.cameraPitchTarget - this.fpsPitch;
      if (Math.abs(pDiff) < 0.015) {
        this.fpsPitch = this.cameraPitchTarget;
        this.cameraPitchTarget = null;
      } else {
        this.fpsPitch += pDiff * (1 - Math.exp(-20 * dt));
      }
    }

    if (this.cameraMode === 'third' && !this.mobileCameraMode) {
      // Prevent elevated broadcast camera ground-plane parallax from rotating strikes past/beside nearby enemies
      const aimTarget = this.findAimedEnemy(p);
      let dxAim = this.mouseWorldPoint.x - p.x;
      let dzAim = this.mouseWorldPoint.z - p.z;
      if (aimTarget) {
        const distToTarget = Math.hypot(aimTarget.x - p.x, aimTarget.z - p.z);
        const mouseToTarget = Math.hypot(
          aimTarget.x - this.mouseWorldPoint.x,
          aimTarget.z - this.mouseWorldPoint.z,
        );
        _ptChest.set(aimTarget.x, 1.24 + aimTarget.jumpY, aimTarget.z);
        _projVec.copy(_ptChest).project(this.camera);
        const screenDist = Math.hypot(_projVec.x - this.mouseNdc.x, _projVec.y - this.mouseNdc.y);
        if (distToTarget < 2.4 || mouseToTarget < 1.75 || screenDist < 0.24) {
          dxAim = aimTarget.x - p.x;
          dzAim = aimTarget.z - p.z;
        }
      }
      if (dxAim * dxAim + dzAim * dzAim > 0.04) {
        const targetAngle = Math.atan2(dxAim, dzAim);
        let diff = targetAngle - p.rotY;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        p.rotY += diff * (1 - Math.exp(-16 * dt));
      }
    } else if (this.cameraMode === 'fps' && !this.pointerLocked && !touchRecentlyActive) {
      if (Math.abs(this.mouseNdc.x) > 0.86) {
        const edgeForce = (Math.abs(this.mouseNdc.x) - 0.86) / 0.14;
        p.rotY -= Math.sign(this.mouseNdc.x) * edgeForce * 1.9 * dt;
      }
    }

    if (shiftHeld) {
      const wasBlocking = p.isBlocking || p.state === 'block';
      p.isBlocking = true;
      p.isRunning = false;
      if (p.state === 'idle' || p.state === 'move' || p.state === 'run' || p.state === 'block') {
        p.state = 'block';
      }
      if (!wasBlocking) {
        this.forcePvpSyncNow(p);
      }
    } else {
      const wasBlocking = p.isBlocking || p.state === 'block';
      p.isBlocking = false;
      if (p.state === 'block') {
        p.state = 'idle';
      }
      if (wasBlocking) {
        this.forcePvpSyncNow(p);
      }
    }

    const canAttackOrJump = !shiftHeld && (p.state === 'idle' || p.state === 'move' || p.state === 'run');
    if (canAttackOrJump) {
      if (this.justPressedKeys.has('Space')) {
        if (this.heldKeys.has('KeyS') || this.touchMove.y < -0.35) {
          this.startJumpBack(p);
        } else {
          this.startJumpAttack(p, this.playerAimZone === 'head');
        }
        return;
      }

      if (this.justPressedKeys.has('KeyQ')) {
        this.fpsRoll = 0.085;
        this.startAttack(p, 'attack_left', this.playerAimZone === 'head');
        return;
      }

      if (this.justPressedKeys.has('KeyE')) {
        this.fpsRoll = -0.085;
        this.startAttack(p, 'attack_right', this.playerAimZone === 'head');
        return;
      }

      if (this.justPressedKeys.has('KeyF')) {
        this.fpsRoll = -0.11;
        this.startAttack(p, 'attack_kick', this.playerAimZone === 'head');
        return;
      }

      if (this.rightMouseJustPressed) {
        const target = this.findAimedEnemy(p);
        if (target) {
          const dx = target.x - p.x;
          const dz = target.z - p.z;
          const dist = Math.hypot(dx, dz);
          const fwdX = Math.sin(p.rotY);
          const fwdZ = Math.cos(p.rotY);
          const dot = dist > 0.01 ? (dx * fwdX + dz * fwdZ) / dist : 1;
          const allowTurn = !this.isFreeLook360Active() || dot >= 0.86;
          if (allowTurn) {
            p.rotY = Math.atan2(dx, dz);
            if (target.state === 'downed' && dist < 4.5) {
              this.startJumpAttack(p, this.playerAimZone === 'head', target);
              return;
            }
            if (dist > 1.72 && dist < 4.2) {
              p.vx = Math.sin(p.rotY) * 6.0;
              p.vz = Math.cos(p.rotY) * 6.0;
              this.fpsRoll = -0.1;
              this.startAttack(p, 'attack_kick', this.playerAimZone === 'head');
              return;
            }
          }
        }
        const alternating =
          Math.floor(this.elapsedTime * 4) % 2 === 0 ? 'attack_right' : 'attack_left';
        this.fpsRoll = alternating === 'attack_left' ? 0.08 : -0.08;
        this.startAttack(p, alternating, this.playerAimZone === 'head');
        return;
      }

      if (cJustPressed) {
        if (this.tryCaptureIncomingAttack(p)) {
          return;
        }
      }
    }

    const canMove =
      p.state === 'idle' || p.state === 'move' || p.state === 'run' || p.state === 'block';
    if (canMove) {
      let moveX = 0;
      let moveZ = 0;

      if (this.isFreeLook360Active()) {
        let forwardInput = this.touchMove.y;
        let strafeInput = this.touchMove.x;
        if (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp')) forwardInput += 1;
        if (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown')) forwardInput -= 1;
        if (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight')) strafeInput += 1;
        if (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft')) strafeInput -= 1;

        const fwdX = Math.sin(p.rotY);
        const fwdZ = Math.cos(p.rotY);
        const rightX = -Math.cos(p.rotY);
        const rightZ = Math.sin(p.rotY);

        moveX = fwdX * forwardInput + rightX * strafeInput;
        moveZ = fwdZ * forwardInput + rightZ * strafeInput;
      } else {
        moveX = this.touchMove.x;
        moveZ = -this.touchMove.y;
        if (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp')) moveZ -= 1;
        if (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown')) moveZ += 1;
        if (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft')) moveX -= 1;
        if (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight')) moveX += 1;
      }

      const len = Math.hypot(moveX, moveZ);
      if (len > 0.08) {
        const mag = Math.min(1, len);
        moveX = (moveX / len) * mag;
        moveZ = (moveZ / len) * mag;
        const styleCfg = getFightStyleConfig(p.style);
        const baseSpeed = p.isBlocking ? 4.6 : p.isRunning ? 7.8 : 4.6;
        const blockMoveMult = p.isBlocking ? (this.mobileCameraMode ? 0.94 : 0.78) : 1;
        const speed = baseSpeed * blockMoveMult * (0.9 + styleCfg.speedMult * 0.12);
        p.vx = THREE.MathUtils.damp(p.vx, moveX * speed, 14, dt);
        p.vz = THREE.MathUtils.damp(p.vz, moveZ * speed, 14, dt);
        if (!p.isBlocking) {
          p.state = p.isRunning ? 'run' : 'move';
        }
      } else {
        p.vx = THREE.MathUtils.damp(p.vx, 0, 14, dt);
        p.vz = THREE.MathUtils.damp(p.vz, 0, 14, dt);
        if (!p.isBlocking) {
          p.state = 'idle';
        }
      }
    }
  }

  private getActiveAiDifficulty(): AiDifficultyId {
    return this.playMode === 'solo' ? (this.config.difficulty ?? 'easy') : 'medium';
  }

  private updateTownHealing(dt: number): void {
    const healers = this.fighters.filter((f) => f.role === 'healer' && f.cornerIndex >= 0);
    for (const f of this.fighters) {
      f.isHealing = false;
      if (f.state === 'ko' || f.role === 'healer' || f.hp >= f.maxHp) continue;
      for (const h of healers) {
        if (h.team !== f.team) continue;
        const corner = TOWN_CORNERS[h.cornerIndex];
        if (!corner) continue;
        const b = corner.hospitalBounds;
        if (f.x >= b.minX && f.x <= b.maxX && f.z >= b.minZ && f.z <= b.maxZ) {
          f.hp = Math.min(f.maxHp, f.hp + 14 * dt);
          f.isHealing = true;
          f.healCalloutAccum = (f.healCalloutAccum ?? 0) + dt;
          if (f.healCalloutAccum >= 0.85) {
            f.healCalloutAccum = 0;
            this.spawnCallout(f.x, 1.9, f.z, '+HP HEALING', '#10B981');
          }
          break;
        }
      }
    }
  }

  private isInsideTownBounds(x: number, z: number, corner: TownCornerLayout, pad = 0): boolean {
    const b = corner.dojoBounds;
    return x >= b.minX - pad && x <= b.maxX + pad && z >= b.minZ - pad && z <= b.maxZ + pad;
  }

  private updateAI(ai: FighterActor, dt: number): void {
    // Healers are non-combatants standing peacefully inside their corner Hospital
    if (ai.role === 'healer') {
      const corner = ai.cornerIndex >= 0 ? TOWN_CORNERS[ai.cornerIndex] : null;
      if (corner) {
        ai.x = corner.healerPos.x;
        ai.z = corner.healerPos.z;
        ai.rotY = Math.atan2(-ai.x, -ai.z);
      }
      ai.vx = 0;
      ai.vz = 0;
      ai.state = 'idle';
      return;
    }

    const diffLevel: AiDifficultyId = ai.aiDifficultyOverride ?? this.getActiveAiDifficulty();
    const aiTuning =
      diffLevel === 'hard'
        ? {
            breakDelay: 0.68,
            standupTime: 1.45,
            downedCaptureChance: 0.34,
            downedBlockChance: 0.52,
            blockChance: 0.44,
            captureRollMax: 0.62,
            blockHold: 0.3,
            styleSwitchChance: 0.14,
            aimHeadChance: 0.62,
            headshotFinishAim: 0.84,
            downedStompAimHead: 0.78,
            downedStompCooldown: 0.72,
            attackCooldownMin: 0.2,
            attackCooldownSpan: 0.24,
            jumpBackThreshold: 0.91,
            jumpGapChance: 0.3,
            jumpGapCooldown: 0.8,
            downedGroundCaptureChance: 0.18,
            turnRate: 15,
            walkSpeed: 4.7,
            runSpeed: 7.3,
          }
        : diffLevel === 'medium'
          ? {
              breakDelay: 0.96,
              standupTime: 2.25,
              downedCaptureChance: 0.16,
              downedBlockChance: 0.26,
              blockChance: 0.24,
              captureRollMax: 0.34,
              blockHold: 0.4,
              styleSwitchChance: 0.08,
              aimHeadChance: 0.38,
              headshotFinishAim: 0.56,
              downedStompAimHead: 0.48,
              downedStompCooldown: 0.98,
              attackCooldownMin: 0.38,
              attackCooldownSpan: 0.38,
              jumpBackThreshold: 0.89,
              jumpGapChance: 0.18,
              jumpGapCooldown: 1.08,
              downedGroundCaptureChance: 0.06,
              turnRate: 11,
              walkSpeed: 4.0,
              runSpeed: 6.4,
            }
          : {
              // Easy: beginner-friendly sparring so new players can learn controls cleanly
              breakDelay: 1.45,
              standupTime: 3.1,
              downedCaptureChance: 0.05,
              downedBlockChance: 0.1,
              blockChance: 0.11,
              captureRollMax: 0.14,
              blockHold: 0.52,
              styleSwitchChance: 0.02,
              aimHeadChance: 0.18,
              headshotFinishAim: 0.28,
              downedStompAimHead: 0.22,
              downedStompCooldown: 1.55,
              attackCooldownMin: 0.72,
              attackCooldownSpan: 0.55,
              jumpBackThreshold: 0.92,
              jumpGapChance: 0.06,
              jumpGapCooldown: 1.8,
              downedGroundCaptureChance: 0.01,
              turnRate: 7.5,
              walkSpeed: 3.1,
              runSpeed: 4.9,
            };

    if (ai.state === 'captured') {
      ai.aiEscapeTimer -= dt;
      if (ai.aiEscapeTimer <= 0) {
        const partner = this.fighters.find((x) => x.id === ai.capturePartnerId);
        this.releaseCapture(ai, true);
        if (this.playMode === 'pvp' && this.pvpIsHost && partner) {
          multiplayerClient.sendCombatEvent({
            type: 'release',
            attackerSeat: partner.seatIndex,
            targetSeat: ai.seatIndex,
          });
          this.forcePvpSyncNow(ai);
        }
      }
      return;
    }

    if (ai.state === 'capturing') {
      if (ai.stateTime > aiTuning.breakDelay) {
        this.executeLimbBreak(ai);
      }
      return;
    }

    if (ai.state === 'downed') {
      ai.downedTimer += dt;
      const threateningJump = this.fighters.some(
        (other) =>
          other.team !== ai.team &&
          other.state === 'jump_attack' &&
          Math.hypot(other.x - ai.x, other.z - ai.z) < 4.5,
      );
      if (threateningJump && ai.aiDecisionTimer <= 0) {
        ai.aiDecisionTimer = diffLevel === 'hard' ? 0.38 : diffLevel === 'medium' ? 0.55 : 0.82;
        if (Math.random() < aiTuning.downedCaptureChance && this.tryCaptureIncomingAttack(ai)) {
          return;
        }
      }
      ai.isBlocking = threateningJump && Math.random() < aiTuning.downedBlockChance;
      if (ai.downedTimer > aiTuning.standupTime) {
        ai.state = 'standup';
        ai.stateTime = 0;
        ai.stateDuration = 0.48;
        ai.isBlocking = false;
      }
      return;
    }

    if (
      ai.state === 'attack_left' ||
      ai.state === 'attack_right' ||
      ai.state === 'attack_kick' ||
      ai.state === 'jump_attack' ||
      ai.state === 'jump_back' ||
      ai.state === 'standup' ||
      ai.state === 'breaking' ||
      ai.state === 'stunned'
    ) {
      // Track moving opponent briefly during early strike windup so AI swings stay centered
      if (
        (ai.state === 'attack_left' || ai.state === 'attack_right' || ai.state === 'attack_kick') &&
        ai.stateTime < 0.09
      ) {
        const trackTarget = this.findNearestEnemy(ai);
        if (trackTarget) {
          const desired = Math.atan2(trackTarget.x - ai.x, trackTarget.z - ai.z);
          let d = desired - ai.rotY;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          ai.rotY += d * (1 - Math.exp(-aiTuning.turnRate * 1.4 * dt));
        }
      }
      return;
    }

    // Town role-scoped targeting (Attackers: enemy minions/threats near Master; Defenders: intruders in Dojo; Guard: Hospital threats)
    let target: FighterActor | null = null;
    let returnGoal: { x: number; z: number } | null = null;
    if (this.config.arena === 'town' && ai.cornerIndex >= 0) {
      const corner = TOWN_CORNERS[ai.cornerIndex];
      if (ai.role === 'defender' && corner) {
        let bestD = Infinity;
        for (const f of this.fighters) {
          if (f.team === ai.team || f.state === 'ko' || f.role === 'healer') continue;
          if (!this.isInsideTownBounds(f.x, f.z, corner, 1.4)) continue;
          const d = Math.hypot(f.x - ai.x, f.z - ai.z);
          if (d < bestD) {
            bestD = d;
            target = f;
          }
        }
        if (!target) {
          returnGoal = { x: corner.dojoCenter.x, z: corner.dojoCenter.z };
        }
      } else if (ai.role === 'guard' && corner) {
        let bestD = Infinity;
        for (const f of this.fighters) {
          if (f.team === ai.team || f.state === 'ko' || f.role === 'healer') continue;
          const dHosp = Math.hypot(f.x - corner.hospitalCenter.x, f.z - corner.hospitalCenter.z);
          if (dHosp > 8.8) continue;
          const d = Math.hypot(f.x - ai.x, f.z - ai.z);
          if (d < bestD) {
            bestD = d;
            target = f;
          }
        }
        if (!target) {
          returnGoal = corner.guardPost;
        }
      } else if (ai.role === 'attacker') {
        const myMaster = this.fighters.find((f) => f.id === ai.ownerMasterId && f.state !== 'ko');
        const allyMasters = this.fighters.filter(
          (f) => f.role === 'master' && f.team === ai.team && f.id !== ai.ownerMasterId && f.state !== 'ko',
        );
        let bestScore = Infinity;
        for (const f of this.fighters) {
          if (f.team === ai.team || f.state === 'ko' || f.role === 'healer') continue;
          const dSelf = Math.hypot(f.x - ai.x, f.z - ai.z);
          const nearMyMaster = myMaster
            ? Math.hypot(f.x - myMaster.x, f.z - myMaster.z) < 10.5
            : false;
          const nearAllyMaster = allyMasters.some(
            (m) => Math.hypot(f.x - m.x, f.z - m.z) < 10.5,
          );
          const score =
            dSelf - (nearMyMaster ? 12 : nearAllyMaster ? 7 : f.role === 'attacker' ? 4 : 0);
          if (score < bestScore) {
            bestScore = score;
            target = f;
          }
        }
      } else {
        target = this.findNearestEnemy(ai);
      }
    } else {
      target = this.findNearestEnemy(ai);
    }

    if (!target) {
      if (returnGoal) {
        const rdx = returnGoal.x - ai.x;
        const rdz = returnGoal.z - ai.z;
        const rDist = Math.hypot(rdx, rdz);
        if (rDist > 1.2) {
          ai.rotY = Math.atan2(rdx, rdz);
          ai.vx = THREE.MathUtils.damp(ai.vx, (rdx / rDist) * aiTuning.walkSpeed, 8, dt);
          ai.vz = THREE.MathUtils.damp(ai.vz, (rdz / rDist) * aiTuning.walkSpeed, 8, dt);
          ai.state = 'move';
          return;
        }
      }
      ai.state = 'idle';
      ai.vx *= 0.85;
      ai.vz *= 0.85;
      return;
    }

    const dx = target.x - ai.x;
    const dz = target.z - ai.z;
    const dist = Math.hypot(dx, dz);
    const desiredAngle = Math.atan2(dx, dz);
    let diff = desiredAngle - ai.rotY;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    ai.rotY += diff * (1 - Math.exp(-aiTuning.turnRate * dt));

    ai.aiDecisionTimer -= dt;

    const enemyAttacking =
      (target.state === 'attack_left' ||
        target.state === 'attack_right' ||
        target.state === 'attack_kick' ||
        target.state === 'jump_attack') &&
      dist < 1.85;

    if (enemyAttacking && ai.aiDecisionTimer <= (diffLevel === 'hard' ? 0.22 : 0.14)) {
      const roll = Math.random();
      if (roll < aiTuning.blockChance) {
        ai.isBlocking = true;
        ai.state = 'block';
        ai.aiDecisionTimer = aiTuning.blockHold;
        return;
      } else if (roll < aiTuning.captureRollMax) {
        if (this.tryCaptureIncomingAttack(ai)) {
          return;
        }
      }
    }

    if (ai.state === 'block' && ai.aiDecisionTimer > 0) {
      ai.vx *= 0.8;
      ai.vz *= 0.8;
      return;
    } else if (ai.state === 'block') {
      ai.isBlocking = false;
      ai.state = 'idle';
    }

    // Town students & hospital guards strictly keep their Master's fighting style!
    const lockedToMasterStyle =
      this.config.arena === 'town' &&
      (ai.role === 'attacker' || ai.role === 'defender' || ai.role === 'guard');
    if (!lockedToMasterStyle && ai.aiDecisionTimer <= 0 && Math.random() < aiTuning.styleSwitchChance) {
      if (diffLevel === 'hard') {
        if (target.headshotCount === 1) {
          ai.style = 4; // Karate for headshot knockdown bonus
        } else if (target.consecutiveHitsTaken >= 2) {
          ai.style = 2; // Shaolin for rapid combo speed
        } else if (dist > 2.8) {
          ai.style = 3; // Capoeira for leap & reach
        } else {
          ai.style = (Math.floor(Math.random() * 4) + 1) as FightStyleId;
        }
      } else {
        ai.style = (Math.floor(Math.random() * 4) + 1) as FightStyleId;
      }
    }

    if (
      target.state === 'downed' &&
      dist < 1.65 &&
      ai.aiDecisionTimer <= 0 &&
      Math.random() < aiTuning.downedGroundCaptureChance &&
      this.tryCaptureIncomingAttack(ai)
    ) {
      return;
    }

    if (target.state === 'downed' && dist < 4.5 && dist > 1.0 && ai.aiDecisionTimer <= 0) {
      this.startJumpAttack(ai, Math.random() < aiTuning.downedStompAimHead, target);
      ai.aiDecisionTimer = aiTuning.downedStompCooldown;
      return;
    }

    const aiStyleCfg = getFightStyleConfig(ai.style);
    const maxAiMelee = 1.70 * aiStyleCfg.reachMult;
    const maxAiPunch = ai.style === 1 ? 1.24 : 1.40 * aiStyleCfg.reachMult;
    if (dist < maxAiMelee && ai.aiDecisionTimer <= 0) {
      // Square shoulders directly toward target before committing strike so strafing never aims sideways
      ai.rotY = desiredAngle;
      const roll = Math.random();
      const aimHeadProb =
        target.headshotCount === 1 ? aiTuning.headshotFinishAim : aiTuning.aimHeadChance;
      const aimHead = Math.random() < aimHeadProb;
      if (dist > maxAiPunch && roll < aiTuning.jumpBackThreshold) {
        this.startAttack(ai, 'attack_kick', aimHead);
      } else if (roll < 0.34) {
        this.startAttack(ai, 'attack_left', aimHead);
      } else if (roll < 0.68) {
        this.startAttack(ai, 'attack_right', aimHead);
      } else if (roll < aiTuning.jumpBackThreshold) {
        this.startAttack(ai, 'attack_kick', aimHead);
      } else {
        this.startJumpBack(ai);
      }
      ai.aiDecisionTimer = aiTuning.attackCooldownMin + Math.random() * aiTuning.attackCooldownSpan;
      return;
    }

    if (dist >= 2.7 && dist <= 4.6 && ai.aiDecisionTimer <= 0 && Math.random() < aiTuning.jumpGapChance) {
      ai.rotY = desiredAngle;
      this.startJumpAttack(ai, diffLevel === 'hard' && Math.random() < 0.4, target);
      ai.aiDecisionTimer = aiTuning.jumpGapCooldown;
      return;
    }

    if (ai.aiDecisionTimer <= 0) {
      ai.aiStrafeDir = Math.random() > 0.5 ? 1 : -1;
      ai.aiDecisionTimer =
        diffLevel === 'hard'
          ? 0.28 + Math.random() * 0.28
          : diffLevel === 'medium'
            ? 0.44 + Math.random() * 0.4
            : 0.72 + Math.random() * 0.55;
    }

    const dirX = dx / Math.max(dist, 0.001);
    const dirZ = dz / Math.max(dist, 0.001);
    const strafeX = -dirZ * ai.aiStrafeDir;
    const strafeZ = dirX * ai.aiStrafeDir;

    const wantRun = dist > (diffLevel === 'hard' ? 4.0 : 5.4);
    ai.isRunning = wantRun;
    const speed =
      (wantRun ? aiTuning.runSpeed : aiTuning.walkSpeed) * (0.92 + aiStyleCfg.speedMult * 0.08);
    const pocketDist =
      ai.style === 1 ? 0.96 : ai.style === 2 ? 1.12 : ai.style === 3 ? 1.24 : 1.16;
    const approachWeight = dist > pocketDist ? 1.0 : -0.15;
    const strafeWeight = dist < 3.5 ? 0.52 : 0.15;

    const moveX = dirX * approachWeight + strafeX * strafeWeight;
    const moveZ = dirZ * approachWeight + strafeZ * strafeWeight;
    const mLen = Math.hypot(moveX, moveZ) || 1;

    ai.vx = THREE.MathUtils.damp(ai.vx, (moveX / mLen) * speed, 10, dt);
    ai.vz = THREE.MathUtils.damp(ai.vz, (moveZ / mLen) * speed, 10, dt);
    ai.state = wantRun ? 'run' : 'move';
  }

  private startAttack(
    f: FighterActor,
    kind: 'attack_left' | 'attack_right' | 'attack_kick',
    aimHead: boolean,
  ): void {
    const styleCfg = getFightStyleConfig(f.style);
    const isKick = kind === 'attack_kick';
    const baseDur = isKick
      ? f.style === 3
        ? 0.50
        : f.style === 4
          ? 0.42
          : f.style === 2
            ? 0.40
            : 0.46
      : f.style === 2
        ? 0.25
        : f.style === 1
          ? 0.33
          : f.style === 4
            ? 0.29
            : 0.32;
    f.state = kind;
    f.stateTime = 0;
    f.stateDuration = baseDur / styleCfg.speedMult;
    f.attackHitApplied = false;
    f.attackAimHead = aimHead;
    f.attackLimb = isKick ? 'leg' : 'arm';

    if (f.isPlayer) {
      const target = this.findAimedEnemy(f) ?? this.findNearestEnemy(f);
      if (target) {
        const dx = target.x - f.x;
        const dz = target.z - f.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.01 && dist < 2.35) {
          const fwdX = Math.sin(f.rotY);
          const fwdZ = Math.cos(f.rotY);
          const dot = (dx * fwdX + dz * fwdZ) / dist;
          const minSnapDot = this.isFreeLook360Active() ? 0.9 : 0.62;
          if (dot >= minSnapDot) {
            f.rotY = Math.atan2(dx, dz);
          }
        }
      }
    }

    const lunge = isKick
      ? f.style === 3
        ? 3.40
        : f.style === 4
          ? 3.25
          : f.style === 2
            ? 3.15
            : 3.05
      : f.style === 4
        ? 2.95
        : f.style === 1
          ? 2.80
          : f.style === 3
            ? 2.45
            : 2.35;
    f.vx = Math.sin(f.rotY) * lunge;
    f.vz = Math.cos(f.rotY) * lunge;
    const whooshPitch = isKick
      ? f.style === 1
        ? 0.78
        : f.style === 3
          ? 0.92
          : 0.88
      : f.style === 2
        ? 1.32
        : f.style === 4
          ? 1.24
          : 1.02;
    soundEngine.playWhoosh(whooshPitch);
    this.forcePvpSyncNow(f);
  }

  private startJumpAttack(f: FighterActor, aimHead: boolean, explicitTarget?: FighterActor): void {
    const styleCfg = getFightStyleConfig(f.style);
    const target = explicitTarget ?? (f.isPlayer ? this.findAimedEnemy(f) : this.findNearestEnemy(f));
    const maxLeap = 4.6 * styleCfg.jumpMult;

    let tx = f.x + Math.sin(f.rotY) * maxLeap;
    let tz = f.z + Math.cos(f.rotY) * maxLeap;

    if (target) {
      const dx = target.x - f.x;
      const dz = target.z - f.z;
      const dist = Math.hypot(dx, dz);
      const fwdX = Math.sin(f.rotY);
      const fwdZ = Math.cos(f.rotY);
      const dot = dist > 0.01 ? (dx * fwdX + dz * fwdZ) / dist : 1;
      const allowSteer = !f.isPlayer || Boolean(explicitTarget) || !this.isFreeLook360Active() || dot >= 0.72;
      if (allowSteer && dist <= maxLeap + 1.2) {
        if (target.state === 'downed' && aimHead) {
          tx = target.x - Math.sin(target.rotY) * 0.7;
          tz = target.z - Math.cos(target.rotY) * 0.7;
        } else {
          tx = target.x;
          tz = target.z;
        }
        f.rotY = Math.atan2(tx - f.x, tz - f.z);
      }
    }

    f.state = 'jump_attack';
    f.stateTime = 0;
    f.stateDuration = 0.56;
    f.jumpTargetX = tx;
    f.jumpTargetZ = tz;
    f.jumpAimHead = aimHead;
    f.jumpHitApplied = false;
    f.vx = (tx - f.x) / f.stateDuration;
    f.vz = (tz - f.z) / f.stateDuration;
    soundEngine.playJump();
    this.forcePvpSyncNow(f);
  }

  private startJumpBack(f: FighterActor): void {
    const styleCfg = getFightStyleConfig(f.style);
    const backDist = 4.2 * styleCfg.jumpMult;
    f.state = 'jump_back';
    f.stateTime = 0;
    f.stateDuration = 0.44;
    f.vx = (-Math.sin(f.rotY) * backDist) / f.stateDuration;
    f.vz = (-Math.cos(f.rotY) * backDist) / f.stateDuration;
    soundEngine.playJump();
    this.forcePvpSyncNow(f);
  }

  private tryCaptureIncomingAttack(defender: FighterActor): boolean {
    const styleCfg = getFightStyleConfig(defender.style);
    const captureRange = 1.40 + styleCfg.captureWindowBonus * 0.65;
    const defenderDowned = defender.state === 'downed';
    const defFwdX = Math.sin(defender.rotY);
    const defFwdZ = Math.cos(defender.rotY);

    for (const attacker of this.fighters) {
      if (
        attacker.id === defender.id ||
        attacker.team === defender.team ||
        attacker.role === 'healer'
      ) {
        continue;
      }
      if (
        attacker.state === 'ko' ||
        attacker.state === 'captured' ||
        attacker.state === 'capturing' ||
        attacker.state === 'breaking'
      ) {
        continue;
      }

      const isIncomingStrike =
        attacker.state === 'attack_left' ||
        attacker.state === 'attack_right' ||
        attacker.state === 'attack_kick' ||
        attacker.state === 'jump_attack';
      const isGroundTarget = attacker.state === 'downed';

      // Can catch: (1) any incoming attack/jump_attack standing or downed,
      // (2) a downed opponent on the ground, or (3) any close opponent from the ground
      if (!isIncomingStrike && !isGroundTarget && !defenderDowned) {
        continue;
      }

      const dx = attacker.x - defender.x;
      const dz = attacker.z - defender.z;
      const dist = Math.hypot(dx, dz);
      const effectiveRange =
        !isIncomingStrike && !isGroundTarget && defenderDowned ? captureRange * 0.92 : captureRange;
      if (dist > effectiveRange) continue;

      if (!defenderDowned && !isGroundTarget) {
        const dot = (dx * defFwdX + dz * defFwdZ) / Math.max(dist, 0.001);
        if (dot < 0.25) continue;
      }

      const limb: 'arm' | 'leg' =
        attacker.state === 'attack_kick' ||
        attacker.state === 'jump_attack' ||
        defenderDowned ||
        attacker.state === 'downed'
          ? 'leg'
          : 'arm';

      const grabbedZone =
        limb === 'leg'
          ? 'rfoot'
          : attacker.state === 'attack_left'
            ? 'lhand'
            : 'rhand';
      this.getFighterZoneWorldPos(attacker, grabbedZone, _ptStrike);
      if (!defenderDowned) {
        this.getFighterZoneWorldPos(defender, 'rhand', _ptGrab);
        _ptContact.lerpVectors(_ptStrike, _ptGrab, 0.45);
      } else {
        _ptContact.copy(_ptStrike);
      }

      defender.state = 'capturing';
      defender.stateTime = 0;
      defender.stateDuration = 2.0;
      defender.captureTimer = 2.0;
      defender.capturePartnerId = attacker.id;
      defender.capturedPart = limb;
      defender.isBlocking = false;
      defender.downedTimer = 0;
      defender.jumpY = 0;
      defender.vx = 0;
      defender.vz = 0;

      attacker.state = 'captured';
      attacker.stateTime = 0;
      attacker.stateDuration = 2.0;
      attacker.captureTimer = 2.0;
      attacker.capturePartnerId = defender.id;
      attacker.capturedPart = limb;
      attacker.jumpY = 0;
      attacker.jumpHitApplied = true;
      attacker.attackHitApplied = true;
      attacker.vx = 0;
      attacker.vz = 0;
      const escapeDiff = defender.aiDifficultyOverride ?? this.getActiveAiDifficulty();
      const escapeBase = escapeDiff === 'hard' ? 0.56 : escapeDiff === 'medium' ? 0.92 : 1.4;
      const escapeSpan = escapeDiff === 'hard' ? 0.36 : escapeDiff === 'medium' ? 0.52 : 0.72;
      attacker.aiEscapeTimer = escapeBase + Math.random() * escapeSpan;

      const angle = Math.atan2(dx, dz);
      const holdDist = limb === 'leg' ? 1.12 : 0.94;
      defender.rotY = angle;
      attacker.rotY = angle + Math.PI;
      attacker.x = defender.x + Math.sin(angle) * holdDist;
      attacker.z = defender.z + Math.cos(angle) * holdDist;

      const defenderIsLocalAuth = defender.isPlayer || (!defender.isRemoteHuman && this.pvpIsHost);
      const attackerIsRemoteAuth = attacker.isRemoteHuman || (!attacker.isPlayer && !this.pvpIsHost);
      if (this.playMode === 'pvp' && defenderIsLocalAuth && attackerIsRemoteAuth) {
        multiplayerClient.sendCombatEvent({
          type: 'capture',
          attackerSeat: defender.seatIndex,
          targetSeat: attacker.seatIndex,
          limb,
        });
      }
      this.forcePvpSyncNow();

      this.hitstopTimer = 0.065;
      this.crowdHype = Math.min(1, this.crowdHype + 0.45);
      soundEngine.playCaptureLock();
      soundEngine.triggerCrowdCheer(0.65);
      this.spawnBurst(_ptContact.x, Math.max(0.25, _ptContact.y), _ptContact.z, 16, 0x38bdf8);
      this.spawnCallout(
        attacker.x,
        1.95,
        attacker.z,
        `${limb.toUpperCase()} CAPTURED!`,
        '#38BDF8',
        defender.isPlayer ? 'PRESS [V] TO BREAK!' : 'PRESS [SHIFT] TO ESCAPE!',
      );
      return true;
    }
    return false;
  }

  private releaseCapture(fighter: FighterActor, escapedByBlock: boolean): void {
    const partner = this.fighters.find((x) => x.id === fighter.capturePartnerId);
    const pushAngle = partner
      ? Math.atan2(fighter.x - partner.x, fighter.z - partner.z)
      : fighter.rotY;

    fighter.state = 'idle';
    fighter.stateTime = 0;
    fighter.capturePartnerId = null;
    fighter.capturedPart = null;
    fighter.captureTimer = 0;
    fighter.vx = Math.sin(pushAngle) * 4.5;
    fighter.vz = Math.cos(pushAngle) * 4.5;

    if (partner && partner.state !== 'ko') {
      partner.state = 'idle';
      partner.stateTime = 0;
      partner.capturePartnerId = null;
      partner.capturedPart = null;
      partner.captureTimer = 0;
      partner.vx = -Math.sin(pushAngle) * 4.2;
      partner.vz = -Math.cos(pushAngle) * 4.2;
    }

    if (escapedByBlock) {
      soundEngine.playBlock();
      this.spawnCallout(fighter.x, 1.9, fighter.z, 'ESCAPED!', '#10B981', 'BLOCK RELEASE');
    } else {
      this.spawnCallout(fighter.x, 1.9, fighter.z, 'RELEASED', '#94A3B8');
    }
  }

  private executeLimbBreak(capturer: FighterActor): void {
    const victim = this.fighters.find((x) => x.id === capturer.capturePartnerId);
    if (!victim || victim.state !== 'captured') return;

    const limb = capturer.capturedPart ?? 'arm';

    capturer.state = 'breaking';
    capturer.stateTime = 0;
    capturer.stateDuration = 0.55;
    capturer.capturePartnerId = null;
    capturer.capturedPart = null;
    capturer.captureTimer = 0;
    capturer.limbsBroken += 1;

    const dmg = victim.hp;
    capturer.damageDealt += dmg;
    capturer.kos += 1;

    victim.hp = 0;
    victim.state = 'ko';
    victim.stateTime = 0;
    victim.capturePartnerId = null;
    victim.capturedPart = null;
    victim.captureTimer = 0;
    victim.hitFlash = 1.0;

    const pushAngle = Math.atan2(victim.x - capturer.x, victim.z - capturer.z);
    victim.vx = Math.sin(pushAngle) * 5.5;
    victim.vz = Math.cos(pushAngle) * 5.5;

    const capturerIsLocalAuth = capturer.isPlayer || (!capturer.isRemoteHuman && this.pvpIsHost);
    const victimIsRemoteAuth = victim.isRemoteHuman || (!victim.isPlayer && !this.pvpIsHost);
    if (this.playMode === 'pvp' && capturerIsLocalAuth && victimIsRemoteAuth) {
      multiplayerClient.sendCombatEvent({
        type: 'break',
        attackerSeat: capturer.seatIndex,
        targetSeat: victim.seatIndex,
        limb,
      });
    }
    this.forcePvpSyncNow();

    this.hitstopTimer = 0.095;
    this.shakeIntensity = 0.42;
    this.crowdHype = 1.0;
    soundEngine.playLimbBreak();
    soundEngine.triggerCrowdCheer(1.0);
    this.spawnBurst(victim.x, 1.1, victim.z, 28, 0xef4444);
    this.spawnImpactWave(victim.x, 0.06, victim.z, 0xef4444, 5.2, true);
    this.spawnCallout(
      victim.x,
      1.95,
      victim.z,
      `${limb.toUpperCase()} BROKEN!`,
      '#EF4444',
      'INSTANT KO',
    );
  }

  private stepFighterPhysicsAndState(f: FighterActor, dt: number): void {
    f.stateTime += dt;

    if (f.state === 'capturing') {
      f.captureTimer = Math.max(0, 2.0 - f.stateTime);
      const partner = this.fighters.find((x) => x.id === f.capturePartnerId);
      if (partner) {
        partner.captureTimer = f.captureTimer;
        const holdDist = f.capturedPart === 'leg' ? 1.12 : 0.94;
        const angle = f.rotY;
        const partnerLocalAuth =
          partner.isPlayer || (!partner.isRemoteHuman && (this.playMode !== 'pvp' || this.pvpIsHost));
        if (partnerLocalAuth) {
          partner.x = f.x + Math.sin(angle) * holdDist;
          partner.z = f.z + Math.cos(angle) * holdDist;
          partner.rotY = angle + Math.PI;
        }
      }
      if (f.captureTimer <= 0) {
        this.releaseCapture(f, false);
        const fIsLocalAuth = f.isPlayer || (!f.isRemoteHuman && this.pvpIsHost);
        const partnerIsRemoteAuth = Boolean(
          partner && (partner.isRemoteHuman || (!partner.isPlayer && !this.pvpIsHost)),
        );
        if (this.playMode === 'pvp' && fIsLocalAuth && partner && partnerIsRemoteAuth) {
          multiplayerClient.sendCombatEvent({
            type: 'release',
            attackerSeat: f.seatIndex,
            targetSeat: partner.seatIndex,
          });
          this.forcePvpSyncNow(f);
        }
      }
      return;
    }

    if (f.state === 'captured') {
      return;
    }

    if (
      (f.state === 'attack_left' || f.state === 'attack_right' || f.state === 'attack_kick') &&
      !f.attackHitApplied &&
      f.stateDuration > 0
    ) {
      const t = f.stateTime / f.stateDuration;
      if (t >= 0.18 && t <= 0.62) {
        const hit = this.evaluateMeleeStrike(f);
        if (hit || t >= 0.62) {
          f.attackHitApplied = true;
        }
      } else if (t > 0.62) {
        f.attackHitApplied = true;
      }
    }

    if (f.state === 'jump_attack' || f.state === 'jump_back') {
      const t = Math.min(1, f.stateTime / f.stateDuration);
      f.jumpY = Math.sin(t * Math.PI) * (f.state === 'jump_attack' ? 2.1 : 1.55);

      if (f.state === 'jump_attack' && !f.jumpHitApplied && t >= 0.82) {
        f.jumpHitApplied = true;
        this.evaluateJumpLanding(f);
      }

      if (t >= 1) {
        f.jumpY = 0;
        f.state = 'idle';
        f.stateTime = 0;
        f.vx *= 0.3;
        f.vz *= 0.3;
        this.spawnBurst(f.x, 0.1, f.z, 8, 0xd6d3d1);
      }
    } else {
      f.jumpY = 0;
    }

    if (
      (f.state === 'attack_left' ||
        f.state === 'attack_right' ||
        f.state === 'attack_kick' ||
        f.state === 'standup' ||
        f.state === 'breaking' ||
        f.state === 'stunned') &&
      f.stateTime >= f.stateDuration
    ) {
      f.state = 'idle';
      f.stateTime = 0;
    }

    if (
      f.state === 'attack_left' ||
      f.state === 'attack_right' ||
      f.state === 'attack_kick' ||
      f.state === 'stunned' ||
      f.state === 'downed'
    ) {
      f.vx *= Math.pow(0.06, dt);
      f.vz *= Math.pow(0.06, dt);
    }

    f.x += f.vx * dt;
    f.z += f.vz * dt;

    const arenaCfg = getArenaConfig(this.config.arena);
    const bound = arenaCfg.radius - 0.65;
    if (arenaCfg.isSquare) {
      f.x = THREE.MathUtils.clamp(f.x, -bound, bound);
      f.z = THREE.MathUtils.clamp(f.z, -bound, bound);
    } else {
      const dist = Math.hypot(f.x, f.z);
      if (dist > bound) {
        f.x = (f.x / dist) * bound;
        f.z = (f.z / dist) * bound;
      }
    }
  }

  private applyIncomingDamageOnVictim(
    attacker: FighterActor,
    victim: FighterActor,
    aimHead: boolean,
    isKick: boolean,
    isJumpStomp: boolean,
    isJumpFace: boolean,
    contactX?: number,
    contactY?: number,
    contactZ?: number,
  ): void {
    const fwdX = Math.sin(attacker.rotY);
    const fwdZ = Math.cos(attacker.rotY);
    const fx = contactX ?? (attacker.x + victim.x) * 0.5;
    const fy = contactY ?? (aimHead ? 1.58 : 1.15);
    const fz = contactZ ?? (attacker.z + victim.z) * 0.5;

    if (victim.isBlocking || victim.state === 'block') {
      const chipDmg = isJumpStomp ? 2 : 1;
      victim.hp = Math.max(0, victim.hp - chipDmg);
      attacker.damageDealt += chipDmg;
      victim.hitFlash = victim.isPlayer ? 0.35 : 0.25;
      victim.consecutiveHitsTaken = 0;
      victim.headshotCount = 0;
      if (victim.isPlayer) {
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.11);
      }
      soundEngine.playBlock();
      this.spawnBurst(fx, fy, fz, 12, 0x38bdf8);
      victim.vx += fwdX * 2.4;
      victim.vz += fwdZ * 2.4;
      if (victim.hp <= 0) {
        this.applyKO(attacker, victim, 'BLOCK CHIP KO!');
      } else {
        this.spawnCallout(
          victim.x,
          1.9,
          victim.z,
          `-${chipDmg} ${isJumpStomp ? 'STOMP BLOCKED' : 'BLOCKED'}`,
          '#38BDF8',
        );
      }
      return;
    }

    if (isJumpStomp) {
      if (victim.state === 'downed' && isJumpFace) {
        const dmg = victim.hp;
        victim.hp = 0;
        attacker.damageDealt += dmg;
        attacker.faceStompFinishers += 1;
        this.hitstopTimer = 0.1;
        this.shakeIntensity = 0.45;
        this.crowdHype = 1.0;
        soundEngine.playLimbBreak();
        soundEngine.triggerCrowdCheer(1.0);
        this.spawnBurst(victim.x, 0.3, victim.z, 30, 0xef4444);
        this.spawnImpactWave(victim.x, 0.06, victim.z, 0xef4444, 5.4, true);
        this.applyKO(attacker, victim, 'FACE STOMP FINISHER!');
        return;
      }
      const quarterDmg = Math.round(victim.maxHp * 0.25);
      victim.hp = Math.max(0, victim.hp - quarterDmg);
      attacker.damageDealt += quarterDmg;
      victim.hitFlash = 1.0;
      this.hitstopTimer = 0.07;
      this.shakeIntensity = 0.28;
      this.crowdHype = Math.min(1, this.crowdHype + 0.42);
      soundEngine.playHit(1.75, false);
      soundEngine.playKnockdown();
      soundEngine.triggerCrowdCheer(0.7);
      this.spawnBurst(victim.x, 0.9, victim.z, 20, 0xf59e0b);
      this.spawnImpactWave(victim.x, 0.06, victim.z, 0xf59e0b, 3.8, true);
      if (victim.hp <= 0) {
        this.applyKO(attacker, victim, 'BODY STOMP KO!');
      } else {
        if (victim.state !== 'downed') {
          victim.state = 'stunned';
          victim.stateTime = 0;
          victim.stateDuration = 0.34;
        }
        this.spawnCallout(victim.x, 1.95, victim.z, `-${quarterDmg} JUMP STRIKE!`, '#F59E0B', 'QUARTER HEALTH');
      }
      return;
    }

    // Standard melee doubling damage rule: 1 -> 2 -> 4 -> 8 -> 16 -> 32 -> 64
    const streakDmg = Math.min(64, Math.pow(2, victim.consecutiveHitsTaken));
    victim.consecutiveHitsTaken += 1;
    victim.hitStreakResetTimer = 2.8;

    if (streakDmg > attacker.highestStreakDamage) {
      attacker.highestStreakDamage = streakDmg;
    }

    const attackerStyleCfg = getFightStyleConfig(attacker.style);
    let isHeadshotKnockdown = false;
    let totalDamage = streakDmg;

    if (aimHead) {
      attacker.headshotsLanded += 1;
      victim.headshotCount += 1;
      victim.headshotResetTimer = 4.2;

      if (victim.headshotCount >= 2) {
        isHeadshotKnockdown = true;
        victim.headshotCount = 0;
        totalDamage = Math.max(25, streakDmg);
      }
      totalDamage = Math.max(1, Math.round(totalDamage * attackerStyleCfg.headshotBonus));
    }

    victim.hp = Math.max(0, victim.hp - totalDamage);
    attacker.damageDealt += totalDamage;
    victim.hitFlash = 1.0;

    const impactX = contactX ?? victim.x;
    const impactY = contactY ?? (aimHead ? 1.62 : 1.15);
    const impactZ = contactZ ?? victim.z;
    this.spawnBurst(
      impactX,
      impactY,
      impactZ,
      isHeadshotKnockdown ? 22 : 10 + victim.consecutiveHitsTaken * 2,
      aimHead ? 0xf59e0b : 0xef4444,
    );
    if (isHeadshotKnockdown || streakDmg >= 8 || victim.hp <= 0) {
      this.spawnImpactWave(
        impactX,
        victim.hp <= 0 ? 0.06 : impactY,
        impactZ,
        aimHead ? 0xf59e0b : 0xef4444,
        victim.hp <= 0 || isHeadshotKnockdown ? 4.4 : 2.8,
        victim.hp <= 0,
      );
    }

    const knockbackMult = attacker.style === 1 ? 1.25 : 1.0;

    if (victim.hp <= 0) {
      this.applyKO(attacker, victim, aimHead ? 'HEADSHOT KO!' : 'KNOCKOUT!');
    } else if (isHeadshotKnockdown) {
      victim.state = 'downed';
      victim.stateTime = 0;
      victim.downedTimer = 0;
      victim.vx = fwdX * 5.2 * knockbackMult;
      victim.vz = fwdZ * 5.2 * knockbackMult;
      this.hitstopTimer = 0.075;
      this.shakeIntensity = 0.28;
      this.crowdHype = Math.min(1, this.crowdHype + 0.55);
      soundEngine.playHit(1.8, true);
      soundEngine.playKnockdown();
      soundEngine.triggerCrowdCheer(0.8);
      this.spawnCallout(
        victim.x,
        1.95,
        victim.z,
        `-${totalDamage} KNOCKDOWN!`,
        '#F59E0B',
        '2x HEADSHOT · QUARTER HEALTH',
      );
    } else {
      victim.state = 'stunned';
      victim.stateTime = 0;
      victim.stateDuration = attacker.style === 1 ? 0.27 : 0.22;
      const basePush = isKick ? 4.4 : 2.5;
      victim.vx = fwdX * basePush * knockbackMult;
      victim.vz = fwdZ * basePush * knockbackMult;
      this.hitstopTimer = streakDmg >= 8 ? 0.055 : 0.03;
      this.shakeIntensity = Math.min(0.24, 0.06 + victim.consecutiveHitsTaken * 0.035);
      this.crowdHype = Math.min(1, this.crowdHype + 0.14);
      soundEngine.playHit((0.8 + victim.consecutiveHitsTaken * 0.22) * (attacker.style === 1 ? 1.15 : 1), aimHead);
      if (streakDmg >= 8) {
        soundEngine.triggerCrowdCheer(0.5);
      }
      const sub = aimHead
        ? attacker.style === 4
          ? 'KARATE PRECISION (1/2)'
          : 'HEADSHOT (1/2)'
        : victim.consecutiveHitsTaken > 1
          ? `${victim.consecutiveHitsTaken}x STREAK (2x DMG)`
          : undefined;
      this.spawnCallout(
        victim.x,
        1.9,
        victim.z,
        `-${totalDamage}`,
        aimHead ? '#F59E0B' : '#F8FAFC',
        sub,
      );
    }
  }

  private evaluateMeleeStrike(attacker: FighterActor): boolean {
    const styleCfg = getFightStyleConfig(attacker.style);
    const isKick = attacker.state === 'attack_kick';
    const isElbow = attacker.style === 1 && !isKick;
    const maxCenterDist = isElbow
      ? 1.44
      : (isKick ? 1.85 : 1.56) * styleCfg.reachMult;
    const minDot = attacker.style === 3 && isKick ? 0.05 : isKick ? 0.40 : 0.42;
    const fwdX = Math.sin(attacker.rotY);
    const fwdZ = Math.cos(attacker.rotY);

    const isLeft = attacker.state === 'attack_left';
    const baseZone = isKick ? 'rknee' : isLeft ? 'lelbow' : 'relbow';
    const tipZone = isKick ? 'rfoot' : isLeft ? 'lhand' : 'rhand';

    this.getFighterZoneWorldPos(attacker, baseZone, _ptElbow);
    this.getFighterZoneWorldPos(attacker, tipZone, _ptStrike);

    if (isElbow) {
      // Muay Thai slashing elbow + upper-to-mid forearm arc
      _ptStrikeTip.lerpVectors(_ptElbow, _ptStrike, 0.72);
    } else {
      // Extend along forearm/shin axis toward knuckle/instep impact surface
      _vec3.subVectors(_ptStrike, _ptElbow);
      const len = _vec3.length();
      if (len > 0.001) {
        _ptStrikeTip.copy(_ptStrike).addScaledVector(_vec3, (isKick ? 0.07 : 0.08) / len);
      } else {
        _ptStrikeTip.copy(_ptStrike);
      }
    }

    const primaryRadius = isElbow ? 0.36 : isKick ? 0.40 : 0.36;
    const primaryRadiusSq = primaryRadius * primaryRadius;
    const secondaryRadiusSq = 0.34 * 0.34;

    let anyHit = false;
    for (const victim of this.fighters) {
      if (
        victim.id === attacker.id ||
        victim.team === attacker.team ||
        victim.role === 'healer'
      ) {
        continue;
      }
      if (victim.state === 'ko' || victim.state === 'downed' || victim.state === 'jump_back') continue;

      const dx = victim.x - attacker.x;
      const dz = victim.z - attacker.z;
      const horizDist = Math.hypot(dx, dz);
      if (horizDist > maxCenterDist) continue;

      const dot = (dx * fwdX + dz * fwdZ) / Math.max(horizDist, 0.001);
      if (dot < minDot) continue;

      this.getFighterZoneWorldPos(victim, 'head', _ptHead);
      this.getFighterZoneWorldPos(victim, 'chest', _ptChest);
      this.getFighterZoneWorldPos(victim, 'hips', _ptHips);

      let landedHead = attacker.attackAimHead;
      let connected = false;

      if (attacker.attackAimHead) {
        _ptTargetTop.copy(_ptHead).setY(_ptHead.y + 0.11);
        _ptTargetBot.copy(_ptHead).setY(_ptHead.y - 0.14);
        const headDistSq = closestSegmentToSegmentSq(
          _ptElbow,
          _ptStrikeTip,
          _ptTargetTop,
          _ptTargetBot,
          _ptClosestLimb,
          _ptClosestBody,
        );
        if (headDistSq <= primaryRadiusSq) {
          connected = true;
          landedHead = true;
        } else {
          // If punch grazed upper chest/collarbone cleanly instead of head, register as a real body hit
          _ptTargetTop.copy(_ptChest).setY(_ptChest.y + 0.1);
          _ptTargetBot.copy(_ptHips).setY(_ptHips.y - 0.12);
          const bodyDistSq = closestSegmentToSegmentSq(
            _ptElbow,
            _ptStrikeTip,
            _ptTargetTop,
            _ptTargetBot,
            _ptClosestLimb,
            _ptClosestBody,
          );
          if (bodyDistSq <= secondaryRadiusSq) {
            connected = true;
            landedHead = false;
          }
        }
      } else {
        _ptTargetTop.copy(_ptChest).setY(_ptChest.y + 0.1);
        _ptTargetBot.copy(_ptHips).setY(_ptHips.y - (isKick ? 0.18 : 0.12));
        const bodyDistSq = closestSegmentToSegmentSq(
          _ptElbow,
          _ptStrikeTip,
          _ptTargetTop,
          _ptTargetBot,
          _ptClosestLimb,
          _ptClosestBody,
        );
        if (bodyDistSq <= primaryRadiusSq) {
          connected = true;
          landedHead = false;
        } else {
          _ptTargetTop.copy(_ptHead).setY(_ptHead.y + 0.1);
          _ptTargetBot.copy(_ptHead).setY(_ptHead.y - 0.14);
          const headDistSq = closestSegmentToSegmentSq(
            _ptElbow,
            _ptStrikeTip,
            _ptTargetTop,
            _ptTargetBot,
            _ptClosestLimb,
            _ptClosestBody,
          );
          if (headDistSq <= secondaryRadiusSq) {
            connected = true;
            landedHead = true;
          }
        }
      }

      if (!connected) continue;

      _ptContact.lerpVectors(_ptClosestBody, _ptClosestLimb, 0.25);

      const attackerIsLocalAuth = attacker.isPlayer || (!attacker.isRemoteHuman && this.pvpIsHost);
      const victimIsRemoteAuth = victim.isRemoteHuman || (!victim.isPlayer && !this.pvpIsHost);
      if (this.playMode === 'pvp' && attackerIsLocalAuth && victimIsRemoteAuth) {
        multiplayerClient.sendCombatEvent({
          type: 'hit',
          attackerSeat: attacker.seatIndex,
          targetSeat: victim.seatIndex,
          attackKind: isKick ? 'kick' : attacker.state === 'attack_left' ? 'left' : 'right',
          aimZone: landedHead ? 'head' : 'body',
        });
      }

      this.applyIncomingDamageOnVictim(
        attacker,
        victim,
        landedHead,
        isKick,
        false,
        false,
        _ptContact.x,
        _ptContact.y,
        _ptContact.z,
      );
      anyHit = true;
      if (!(attacker.style === 3 && isKick)) {
        return true;
      }
    }
    return anyHit;
  }

  private evaluateJumpLanding(attacker: FighterActor): void {
    for (const victim of this.fighters) {
      if (victim.id === attacker.id || victim.team === attacker.team) continue;
      if (victim.state === 'ko') continue;

      const dist = Math.hypot(victim.x - attacker.x, victim.z - attacker.z);
      if (dist > 2.2) continue;

      const isFace = victim.state === 'downed' && attacker.jumpAimHead;
      const attackerIsLocalAuth = attacker.isPlayer || (!attacker.isRemoteHuman && this.pvpIsHost);
      const victimIsRemoteAuth = victim.isRemoteHuman || (!victim.isPlayer && !this.pvpIsHost);
      if (this.playMode === 'pvp' && attackerIsLocalAuth && victimIsRemoteAuth) {
        multiplayerClient.sendCombatEvent({
          type: 'hit',
          attackerSeat: attacker.seatIndex,
          targetSeat: victim.seatIndex,
          attackKind: isFace ? 'jump_face' : 'jump_body',
          aimZone: isFace ? 'head' : 'body',
        });
      }

      this.applyIncomingDamageOnVictim(attacker, victim, isFace, false, true, isFace);
      return;
    }
  }

  private applyKO(attacker: FighterActor, victim: FighterActor, reason: string): void {
    victim.hp = 0;
    victim.state = 'ko';
    victim.stateTime = 0;
    victim.hitFlash = 1.0;
    attacker.kos += 1;

    this.hitstopTimer = 0.09;
    this.shakeIntensity = 0.38;
    this.crowdHype = 1.0;
    soundEngine.playKnockdown();
    soundEngine.playBell();
    soundEngine.triggerCrowdCheer(1.0);
    this.spawnCallout(victim.x, 1.95, victim.z, reason, '#EF4444', `${attacker.name} WINS CLASH`);
    this.forcePvpSyncNow();
  }

  private resolveFighterCollisions(): void {
    for (let i = 0; i < this.fighters.length; i++) {
      for (let j = i + 1; j < this.fighters.length; j++) {
        const a = this.fighters[i];
        const b = this.fighters[j];
        if (a.state === 'ko' || b.state === 'ko') continue;
        if (a.role === 'healer' || b.role === 'healer') continue;
        if (a.capturePartnerId === b.id) continue;
        if (a.state === 'jump_attack' || b.state === 'jump_attack') continue;

        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dz);
        const aLunging =
          a.state === 'attack_left' || a.state === 'attack_right' || a.state === 'attack_kick';
        const bLunging =
          b.state === 'attack_left' || b.state === 'attack_right' || b.state === 'attack_kick';
        const minDist = aLunging || bLunging ? 0.64 : 0.76;
        if (dist > 0.001 && dist < minDist) {
          const push = (minDist - dist) * 0.5;
          const nx = dx / dist;
          const nz = dz / dist;
          const aLocalAuth = a.isPlayer || (!a.isRemoteHuman && (this.playMode !== 'pvp' || this.pvpIsHost));
          const bLocalAuth = b.isPlayer || (!b.isRemoteHuman && (this.playMode !== 'pvp' || this.pvpIsHost));
          if (aLocalAuth) {
            a.x -= nx * push;
            a.z -= nz * push;
          }
          if (bLocalAuth) {
            b.x += nx * push;
            b.z += nz * push;
          }
        }
      }
    }
  }

  private findNearestEnemy(self: FighterActor): FighterActor | null {
    let best: FighterActor | null = null;
    let bestDist = Infinity;
    for (const f of this.fighters) {
      if (
        f.id === self.id ||
        f.team === self.team ||
        f.state === 'ko' ||
        f.role === 'healer'
      ) {
        continue;
      }
      const d = Math.hypot(f.x - self.x, f.z - self.z);
      if (d < bestDist) {
        bestDist = d;
        best = f;
      }
    }
    return best;
  }

  private findAimedEnemy(player: FighterActor): FighterActor | null {
    if (this.isFreeLook360Active()) {
      const fwdX = Math.sin(player.rotY);
      const fwdZ = Math.cos(player.rotY);
      let best: FighterActor | null = null;
      let bestScore = -Infinity;
      for (const f of this.fighters) {
        if (
          f.id === player.id ||
          f.team === player.team ||
          f.state === 'ko' ||
          f.role === 'healer'
        ) {
          continue;
        }
        const dx = f.x - player.x;
        const dz = f.z - player.z;
        const dist = Math.hypot(dx, dz);
        const dot = (dx * fwdX + dz * fwdZ) / Math.max(dist, 0.001);
        const score = dot * 3.0 - dist * 0.14;
        if (score > bestScore) {
          bestScore = score;
          best = f;
        }
      }
      return best;
    }

    let best: FighterActor | null = null;
    let bestScore = Infinity;
    for (const f of this.fighters) {
      if (
        f.id === player.id ||
        f.team === player.team ||
        f.state === 'ko' ||
        f.role === 'healer'
      ) {
        continue;
      }
      const distToMouse = Math.hypot(f.x - this.mouseWorldPoint.x, f.z - this.mouseWorldPoint.z);
      const distToPlayer = Math.hypot(f.x - player.x, f.z - player.z);
      const score = distToMouse * 0.72 + distToPlayer * 0.28;
      if (score < bestScore) {
        bestScore = score;
        best = f;
      }
    }
    return best;
  }

  private checkVictoryCondition(): void {
    const isTown = this.config.arena === 'town';
    const contenderPool = isTown
      ? this.fighters.filter((f) => f.role === 'master')
      : this.fighters;
    const alive = contenderPool.filter((f) => f.state !== 'ko');
    const aliveTeams = new Set(alive.map((f) => f.team));
    const controlled = this.fighters.find((f) => f.isPlayer);
    const playerMaster = isTown
      ? this.fighters.find((f) => f.id === (controlled?.ownerMasterId || 'p1'))
      : controlled;

    const playerMasterLost = isTown && playerMaster && playerMaster.state === 'ko';

    if (aliveTeams.size <= 1 || playerMasterLost) {
      this.sampleReplayFrame();
      this.matchEnded = true;
      this.phase = 'gameover';
      this.exitPointerLockSafe();
      this.syncFirstPersonVisibility();

      const champ = playerMasterLost
        ? alive.find((f) => f.team !== playerMaster?.team) ?? alive[0] ?? contenderPool[0]
        : alive[0] ?? contenderPool[0];
      const winningTeam = champ ? champ.team : -1;
      const didPlayerWin = playerMasterLost
        ? false
        : playerMaster
          ? winningTeam === playerMaster.team
          : false;
      this.playerWon = this.playMode === 'spectate_live' ? null : didPlayerWin;

      this.winnerFlagUrl = champ?.flagImageUrl || '';
      this.winnerCountryCode = champ?.countryCode || 'US';
      this.winnerUid = champ?.uid || '';
      this.winnerEntranceSongTitle = champ?.entranceSongTitle || 'Arkan Arena Walkout';

      if (isTown) {
        if (this.config.mode === '2v2') {
          const alliedAlive = alive.some((m) => playerMaster && m.team === playerMaster.team);
          this.winnerText = didPlayerWin
            ? 'ALLIANCE VICTORY'
            : playerMasterLost && alliedAlive
              ? 'YOUR DOJO FELL'
              : 'ALLIANCE DEFEATED';
          this.winnerReason = didPlayerWin
            ? 'Your two Dojos defeated both rival Dojos across The Town.'
            : playerMasterLost && alliedAlive
              ? 'Your Dojo Master was knocked out — defend the Master to hold The Town.'
              : 'Both allied Dojo Masters fell to the rival Dojo alliance.';
        } else {
          this.winnerText = didPlayerWin ? 'TOWN CONQUERED' : 'DOJO MASTER DEFEATED';
          this.winnerReason = didPlayerWin
            ? 'Every rival Dojo Master has fallen across The Town.'
            : 'Your Dojo Master was knocked out — defend the Master to hold The Town.';
        }
      } else if (this.config.mode === '2v2') {
        this.winnerText =
          this.playMode === 'spectate_live'
            ? `TEAM ${winningTeam + 1} WINS`
            : didPlayerWin
              ? 'YOUR TEAM WINS'
              : 'OPPONENT TEAM WINS';
        this.winnerReason = `${champ?.name ?? 'Champions'} dominated the 2v2 ring brawl.`;
      } else if (this.config.mode === 'ffa') {
        this.winnerText =
          didPlayerWin && this.playMode !== 'spectate_live'
            ? 'CHAMPION OF THE ARENA'
            : `${champ ? champ.name.toUpperCase() : 'RIVAL'} WINS FFA`;
        this.winnerReason = 'Last martial artist standing out of 4 fighters.';
      } else {
        this.winnerText =
          this.playMode === 'spectate_live'
            ? `${champ?.name.toUpperCase() ?? 'CHAMPION'} WINS`
            : didPlayerWin
              ? 'VICTORY'
              : 'KNOCKED OUT';
        this.winnerReason = `${champ?.name ?? 'Champion'} (${champ?.countryCode ?? 'US'}) claimed the arena.`;
      }

      if (champ) {
        this.arenaBuild?.setFighterFlags([
          {
            countryCode: champ.countryCode,
            fighterName: champ.name,
            flagImageUrl: champ.flagImageUrl,
            portraitUrl: champ.portraitUrl,
          },
          {
            countryCode: champ.countryCode,
            fighterName: `${champ.name} WINS`,
            flagImageUrl: champ.flagImageUrl,
            portraitUrl: champ.portraitUrl,
          },
        ]);
        soundEngine.playEntranceMusic(champ.entranceSongUrl, champ.entranceSongTitle, 7000);
      }

      if (this.playMode === 'pvp') {
        multiplayerClient.sendMatchFinish(this.winnerText, this.winnerReason);
      }

      // Keep Firestore RecordedMatch.participants strictly within 2..4 Masters!
      const participants: RecordedParticipant[] = contenderPool.slice(0, 4).map((f) => ({
        id: f.id,
        uid: f.uid,
        name: f.name,
        countryCode: f.countryCode,
        characterId: f.characterId,
        styleId: f.style,
        team: f.team,
        flagImageUrl: f.flagImageUrl,
        entranceSongTitle: f.entranceSongTitle,
      }));

      this.emitHud();
      this.callbacks.onMatchEnd({
        playMode: this.playMode,
        playerWon: didPlayerWin,
        winnerText: this.winnerText,
        winnerReason: this.winnerReason,
        winnerName: champ?.name ?? 'Champion',
        winnerCountry: champ?.countryCode ?? 'US',
        winnerCharacter: champ?.characterId ?? 'middle_eastern',
        winnerFlagUrl: champ?.flagImageUrl ?? '',
        arena: this.config.arena,
        mode: this.config.mode,
        durationSec: Math.round(this.matchTime),
        participants,
        replayFrames: [...this.recordedFrames],
        playerStats: {
          kos: playerMaster?.kos ?? 0,
          damageDealt: playerMaster?.damageDealt ?? 0,
          headshotsLanded: playerMaster?.headshotsLanded ?? 0,
          limbsBroken: playerMaster?.limbsBroken ?? 0,
          faceStompFinishers: playerMaster?.faceStompFinishers ?? 0,
          highestStreakDamage: playerMaster?.highestStreakDamage ?? 0,
        },
      });
    }
  }

  private updateCamera(dt: number): void {
    const player = this.fighters.find((f) => f.isPlayer);

    if (
      this.cameraMode === 'fps' &&
      player &&
      this.phase === 'playing' &&
      (this.playMode === 'solo' || this.playMode === 'pvp')
    ) {
      let targetEyeY = 1.64 + player.jumpY;
      let targetPitchOverride: number | null = null;
      let targetRoll = 0;

      if (player.state === 'downed' || player.state === 'ko') {
        targetEyeY = 0.3;
        targetPitchOverride = 0.42;
        targetRoll = 0.14;
      } else if (player.state === 'block') {
        const blockMoveMag = Math.hypot(player.vx, player.vz);
        targetEyeY = 1.52 + (blockMoveMag > 0.35 ? Math.abs(Math.sin(this.elapsedTime * 8.4)) * 0.022 : 0);
      } else if (player.state === 'jump_attack') {
        targetPitchOverride = -0.35;
      } else if (player.state === 'move' || player.state === 'run') {
        const bobFreq = player.state === 'run' ? 13.0 : 8.4;
        const bobAmp = player.state === 'run' ? 0.065 : 0.032;
        targetEyeY += Math.abs(Math.sin(this.elapsedTime * bobFreq)) * bobAmp;
      }

      this.fpsEyeY = THREE.MathUtils.damp(this.fpsEyeY, targetEyeY, 14, dt);
      this.fpsRoll = THREE.MathUtils.damp(this.fpsRoll, targetRoll, 10, dt);

      const activePitch =
        targetPitchOverride !== null
          ? THREE.MathUtils.damp(this.fpsPitch, targetPitchOverride, 7, dt)
          : this.fpsPitch;
      if (targetPitchOverride !== null) {
        this.fpsPitch = activePitch;
      }

      const shakeX = (Math.random() - 0.5) * this.shakeIntensity;
      const shakeY = (Math.random() - 0.5) * this.shakeIntensity;

      const fwdOffset = player.state === 'downed' || player.state === 'ko' ? -0.4 : 0.12;
      this.camera.position.set(
        player.x + Math.sin(player.rotY) * fwdOffset + shakeX,
        this.fpsEyeY + shakeY,
        player.z + Math.cos(player.rotY) * fwdOffset,
      );

      this.camera.rotation.set(this.fpsPitch, player.rotY + Math.PI, this.fpsRoll, 'YXZ');
      return;
    }

    // Mobile 3rd-Person 360° Centered Chase Camera (reticle dead-ahead along fighter forward axis)
    if (
      this.cameraMode === 'third' &&
      this.mobileCameraMode &&
      player &&
      this.phase === 'playing' &&
      (this.playMode === 'solo' || this.playMode === 'pvp')
    ) {
      const fwdX = Math.sin(player.rotY);
      const fwdZ = Math.cos(player.rotY);

      const arenaCfg = getArenaConfig(this.config.arena);
      const camLimit = arenaCfg.radius + 1.3;
      const camDist = 4.05;
      const camHeight = THREE.MathUtils.clamp(
        2.28 + player.jumpY - Math.sin(this.fpsPitch) * 1.65,
        0.95,
        4.45,
      );

      let targetCamX = player.x - fwdX * camDist;
      let targetCamZ = player.z - fwdZ * camDist;
      targetCamX = THREE.MathUtils.clamp(targetCamX, -camLimit, camLimit);
      targetCamZ = THREE.MathUtils.clamp(targetCamZ, -camLimit, camLimit);

      _vec3.set(targetCamX, camHeight, targetCamZ);

      const lookDist = 9.0;
      const lookY = THREE.MathUtils.clamp(
        1.52 + player.jumpY + Math.sin(this.fpsPitch) * 5.8,
        0.15,
        5.2,
      );
      _vec3B.set(player.x + fwdX * lookDist, lookY, player.z + fwdZ * lookDist);

      const camSmooth = 1 - Math.exp(-16 * dt);
      const lookSmooth = 1 - Math.exp(-20 * dt);
      this.camPos.lerp(_vec3, camSmooth);
      this.camLookAt.lerp(_vec3B, lookSmooth);

      const shakeX = (Math.random() - 0.5) * this.shakeIntensity;
      const shakeY = (Math.random() - 0.5) * this.shakeIntensity;
      this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
      this.camera.lookAt(this.camLookAt);
      return;
    }

    // In The Town, third-person camera tightly follows the active controlled unit (never zooms out 60m)
    if (
      this.config.arena === 'town' &&
      player &&
      this.phase === 'playing' &&
      (this.playMode === 'solo' || this.playMode === 'pvp')
    ) {
      const nearestEnemy = this.findNearestEnemy(player);
      const focusX = nearestEnemy && Math.hypot(nearestEnemy.x - player.x, nearestEnemy.z - player.z) < 7.5
        ? player.x * 0.72 + nearestEnemy.x * 0.28
        : player.x;
      const focusZ = nearestEnemy && Math.hypot(nearestEnemy.x - player.x, nearestEnemy.z - player.z) < 7.5
        ? player.z * 0.72 + nearestEnemy.z * 0.28
        : player.z;
      _vec3.set(player.x, 6.2, player.z + 9.2);
      _vec3B.set(focusX, 1.25, focusZ);
      const camSmooth = 1 - Math.exp(-9 * dt);
      const lookSmooth = 1 - Math.exp(-12 * dt);
      this.camPos.lerp(_vec3, camSmooth);
      this.camLookAt.lerp(_vec3B, lookSmooth);
      const shakeX = (Math.random() - 0.5) * this.shakeIntensity;
      const shakeY = (Math.random() - 0.5) * this.shakeIntensity;
      this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
      this.camera.lookAt(this.camLookAt);
      return;
    }

    // Broadcast Spectator / Replay / Third-Person / Game Over camera
    const active = this.fighters.filter((f) => f.state !== 'ko');
    const list = active.length > 0 ? active : this.fighters;

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const f of list) {
      if (f.x < minX) minX = f.x;
      if (f.x > maxX) maxX = f.x;
      if (f.z < minZ) minZ = f.z;
      if (f.z > maxZ) maxZ = f.z;
    }

    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const spread = Math.max(maxX - minX, maxZ - minZ, 4.2);

    const desiredDist = THREE.MathUtils.clamp(6.8 + spread * 0.85, 8.8, 17.2);
    const desiredHeight = THREE.MathUtils.clamp(4.4 + spread * 0.4, 5.0, 10.2);

    if (this.playMode === 'spectate_live' || this.playMode === 'replay') {
      const orbitAngle = this.elapsedTime * 0.22;
      _vec3.set(
        cx + Math.sin(orbitAngle) * desiredDist,
        desiredHeight,
        cz + Math.cos(orbitAngle) * desiredDist,
      );
    } else {
      _vec3.set(cx, desiredHeight, cz + desiredDist);
    }
    _vec3B.set(cx, 1.15, cz);

    const smooth = 1 - Math.exp(-5.5 * dt);
    this.camPos.lerp(_vec3, smooth);
    this.camLookAt.lerp(_vec3B, smooth);

    const shakeX = (Math.random() - 0.5) * this.shakeIntensity;
    const shakeY = (Math.random() - 0.5) * this.shakeIntensity;
    this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
    this.camera.lookAt(this.camLookAt);
  }

  private spawnBurst(x: number, y: number, z: number, count: number, colorHex: number): void {
    let spawned = 0;
    for (let i = 0; i < MAX_PARTICLES && spawned < count; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.x = x;
        p.y = y;
        p.z = z;
        const a = Math.random() * Math.PI * 2;
        const spd = 2.2 + Math.random() * 5.2;
        p.vx = Math.cos(a) * spd;
        p.vy = 1.6 + Math.random() * 4.5;
        p.vz = Math.sin(a) * spd;
        p.life = 0;
        p.maxLife = 0.28 + Math.random() * 0.28;
        p.scale = 0.7 + Math.random() * 0.9;
        p.colorHex = colorHex;
        _color.setHex(colorHex);
        this.particleMesh.setColorAt(i, _color);
        spawned++;
      }
    }
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private updateParticles(dt: number): void {
    let dirty = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      dirty = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _dummy.position.set(0, -50, 0);
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.vy -= 14 * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.05, p.y + p.vy * dt);
      p.z += p.vz * dt;
      const frac = 1 - p.life / p.maxLife;
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(p.life * 8, p.life * 6, 0);
      _dummy.scale.setScalar(p.scale * frac);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (dirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private spawnImpactWave(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    maxScale: number,
    horizontal: boolean,
  ): void {
    for (let i = 0; i < this.impactWaves.length; i++) {
      const w = this.impactWaves[i];
      if (!w.active) {
        w.active = true;
        w.life = 0;
        w.maxLife = horizontal ? 0.34 : 0.25;
        w.maxScale = maxScale;
        w.mat.color.setHex(colorHex);
        w.mat.opacity = 0.88;
        w.mesh.position.set(x, y, z);
        if (horizontal) {
          w.mesh.rotation.set(-Math.PI / 2, 0, 0);
        } else {
          w.mesh.lookAt(this.camera.position);
        }
        w.mesh.scale.setScalar(0.35);
        w.mesh.visible = true;
        return;
      }
    }
  }

  private updateImpactWaves(dt: number): void {
    for (let i = 0; i < this.impactWaves.length; i++) {
      const w = this.impactWaves[i];
      if (!w.active) continue;
      w.life += dt;
      const t = w.life / w.maxLife;
      if (t >= 1) {
        w.active = false;
        w.mesh.visible = false;
        continue;
      }
      const ease = 1 - Math.pow(1 - t, 3);
      w.mesh.scale.setScalar(0.4 + ease * w.maxScale);
      w.mat.opacity = (1 - t) * 0.85;
    }
  }

  private spawnCallout(
    worldX: number,
    worldY: number,
    worldZ: number,
    text: string,
    color: string,
    subtext?: string,
  ): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    _projVec.set(worldX, worldY, worldZ).project(this.camera);
    let screenX = (_projVec.x * 0.5 + 0.5) * w;
    let screenY = (-_projVec.y * 0.5 + 0.5) * h;

    if (_projVec.z > 1) {
      screenX = w * 0.5;
      screenY = h * 0.34;
    }

    screenX = THREE.MathUtils.clamp(screenX, 130, w - 130);
    screenY = THREE.MathUtils.clamp(screenY, 110, h - 140);

    this.callouts.push({
      id: this.nextCalloutId++,
      text,
      subtext,
      color,
      screenX,
      screenY,
      createdAt: performance.now(),
    });
    if (this.callouts.length > 6) {
      this.callouts.shift();
    }
  }

  private emitHud(): void {
    const player = this.fighters.find((f) => f.isPlayer);
    const aimed = player ? this.findAimedEnemy(player) : null;

    let captureBanner: MatchHUDState['captureBanner'] = null;
    if (player && player.state === 'capturing') {
      const other = this.fighters.find((f) => f.id === player.capturePartnerId);
      captureBanner = {
        role: 'capturer',
        timeLeft: player.captureTimer,
        limb: player.capturedPart ?? 'arm',
        otherName: other?.name ?? 'Opponent',
      };
    } else if (player && player.state === 'captured') {
      const other = this.fighters.find((f) => f.id === player.capturePartnerId);
      captureBanner = {
        role: 'captured',
        timeLeft: player.captureTimer,
        limb: player.capturedPart ?? 'arm',
        otherName: other?.name ?? 'Opponent',
      };
    }

    const hudFighters: FighterHUDState[] = this.fighters.map((f) => ({
      id: f.id,
      uid: f.uid,
      characterId: f.characterId,
      name: f.name,
      origin: f.origin,
      countryCode: f.countryCode,
      flagImageUrl: f.flagImageUrl,
      entranceSongUrl: f.entranceSongUrl,
      entranceSongTitle: f.entranceSongTitle,
      portraitUrl: f.portraitUrl,
      isPlayer: f.isPlayer,
      team: f.team,
      hp: Math.ceil(f.hp),
      maxHp: f.maxHp,
      style: f.style,
      state: f.state,
      consecutiveHitsTaken: f.consecutiveHitsTaken,
      headshotCount: f.headshotCount,
      isRunning: f.isRunning,
      isBlocking: f.isBlocking || f.state === 'block',
      isDowned: f.state === 'downed',
      isKO: f.state === 'ko',
      captureTimer: f.captureTimer,
      capturedPart: f.capturedPart,
      kos: f.kos,
      damageDealt: Math.round(f.damageDealt),
      headshotsLanded: f.headshotsLanded,
      limbsBroken: f.limbsBroken,
      role: f.role,
      ownerMasterId: f.ownerMasterId,
      isControlled: f.isPlayer,
      isHealing: Boolean(f.isHealing),
    }));

    let townHud: TownHUDState | undefined;
    if (this.config.arena === 'town') {
      const ownerMasterId = player?.ownerMasterId || 'p1';
      const playerMaster = this.fighters.find((f) => f.id === ownerMasterId);
      const pTeam = playerMaster?.team ?? 0;
      const cornerUnits: TownUnitSummary[] = this.fighters
        .filter((f) => f.ownerMasterId === ownerMasterId && f.role !== 'healer')
        .map((f) => ({
          id: f.id,
          label: f.unitLabel,
          role: f.role,
          hp: Math.ceil(f.hp),
          maxHp: f.maxHp,
          isKO: f.state === 'ko',
          isControlled: f.isPlayer,
          isHealing: Boolean(f.isHealing),
          switchable:
            f.state !== 'ko' &&
            (f.role === 'master' || f.role === 'attacker' || f.role === 'defender'),
        }));

      const allMasters = this.fighters.filter((f) => f.role === 'master');
      const minimapUnits: TownMinimapUnit[] = this.fighters.map((f) => {
        const ch = getCharacterConfig(f.characterId);
        return {
          id: f.id,
          x: f.x,
          z: f.z,
          team: f.team,
          role: f.role,
          isControlled: f.isPlayer,
          isPlayerTeam: f.team === pTeam,
          isKO: f.state === 'ko',
          colorHex: f.role === 'healer' ? '#10B981' : `#${ch.pantsColor.toString(16).padStart(6, '0')}`,
        };
      });

      townHud = {
        radius: 30,
        controlledUnitId: player?.id ?? '',
        controlledRole: player?.role ?? 'master',
        controlledLabel: player?.unitLabel ?? 'Master',
        isHealing: Boolean(player?.isHealing),
        playerCornerUnits: cornerUnits,
        mastersAlive: allMasters.filter((m) => m.state !== 'ko').length,
        alliedMastersAlive: allMasters.filter((m) => m.team === pTeam && m.state !== 'ko').length,
        enemyMastersAlive: allMasters.filter((m) => m.team !== pTeam && m.state !== 'ko').length,
        isTeamWar: this.config.mode === '2v2',
        minimapUnits,
        corners: TOWN_CORNERS.map((c) => {
          const masterInCorner = allMasters.find((m) => m.cornerIndex === c.index);
          const colorHex = masterInCorner
            ? `#${getCharacterConfig(masterInCorner.characterId).pantsColor.toString(16).padStart(6, '0')}`
            : '#64748b';
          const cornerTeam = masterInCorner ? masterInCorner.team : -1;
          return {
            index: c.index,
            label: c.label,
            team: cornerTeam,
            isPlayerTeam: cornerTeam === pTeam,
            dojoX: c.dojoCenter.x,
            dojoZ: c.dojoCenter.z,
            hospitalX: c.hospitalCenter.x,
            hospitalZ: c.hospitalCenter.z,
            colorHex,
          };
        }),
      };
    }

    const replayMaxT =
      this.activeReplay?.replayFrames[this.activeReplay.replayFrames.length - 1]?.t ?? 0;

    this.callbacks.onHudUpdate({
      playMode: this.playMode,
      difficulty: this.playMode === 'solo' ? this.getActiveAiDifficulty() : undefined,
      fighters: hudFighters,
      cameraMode: this.cameraMode,
      pointerLocked: this.pointerLocked,
      playerAimZone: this.playerAimZone,
      aimScreenX: this.mouseScreen.x,
      aimScreenY: this.mouseScreen.y,
      lockedTargetName: aimed ? aimed.name : null,
      lockedTargetDowned: aimed ? aimed.state === 'downed' : false,
      matchTime: this.matchTime,
      crowdHype: this.crowdHype,
      captureBanner,
      callouts: [...this.callouts],
      winnerText: this.winnerText,
      winnerReason: this.winnerReason,
      winnerFlagUrl: this.winnerFlagUrl,
      winnerCountryCode: this.winnerCountryCode,
      winnerUid: this.winnerUid,
      winnerEntranceSongTitle: this.winnerEntranceSongTitle,
      playerWon: this.playerWon,
      town: townHud,
      replayProgress:
        this.playMode === 'replay'
          ? {
              currentTime: this.replayTime,
              duration: replayMaxT,
              paused: this.replayPaused,
              speed: this.replaySpeed,
            }
          : undefined,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.exitPointerLockSafe();
    this.unbindEvents();
    soundEngine.stopEntranceMusic();

    if (this.arenaBuild) {
      this.arenaBuild.dispose();
    }
    this.fighters.forEach((f) => f.rig.dispose());
    if (this.fpRig) {
      this.camera.remove(this.fpRig.root);
      this.fpRig.dispose();
    }
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    if (this.impactWaves.length > 0) {
      this.impactWaves[0].mesh.geometry.dispose();
      this.impactWaves.forEach((w) => {
        this.scene.remove(w.mesh);
        w.mat.dispose();
      });
    }
    this.aimRingMesh.geometry.dispose();
    (this.aimRingMesh.material as THREE.Material).dispose();
    this.shadowTexture.dispose();
    this.envTexture?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
