// The only file that imports three. It reads the model, the layout and styleOf; it never writes
// the model. Five form meshes, one solid LineSegments (links and the clear links' bar-ends), one
// dashed LineSegments, one arrowhead InstancedMesh, one Points, one halo, one after-mark
// InstancedMesh, one ground-mark Mesh (Build: the waits' drain arcs and the loop rings), one pin
// marker (Explore) or one grid (Build), one rubber band: 14 draw calls. items.html adds its toys (one clone of a
// GLB per skinned mark, TOY_CAP at most, a draw per mesh), one status-disc InstancedMesh and one glyph Points.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import agentGlb from './assets/models/agent.glb' with { type: 'file' };
import alertGlb from './assets/models/alert.glb' with { type: 'file' };
import authGlb from './assets/models/auth.glb' with { type: 'file' };
import branchGlb from './assets/models/branch.glb' with { type: 'file' };
import chatGlb from './assets/models/chat.glb' with { type: 'file' };
import clockGlb from './assets/models/clock.glb' with { type: 'file' };
import databaseGlb from './assets/models/database.glb' with { type: 'file' };
import issueGlb from './assets/models/issue.glb' with { type: 'file' };
import notifyGlb from './assets/models/notify.glb' with { type: 'file' };
import personGlb from './assets/models/person.glb' with { type: 'file' };
import podGlb from './assets/models/pod.glb' with { type: 'file' };
import queueGlb from './assets/models/queue.glb' with { type: 'file' };
import serverGlb from './assets/models/server.glb' with { type: 'file' };
import timerGlb from './assets/models/timer.glb' with { type: 'file' };
import verdictGlb from './assets/models/verdict.glb' with { type: 'file' };
import { afterMarkVisible, clampChange, MIN_CHANGE_MS, type Shown } from './channels';
import type { LayoutAuthority, Point } from './layout';
import { loopsOf, waitHolds } from './marks';
import { type LinkKind, type Model, THING_CAP } from './model';
import { type ItemDraw, type NodeState, slotOf } from './present';
import { DELAY_RULES } from './rules';
import { FORM_OF, type Form, type Mode, type SimInfo, type StyleState, styleOf } from './style';
import {
  AFTER_MARK_COLOUR,
  BACKGROUND,
  GLYPH_ICON,
  HALO_COLOUR,
  ICONS,
  type IconId,
  LINK_ARROW,
  LINK_DIMMED,
  LINK_NEUTRAL,
  LINK_TEXTURE,
  NEUTRAL_LIT,
  NEUTRAL_UNLIT,
  NODE_STATE_HUE,
  SANDBOX_THEME,
  STATUS_GLYPH,
  STATUS_HUE,
  TIMER_TRACK,
} from './theme';
import { type Hop, keyColour, type Replay, waitProgress } from './tokens';

const FORMS: readonly Form[] = ['orb', 'cube', 'slab', 'spike', 'ring'];
const ARC_SEGMENTS = 8;
const GRID_SIZE = 120;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const ARC_SWEEP = 1.5 * Math.PI; // a drain arc is 270°, open to one side: never a ring
const FRAME_PITCH = (58 * Math.PI) / 180; // frameAll's camera elevation
const PHONE_PITCH = (68 * Math.PI) / 180; // items.html's phone (portrait): steeper, rows further apart
const PHONE_PITCH_MAX = (82 * Math.PI) / 180; // frameAll's steepest phone view, still not straight down
const PHONE_PITCH_STEP = (2 * Math.PI) / 180;
const FRAME_PAD = 5; // world units around the box frameAll fits
const BAR_HALF = 0.9; // half the width of a clear link's bar-end
const PULSE_MS = 300; // how long a thing swells once after its token arrives
const PULSE_GROW = 0.25; // how much it swells, at the peak
const PARK_SHIFT = 2.4; // world units a parked token waits out from its wait's centre
/** A group's plate (setGroups): world units round each member's arc, its corners' radius and their segments. */
const PLATE_PAD = 0.9;
const PLATE_CORNER = 1.2;
const PLATE_ARC = 4;
export const TOKEN_SIZE = 4; // world units: the token is the hero, bigger than a link is thick
const REPLAY_TOKEN_SIZE = 2.4; // world units: the old `/` page's replay tokens, under the marks
// Items at a node sit on it, stacked (Mini Metro queues its passengers at their station): at most STACK_SHOWN
// tokens, a screen-up step apart at the node's right shoulder; the rest are counted by the page's "+N" chip.
const STACK_SHOWN = 2;
const STACK_SIDE = 1.9; // world units from the node's centre to its stack, along the screen's right
const STACK_STEP = 1.4; // world units between two stacked tokens, along the screen's up
const ORBIT_SPEED = 0.35; // OrbitControls' rotateSpeed on items.html: a 240 px drag turns about a quarter as far
const POLAR_MIN = 0.15; // radians from straight down: the camera never flips over the top
const POLAR_MAX = (80 * Math.PI) / 180; // nor sinks under the ground plane
const CHAIN_DIM = 0.3; // the opacity of a mark off a lit why-chain
const TOKEN_CAP = THING_CAP * 4; // the most tokens one replay can draw
// Toys (theme.ts ICONS): a skinned mark's 3D model, TOY_SIZE world units at its largest (forms are 1.5 to 2.2 wide; a
// token is 4), standing on the ground (TOY_GROUND under the mark's centre, where a timer's arc lies).
const TOY_URL: Readonly<Record<string, string>> = {
  'agent.glb': agentGlb,
  'alert.glb': alertGlb,
  'auth.glb': authGlb,
  'branch.glb': branchGlb,
  'chat.glb': chatGlb,
  'clock.glb': clockGlb,
  'database.glb': databaseGlb,
  'issue.glb': issueGlb,
  'notify.glb': notifyGlb,
  'person.glb': personGlb,
  'pod.glb': podGlb,
  'queue.glb': queueGlb,
  'server.glb': serverGlb,
  'timer.glb': timerGlb,
  'verdict.glb': verdictGlb,
};
export const TOY_CAP = 30; // the triangle budget: at most 870 each, 30 on screen
const TOY_SIZE = 3.2;
const TOY_GROUND = -0.9;
const TOY_MIN_PX = 34; // CSS px: a zoomed-out phone (412 px wide) still reads a toy, never a speck
const TOY_MUTE = 0.85; // how far a toy's colours go to grey (lightness kept): hue is status's
const TOY_LIFT = 0.18; // then how far toward white: still muted, but light enough that the shapes read
const TOY_PHONE = 1.4; // items.html's phone draws toys this much larger, never past TOY_ROOM of the gap to a neighbour
const TOY_ROOM = 0.8;
const TOY_TURN_PER_S = 1.5; // the rate a toy turns toward the camera's yaw: about 2 s to settle, never a snap
const TOY_DISC_R = 1.55; // a toy's status disc: a soft filled disc under it (a timer's is an open arc, never filled)
const TOY_DISC_ALPHA = 0.55;
// The disc's glyphs: every state and status glyph (theme.ts GLYPH_ICON keys), one atlas cell each.
const RING_GLYPHS = ['✓', '✕', '⧗', '–', '◆', '▶'] as const;
const GLYPH_GRID = 4;
const GLYPH_CELL = 64;
const GLYPH_SIZE = 1.5; // world units
const GLYPH_MIN_PX = 18;

/** A toy kind's template: its root, and its size at scale 1 (r: its half-width on the ground, h: its height). */
interface Template {
  root: THREE.Object3D;
  r: number;
  h: number;
}

interface Toy {
  root: THREE.Object3D;
  /** Its own materials and their colours as loaded: a dimmed toy is its colours times its dim. */
  mats: { m: THREE.MeshStandardMaterial; base: THREE.Color }[];
  yaw: number;
  dim: number;
  r: number;
  h: number;
  /** The largest scale it may take on a phone (TOY_ROOM of the gap to its nearest neighbour): set per layout. */
  room: number;
}

/** A toy kind's template: scaled to TOY_SIZE at its largest, centred on x and z, its lowest point at y = 0. */
function toyTemplate(model: THREE.Object3D): Template {
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model, true);
  const size = box.getSize(new THREE.Vector3());
  const k = TOY_SIZE / Math.max(size.x, size.y, size.z, 1e-6);
  model.scale.multiplyScalar(k);
  model.position.set((-(box.min.x + box.max.x) / 2) * k, -box.min.y * k, (-(box.min.z + box.max.z) / 2) * k);
  const root = new THREE.Group();
  root.add(model);
  // The half-diagonal on the ground: the toy turns, so any yaw stays inside it.
  return { root, r: (Math.hypot(size.x, size.z) * k) / 2, h: size.y * k };
}

export interface SpikeRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  setWorld(model: Model, layout: LayoutAuthority): void;
  setMode(mode: Mode): void;
  setSim(sim: SimInfo | null): void;
  /**
   * Replays one step's causal chain from now: each hop travels its link at its slot, `hopMs` long,
   * and a thing that rose lights (and pulses once) when its token arrives. `hopMs` 0 draws no tokens
   * and lights everything at once (max speed, and reduced motion).
   */
  setReplay(replay: Replay, hopMs: number): void;
  /** Updates the tick fraction only, so an event token travels between ticks. */
  setFrac(frac: number): void;
  /** The items-first tokens (world.ts drawItems), drawn in the same Points as the replay's. */
  setItems(items: readonly ItemDraw[]): void;
  /**
   * The items-first node states (world.ts nodeStates) and wait fills (waitFill). While set, a state's
   * hue replaces the sim's status hue, and a wait's fill replaces its drain-arc progress.
   */
  setNodeStates(states: Readonly<Record<string, NodeState>>, fill: Readonly<Record<string, number>>): void;
  /**
   * Links drawn in the halo colour, as a selected link is, and every other link dimmed (items.html: the links a
   * why-chain walked); an empty set draws them all as before.
   */
  setLitLinks(ids: ReadonlySet<string>): void;
  /** items.html on a phone: the marks whose timer arc is not drawn (an idle timer, nothing happening there). */
  setQuiet(ids: ReadonlySet<string>): void;
  /**
   * items.html on a phone: marks folded into another (its badge stands for them). A folded mark is drawn nowhere: no
   * form, toy, disc, link, arc or pick, and markBox and screenOf return null. frameAll fits every mark, folded or
   * not, so a fold opening or closing never moves the camera.
   */
  setFolded(ids: ReadonlySet<string>): void;
  /**
   * items.html: groups of marks that serve one place (a machine: its slot, its timers, its switch), each drawn on one
   * faint plate under its parts. Folded marks are left out of a plate's extent; a drag or a refresh redraws it.
   */
  setGroups(groups: readonly (readonly string[])[]): void;
  /**
   * The screen point under group i's plate where its name hangs: the middle of its edge nearest the screen's bottom;
   * null when it is empty or behind the camera.
   */
  groupAnchor(i: number, out?: { x: number; y: number }): { x: number; y: number } | null;
  /** items.html: a mark's toy (theme.ts skinOf) by mark id; a mark in it draws its toy, once loaded, not its form. */
  setSkins(skins: Readonly<Record<string, IconId>>): void;
  /**
   * items.html: called with the marks that draw a toy now, each time that set changes (a toy lands or goes). The one
   * source of truth for "this mark is a toy": a skin that never loads (or past TOY_CAP) keeps its form.
   */
  onToys(cb: (ids: ReadonlySet<string>) => void): void;
  /**
   * The screen box of a mark as drawn: its toy at the scale frame() gives it, else its form. Written into `out` when
   * given (no allocation per frame); null behind the camera.
   */
  markBox(id: string, out?: Box): Box | null;
  /** A drag moved this mark: only its links, its timer arc and the toys' room follow, in place (no rebuild). */
  moveMark(id: string): void;
  frame(elapsed: number): void;
  resize(): void;
  /** Fits the camera to the bounding box of the things in the current world. */
  frameAll(): void;
  /** Turns the camera round its target by these angles (radians), within the polar limits: the keyboard's orbit. */
  orbit(dTheta: number, dPhi: number): void;
  /** The screen point a thing's card hangs from, or null when it is behind the camera. */
  screenOf(id: string): { x: number; y: number; depth: number } | null;
  /**
   * The screen direction (a unit vector) from a thing toward the camera along the ground: the trace of its sight line
   * on the map, the side where a label would stand between the eye and the thing. Null behind the camera or looking
   * straight down (the sight line is then a point).
   */
  sightOf(id: string): { x: number; y: number } | null;
  /** The screen point of an items-first token (where setItems draws it), or null when it is not drawn. */
  /** Writes into `out` when given (no allocation per frame). */
  screenOfItem(item: ItemDraw, out?: { x: number; y: number }): { x: number; y: number } | null;
  drawCalls(): number;
  /**
   * The mark under the pointer. `footprint`: a toy's status disc and box count too (a tap opens its card); a drag
   * leaves it off, so a press near a toy still orbits the camera.
   */
  pick(clientX: number, clientY: number, tolerancePx?: number, footprint?: boolean): string | null;
  pickLink(clientX: number, clientY: number, tolerancePx: number): string | null;
  /** Where the pointer's ray meets y = 0, clamped to |x|, |z| ≤ 60; null behind the camera. */
  groundPoint(clientX: number, clientY: number): { x: number; z: number } | null;
  refresh(): void;
  refreshColours(): void;
  beginLink(fromId: string): void;
  dragLinkTo(clientX: number, clientY: number): void;
  endLink(): void;
  dispose(): void;
}

