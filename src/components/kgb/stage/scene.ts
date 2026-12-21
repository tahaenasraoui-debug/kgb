import {
  Color,
  DirectionalLight,
  Group,
  Material,
  Mesh,
  NeutralToneMapping,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  Sprite,
  Texture,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { RomSystem } from "@/lib/kgb/types";
import { CART_COLORS } from "./cart-colors";
import {
  buildAdvance,
  buildClamshell,
  buildFloorShadow,
  buildPortal,
  CartFactory,
  type Clamshell,
  type Portal,
} from "./models";

export const CARTS_PER_PAGE = 8;

const FULL_FLIGHT = 2.3;
const QUICK_FLIGHT = 0.85;
const DS_FLIGHT = 1.5;
const LAUNCH_GAP = 0.11;
const MAX_FLIGHTS = 8;
const ORBIT_CARDS = 5;
/** Seconds of idle motion after the last interaction before drawing stops completely. */
const IDLE_SECONDS = 14;
const FOV = 28;

export type StageCart = {
  id: string;
  system: RomSystem;
  color: number;
  /** Extracted from a 3DS file, so it travels through the portal instead of just appearing. */
  converted: boolean;
};

export type PlaceCart = (
  id: string,
  box: { x: number; y: number; w: number; h: number } | null,
) => void;

/** Which conversion is on stage: 3DS file to cartridge, or cartridge to DS card. */
export type StageAct = "rom" | "ds";

type Entity = {
  cart: StageCart;
  group: Group;
  /** Shown until the portal, then replaced by `body`. */
  before: Group | null;
  body: Group;
  form: StageAct;
  /** Flight progress from 0 to 1, or null once it has landed. */
  t: number | null;
  delay: number;
  duration: number;
  from: Vector3;
  /** Orbiting card this one takes off from, or -1 to leave from where it already is. */
  orbitIndex: number;
  /** Lands behind the visible page and then leaves the scene. */
  tucked: boolean;
  scale: number;
  slot: Vector3;
};

type Layout = {
  source: Vector3;
  portal: Vector3;
  grid: Vector3;
  target: Vector3;
  w: number;
  h: number;
};

/** Click target size per cartridge shape, in world units. */
const FOOTPRINT = { gba: [1, 0.7], tall: [0.8, 0.9], ds: [0.78, 0.82] } as const;

function damp(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

function layoutFor(aspect: number, loaded: boolean): Layout {
  if (aspect < 1.5) {
    return loaded
      ? {
          source: new Vector3(-1.3, 2.75, 0),
          portal: new Vector3(1.65, 2.9, 0),
          grid: new Vector3(0, 0.35, 0.4),
          target: new Vector3(0, -2.7, 0),
          w: 5.6,
          h: 9,
        }
      : {
          source: new Vector3(-1.1, 1.5, 0),
          portal: new Vector3(1.6, 0.55, -0.4),
          grid: new Vector3(0, 0, 0.4),
          target: new Vector3(-0.35, -1.85, 0),
          w: 5.6,
          h: 6.6,
        };
  }
  return loaded
    ? {
        source: new Vector3(-4.8, 0.05, 0),
        portal: new Vector3(-2.2, 0, 0),
        grid: new Vector3(1.05, 0, 0.4),
        target: new Vector3(5.35, 0, 0),
        w: 14.4,
        h: 4.1,
      }
    : {
        source: new Vector3(-3.45, 0.05, 0),
        portal: new Vector3(0, 0, 0),
        grid: new Vector3(1.05, 0, 0.4),
        target: new Vector3(3.8, 0, 0),
        w: 11.6,
        h: 4.1,
      };
}

export class PortalScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.1, 100);
  private readonly carts: CartFactory;
  private readonly ds: Clamshell;
  private readonly gba: ReturnType<typeof buildAdvance>;
  private readonly nds: Clamshell;
  private readonly shadows: Sprite[] = [];
  private readonly tints = {
    rom: [new Color(0x2f7bff), new Color(0xff5a3c)],
    ds: [new Color(0xf0432a), new Color(0xe6ebf2)],
  } as const;
  private readonly portal: Portal;
  private readonly orbit: { group: Group; scale: number }[] = [];
  private readonly entities = new Map<string, Entity>();
  private readonly seen = new Set<string>();
  private readonly environment: Texture;

  private act: StageAct = "rom";
  private items: StageCart[] = [];
  private page = 0;
  private width = 0;
  private height = 0;
  private aspect = 2;
  private worldHeight = 4.4;
  private pointer = { x: 0, y: 0 };
  private tilt = { x: 0, y: 0 };
  private hover: string | null = null;
  private excited = false;
  private lidAngle = 1.5;
  private gbaTurn = -0.36;
  private halo = 1;
  private readonly away = new Vector3();
  private readonly spot = [new Vector3(), new Vector3()] as const;
  private pulse = 0;
  private clock = 0;
  private orbitAngle = 0;
  private frame = 0;
  private last = 0;
  private activeUntil = 0;
  private paused = false;
  private placed = false;
  private nextLaunch = 0;
  private playedFull = false;
  private slowFrames = 0;
  private maxRatio: number;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly place: PlaceCart,
    private reduced: boolean,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.setClearColor(0x000000, 0);
    this.maxRatio = Math.min(window.devicePixelRatio || 1, 1.75);

    // One reflection map, rendered once. It does the job of live reflections and extra lights.
    const pmrem = new PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.environment = pmrem.fromScene(room, 0.03).texture;
    room.dispose();
    pmrem.dispose();
    this.scene.environment = this.environment;
    this.scene.environmentIntensity = 0.75;
    const key = new DirectionalLight(0xffffff, 1.6);
    key.position.set(-3, 5, 6);
    this.scene.add(key);

    this.carts = new CartFactory(this.environment);
    this.ds = buildClamshell(this.environment, "wide");
    this.nds = buildClamshell(this.environment, "classic");
    this.gba = buildAdvance(this.environment);
    this.portal = buildPortal();
    // The visible face looks back toward the 3DS: carts enter it and leave from behind.
    this.portal.group.rotation.y = -0.72;
    this.scene.add(
      this.ds.group,
      this.gba.group,
      this.nds.group,
      this.portal.group,
      this.portal.glow,
    );
    this.nds.group.scale.setScalar(0.88);
    for (let i = 0; i < 4; i++) {
      const shadow = buildFloorShadow();
      shadow.renderOrder = -1;
      this.shadows.push(shadow);
      this.scene.add(shadow);
    }
    this.ds.group.scale.setScalar(0.92);
    this.gba.group.scale.setScalar(0.9);

    for (let i = 0; i < ORBIT_CARDS; i++) {
      const group = this.carts.card((i * 2 + 1) % CART_COLORS.length);
      this.scene.add(group);
      this.orbit.push({ group, scale: 1 });
    }
    canvas.addEventListener("webglcontextrestored", this.wake);
  }

  resize(width: number, height: number) {
    if (width < 2 || height < 2) return;
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.aspect = width / height;
    this.renderer.setPixelRatio(this.maxRatio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
    this.wake();
  }

  setReduced(reduced: boolean) {
    this.reduced = reduced;
    this.wake();
  }

  setPaused(paused: boolean) {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    } else {
      this.wake();
    }
  }

  setExcited(excited: boolean) {
    if (this.excited === excited) return;
    this.excited = excited;
    this.wake();
  }

  setPointer(x: number, y: number) {
    if (this.reduced) return;
    this.pointer = { x, y };
    this.wake();
  }

  setHover(id: string | null) {
    if (this.hover === id) return;
    this.hover = id;
    this.wake();
  }

  setAct(act: StageAct) {
    if (this.act === act) return;
    this.act = act;
    let order = 0;
    for (const [id, entity] of this.entities) {
      if (entity.tucked) {
        this.removeEntity(id);
        continue;
      }
      if (entity.before) entity.group.remove(entity.before);
      entity.before = null;
      const old = entity.body;
      entity.body = this.bodyFor(entity.cart);
      entity.form = act;
      entity.group.add(entity.body);
      if (act === "ds" && !this.reduced && entity.group.visible) {
        old.visible = true;
        entity.before = old;
        entity.body.visible = false;
        entity.t = 0;
        entity.delay = order++ * LAUNCH_GAP;
        entity.duration = DS_FLIGHT;
        entity.orbitIndex = -1;
      } else {
        entity.group.remove(old);
        entity.group.visible = false;
        entity.t = null;
        entity.scale = this.reduced ? 1 : 0.6;
      }
    }
    this.wake();
  }

  private bodyFor(cart: StageCart): Group {
    return this.act === "ds"
      ? this.carts.chip(cart.color)
      : this.carts.cart(cart.system, cart.color);
  }

  setItems(items: StageCart[], page: number) {
    const pageChanged = page !== this.page;
    this.items = items;
    this.page = page;
    const ids = new Set(items.map((item) => item.id));
    for (const id of this.seen) if (!ids.has(id)) this.seen.delete(id);

    const start = page * CARTS_PER_PAGE;
    const visible = new Set(items.slice(start, start + CARTS_PER_PAGE).map((item) => item.id));
    for (const [id, entity] of this.entities) {
      if (!ids.has(id) || (!visible.has(id) && (entity.t === null || pageChanged))) {
        this.removeEntity(id);
      } else {
        entity.tucked = !visible.has(id);
      }
    }

    for (const item of items) {
      const isNew = !this.seen.has(item.id);
      this.seen.add(item.id);
      if (this.entities.has(item.id)) continue;
      const shown = visible.has(item.id);
      const flights = [...this.entities.values()].filter((e) => e.t !== null).length;
      const flies =
        isNew && item.converted && this.act === "rom" && !this.reduced && flights < MAX_FLIGHTS;
      if (shown || flies) this.addEntity(item, flies, !shown);
    }
    this.wake();
  }

  /** Restarts drawing. It stops by itself once everything has settled. */
  readonly wake = () => {
    this.activeUntil = performance.now() + (this.reduced ? 0 : IDLE_SECONDS * 1000);
    if (this.frame || this.paused) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  };

  dispose() {
    this.paused = true;
    cancelAnimationFrame(this.frame);
    this.canvas.removeEventListener("webglcontextrestored", this.wake);
    this.carts.dispose();
    this.scene.traverse((object) => {
      if (object instanceof Sprite) {
        object.material.map?.dispose();
        object.material.dispose();
        return;
      }
      if (!(object instanceof Mesh)) return;
      object.geometry.dispose();
      const materials: Material[] = Array.isArray(object.material)
        ? object.material
        : [object.material];
      for (const material of materials) {
        for (const value of Object.values(material)) {
          if (value instanceof Texture) value.dispose();
        }
        material.dispose();
      }
    });
    this.environment.dispose();
    this.renderer.dispose();
  }

  private addEntity(cart: StageCart, flies: boolean, tucked: boolean) {
    const group = new Group();
    const body = this.bodyFor(cart);
    group.add(body);
    let before: Group | null = null;
    let delay = 0;
    let orbitIndex = -1;
    const from = new Vector3();
    if (flies) {
      before = this.carts.card(cart.color);
      group.add(before);
      body.visible = false;
      delay = Math.max(0, this.nextLaunch - this.clock);
      this.nextLaunch = this.clock + delay + LAUNCH_GAP;
      orbitIndex = this.seen.size % ORBIT_CARDS;
    }
    group.visible = false;
    this.scene.add(group);
    this.entities.set(cart.id, {
      cart,
      group,
      before,
      body,
      form: this.act,
      t: flies ? 0 : null,
      delay,
      duration: this.playedFull ? QUICK_FLIGHT : FULL_FLIGHT,
      from,
      orbitIndex,
      tucked,
      scale: flies ? 1 : this.reduced ? 1 : 0.6,
      slot: new Vector3(),
    });
  }

  private removeEntity(id: string) {
    const entity = this.entities.get(id);
    if (!entity) return;
    this.scene.remove(entity.group);
    this.entities.delete(id);
    this.place(id, null);
  }

  /** One or two games get bigger cartridges so they do not look lost. */
  private restScale(): number {
    return this.items.length <= 2 ? 1.5 : 1;
  }

  private slotFor(entity: Entity, grid: Vector3, out: Vector3): Vector3 {
    const start = this.page * CARTS_PER_PAGE;
    const pageItems = this.items.slice(start, start + CARTS_PER_PAGE);
    const index = pageItems.findIndex((item) => item.id === entity.cart.id);
    if (index < 0) return out.set(grid.x, grid.y + 0.25, grid.z - 1.1);
    const columns = 4;
    const spread = pageItems.length <= 2 ? 1.75 : 1.14;
    const rows = Math.ceil(pageItems.length / columns);
    const row = Math.floor(index / columns);
    const inRow = Math.min(columns, pageItems.length - row * columns);
    const column = (index % columns) - (inRow - 1) / 2;
    return out.set(
      grid.x + column * spread,
      grid.y + ((rows - 1) / 2 - row) * 1.12,
      grid.z - Math.abs(column) * 0.12,
    );
  }

  private readonly tick = (now: number) => {
    this.frame = 0;
    if (this.paused) return;
    const flying = [...this.entities.values()].some((e) => e.t !== null);
    // Idle drift does not need the full refresh rate.
    if (!flying && !this.hover && now - this.last < 30) {
      this.frame = requestAnimationFrame(this.tick);
      return;
    }
    const elapsed = (now - this.last) / 1000;
    this.last = now;
    // Slow devices skip frames instead of playing in slow motion.
    const dt = Math.min(elapsed, 0.2);
    if (flying) this.watchFrameRate(elapsed);
    const moving = this.update(dt, now);
    this.renderer.render(this.scene, this.camera);
    if (moving || now < this.activeUntil) this.frame = requestAnimationFrame(this.tick);
  };

  /** Drops the render resolution once if this device cannot keep up. */
  private watchFrameRate(elapsed: number) {
    if (this.maxRatio <= 1) return;
    this.slowFrames = elapsed > 0.028 ? this.slowFrames + 1 : Math.max(0, this.slowFrames - 1);
    if (this.slowFrames < 24) return;
    this.maxRatio = 1;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(this.width, this.height, false);
  }

  private update(dt: number, now: number): boolean {
    const snap = this.reduced || !this.placed;
    const drift = this.reduced ? 0 : Math.min(1, Math.max(0, (this.activeUntil - now) / 1800));
    this.clock += dt;
    const layout = layoutFor(this.aspect, this.items.length > 0);
    let moving = false;

    const targetHeight = Math.max(layout.h, layout.w / this.aspect);
    this.worldHeight = snap ? targetHeight : damp(this.worldHeight, targetHeight, 5, dt);
    this.camera.position.set(0, 0, this.worldHeight / 2 / Math.tan((FOV * Math.PI) / 360));
    // Changing act slides the line-up along: the GBA stops being the destination and becomes
    // the source, so one portal tells both halves of the story.
    const ds = this.act === "ds";
    const away = this.away.set(Math.max(layout.w, this.worldHeight * this.aspect) * 1.1, 0, 0);
    const targets = [
      [this.ds.group, ds ? this.spot[0].copy(layout.source).sub(away) : layout.source],
      [this.gba.group, ds ? layout.source : layout.target],
      [this.nds.group, ds ? layout.target : this.spot[1].copy(layout.target).add(away)],
      [this.portal.group, layout.portal],
    ] as const;
    targets.forEach(([object, target], index) => {
      if (snap) object.position.copy(target);
      else object.position.lerp(target, 1 - Math.exp(-5 * dt));
      if (object.position.distanceToSquared(target) > 1e-5) moving = true;
      const shadow = this.shadows[index];
      const gap = object === this.portal.group ? 1.45 : object === this.gba.group ? 1.2 : 1.5;
      // Pushed back behind the carts, so x is widened to stay under its console in perspective.
      const reach = 1 + 1.8 / this.camera.position.z;
      shadow.position.set(
        object.position.x * reach,
        (object.position.y - gap) * reach,
        object.position.z - 1.8,
      );
      shadow.scale.set(object === this.portal.group ? 2.4 : 3.7, 0.5, 1);
    });
    this.portal.glow.position.copy(this.portal.group.position);
    this.portal.glow.position.z -= 1.6;
    this.placed = true;

    const [from, to] = this.tints[this.act];
    const blend = snap ? 1 : 1 - Math.exp(-4 * dt);
    this.portal.disc.uniforms.uFrom.value.lerp(from, blend);
    this.portal.disc.uniforms.uTo.value.lerp(to, blend);
    // The halo texture is blue, so it fades out for the red portal.
    this.halo = snap ? (ds ? 0 : 1) : damp(this.halo, ds ? 0 : 1, 4, dt);

    this.tilt.x = damp(this.tilt.x, this.pointer.x, 6, dt);
    this.tilt.y = damp(this.tilt.y, this.pointer.y, 6, dt);
    const sway = Math.sin(this.clock * 0.8) * 0.05 * drift;
    this.ds.group.rotation.set(-0.62 - this.tilt.y * 0.16, 0.3 + this.tilt.x * 0.3 + sway, 0.02);
    const turn = ds ? 0.34 : -0.36;
    this.gbaTurn = snap ? turn : damp(this.gbaTurn, turn, 4, dt);
    this.gba.group.rotation.set(
      -0.16 - this.tilt.y * 0.16,
      this.gbaTurn + this.tilt.x * 0.3 - sway,
      0,
    );
    this.nds.group.rotation.set(-0.58 - this.tilt.y * 0.16, -0.32 + this.tilt.x * 0.3 - sway, 0);
    this.nds.lid.rotation.x = 0.5;

    const lidTarget = this.excited ? 0.12 : 0.5;
    this.lidAngle = snap ? lidTarget : damp(this.lidAngle, lidTarget, 5, dt);
    if (Math.abs(this.lidAngle - lidTarget) > 0.002) moving = true;
    this.ds.lid.rotation.x = this.lidAngle;

    this.pulse = damp(this.pulse, this.excited ? 0.45 : 0, 4, dt);
    if (this.pulse > 0.01) moving = true;

    this.orbitAngle += dt * (this.excited ? 1.5 : 0.42) * drift;
    this.orbit.forEach((card, index) => {
      this.orbitPosition(index, card.group.position);
      card.scale = damp(card.scale, 1, 3, dt);
      card.group.scale.setScalar(card.scale * 0.92);
      const spin = this.orbitAngle * 1.4 + index * 1.7;
      card.group.rotation.set(0.15, Math.sin(spin) * 0.7, Math.cos(spin) * 0.18);
    });

    for (const [id, entity] of this.entities) {
      if (this.updateEntity(id, entity, layout, dt, snap)) moving = true;
    }

    // Set last: a cartridge crossing the portal raises the pulse during this same frame.
    this.portal.disc.uniforms.uTime.value += dt * (0.25 + 0.75 * drift + this.pulse * 2);
    this.portal.disc.uniforms.uPulse.value = this.pulse;
    this.portal.halo.opacity = (0.5 + this.pulse * 0.4) * this.halo;
    for (const material of this.ds.glow) material.emissiveIntensity = 0.85 + this.pulse * 0.7;
    return moving;
  }

  private orbitPosition(index: number, out: Vector3): Vector3 {
    const angle = this.orbitAngle + (index / ORBIT_CARDS) * Math.PI * 2;
    const center = this.ds.group.position;
    return out.set(
      center.x + Math.cos(angle) * 1.45,
      center.y + Math.sin(angle) * 0.62 + Math.cos(angle) * 0.3,
      center.z + Math.sin(angle) * -1.7,
    );
  }

  private updateEntity(
    id: string,
    entity: Entity,
    layout: Layout,
    dt: number,
    snap: boolean,
  ): boolean {
    const { group } = entity;
    const slot = this.slotFor(entity, layout.grid, entity.slot);

    if (entity.t !== null) {
      if (entity.delay > 0) {
        entity.delay -= dt;
        return true;
      }
      if (!group.visible) {
        // Take off from wherever the matching card is orbiting right now.
        const source = this.orbit[entity.orbitIndex];
        entity.from.copy(source.group.position);
        source.scale = 0;
        group.visible = true;
      } else if (entity.t === 0 && entity.orbitIndex < 0) {
        entity.from.copy(group.position);
      }
      const before = entity.t;
      entity.t = Math.min(1, entity.t + dt / entity.duration);
      this.fly(entity, entity.t, slot);
      if (before < 0.5 && entity.t >= 0.5) {
        if (entity.before) entity.before.visible = false;
        entity.body.visible = true;
        this.pulse = 1;
      }
      if (entity.t >= 1) {
        entity.t = null;
        this.playedFull = true;
        if (entity.before) group.remove(entity.before);
        entity.before = null;
        if (entity.tucked) {
          this.removeEntity(id);
          return true;
        }
      }
      if (entity.body.visible && !entity.tucked) this.report(id, entity);
      return true;
    }

    const hovered = this.hover === id;
    const targetScale = this.restScale() * (hovered ? 1.2 : 1);
    const tiltY = hovered ? this.tilt.x * 0.3 - 0.25 : this.tilt.x * 0.18;
    if (!group.visible || snap) {
      group.visible = true;
      group.position.copy(slot);
      if (snap) entity.scale = targetScale;
    }
    if (hovered) slot.z += 0.35;
    group.position.lerp(slot, 1 - Math.exp(-9 * dt));
    entity.scale = damp(entity.scale, targetScale, 14, dt);
    group.scale.setScalar(entity.scale);
    group.rotation.x = damp(group.rotation.x, -0.08 - this.tilt.y * 0.12, 9, dt);
    group.rotation.y = damp(group.rotation.y, tiltY, 9, dt);
    group.rotation.z = damp(group.rotation.z, 0, 9, dt);
    this.report(id, entity);
    return (
      group.position.distanceToSquared(slot) > 1e-5 || Math.abs(entity.scale - targetScale) > 0.002
    );
  }

  private readonly control = new Vector3();
  private readonly gate = new Vector3();

  private fly(entity: Entity, t: number, slot: Vector3) {
    const { group } = entity;
    const gate = this.gate.copy(this.portal.group.position);
    const angle = this.portal.group.rotation.y;
    // Direction of travel through the disc, away from its visible face.
    const dx = -Math.sin(angle);
    const dz = -Math.cos(angle);
    const inbound = t < 0.5;
    const local = inbound ? t * 2 : t * 2 - 1;
    // Speeds up into the portal, then slows down into the slot.
    const k = inbound ? local * local : 1 - Math.pow(1 - local, 3);
    const start = inbound ? entity.from : gate;
    const end = inbound ? gate : slot;
    const reach = inbound ? -1.9 : 1.5;
    this.control.set(gate.x + dx * reach, gate.y + (inbound ? 0.9 : 0.35), gate.z + dz * reach);
    const a = (1 - k) * (1 - k);
    const b = 2 * (1 - k) * k;
    const c = k * k;
    group.position.set(
      start.x * a + this.control.x * b + end.x * c,
      start.y * a + this.control.y * b + end.y * c,
      start.z * a + this.control.z * b + end.z * c,
    );
    const size = entity.orbitIndex < 0 ? this.restScale() : 1;
    const squeeze = inbound ? size - (size - 0.55) * k : 0.55 + (this.restScale() - 0.55) * k;
    entity.scale = squeeze;
    group.scale.setScalar(squeeze);
    const settle = inbound ? k : 1 - k;
    group.rotation.set(settle * 0.9, (inbound ? k : k - 1) * Math.PI * 2, settle * 0.6);
  }

  private readonly projected = new Vector3();

  private report(id: string, entity: Entity) {
    const shape = entity.form === "ds" ? "ds" : entity.cart.system === "gba" ? "gba" : "tall";
    const [wide, tall] = FOOTPRINT[shape];
    const p = this.projected.copy(entity.group.position);
    const distance = this.camera.position.z - p.z;
    this.camera.updateMatrixWorld();
    p.project(this.camera);
    const perUnit = this.height / (2 * Math.tan((FOV * Math.PI) / 360) * distance);
    this.place(id, {
      x: ((p.x + 1) / 2) * this.width,
      y: ((1 - p.y) / 2) * this.height,
      w: wide * perUnit * entity.scale,
      h: tall * perUnit * entity.scale,
    });
  }
}