/** A screen box in CSS px, and the depth of the mark's centre. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
}

function formGeometry(form: Form): THREE.BufferGeometry {
  switch (form) {
    case 'orb':
      return new THREE.SphereGeometry(1, 20, 14);
    case 'cube':
      return new THREE.BoxGeometry(1.5, 1.5, 1.5);
    case 'slab':
      return new THREE.BoxGeometry(2.2, 0.5, 1.4);
    case 'spike':
      return new THREE.ConeGeometry(0.8, 2, 14);
    case 'ring':
      return new THREE.CylinderGeometry(0.9, 0.9, 0.4, 24);
  }
}

// The opacity channel: one per-instance attribute, patched into MeshStandardMaterial in one place.
function makeFormMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.45,
    metalness: 0.1,
    transparent: true,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aOpacity;\nvarying float vOp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOp = aOpacity;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vOp;')
      // A skinned mark's form is drawn by its icon instead: opacity 0 discards it, so it writes no depth either
      // (the raycast still hits it, so it stays the tap target).
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\nif (vOp <= 0.0) discard;\ndiffuseColor.a *= vOp;',
      );
  };
  return material;
}

interface ParticleLink {
  id: string;
  aId: string;
  a: Point;
  b: Point;
  kind: LinkKind;
  control: Point;
}

/**
 * `hero`: items.html only, until the cut-over (PR 5): the token is the hero (round, size 4, over every
 * mark). index.html keeps its replay tokens as they are.
 */
export function createSpikeRenderer(
  canvas: HTMLCanvasElement,
  model: Model,
  layout: LayoutAuthority,
  hero = false,
): SpikeRenderer {
  let world = model;
  let lay = layout;
  let mode: Mode = 'explore';
  let sim: SimInfo | null = null;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.setClearColor(BACKGROUND);

  // The canvas is the full viewport and its size is read from the window, never per frame with
  // `getBoundingClientRect`: the cards project against these cached pixels.
  let canvasW = window.innerWidth;
  let canvasH = window.innerHeight;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 500);
  camera.position.set(0, 26, 58);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 8;
  controls.maxDistance = 220;
  if (hero) {
    controls.rotateSpeed = ORBIT_SPEED;
    controls.minPolarAngle = POLAR_MIN;
    controls.maxPolarAngle = POLAR_MAX;
  }

  scene.add(new THREE.AmbientLight(0xffffff, 0.55));
  const key = new THREE.DirectionalLight(0xffffff, 1.4);
  key.position.set(30, 40, 20);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.5);
  fill.position.set(-30, -20, -25);
  scene.add(fill);

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const grid = new THREE.GridHelper(GRID_SIZE, 24, 0x30363d, 0x21262d);
  grid.visible = false;
  scene.add(grid);

  const meshes: Record<Form, THREE.InstancedMesh> = {} as Record<Form, THREE.InstancedMesh>;
  const meshIds = new Map<THREE.InstancedMesh, string[]>();
  const opacityAttr: Record<Form, THREE.InstancedBufferAttribute> = {} as Record<Form, THREE.InstancedBufferAttribute>;
  const formIds: Record<Form, string[]> = { orb: [], cube: [], slab: [], spike: [], ring: [] };

  for (const form of FORMS) {
    const geometry = formGeometry(form);
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(THING_CAP).fill(1), 1);
    attr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aOpacity', attr);
    const mesh = new THREE.InstancedMesh(geometry, makeFormMaterial(), THING_CAP);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    scene.add(mesh);
    meshes[form] = mesh;
    meshIds.set(mesh, formIds[form]);
    opacityAttr[form] = attr;
  }

  const linkGeometry = new THREE.BufferGeometry();
  const linkMaterial = new THREE.LineBasicMaterial({ vertexColors: true });
  const linkLines = new THREE.LineSegments(linkGeometry, linkMaterial);
  linkLines.frustumCulled = false;
  scene.add(linkLines);

  const dashGeometry = new THREE.BufferGeometry();
  const dashMaterial = new THREE.LineDashedMaterial({ vertexColors: true, dashSize: 0.6, gapSize: 0.4 });
  const dashedLines = new THREE.LineSegments(dashGeometry, dashMaterial);
  dashedLines.frustumCulled = false;
  scene.add(dashedLines);

  const arrowMesh = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.6, 1.4, 3), // a small flat head: never the spike form
    new THREE.MeshStandardMaterial({ color: LINK_NEUTRAL, roughness: 0.5 }),
    THING_CAP * 2,
  );
  arrowMesh.frustumCulled = false;
  scene.add(arrowMesh);

  const flowGeometry = new THREE.BufferGeometry();
  // One position and one colour attribute, sized once: replacing an attribute leaks its GPU buffer.
  flowGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TOKEN_CAP * 3), 3));
  flowGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TOKEN_CAP * 3), 3));
  // A token: its identity slot's shape (theme.ts IDENTITY_SHAPES: circle, triangle, square, diamond) in its muted
  // key tint with a dark rim, on both pages (one identity rule). One Points, one draw call: the fragment shader cuts
  // the shape from the slot attribute (aSlot). The hero (items.html) is bigger and drawn over every mark (no depth
  // test, last), so no mark or link hides it. gl_PointSize is in device pixels: `size` carries the pixel ratio.
  const slotAttr = new THREE.BufferAttribute(new Float32Array(TOKEN_CAP), 1);
  flowGeometry.setAttribute('aSlot', slotAttr);
  const tokenSize = hero ? TOKEN_SIZE : REPLAY_TOKEN_SIZE;
  const pointSize = { value: tokenSize * renderer.getPixelRatio() };
  const pointScale = { value: window.innerHeight / 2 };
  function tokenMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: { size: pointSize, scale: pointScale },
      vertexShader: `
        uniform float size;
        uniform float scale;
        attribute float aSlot;
        varying vec3 vColour;
        varying float vSlot;
        void main() {
          vColour = color;
          vSlot = aSlot;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * (scale / -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec3 vColour;
        varying float vSlot;
        // A signed distance per shape, in point coordinates (-1..1): under 0 is inside.
        float shape(vec2 p) {
          if (vSlot < 0.5) return length(p) - 0.8;
          if (vSlot < 1.5) {
            // Inigo Quilez's equilateral triangle, point up (gl_PointCoord's y runs down), centred.
            const float k = 1.7320508;
            vec2 q = vec2(abs(p.x) - 0.75, -p.y + 0.75 / k + 0.2);
            if (q.x + k * q.y > 0.0) q = vec2(q.x - k * q.y, -k * q.x - q.y) / 2.0;
            q.x -= clamp(q.x, -1.5, 0.0);
            return -length(q) * sign(q.y);
          }
          if (vSlot < 2.5) return max(abs(p.x), abs(p.y)) - 0.66;
          return (abs(p.x) + abs(p.y) - 0.86) * 0.7071;
        }
        void main() {
          float d = shape(gl_PointCoord * 2.0 - 1.0);
          if (d > 0.12) discard;
          gl_FragColor = vec4(d > 0.0 ? vec3(0.043, 0.059, 0.078) : vColour, 1.0);
        }`,
      vertexColors: true,
      depthTest: !hero,
      depthWrite: !hero,
    });
  }
  const flowPoints = new THREE.Points(flowGeometry, tokenMaterial());
  flowPoints.frustumCulled = false;
  if (hero) flowPoints.renderOrder = 10;
  scene.add(flowPoints);

  // The toys (theme.ts ICONS): one clone of its kind's template per skinned mark, sharing the template's geometry;
  // its materials are cloned per toy (a why-chain dims one toy, not its kind) and share one muted shader program.
  // Up to TOY_CAP toys, each standing on the ground under its mark and turning slowly to face the camera's yaw.
  const loader = new GLTFLoader();
  const templates = new Map<IconId, Template>();
  const loading = new Set<IconId>();
  const toys = new Map<string, Toy>();
  let toyBoost = 1; // TOY_PHONE on items.html's phone (set where the camera frames the world), else 1
  let skins: Readonly<Record<string, IconId>> = {};
  let toysChanged: ((ids: ReadonlySet<string>) => void) | undefined;
  /** Clones of every toy kind's materials share this one function, so one program (three keys it by its text). */
  const muteShader = (shader: { fragmentShader: string }): void => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), ${TOY_MUTE.toFixed(2)});\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), ${TOY_LIFT.toFixed(2)});`,
    );
  };
  function loadToys(): void {
    for (const kind of new Set(Object.values(skins))) {
      if (templates.has(kind) || loading.has(kind)) continue;
      loading.add(kind);
      loader
        .loadAsync(TOY_URL[ICONS[kind]])
        .then((gltf) => {
          templates.set(kind, toyTemplate(gltf.scene));
          syncToys();
        })
        // ponytail: a toy that fails to load leaves its form, the fallback; nothing to retry in a spike.
        .catch((err: unknown) => console.warn(`toy ${kind}:`, err));
    }
  }
  /** A toy for each skinned mark whose template is loaded, up to TOY_CAP; the form steps aside for it (refresh). */
  function syncToys(): void {
    const before = toys.size;
    let changed = false;
    for (const [id, toy] of toys)
      if (!skins[id] || !world.thing(id)) {
        scene.remove(toy.root);
        for (const { m } of toy.mats) m.dispose(); // its own clones; the geometry is the template's
        toys.delete(id);
        changed = true;
      }
    for (const [id, kind] of Object.entries(skins)) {
      const template = templates.get(kind);
      if (toys.has(id) || !template || toys.size >= TOY_CAP || !world.thing(id)) continue;
      const root = cloneSkinned(template.root);
      const mats: { m: THREE.MeshStandardMaterial; base: THREE.Color }[] = [];
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.frustumCulled = false; // a quantized skin's bounds are not the drawn ones; 30 toys at most
        const m = (mesh.material as THREE.MeshStandardMaterial).clone();
        m.onBeforeCompile = muteShader;
        mesh.material = m;
        mats.push({ m, base: m.color.clone() });
      });
      root.userData.markId = id;
      scene.add(root);
      toys.set(id, { root, mats, yaw: Number.NaN, dim: 1, r: template.r, h: template.h, room: 1 });
      changed = true;
    }
    refresh();
    if (changed || toys.size !== before) toysChanged?.(new Set(toys.keys()));
  }
  /**
   * A toy's status disc: a soft filled disc flat on the ground under it, in its status hue (or the neutral); the glyph
   * stands on its rim. Filled, so it never reads as a timer's arc (an open stroke round the mark).
   */
  const discGeometry = new THREE.CircleGeometry(TOY_DISC_R, 40);
  discGeometry.rotateX(-Math.PI / 2);
  const discMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: TOY_DISC_ALPHA,
    depthWrite: false,
  });
  const discMesh = new THREE.InstancedMesh(discGeometry, discMaterial, TOY_CAP);
  discMesh.frustumCulled = false;
  discMesh.count = 0;
  scene.add(discMesh);

  // The glyphs: one Points (one draw call), an atlas cell per state glyph (theme.ts GLYPH_ICON, drawn from its SVG
  // once loaded), white over a dark outline, tinted in the shader by the ring's hue: hue and glyph always together.
  const glyphAtlas = document.createElement('canvas');
  glyphAtlas.width = glyphAtlas.height = GLYPH_GRID * GLYPH_CELL;
  const glyphTexture = new THREE.CanvasTexture(glyphAtlas);
  RING_GLYPHS.forEach((key, i) => {
    const svg = GLYPH_ICON[key].svg;
    const layer = (c: string, w: number): string =>
      `<g color="${c}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round">${svg}</g>`;
    const img = new Image();
    img.onload = () => {
      glyphAtlas
        .getContext('2d')
        ?.drawImage(
          img,
          (i % GLYPH_GRID) * GLYPH_CELL,
          Math.floor(i / GLYPH_GRID) * GLYPH_CELL,
          GLYPH_CELL,
          GLYPH_CELL,
        );
      glyphTexture.needsUpdate = true;
    };
    img.src = `data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 20 20" width="${GLYPH_CELL}" height="${GLYPH_CELL}">${layer('#000', 4.4)}${layer('#fff', 2)}</svg>`,
    )}`;
  });
  const glyphGeometry = new THREE.BufferGeometry();
  const glyphPos = new Float32Array(TOY_CAP * 3);
  const glyphCol = new Float32Array(TOY_CAP * 3);
  const glyphIdx = new Float32Array(TOY_CAP);
  glyphGeometry.setAttribute('position', new THREE.BufferAttribute(glyphPos, 3));
  glyphGeometry.setAttribute('color', new THREE.BufferAttribute(glyphCol, 3));
  glyphGeometry.setAttribute('aIcon', new THREE.BufferAttribute(glyphIdx, 1));
  const glyphSize = { value: GLYPH_SIZE * renderer.getPixelRatio() };
  const glyphMin = { value: GLYPH_MIN_PX * renderer.getPixelRatio() };
  const glyphMaterial = new THREE.ShaderMaterial({
    uniforms: { size: glyphSize, minPx: glyphMin, scale: pointScale, atlas: { value: glyphTexture } },
    vertexShader: `
        uniform float size;
        uniform float minPx;
        uniform float scale;
        attribute float aIcon;
        varying vec3 vColour;
        varying float vIcon;
        void main() {
          vColour = color;
          vIcon = aIcon;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = max(size * (scale / -mv.z), minPx);
          gl_Position = projectionMatrix * mv;
        }`,
    fragmentShader: `
        uniform sampler2D atlas;
        varying vec3 vColour;
        varying float vIcon;
        void main() {
          // The atlas is flipped on upload (row 0 on top); gl_PointCoord's y runs down.
          vec2 cell = vec2(mod(vIcon, ${GLYPH_GRID}.0), floor(vIcon / ${GLYPH_GRID}.0));
          vec2 uv = vec2(cell.x + gl_PointCoord.x, ${GLYPH_GRID}.0 - cell.y - gl_PointCoord.y) / ${GLYPH_GRID}.0;
          vec4 t = texture2D(atlas, uv);
          if (t.a < 0.02) discard;
          gl_FragColor = vec4(t.rgb * vColour, t.a);
        }`,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
  const glyphPoints = new THREE.Points(glyphGeometry, glyphMaterial);
  glyphPoints.frustumCulled = false;
  glyphPoints.renderOrder = 5; // over the toys and their discs, under the tokens (10)
  scene.add(glyphPoints);
  const discColour = new THREE.Color();
  const ringBack = new THREE.Color(BACKGROUND);
  const toFace = new THREE.Vector3();
  let lastElapsed = 0;

  const halo = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({ color: HALO_COLOUR, side: THREE.BackSide }),
  );
  halo.frustumCulled = false;
  halo.visible = false;
  scene.add(halo);

  const afterGeometry = new THREE.CircleGeometry(1.6, 24);
  afterGeometry.rotateX(-Math.PI / 2);
  const afterMesh = new THREE.InstancedMesh(
    afterGeometry,
    new THREE.MeshBasicMaterial({ color: AFTER_MARK_COLOUR, side: THREE.DoubleSide }),
    THING_CAP,
  );
  afterMesh.frustumCulled = false;
  afterMesh.count = 0;
  scene.add(afterMesh);

  // Build only: one flat band per wait (its drain arc) and one still ring per loop, merged into one
  // mesh with vertex colours. Rebuilt with the links; the arcs' colours change in frame().
  const groundGeometry = new THREE.BufferGeometry();
  const groundMesh = new THREE.Mesh(
    groundGeometry,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  );
  groundMesh.frustumCulled = false;
  scene.add(groundMesh);
  // items.html: a group's plate (setGroups): a faint flat rounded rectangle under its parts, as a board game's tile or
  // a Factorio building's footprint holds its parts together (play-test round 5: a machine read as three loose
  // objects on a phone). Under everything (drawn first, no depth write), so it never hides a mark or a link.
  const plateMaterial = { color: LINK_NEUTRAL, transparent: true, depthWrite: false };
  const plateFill = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({ ...plateMaterial, opacity: 0.08, side: THREE.DoubleSide }),
  );
  const plateEdge = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ ...plateMaterial, opacity: 0.4 }),
  );
  for (const m of [plateFill, plateEdge]) {
    m.frustumCulled = false;
    m.renderOrder = -1;
    scene.add(m);
  }
  type Plate = { x0: number; x1: number; z0: number; z1: number; y: number };
  let groups: readonly (readonly string[])[] = [];
  /** Each group's plate on the ground (world units), or null with no drawn member. */
  const plates: (Plate | null)[] = [];
  // Each wait's vertex range in the ground mesh, so frame() can recolour only its arc.
  const waitArcs: { id: string; from: number; to: number }[] = [];

  const lockMesh = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.25, 0.6, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    THING_CAP,
  );
  lockMesh.frustumCulled = false;
  scene.add(lockMesh);

  const rubberGeometry = new THREE.BufferGeometry();
  rubberGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const rubberBand = new THREE.Line(rubberGeometry, new THREE.LineBasicMaterial({ color: 0xffffff }));
  rubberBand.frustumCulled = false;
  rubberBand.visible = false;
  scene.add(rubberBand);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const scratchMatrix = new THREE.Matrix4();
  const scratchPos = new THREE.Vector3();
  const scratchTop = new THREE.Vector3();
  const scratchScale = new THREE.Vector3();
  const scratchQuat = new THREE.Quaternion();
  const scratchColour = new THREE.Color();

  let linkFrom: string | null = null;
  const particleById = new Map<string, ParticleLink>();
  const linkPolys = new Map<string, Point[]>();
  // The 3 Hz clamps: a shown value is held until MIN_CHANGE_MS has passed since it last changed.
  const colourShown = new Map<string, Shown<number>>();
  const afterShown = new Map<string, Shown<boolean>>();
  const holdShown = new Map<string, Shown<boolean>>();
  const progressShown = new Map<string, Shown<number>>();
  // When each id's source last rose, for the after-mark.
  const roseAt = new Map<string, number>();
  // The current token replay and its timing, plus the hops parked at waits and the pulses' starts.
  let replay: Replay | null = null;
  let replayStart = 0;
  let replayHop = 0;
  let parked: Hop[] = [];
  // The items-first tokens, set by setItems (items.html only until the cut-over).
  let itemDraws: readonly ItemDraw[] = [];
  let nodeStates: Readonly<Record<string, NodeState>> | null = null;
  let waitFills: Readonly<Record<string, number>> = {};
  let litLinks: ReadonlySet<string> = new Set();
  let quietIds: ReadonlySet<string> = new Set();
  let foldedIds: ReadonlySet<string> = new Set();
  /** A thing's size never changes with its state (style.ts baseSize): read once per thing, never per frame. */
  const sizes = new WeakMap<Model['things'][number], number>();
  function sizeOf(thing: Model['things'][number]): number {
    let size = sizes.get(thing);
    if (size === undefined) {
      size = styleOf(thing, styleState()).size;
      sizes.set(thing, size);
    }
    return size;
  }
  const pulsedAt = new Map<string, number>();
  // Set by rebuildGround: the next frame repaints every drain arc at the fill last shown.
  let arcsDirty = false;
  const ARC_LIT = new THREE.Color(NEUTRAL_LIT);
  const ARC_UNLIT = new THREE.Color(NEUTRAL_UNLIT);
  const ARC_TRACK = new THREE.Color(TIMER_TRACK);

  // While a why-chain's links are lit, the marks off it step back too (Unreal Blueprint's debug view lights the
  // path that ran and greys the rest).
  let chainIds = new Set<string>();
  const chainDim = (id: string): number => (chainIds.size === 0 || chainIds.has(id) ? 1 : CHAIN_DIM);

  function styleState(): StyleState {
    return { selected: world.state.selected, mode, sim };
  }

  function refresh(): void {
    const state = styleState();
    const present = new Set<string>();

    for (const form of FORMS) {
      const ids = formIds[form];
      ids.length = 0;
      const attr = opacityAttr[form];
      let i = 0;
      for (const t of world.things) {
        if (FORM_OF[t.kind] !== form) continue;
        ids.push(t.id);
        present.add(t.id);
        const look = styleOf(t, state);
        attr.array[i] = toys.has(t.id) || foldedIds.has(t.id) ? 0 : look.opacity * chainDim(t.id);
        i++;
      }
      meshes[form].count = ids.length;
      attr.needsUpdate = true;
      meshes[form].computeBoundingSphere();
    }

    // An id from a removed thing must never carry its held colour or after-mark into a new one.
    for (const id of colourShown.keys()) if (!present.has(id)) colourShown.delete(id);
    for (const id of afterShown.keys()) if (!present.has(id)) afterShown.delete(id);
    for (const id of holdShown.keys()) if (!present.has(id)) holdShown.delete(id);
    for (const id of progressShown.keys()) if (!present.has(id)) progressShown.delete(id);
    for (const id of pulsedAt.keys()) if (!present.has(id)) pulsedAt.delete(id);
    for (const id of roseAt.keys()) if (!present.has(id)) roseAt.delete(id);

    rebuildLinks();
    updateLockMarkers();
    syncRooms();
    rebuildPlates();
  }

  /** The plates' extents and vertices: each member's arc radius and PLATE_PAD round it, corners rounded. */
  const PLATE_RING = 4 * (PLATE_ARC + 1); // the outline's points: four quarter circles
  /**
   * Run on every drag move (moveMark): the extents land in the plates' own objects and the vertices in the geometry's
   * Float32Arrays, in place; new arrays only when the count of drawn plates changes (a fold, setGroups).
   */
  function rebuildPlates(): void {
    let live = 0;
    for (let g = 0; g < groups.length; g++) {
      let x0 = Number.POSITIVE_INFINITY;
      let x1 = Number.NEGATIVE_INFINITY;
      let z0 = Number.POSITIVE_INFINITY;
      let z1 = Number.NEGATIVE_INFINITY;
      let y = Number.POSITIVE_INFINITY;
      for (const id of groups[g]) {
        const t = world.thing(id);
        if (!t || foldedIds.has(id)) continue;
        const p = lay.position(id);
        const size = sizeOf(t);
        const r = 1.75 * size + PLATE_PAD; // a timer's arc reaches 1.75 × size
        x0 = Math.min(x0, p.x - r);
        x1 = Math.max(x1, p.x + r);
        z0 = Math.min(z0, p.z - r);
        z1 = Math.max(z1, p.z + r);
        y = Math.min(y, p.y - 0.9 * size - 0.05); // just under the arcs, which sit at 0.9 × size down
      }
      if (!Number.isFinite(y)) {
        plates[g] = null;
        continue;
      }
      const plate = plates[g];
      if (plate) {
        plate.x0 = x0;
        plate.x1 = x1;
        plate.z0 = z0;
        plate.z1 = z1;
        plate.y = y;
      } else plates[g] = { x0, x1, z0, z1, y };
      live++;
    }
    plates.length = groups.length;
    const fill = plateArray(plateFill.geometry, live * PLATE_RING * 9);
    const edge = plateArray(plateEdge.geometry, live * PLATE_RING * 6);
    let f = 0;
    let e = 0;
    for (const p of plates) {
      if (!p) continue;
      // The outline: four quarter circles of PLATE_CORNER, PLATE_ARC segments each; the fill: a fan from the middle.
      const mx = (p.x0 + p.x1) / 2;
      const mz = (p.z0 + p.z1) / 2;
      for (let k = 0; k < PLATE_RING; k++) {
        const n = (k + 1) % PLATE_RING;
        const ax = ringX(p, k);
        const az = ringZ(p, k);
        const bx = ringX(p, n);
        const bz = ringZ(p, n);
        fill[f++] = mx;
        fill[f++] = p.y;
        fill[f++] = mz;
        fill[f++] = ax;
        fill[f++] = p.y;
        fill[f++] = az;
        fill[f++] = bx;
        fill[f++] = p.y;
        fill[f++] = bz;
        edge[e++] = ax;
        edge[e++] = p.y;
        edge[e++] = az;
        edge[e++] = bx;
        edge[e++] = p.y;
        edge[e++] = bz;
      }
    }
  }
  /** The outline's k-th point: corner c = k / (PLATE_ARC + 1), from x1 z1 anticlockwise, each a quarter circle. */
  function ringAngle(k: number): number {
    const c = Math.floor(k / (PLATE_ARC + 1));
    return (c * Math.PI) / 2 + ((k % (PLATE_ARC + 1)) / PLATE_ARC) * (Math.PI / 2);
  }
  function ringX(p: Plate, k: number): number {
    const c = Math.floor(k / (PLATE_ARC + 1));
    return (c === 0 || c === 3 ? p.x1 - PLATE_CORNER : p.x0 + PLATE_CORNER) + PLATE_CORNER * Math.cos(ringAngle(k));
  }
  function ringZ(p: Plate, k: number): number {
    const c = Math.floor(k / (PLATE_ARC + 1));
    return (c < 2 ? p.z1 - PLATE_CORNER : p.z0 + PLATE_CORNER) + PLATE_CORNER * Math.sin(ringAngle(k));
  }
  /** A plate geometry's position array of `length` floats, reused while its length holds, marked for upload. */
  function plateArray(geometry: THREE.BufferGeometry, length: number): Float32Array {
    let attr = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!attr || attr.array.length !== length) {
      attr = new THREE.BufferAttribute(new Float32Array(length), 3);
      attr.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('position', attr);
    }
    attr.needsUpdate = true;
    return attr.array as Float32Array;
  }
  let anchorBest = 0;
  /** One edge's middle projected; kept in `out` when lower on screen than anchorBest. False: behind the camera. */
  function edgeMid(x: number, y: number, z: number, out: { x: number; y: number }): boolean {
    boxCorner.set(x, y, z).project(camera);
    if (boxCorner.z > 1) return false;
    const sy = (-boxCorner.y * 0.5 + 0.5) * canvasH;
    if (sy > anchorBest) {
      anchorBest = sy;
      out.x = (boxCorner.x * 0.5 + 0.5) * canvasW;
      out.y = sy;
    }
    return true;
  }
  /** The middle of a plate's edge nearest the bottom of the screen (its four edges' middles, projected). */
  function groupAnchor(i: number, out = { x: 0, y: 0 }): { x: number; y: number } | null {
    const p = plates[i];
    if (!p) return null;
    const mx = (p.x0 + p.x1) / 2;
    const mz = (p.z0 + p.z1) / 2;
    // Unrolled (no array or closure per call): the four edges' middles.
    anchorBest = Number.NEGATIVE_INFINITY;
    if (!edgeMid(mx, p.y, p.z0, out) || !edgeMid(mx, p.y, p.z1, out)) return null;
    if (!edgeMid(p.x0, p.y, mz, out) || !edgeMid(p.x1, p.y, mz, out)) return null;
    return out;
  }

  // The cheap path: only the opacity write. Colours land in frame(), where the 3 Hz clamp can let
  // a held-back change through on a later frame with no new sim tick.
  function refreshColours(): void {
    const state = styleState();
    for (const form of FORMS) {
      const attr = opacityAttr[form];
      const ids = formIds[form];
      for (let i = 0; i < ids.length; i++) {
        const thing = world.thing(ids[i]);
        if (!thing) continue;
        const look = styleOf(thing, state);
        attr.array[i] = toys.has(ids[i]) || foldedIds.has(ids[i]) ? 0 : look.opacity * chainDim(ids[i]);
      }
      attr.needsUpdate = true;
    }
  }

  /** Where each link's vertices start in the solid and dashed buffers (floats), and its arrowhead's index (or -1). */
  const linkSpans = new Map<string, { s0: number; d0: number; arrow: number }>();
  const noColour = new THREE.Color();
  const scrap: number[] = [];
  /**
   * One link's vertices (its bar-end's too, always solid), its particle entry and its poly; its arrowhead's matrix, if
   * it has one. rebuildLinks emits every link; moveMark emits a moved mark's links again, the same count each.
   */
  function emitLink(
    link: Model['links'][number],
    solidPos: number[],
    solidCol: number[],
    dashPos: number[],
    dashCol: number[],
    colour: THREE.Color,
  ): THREE.Matrix4 | undefined {
    const push = (pos: number[], col: number[], p: Point): void => {
      pos.push(p.x, p.y, p.z);
      col.push(colour.r, colour.g, colour.b);
    };
    const a = lay.position(link.a);
    const b = lay.position(link.b);
    const solid = LINK_TEXTURE[link.kind] === 'solid';
    const pos = solid ? solidPos : dashPos;
    const col = solid ? solidCol : dashCol;
    const poly: Point[] = [a];
    let dir: THREE.Vector3;
    let control: Point = a;
    if (link.kind === 'causes') {
      control = arcControl(a, b);
      let prev = a;
      for (let s = 1; s <= ARC_SEGMENTS; s++) {
        const t = s / ARC_SEGMENTS;
        const point = quadPoint(a, control, b, t);
        push(pos, col, prev);
        push(pos, col, point);
        prev = point;
        poly.push(point);
      }
      dir = new THREE.Vector3(b.x - control.x, b.y - control.y, b.z - control.z).normalize();
      particleById.set(link.id, { id: link.id, aId: link.a, a, b, kind: link.kind, control });
    } else {
      push(pos, col, a);
      push(pos, col, b);
      poly.push(b);
      dir = new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z).normalize();
      if (link.kind === 'flows')
        particleById.set(link.id, { id: link.id, aId: link.a, a, b, kind: link.kind, control });
    }
    linkPolys.set(link.id, poly);
    if (link.clear) {
      // A "clears when" link ends in a bar across it, not an arrowhead (the inhibition bar of
      // biology's regulatory diagrams and SBGN). Five parallel strokes, so it reads at phone size.
      const end = new THREE.Vector3(b.x - dir.x * 1.6, b.y - dir.y * 1.6, b.z - dir.z * 1.6);
      const across = new THREE.Vector3().crossVectors(dir, Y_AXIS);
      if (across.lengthSq() < 1e-6) across.set(1, 0, 0);
      across.normalize();
      for (const o of [-0.1, -0.05, 0, 0.05, 0.1]) {
        const c = end.clone().addScaledVector(dir, o);
        // Always solid: a dashed bar would read as a hatch (stale).
        push(solidPos, solidCol, { x: c.x - across.x * BAR_HALF, y: c.y, z: c.z - across.z * BAR_HALF });
        push(solidPos, solidCol, { x: c.x + across.x * BAR_HALF, y: c.y, z: c.z + across.z * BAR_HALF });
      }
      return undefined;
    }
    if (!LINK_ARROW[link.kind]) return undefined;
    const at = new THREE.Vector3(b.x - dir.x * 1.95, b.y - dir.y * 1.95, b.z - dir.z * 1.95);
    const quat = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, dir);
    return new THREE.Matrix4().compose(at, quat, new THREE.Vector3(1, 1, 1));
  }

  /** Writes `data` into the geometry's attribute in place when it has the same length; else a new one (sized once). */
  function setFloats(geometry: THREE.BufferGeometry, name: string, data: readonly number[], itemSize = 3): void {
    const attr = geometry.getAttribute(name) as THREE.BufferAttribute | undefined;
    if (attr && attr.array.length === data.length) {
      (attr.array as Float32Array).set(data);
      attr.needsUpdate = true;
      return;
    }
    const next = new THREE.Float32BufferAttribute(data, itemSize);
    next.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, next);
  }

  /** The dashed lines' running length per vertex (LineSegments.computeLineDistances), in place. */
  function dashDistances(): void {
    const pos = dashGeometry.getAttribute('position') as THREE.BufferAttribute;
    let attr = dashGeometry.getAttribute('lineDistance') as THREE.BufferAttribute | undefined;
    if (!attr || attr.count !== pos.count) {
      attr = new THREE.BufferAttribute(new Float32Array(pos.count), 1);
      dashGeometry.setAttribute('lineDistance', attr);
    }
    const d = attr.array as Float32Array;
    for (let i = 0; i + 1 < pos.count; i += 2) {
      d[i] = i === 0 ? 0 : d[i - 1];
      d[i + 1] =
        d[i] + Math.hypot(pos.getX(i + 1) - pos.getX(i), pos.getY(i + 1) - pos.getY(i), pos.getZ(i + 1) - pos.getZ(i));
    }
    attr.needsUpdate = true;
  }

  function rebuildLinks(): void {
    const solidPos: number[] = [];
    const solidCol: number[] = [];
    const dashPos: number[] = [];
    const dashCol: number[] = [];
    const arrowMatrices: THREE.Matrix4[] = [];
    particleById.clear();
    linkPolys.clear();
    linkSpans.clear();

    const selectedLink = world.state.selected;
    for (const link of world.links) {
      if (foldedIds.has(link.a) || foldedIds.has(link.b)) continue; // folded: drawn nowhere, moveMark skips it too
      // While links are lit, the rest step back, so the lit chain reads at a glance.
      const colour = new THREE.Color(
        link.id === selectedLink || litLinks.has(link.id)
          ? HALO_COLOUR
          : litLinks.size > 0
            ? LINK_DIMMED
            : LINK_NEUTRAL,
      );
      const span = { s0: solidPos.length, d0: dashPos.length, arrow: -1 };
      const arrow = emitLink(link, solidPos, solidCol, dashPos, dashCol, colour);
      if (arrow) {
        span.arrow = arrowMatrices.length;
        arrowMatrices.push(arrow);
      }
      linkSpans.set(link.id, span);
    }

    setFloats(linkGeometry, 'position', solidPos);
    setFloats(linkGeometry, 'color', solidCol);
    linkGeometry.computeBoundingSphere();

    setFloats(dashGeometry, 'position', dashPos);
    setFloats(dashGeometry, 'color', dashCol);
    dashGeometry.computeBoundingSphere();
    dashDistances();

    arrowMesh.count = arrowMatrices.length;
    for (let i = 0; i < arrowMatrices.length; i++) arrowMesh.setMatrixAt(i, arrowMatrices[i]);
    arrowMesh.instanceMatrix.needsUpdate = true;
    arrowMesh.computeBoundingSphere();

    rebuildGround();

    flowGeometry.setDrawRange(0, 0);
  }

  // The waits' drain arcs and the loops' rings, Build only. A wait's arc is a 270° band around its
  // mark; a loop's ring is a closed band at its members' centre with one still tick-mark.
  function rebuildGround(): void {
    const pos: number[] = [];
    const col: number[] = [];
    groundVerts(pos, col);
    setFloats(groundGeometry, 'position', pos);
    setFloats(groundGeometry, 'color', col);
    groundGeometry.computeBoundingSphere();
  }
  /** The ground's vertices: each wait's arc (recorded in waitArcs) and each loop's ring. */
  function groundVerts(pos: number[], col: number[]): void {
    waitArcs.length = 0;
    if (mode === 'build') {
      const state = styleState();
      const unlit = new THREE.Color(NEUTRAL_UNLIT);
      const lit = new THREE.Color(NEUTRAL_LIT);
      const ringColour = new THREE.Color(LINK_NEUTRAL);
      for (const t of world.things) {
        if (!DELAY_RULES.has(t.rule) || quietIds.has(t.id) || foldedIds.has(t.id)) continue;
        const p = lay.position(t.id);
        const size = styleOf(t, state).size;
        const r0 = 1.75 * size + 0.2;
        const from = pos.length / 3;
        // A C, open to +x, in the colour last shown: a rebuild (every live tick) must not reset the clamp. On
        // items.html the timer arc runs from 12 o'clock round its faint track, filling clockwise while it runs (a
        // kitchen timer, Mini Metro's overcrowding arc): an idle timer never looks part-way done.
        const shown = holdShown.get(t.id)?.value ? lit : unlit;
        if (hero) band(pos, col, p.x, p.y - 0.9 * size, p.z, r0, r0 + 0.4, -Math.PI / 2, 2 * Math.PI, ARC_TRACK);
        else band(pos, col, p.x, p.y - 0.9 * size, p.z, r0, r0 + 0.4, Math.PI / 4, ARC_SWEEP, shown);
        waitArcs.push({ id: t.id, from, to: pos.length / 3 });
      }
      // The band above is all-or-nothing; the next frame repaints every arc at the fill last shown.
      arcsDirty = true;
      const graph = {
        things: world.things.map((t) => ({ id: t.id, rule: t.rule })),
        links: world.links.map((l) => ({ a: l.a, b: l.b, kind: l.kind })),
      };
      for (const loop of loopsOf(graph)) {
        let x = 0;
        let y = 0;
        let z = 0;
        for (const id of loop) {
          const p = lay.position(id);
          x += p.x / loop.length;
          y += p.y / loop.length;
          z += p.z / loop.length;
        }
        // Flat in the loop's middle, like a causal-loop diagram's loop marker, just under the marks'
        // height so the grid and the links (both at that height) do not z-fight with it.
        band(pos, col, x, y - 0.05, z, 0.85, 1.1, 0, 2 * Math.PI, ringColour);
        band(pos, col, x, y - 0.05, z, 1.1, 1.55, -Math.PI / 2 - 0.15, 0.3, ringColour); // the tick-mark
      }
    }
  }

  function moveMark(id: string): void {
    const solid = linkGeometry.getAttribute('position') as THREE.BufferAttribute;
    const dash = dashGeometry.getAttribute('position') as THREE.BufferAttribute;
    for (const link of world.links) {
      const span = link.a === id || link.b === id ? linkSpans.get(link.id) : undefined;
      if (!span) continue;
      const s: number[] = [];
      const d: number[] = [];
      scrap.length = 0;
      const arrow = emitLink(link, s, scrap, d, scrap, noColour);
      (solid.array as Float32Array).set(s, span.s0);
      (dash.array as Float32Array).set(d, span.d0);
      if (arrow && span.arrow >= 0) arrowMesh.setMatrixAt(span.arrow, arrow);
    }
    solid.needsUpdate = true;
    dash.needsUpdate = true;
    arrowMesh.instanceMatrix.needsUpdate = true;
    dashDistances();
    // The ground's arcs and rings: the same vertices in a new place; their colours stay as last painted.
    const pos: number[] = [];
    scrap.length = 0;
    groundVerts(pos, scrap);
    const ground = groundGeometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (ground && ground.array.length === pos.length) {
      (ground.array as Float32Array).set(pos);
      ground.needsUpdate = true;
    } else rebuildGround();
    syncRooms();
    rebuildPlates();
  }

  function updateLockMarkers(): void {
    // The layout is the only owner of the pin: the pin marker just reads it. Build hides it,
    // because every placed thing is pinned and the markers would be noise.
    if (mode === 'build') {
      lockMesh.visible = false;
      return;
    }
    lockMesh.visible = true;
    const ids = world.things.filter((t) => lay.isPinned(t.id)).map((t) => t.id);
    lockMesh.count = ids.length;
    for (let i = 0; i < ids.length; i++) {
      const p = lay.position(ids[i]);
      scratchQuat.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
      scratchMatrix.compose(new THREE.Vector3(p.x, p.y + 1.4, p.z), scratchQuat, new THREE.Vector3(1, 1, 1));
      lockMesh.setMatrixAt(i, scratchMatrix);
    }
    lockMesh.instanceMatrix.needsUpdate = true;
    lockMesh.computeBoundingSphere();
  }

  /** One arc's segments: the first `round(progress * segs)` lit, the rest unlit. */
  function paintArc(
    attr: THREE.BufferAttribute,
    arc: { id: string; from: number; to: number },
    progress: number,
  ): void {
    const segs = Math.max(1, Math.round((arc.to - arc.from) / 6));
    const lit = Math.round(progress * segs);
    for (let v = arc.from; v < arc.to; v++) {
      const c = Math.floor((v - arc.from) / 6) < lit ? ARC_LIT : hero ? ARC_TRACK : ARC_UNLIT;
      attr.setXYZ(v, c.r, c.g, c.b);
    }
  }

  function updateFlowParticles(now: number): void {
    const posAttr = flowGeometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    const colAttr = flowGeometry.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (!posAttr || !colAttr) return;

    // Explore has no tokens; max speed draws none (the after-mark carries the change); reduced
    // motion lights everything at once. The items-first tokens are drawn either way.
    const replaying = !(reduceMotion.matches || mode !== 'build' || !sim || replayHop <= 0 || !replay);
    if (!replaying && itemDraws.length === 0) {
      flowGeometry.setDrawRange(0, 0);
      return;
    }

    flowK = 0;

    for (const hop of replaying && replay ? replay.hops : []) {
      if (flowK >= TOKEN_CAP) break;
      const t = (now - replayStart - hop.slot * replayHop) / replayHop;
      if (t < 0) continue;
      if (t > 1 && !hop.parks) continue;
      const link = particleById.get(hop.link);
      if (!link) continue;
      const u = Math.min(1, t);
      const p =
        link.kind === 'flows'
          ? lerp(link.a, link.b, u, scratchPoint)
          : quadPoint(link.a, link.control, link.b, u, scratchPoint);
      // A parked token waits in its wait's drain-arc opening, where neither the mark nor its card
      // hides it.
      if (hop.parks && t >= 1) p.x += PARK_SHIFT;
      putToken(p, keyColour(hop.key), slotOf(hop.key));
    }

    // Drop the parked hops whose wait shows no progress, then draw the rest at their wait.
    if (replaying) parked = parked.filter((hop) => (progressShown.get(hop.b)?.value ?? 0) > 0);
    for (const hop of replaying ? parked : []) {
      if (flowK >= TOKEN_CAP) break;
      const link = particleById.get(hop.link);
      if (!link) continue;
      const p = lay.position(hop.b);
      scratchPoint.x = p.x + PARK_SHIFT;
      scratchPoint.y = p.y;
      scratchPoint.z = p.z;
      putToken(scratchPoint, keyColour(hop.key), slotOf(hop.key));
    }

    for (const item of itemDraws) {
      if (flowK >= TOKEN_CAP) break;
      const p = itemPoint(item, scratchPoint);
      if (p) putToken(p, keyColour(item.key), item.slot);
    }

    slotAttr.needsUpdate = true;
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    flowGeometry.setDrawRange(0, flowK);
  }

  // The next free token in the flow Points; reset by updateFlowParticles each frame.
  let flowK = 0;
  const scratchPoint: Point = { x: 0, y: 0, z: 0 };
  const flowColour = new THREE.Color();
  const flowPos = flowGeometry.getAttribute('position').array as Float32Array;
  const flowCol = flowGeometry.getAttribute('color').array as Float32Array;
  function putToken(p: Point, hex: number, slot: number): void {
    const k = flowK++;
    slotAttr.array[k] = slot;
    flowPos[k * 3] = p.x;
    flowPos[k * 3 + 1] = p.y + 0.3;
    flowPos[k * 3 + 2] = p.z;
    flowColour.setHex(hex);
    flowCol[k * 3] = flowColour.r;
    flowCol[k * 3 + 1] = flowColour.g;
    flowCol[k * 3 + 2] = flowColour.b;
  }

  /** When a thing's token arrives: the replay's start plus its depth, or the start itself. */
  function lightTime(id: string): number {
    if (!replay || reduceMotion.matches || replay.lightAt[id] === undefined) return replayStart;
    return replayStart + replay.lightAt[id] * replayHop;
  }

  /** The pulse's scale factor for a thing that just lit: 1 outside a pulse, else one swell. */
  function pulseScale(id: string, now: number): number {
    if (!replay || reduceMotion.matches || replayHop <= 0 || replay.lightAt[id] === undefined) return 1;
    const start = replayStart + replay.lightAt[id] * replayHop;
    if (now < start) return 1;
    const last = pulsedAt.get(id);
    if (last === undefined || start - last >= MIN_CHANGE_MS) pulsedAt.set(id, start);
    const u = (now - (pulsedAt.get(id) as number)) / PULSE_MS;
    if (u < 0 || u >= 1) return 1;
    return 1 + PULSE_GROW * Math.sin(Math.PI * u);
  }

  /**
   * Each toy's room: TOY_ROOM of the ground distance to its nearest other mark, as a scale (a phone's larger toy stays
   * inside it). Once per layout or drag (refresh, moveMark), never per frame.
   */
  function syncRooms(): void {
    for (const [id, toy] of toys) toy.room = (TOY_ROOM * gapTo(id)) / TOY_SIZE;
  }
  /** The ground distance from a mark to its nearest other mark. */
  function gapTo(id: string): number {
    const p = lay.position(id);
    let best = Number.POSITIVE_INFINITY;
    for (const form of FORMS) {
      for (const other of formIds[form]) {
        if (other === id || !world.thing(other)) continue;
        const q = lay.position(other);
        best = Math.min(best, Math.hypot(p.x - q.x, p.z - q.z));
      }
    }
    return best;
  }

  /**
   * A toy's scale now: up to TOY_MIN_PX on screen when far, and on a phone TOY_PHONE larger, within its room. The one
   * place it is computed: frame() draws it, markBox() measures it.
   */
  function toyScale(toy: Toy, p: Point): number {
    const focalPx = canvasH / (2 * Math.tan((camera.fov * Math.PI) / 360));
    const depth = camera.position.distanceTo(toyAt.set(p.x, p.y, p.z));
    const base = Math.max(1, (TOY_MIN_PX * depth) / (TOY_SIZE * focalPx));
    return toyBoost > 1 ? Math.max(base, Math.min(base * toyBoost, toy.room)) : base;
  }

  const toyAt = new THREE.Vector3();
  const boxCorner = new THREE.Vector3();
  function markBox(id: string, out: Box = { x: 0, y: 0, w: 0, h: 0, depth: 0 }): Box | null {
    const thing = world.thing(id);
    if (!thing || foldedIds.has(id)) return null;
    const p = lay.position(id);
    const toy = toys.get(id);
    // A toy: its turning half-width round the mark and its height from the ground; a form: about its size each way.
    let r: number;
    let y0: number;
    let y1: number;
    if (toy) {
      const s = toyScale(toy, p);
      r = toy.r * s;
      y0 = p.y + TOY_GROUND;
      y1 = y0 + toy.h * s;
    } else {
      const size = sizeOf(thing);
      r = 1.1 * size;
      y0 = p.y - 1.1 * size;
      y1 = p.y + 1.2 * size;
    }
    let x0 = Number.POSITIVE_INFINITY;
    let x1 = Number.NEGATIVE_INFINITY;
    let sy0 = Number.POSITIVE_INFINITY;
    let sy1 = Number.NEGATIVE_INFINITY;
    for (let k = 0; k < 8; k++) {
      boxCorner.set(p.x + (k & 1 ? r : -r), k & 2 ? y1 : y0, p.z + (k & 4 ? r : -r)).project(camera);
      if (boxCorner.z > 1) return null;
      const sx = (boxCorner.x * 0.5 + 0.5) * canvasW;
      const sy = (-boxCorner.y * 0.5 + 0.5) * canvasH;
      x0 = Math.min(x0, sx);
      x1 = Math.max(x1, sx);
      sy0 = Math.min(sy0, sy);
      sy1 = Math.max(sy1, sy);
    }
    out.x = x0;
    out.y = sy0;
    out.w = x1 - x0;
    out.h = sy1 - sy0;
    out.depth = camera.position.distanceTo(boxCorner.set(p.x, p.y, p.z));
    return out;
  }

  function frame(elapsed: number): void {
    const state = styleState();
    const now = performance.now();
    let haloShown = false;
    let toyK = 0;
    let glyphK = 0;
    const dt = Math.min(0.1, Math.max(0, elapsed - lastElapsed));
    lastElapsed = elapsed;
    const turn = reduceMotion.matches ? 1 : 1 - Math.exp(-TOY_TURN_PER_S * dt);

    for (const form of FORMS) {
      const ids = formIds[form];
      const mesh = meshes[form];
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        const thing = world.thing(id);
        if (!thing) continue;
        const look = styleOf(thing, state);
        const p = lay.position(id);

        // A thing lights when its token arrives; a status hue waits for it too, except pending,
        // which is shown at once (so ✓ merged appears when its token arrives).
        const arrived = now >= lightTime(id);
        const lit = look.lit && arrived;
        const stateHue = nodeStates?.[id] ? NODE_STATE_HUE[nodeStates[id]] : null;
        const want =
          stateHue ??
          (look.status !== null && (look.status === 'pending' || arrived)
            ? STATUS_HUE[look.status]
            : lit
              ? NEUTRAL_LIT
              : NEUTRAL_UNLIT);
        const shown = clampChange(colourShown.get(id), want, now);
        colourShown.set(id, shown);
        mesh.setColorAt(i, scratchColour.setHex(shown.value));
        const toy = toys.get(id);
        if (toy) toy.root.visible = !foldedIds.has(id);
        if (toy?.root.visible) {
          // The toy: on the ground, scaled up to TOY_MIN_PX when far, turning toward the camera's yaw. Its ring
          // carries the hue the form would have had (the status's, or the neutral), its glyph on the near rim.
          toFace.set(camera.position.x - p.x, 0, camera.position.z - p.z);
          const want = Math.atan2(toFace.x, toFace.z);
          if (Number.isNaN(toy.yaw)) toy.yaw = want;
          toy.yaw += (Math.atan2(Math.sin(want - toy.yaw), Math.cos(want - toy.yaw)) || 0) * turn;
          const s = toyScale(toy, p) * (lit ? pulseScale(id, now) : 1);
          toy.root.position.set(p.x, p.y + TOY_GROUND, p.z);
          toy.root.rotation.y = toy.yaw;
          toy.root.scale.setScalar(s);
          const dim = look.opacity * chainDim(id);
          if (dim !== toy.dim) {
            toy.dim = dim;
            for (const { m, base } of toy.mats) m.color.copy(base).multiplyScalar(dim);
          }
          discColour.setHex(shown.value).lerp(ringBack, 1 - dim);
          scratchPos.set(p.x, p.y + TOY_GROUND + 0.03, p.z);
          scratchQuat.identity();
          scratchScale.setScalar(s);
          scratchMatrix.compose(scratchPos, scratchQuat, scratchScale);
          discMesh.setMatrixAt(toyK, scratchMatrix);
          discMesh.setColorAt(toyK++, discColour);
          const ns = nodeStates?.[id];
          const glyph = ns ? SANDBOX_THEME.nodeState[ns].glyph : look.status ? STATUS_GLYPH[look.status] : '';
          const cell = glyph ? RING_GLYPHS.indexOf(glyph as (typeof RING_GLYPHS)[number]) : -1;
          if (cell >= 0) {
            const len = Math.hypot(toFace.x, toFace.z) || 1;
            const r = TOY_DISC_R * s;
            const g = glyphK * 3;
            glyphPos[g] = p.x + (toFace.x / len) * r;
            glyphPos[g + 1] = p.y + TOY_GROUND + 0.1;
            glyphPos[g + 2] = p.z + (toFace.z / len) * r;
            glyphCol[g] = discColour.r;
            glyphCol[g + 1] = discColour.g;
            glyphCol[g + 2] = discColour.b;
            glyphIdx[glyphK++] = cell;
          }
        }

        scratchPos.set(p.x, p.y, p.z);
        scratchQuat.identity();
        scratchScale.setScalar(look.size * (lit ? pulseScale(id, now) : 1));
        scratchMatrix.compose(scratchPos, scratchQuat, scratchScale);
        mesh.setMatrixAt(i, scratchMatrix);

        // A toy's form stays (opacity 0, refresh) as its pick target; the halo is the form's, so a toy has none.
        if (look.halo && !toy) {
          halo.geometry = mesh.geometry;
          halo.position.copy(scratchPos);
          halo.scale.setScalar(look.size * 1.15);
          halo.visible = true;
          haloShown = true;
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }

    if (!haloShown) halo.visible = false;
    discMesh.count = toyK;
    discMesh.instanceMatrix.needsUpdate = true;
    if (discMesh.instanceColor) discMesh.instanceColor.needsUpdate = true;
    glyphGeometry.setDrawRange(0, glyphK);
    for (const name of ['position', 'color', 'aIcon']) glyphGeometry.getAttribute(name).needsUpdate = true;

    if (mode === 'build') {
      let k = 0;
      for (const form of FORMS) {
        const ids = formIds[form];
        for (let i = 0; i < ids.length; i++) {
          const id = ids[i];
          const thing = world.thing(id);
          if (!thing) continue;
          const look = styleOf(thing, state);
          const p = lay.position(id);
          const shown = clampChange(afterShown.get(id), afterMarkVisible(roseAt.get(id), now), now);
          afterShown.set(id, shown);
          if (!shown.value) continue;
          scratchPos.set(p.x, p.y - 0.9 * look.size, p.z);
          scratchQuat.identity();
          scratchScale.setScalar(look.size);
          scratchMatrix.compose(scratchPos, scratchQuat, scratchScale);
          afterMesh.setMatrixAt(k++, scratchMatrix);
        }
      }
      afterMesh.count = k;
      afterMesh.instanceMatrix.needsUpdate = true;
      afterMesh.computeBoundingSphere();
    } else {
      afterMesh.count = 0;
    }

    // A drain arc fills as far as its oldest item has gone: the wait's mem, or at least one step
    // when it holds something. A rebuild marks every arc dirty, so the fill last shown is repainted.
    if (waitArcs.length > 0) {
      const attr = groundGeometry.getAttribute('color') as THREE.BufferAttribute;
      let dirty = arcsDirty;
      arcsDirty = false;
      for (const arc of waitArcs) {
        const delay = world.thing(arc.id)?.delay ?? 1;
        const holds = mode === 'build' && sim !== null && waitHolds(arc.id, world.links, sim);
        const want = nodeStates
          ? (waitFills[arc.id] ?? 0)
          : Math.max(waitProgress(sim?.mem?.[arc.id] ?? 0, delay), holds ? 1 / delay : 0);
        const prev = progressShown.get(arc.id);
        const shown = clampChange(prev, want, now);
        progressShown.set(arc.id, shown);
        holdShown.set(arc.id, { value: shown.value > 0, at: shown.at });
        if (!dirty && prev && prev.value === shown.value) continue;
        paintArc(attr, arc, shown.value);
        dirty = true;
      }
      if (dirty) attr.needsUpdate = true;
    }

    // The screen's right and up, once per frame: every stacked token (and its chip) reads them.
    stackRight.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(STACK_SIDE);
    stackUp.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(STACK_STEP);
    updateFlowParticles(now);
    controls.update();
    renderer.render(scene, camera);
  }

  function toScreen(p: Point, out: { x: number; y: number }, rect: DOMRect): boolean {
    scratchPos.set(p.x, p.y, p.z).project(camera);
    if (scratchPos.z > 1) return false;
    out.x = rect.left + (scratchPos.x * 0.5 + 0.5) * rect.width;
    out.y = rect.top + (-scratchPos.y * 0.5 + 0.5) * rect.height;
    return true;
  }

  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const groundHit = new THREE.Vector3();
  const pickBox: Box = { x: 0, y: 0, w: 0, h: 0, depth: 0 };
  function pick(clientX: number, clientY: number, tolerancePx = 0, footprint = false): string | null {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    // A toy first (it stands taller than its form), then the forms.
    for (const hit of raycaster.intersectObjects(
      [...toys.values()].map((t) => t.root),
      true,
    )) {
      for (let o: THREE.Object3D | null = hit.object; o; o = o.parent)
        if (typeof o.userData.markId === 'string' && !foldedIds.has(o.userData.markId)) return o.userData.markId;
    }
    const hits = raycaster.intersectObjects(
      FORMS.map((f) => meshes[f]),
      false,
    );
    for (const hit of hits) {
      const mesh = hit.object as THREE.InstancedMesh;
      if (hit.instanceId === undefined) continue;
      const id = meshIds.get(mesh)?.[hit.instanceId];
      if (id && !foldedIds.has(id)) return id;
    }
    // A toy's whole footprint (play-test round 4: a tap on the hourglass on a machine's rim opened nothing): its status
    // disc and the glyph on its rim, flat on the ground, and its box as drawn (a skinned toy's raycast can miss its
    // thin parts). The nearest centre wins, as a map's pin does. A tap's only: a drag there orbits the camera.
    let toyBest: string | null = null;
    let toyD = Number.POSITIVE_INFINITY;
    for (const [id, toy] of footprint ? toys : []) {
      if (!toy.root.visible || foldedIds.has(id)) continue;
      const p = lay.position(id);
      const s = toy.root.scale.x;
      groundPlane.constant = -(p.y + TOY_GROUND);
      const g = raycaster.ray.intersectPlane(groundPlane, groundHit);
      const onDisc = g !== null && Math.hypot(g.x - p.x, g.z - p.z) <= (TOY_DISC_R + GLYPH_SIZE / 2) * s;
      const b = markBox(id, pickBox);
      const lx = clientX - rect.left;
      const ly = clientY - rect.top;
      const inBox = b !== null && lx >= b.x && lx <= b.x + b.w && ly >= b.y && ly <= b.y + b.h;
      if (!onDisc && !inBox) continue;
      const d = b ? Math.hypot(lx - (b.x + b.w / 2), ly - (b.y + b.h / 2)) : 0;
      if (d < toyD) {
        toyD = d;
        toyBest = id;
      }
    }
    if (toyBest) return toyBest;
    if (tolerancePx <= 0) return null;

    let best: string | null = null;
    let bestDist = tolerancePx;
    const screen = { x: 0, y: 0 };
    for (const t of world.things) {
      if (foldedIds.has(t.id) || !toScreen(lay.position(t.id), screen, rect)) continue;
      const d = Math.hypot(clientX - screen.x, clientY - screen.y);
      if (d < bestDist) {
        bestDist = d;
        best = t.id;
      }
    }
    return best;
  }

  function pickLink(clientX: number, clientY: number, tolerancePx: number): string | null {
    const rect = canvas.getBoundingClientRect();
    const screen = { x: 0, y: 0 };
    const prev = { x: 0, y: 0 };
    let best: string | null = null;
    let bestDist = tolerancePx;
    for (const [id, poly] of linkPolys) {
      let havePrev = false;
      for (const point of poly) {
        if (!toScreen(point, screen, rect)) {
          havePrev = false;
          continue;
        }
        if (havePrev) {
          const d = segmentDistance(clientX, clientY, prev.x, prev.y, screen.x, screen.y);
          if (d < bestDist) {
            bestDist = d;
            best = id;
          }
        }
        prev.x = screen.x;
        prev.y = screen.y;
        havePrev = true;
      }
    }
    return best;
  }

  function groundPoint(clientX: number, clientY: number): { x: number; z: number } | null {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const out = new THREE.Vector3();
    const hit = raycaster.ray.intersectPlane(plane, out);
    if (!hit) return null;
    // Reject a hit behind the camera, and keep the build on the visible plane.
    const t = out.clone().sub(raycaster.ray.origin).dot(raycaster.ray.direction);
    if (t <= 0) return null;
    const x = Math.max(-60, Math.min(60, out.x));
    const z = Math.max(-60, Math.min(60, out.z));
    return { x, z };
  }

  function rubberPoint(clientX: number, clientY: number): THREE.Vector3 {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const from = lay.position(linkFrom as string);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
      camera.getWorldDirection(new THREE.Vector3()).negate(),
      new THREE.Vector3(from.x, from.y, from.z),
    );
    const out = new THREE.Vector3();
    raycaster.ray.intersectPlane(plane, out);
    return out;
  }

  function beginLink(fromId: string): void {
    linkFrom = fromId;
  }

  function dragLinkTo(clientX: number, clientY: number): void {
    if (!linkFrom) return;
    const from = lay.position(linkFrom);
    const to = rubberPoint(clientX, clientY);
    const attr = rubberGeometry.getAttribute('position') as THREE.BufferAttribute;
    const array = attr.array as Float32Array;
    array[0] = from.x;
    array[1] = from.y;
    array[2] = from.z;
    array[3] = to.x;
    array[4] = to.y;
    array[5] = to.z;
    attr.needsUpdate = true;
    rubberGeometry.computeBoundingSphere();
    rubberBand.visible = true;
  }

  function endLink(): void {
    linkFrom = null;
    rubberBand.visible = false;
  }

  // An item on a link is drawn at u along it. A parked or ended item sits on its node, never between two: at
  // the node's right shoulder (screen right), the nth one STACK_STEP up the screen; past STACK_SHOWN, none.
  // Set once per frame in frame(): STACK_SIDE along the screen's right, STACK_STEP along its up.
  const stackRight = new THREE.Vector3();
  const stackUp = new THREE.Vector3();
  function itemPoint(item: ItemDraw, out: Point): Point | null {
    const link = item.link === undefined ? undefined : particleById.get(item.link);
    if (link) return lerp(link.a, link.b, item.u, out);
    if (item.node === undefined) return null;
    const n = item.stack ?? 0;
    if (n >= STACK_SHOWN) return null;
    const p = lay.position(item.node);
    out.x = p.x + stackRight.x + stackUp.x * n;
    out.y = p.y + stackRight.y + stackUp.y * n;
    out.z = p.z + stackRight.z + stackUp.z * n;
    return out;
  }

  const screenPoint: Point = { x: 0, y: 0, z: 0 };
  function screenOfItem(item: ItemDraw, out = { x: 0, y: 0 }): { x: number; y: number } | null {
    const p = itemPoint(item, screenPoint);
    if (!p) return null;
    scratchPos.set(p.x, p.y + 0.3, p.z).project(camera);
    if (scratchPos.z > 1) return null;
    out.x = (scratchPos.x * 0.5 + 0.5) * canvasW;
    out.y = (-scratchPos.y * 0.5 + 0.5) * canvasH;
    return out;
  }

  // The point a thing's card hangs from: the top of its mesh (position plus about 1.2 × its
  // scale on y), projected to screen pixels. Nothing on a mark moves, so the card stays put.
  function screenOf(id: string): { x: number; y: number; depth: number } | null {
    const thing = world.thing(id);
    if (!thing || foldedIds.has(id)) return null;
    const p = lay.position(id);
    const size = sizeOf(thing);
    scratchTop.set(p.x, p.y + 1.2 * size, p.z);
    scratchPos.copy(scratchTop).project(camera);
    if (scratchPos.z > 1) return null;
    return {
      x: (scratchPos.x * 0.5 + 0.5) * canvasW,
      y: (-scratchPos.y * 0.5 + 0.5) * canvasH,
      depth: camera.position.distanceTo(scratchTop),
    };
  }

  function sightOf(id: string): { x: number; y: number } | null {
    if (!world.thing(id)) return null;
    const p = lay.position(id);
    scratchTop.set(camera.position.x - p.x, 0, camera.position.z - p.z);
    if (scratchTop.lengthSq() < 1e-6) return null;
    scratchTop.setLength(2).add(p);
    scratchPos.set(p.x, p.y, p.z).project(camera);
    scratchTop.project(camera);
    if (scratchPos.z > 1 || scratchTop.z > 1) return null;
    const x = (scratchTop.x - scratchPos.x) * canvasW;
    const y = (scratchPos.y - scratchTop.y) * canvasH;
    const len = Math.hypot(x, y);
    return len < 1e-6 ? null : { x: x / len, y: y / len };
  }

  // Fits the camera to the bounding box of the current world, so a preset (or a phone) opens on
  // the whole circuit instead of a fixed camera that may miss it.
  function frameAll(): void {
    const things = world.things; // folded ones too: a fold never moves the camera
    if (things.length === 0) return;
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (const t of things) {
      const p = lay.position(t.id);
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    // The room the world may use: below the HUD, above the toolbar, with a card's room at the
    // sides and above the highest thing.
    const hud = document.getElementById('hud')?.getBoundingClientRect().bottom ?? 0;
    const bar = document.querySelector<HTMLElement>(
      '#toolbar:not([hidden]), #explore-toolbar:not([hidden]), #bar[data-frame-bottom]',
    );
    // items.html's phone dock: the presses that stand over its bar (a source press) bound the frame too.
    const dock =
      bar?.id === 'bar' ? [...document.querySelectorAll("#menu[aria-expanded='false'] + #more #presses > button")] : [];
    const bottom = Math.min(
      bar ? bar.getBoundingClientRect().top : canvasH,
      ...dock
        .map((b) => b.getBoundingClientRect())
        .filter((r) => r.height > 0)
        .map((r) => r.top),
    );
    // items.html's phone bar (its bottom bar): a phone keeps a thin side margin, every pixel of width counts.
    const side = bar?.id === 'bar' ? 16 : 56;
    const left = side;
    const right = canvasW - side;
    // Room for the top row's labels (items.html's too, a desktop's included: round 7, a top switch's label stood over
    // the bar); the old `/` page keeps its 36 px.
    const top = hud + (bar?.id === 'bar' ? 60 : 36);
    const low = Math.max(bottom - 12, top + 40);
    const pts = things.flatMap((t) => {
      const p = lay.position(t.id);
      // FRAME_PAD of ground around each mark keeps its edge marks inside the screen.
      return [
        new THREE.Vector3(p.x - FRAME_PAD, 0, p.z + FRAME_PAD),
        new THREE.Vector3(p.x + FRAME_PAD, 0, p.z + FRAME_PAD),
        new THREE.Vector3(p.x, 3, p.z),
      ];
    });
    // A high three-quarter view (WS9: 55-65°); a portrait screen looks along x, so a left-to-right
    // machine runs down the tall axis.
    const portrait = camera.aspect < 1;
    // items.html's phone looks steeper (still WS9's high three-quarter view): its rows stand further apart, so a
    // node's chips and the label of the node above both have room.
    const phonePortrait = portrait && side === 16;
    let pitch = phonePortrait ? PHONE_PITCH : FRAME_PITCH;
    toyBoost = phonePortrait ? TOY_PHONE : 1;
    let cosP = Math.cos(pitch);
    let sinP = Math.sin(pitch);
    // Projects every point from a camera at `distance` over `target`; returns the screen bounds.
    function bounds(tx: number, tz: number, distance: number) {
      camera.position.set(portrait ? tx + distance * cosP : tx, distance * sinP, portrait ? tz : tz + distance * cosP);
      camera.lookAt(tx, 0, tz);
      camera.updateMatrixWorld(true);
      let x0 = Number.POSITIVE_INFINITY;
      let x1 = Number.NEGATIVE_INFINITY;
      let y0 = Number.POSITIVE_INFINITY;
      let y1 = Number.NEGATIVE_INFINITY;
      for (const v of pts) {
        scratchPos.copy(v).project(camera);
        const x = (scratchPos.x * 0.5 + 0.5) * canvasW;
        const y = (-scratchPos.y * 0.5 + 0.5) * canvasH;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
      return { x0, x1, y0, y1 };
    }
    // Bisect the nearest distance at which the box, slid to the centre of its room, fits. The slide is found at each
    // distance tried (play-test round 7: one slide, found at a far distance and kept for the near ones, held a desktop's
    // map to a postage stamp under a tall lesson plate: the room's centre is far below the screen's).
    let tx = cx;
    let tz = cz;
    let distance = 60;
    /** The target that centres the box in its room at distance d (three slides: each changes the box a little). */
    function centred(d: number): { x: number; z: number } {
      let x = cx;
      let z = cz;
      const perPx = (2 * d * Math.tan((camera.fov * Math.PI) / 360)) / canvasH;
      for (let round = 0; round < 3; round++) {
        const bb = bounds(x, z, d);
        const dx = ((bb.x0 + bb.x1) / 2 - (left + right) / 2) * perPx;
        // Centred in its room: a phone's map held by its width leaves room above and below it, and its top row's
        // labels need the room above as much as the bottom row's (play-test round 4: the services' top labels
        // stood on their toys over an empty lower third).
        const dy = (((bb.y0 + bb.y1) / 2 - (top + low) / 2) * perPx) / sinP;
        // Screen right is +x (landscape) or -z (portrait); screen down is toward the camera.
        if (portrait) {
          z -= dx;
          x += dy;
        } else {
          x += dx;
          z += dy;
        }
      }
      return { x, z };
    }
    // A phone whose fit is held by the width (the map leaves the screen's lower part empty) looks steeper, up to
    // PHONE_PITCH_MAX, so its rows spread down the tall axis and their labels get room (round 3: a crowded phone map
    // over an empty lower third).
    for (;;) {
      let near = 6;
      let far = 600;
      for (let i = 0; i < 24; i++) {
        const mid = (near + far) / 2;
        const c = centred(mid);
        const bb = bounds(c.x, c.z, mid);
        if (bb.x0 >= left && bb.x1 <= right && bb.y0 >= top && bb.y1 <= low) far = mid;
        else near = mid;
      }
      distance = far;
      ({ x: tx, z: tz } = centred(distance));
      const bb = bounds(tx, tz, distance);
      if (!phonePortrait || pitch >= PHONE_PITCH_MAX || bb.y1 - bb.y0 >= 0.85 * (low - top)) break;
      pitch = Math.min(PHONE_PITCH_MAX, pitch + PHONE_PITCH_STEP);
      cosP = Math.cos(pitch);
      sinP = Math.sin(pitch);
    }
    camera.position.set(portrait ? tx + distance * cosP : tx, distance * sinP, portrait ? tz : tz + distance * cosP);
    controls.target.set(tx, 0, tz);
    controls.update();
  }

  function resize(): void {
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvasW = width;
    canvasH = height;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    pointSize.value = tokenSize * renderer.getPixelRatio();
    pointScale.value = height / 2;
    glyphSize.value = GLYPH_SIZE * renderer.getPixelRatio();
    glyphMin.value = GLYPH_MIN_PX * renderer.getPixelRatio();
  }

  function orbit(dTheta: number, dPhi: number): void {
    const offset = camera.position.clone().sub(controls.target);
    const s = new THREE.Spherical().setFromVector3(offset);
    s.theta += dTheta;
    s.phi = Math.min(controls.maxPolarAngle, Math.max(controls.minPolarAngle, s.phi + dPhi));
    camera.position.copy(controls.target).add(offset.setFromSpherical(s));
    camera.lookAt(controls.target);
    controls.update();
  }

  refresh();

  return {
    renderer,
    camera,
    controls,
    setWorld(next, nextLayout) {
      world = next;
      lay = nextLayout;
      linkFrom = null;
      // Explore and Build both use ids t0, t1, ..., so an id from one world must never carry
      // held state into the other.
      colourShown.clear();
      afterShown.clear();
      holdShown.clear();
      progressShown.clear();
      pulsedAt.clear();
      roseAt.clear();
      replay = null;
      parked = [];
      refresh();
    },
    setMode(next) {
      mode = next;
      grid.visible = next === 'build';
      updateLockMarkers();
      refresh();
    },
    setSim(next) {
      const prevRose = sim?.rose;
      sim = next;
      if (next) {
        const now = performance.now();
        // Compare contents, not the Set object: a world edit sends a fresh Set of the same ids.
        for (const id of next.rose) {
          if (!prevRose?.has(id)) roseAt.set(id, now);
        }
      }
      refreshColours();
    },
    setReplay(next, hopMs) {
      // A parking hop that was waiting stays parked until its wait rises; one whose wait rose is
      // dropped, because the new replay carries on from it.
      if (replay) {
        for (const hop of replay.hops) {
          if (!hop.parks) continue;
          if (parked.some((p) => p.link === hop.link && p.key === hop.key)) continue;
          parked.push(hop);
        }
      }
      parked = parked.filter((hop) => !(hop.b in next.lightAt));
      replay = next;
      replayStart = performance.now();
      replayHop = hopMs;
    },
    setFrac(f) {
      if (sim) sim.frac = f;
    },
    setItems(items) {
      itemDraws = items;
    },
    setLitLinks(ids) {
      litLinks = ids;
      chainIds = new Set(world.links.filter((l) => ids.has(l.id)).flatMap((l) => [l.a, l.b]));
      rebuildLinks();
      refreshColours();
    },
    setQuiet(ids) {
      quietIds = ids;
      rebuildGround();
    },
    setFolded(ids) {
      foldedIds = ids;
      refresh();
    },
    setGroups(next) {
      groups = next;
      rebuildPlates();
    },
    groupAnchor,
    setNodeStates(states, fill) {
      nodeStates = states;
      waitFills = fill;
    },
    frame,
    resize,
    frameAll,
    orbit,
    screenOf,
    sightOf,
    screenOfItem,
    setSkins(next) {
      skins = next;
      loadToys();
      syncToys();
    },
    onToys(cb) {
      toysChanged = cb;
      cb(new Set(toys.keys()));
    },
    markBox,
    moveMark,
    drawCalls() {
      return renderer.info.render.calls;
    },
    pick,
    pickLink,
    groundPoint,
    refresh,
    refreshColours,
    beginLink,
    dragLinkTo,
    endLink,
    dispose() {
      controls.dispose();
      // The toys' own material clones, then the templates they share geometry (and textures) with.
      for (const toy of toys.values()) for (const { m } of toy.mats) m.dispose();
      toys.clear();
      for (const t of templates.values())
        t.root.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.geometry.dispose();
          for (const m of [mesh.material].flat() as THREE.MeshStandardMaterial[]) {
            m.map?.dispose();
            m.dispose();
          }
        });
      templates.clear();
      glyphTexture.dispose();
      glyphGeometry.dispose();
      glyphMaterial.dispose();
      discGeometry.dispose();
      discMaterial.dispose();
      discMesh.dispose();
      renderer.dispose();
    },
  };
}

/** A flat band on y: the annulus r0..r1 from angle `start` over `sweep`, as triangles. */
function band(
  pos: number[],
  col: number[],
  cx: number,
  y: number,
  cz: number,
  r0: number,
  r1: number,
  start: number,
  sweep: number,
  colour: THREE.Color,
): void {
  const segs = Math.max(2, Math.ceil((sweep / (2 * Math.PI)) * 32));
  for (let i = 0; i < segs; i++) {
    const a0 = start + (sweep * i) / segs;
    const a1 = start + (sweep * (i + 1)) / segs;
    const quad = [
      [r0, a0],
      [r1, a0],
      [r1, a1],
      [r0, a0],
      [r1, a1],
      [r0, a1],
    ];
    for (const [r, a] of quad) {
      pos.push(cx + r * Math.cos(a), y, cz + r * Math.sin(a));
      col.push(colour.r, colour.g, colour.b);
    }
  }
}

function lerp(a: Point, b: Point, t: number, out: Point = { x: 0, y: 0, z: 0 }): Point {
  out.x = a.x + (b.x - a.x) * t;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.z + (b.z - a.z) * t;
  return out;
}

function arcControl(a: Point, b: Point): Point {
  const mid = new THREE.Vector3((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  const dir = new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z);
  const length = dir.length() || 1;
  dir.normalize();
  const perp = new THREE.Vector3().crossVectors(dir, Y_AXIS);
  if (perp.lengthSq() < 1e-6) perp.set(1, 0, 0);
  perp.normalize();
  const lift = 0.25 * length;
  return { x: mid.x + perp.x * lift, y: mid.y + perp.y * lift + lift * 0.4, z: mid.z + perp.z * lift };
}

function quadPoint(a: Point, c: Point, b: Point, t: number, out: Point = { x: 0, y: 0, z: 0 }): Point {
  const u = 1 - t;
  out.x = u * u * a.x + 2 * u * t * c.x + t * t * b.x;
  out.y = u * u * a.y + 2 * u * t * c.y + t * t * b.y;
  out.z = u * u * a.z + 2 * u * t * c.z + t * t * b.z;
  return out;
}

function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
