import {
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  ShaderMaterial,
  Shape,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  type BufferGeometry,
  type Material,
  type Texture,
} from "three";
import type { RomSystem } from "@/lib/kgb/types";
import { CART_COLORS } from "./cart-colors";

/*
 * Every model here is an original, generic handheld built from primitives. Keep it that way:
 * no logos, console names, button letters, game art, or manufacturer colour schemes.
 */

function roundedShape(w: number, h: number, r: number): Shape {
  const x = w / 2;
  const y = h / 2;
  const s = new Shape();
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y);
  s.quadraticCurveTo(x, -y, x, -y + r);
  s.lineTo(x, y - r);
  s.quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y);
  s.quadraticCurveTo(-x, y, -x, y - r);
  s.lineTo(-x, -y + r);
  s.quadraticCurveTo(-x, -y, -x + r, -y);
  return s;
}

/** Extrudes an outline into a slab centred on z = 0. The outline grows by `bevel` on each side. */
function extrude(shape: Shape, depth: number, bevel: number): BufferGeometry {
  const core = Math.max(0.001, depth - bevel * 2);
  const geometry = new ExtrudeGeometry(shape, {
    depth: core,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
    curveSegments: 10,
  });
  geometry.translate(0, 0, -core / 2);
  return geometry;
}

function slab(w: number, h: number, depth: number, r: number, bevel: number): BufferGeometry {
  return extrude(roundedShape(w - bevel * 2, h - bevel * 2, r), depth, bevel);
}

function add(
  parent: Group,
  geometry: BufferGeometry,
  material: Material,
  x = 0,
  y = 0,
  z = 0,
): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function screenMaterial(
  environment: Texture,
  w: number,
  h: number,
  from: string,
  to: string,
): MeshStandardMaterial {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, from);
    sky.addColorStop(1, to);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    // Abstract pixel hills, so the screen looks lit without borrowing any game's art.
    const cell = Math.round(h / 12);
    for (let x = 0; x < w; x += cell) {
      const far = Math.round(3 + Math.sin(x / 31) * 1.6);
      const near = Math.round(2 + Math.sin(x / 19 + 2) * 1.2);
      ctx.fillStyle = "rgba(255,255,255,0.2)";
      ctx.fillRect(x, h - far * cell, cell, far * cell);
      ctx.fillStyle = "rgba(23,30,43,0.4)";
      ctx.fillRect(x, h - near * cell, cell, near * cell);
    }
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return new MeshStandardMaterial({
    color: 0x05070c,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: 0.85,
    envMap: environment,
    envMapIntensity: 0.12,
    roughness: 0.12,
    metalness: 0,
  });
}

function dpad(parent: Group, material: Material, size: number, x: number, y: number, z: number) {
  const arm = size / 3;
  add(parent, slab(size, arm, 0.08, 0.02, 0.015), material, x, y, z);
  add(parent, slab(arm, size, 0.08, 0.02, 0.015), material, x, y, z);
}

function roundButton(radius: number): BufferGeometry {
  return new CylinderGeometry(radius * 0.92, radius, 0.08, 24).rotateX(Math.PI / 2);
}

export type Clamshell = { group: Group; lid: Group; glow: MeshStandardMaterial[] };

/**
 * Folding two-screen handheld. The origin sits on the hinge. "wide" is the machine games come
 * from: slim, with a widescreen lid. "classic" is the older, thicker one with two equal screens.
 */
export function buildClamshell(environment: Texture, kind: "wide" | "classic"): Clamshell {
  const wide = kind === "wide";
  const group = new Group();
  const body = new MeshPhysicalMaterial({
    color: wide ? 0x1f56c9 : 0x2c3038,
    metalness: wide ? 0.4 : 0.3,
    roughness: wide ? 0.3 : 0.34,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
  });
  const inner = new MeshStandardMaterial({
    color: wide ? 0x10151f : 0x3a3f49,
    roughness: 0.38,
    metalness: 0.2,
    envMap: environment,
    envMapIntensity: 0.4,
  });
  const control = new MeshStandardMaterial({
    color: wide ? 0x394355 : 0x9aa1ad,
    roughness: 0.3,
    metalness: 0.25,
  });
  const depth = wide ? 0.24 : 0.32;
  const top = depth / 2;
  const corner = wide ? 0.16 : 0.09;

  const base = new Group();
  base.position.y = -0.8;
  group.add(base);
  add(base, slab(2.7, 1.5, depth, corner, 0.05), body);
  add(base, slab(2.56, 1.36, 0.04, corner * 0.75, 0.015), inner, 0, 0, top - 0.005);
  const lower = wide
    ? screenMaterial(environment, 192, 144, "#f6d34a", "#c9352b")
    : screenMaterial(environment, 192, 144, "#dfe5ec", "#7d8896");
  const frame = new MeshStandardMaterial({ color: 0x0c0f15, roughness: 0.3 });
  add(base, slab(1.3, 1.0, 0.03, 0.03, 0.01), wide ? control : frame, 0, 0.06, top + 0.01);
  add(base, new PlaneGeometry(1.14, 0.84), lower, 0, 0.06, top + 0.028);
  if (wide) {
    add(base, roundButton(0.17), control, -0.96, 0.3, top + 0.04);
    add(base, new TorusGeometry(0.13, 0.018, 8, 28), inner, -0.96, 0.3, top + 0.08);
    dpad(base, control, 0.36, -0.96, -0.24, top + 0.03);
  } else {
    dpad(base, control, 0.46, -0.97, 0.08, top + 0.03);
  }
  const face = roundButton(0.085);
  for (const [x, y] of [
    [0, 0.16],
    [0, -0.16],
    [0.16, 0],
    [-0.16, 0],
  ]) {
    add(base, face, control, 0.96 + x, (wide ? 0.24 : 0.08) + y, top + 0.04);
  }
  const pill = slab(0.22, 0.07, 0.04, 0.025, 0.01);
  if (wide) {
    for (const x of [-0.28, 0, 0.28]) add(base, pill, control, x, -0.57, top + 0.02);
  } else {
    for (const y of [0.48, 0.58]) add(base, pill, control, 0.96, y, top + 0.02);
  }

  const lid = new Group();
  group.add(lid);
  const lidDepth = wide ? 0.15 : 0.2;
  const lidTop = lidDepth / 2;
  add(lid, slab(2.7, 1.5, lidDepth, corner, 0.05), body, 0, 0.8, 0);
  add(lid, slab(2.56, 1.36, 0.04, corner * 0.75, 0.015), inner, 0, 0.8, lidTop - 0.005);
  const upper = wide
    ? screenMaterial(environment, 320, 192, "#8fd4f8", "#3d62b8")
    : screenMaterial(environment, 192, 144, "#ff9a7a", "#cf3320");
  if (!wide) add(lid, slab(1.3, 1.0, 0.03, 0.03, 0.01), frame, 0, 0.82, lidTop + 0.01);
  add(
    lid,
    wide ? new PlaneGeometry(1.76, 1.04) : new PlaneGeometry(1.14, 0.84),
    upper,
    0,
    0.82,
    lidTop + 0.028,
  );
  const hole = new CircleGeometry(wide ? 0.02 : 0.026, 10);
  const holeMaterial = new MeshBasicMaterial({ color: 0x020306 });
  const pitch = wide ? 0.075 : 0.1;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      add(
        lid,
        hole,
        holeMaterial,
        side * ((wide ? 1.08 : 0.97) + ((i % 3) - 1) * pitch),
        0.8 + (Math.floor(i / 3) - 1) * pitch,
        lidTop + 0.019,
      );
    }
  }

  const hinge = new CylinderGeometry(0.1, 0.1, 0.7, 20).rotateZ(Math.PI / 2);
  add(group, hinge, body, -0.9, 0, 0);
  add(group, hinge, body, 0.9, 0, 0);
  const barrel = new CylinderGeometry(0.085, 0.085, 1.06, 20).rotateZ(Math.PI / 2);
  add(group, barrel, inner);
  return { group, lid, glow: [upper, lower] };
}

/** Wide single-screen handheld. */
export function buildAdvance(environment: Texture): { group: Group; glow: MeshStandardMaterial[] } {
  const group = new Group();
  const body = new MeshPhysicalMaterial({
    color: 0xd4351f,
    envMap: environment,
    envMapIntensity: 0.3,
    metalness: 0.1,
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
  });
  const dark = new MeshStandardMaterial({
    color: 0x141a26,
    roughness: 0.22,
    metalness: 0.2,
    envMap: environment,
    envMapIntensity: 0.3,
  });
  const control = new MeshStandardMaterial({ color: 0x23262d, roughness: 0.32, metalness: 0.15 });

  const outline = new Shape();
  outline.moveTo(-1.05, 0.72);
  outline.quadraticCurveTo(0, 0.8, 1.05, 0.72);
  outline.bezierCurveTo(1.5, 0.66, 1.55, 0.3, 1.5, -0.08);
  outline.bezierCurveTo(1.45, -0.56, 1.2, -0.72, 0.85, -0.72);
  outline.quadraticCurveTo(0, -0.8, -0.85, -0.72);
  outline.bezierCurveTo(-1.2, -0.72, -1.45, -0.56, -1.5, -0.08);
  outline.bezierCurveTo(-1.55, 0.3, -1.5, 0.66, -1.05, 0.72);
  add(group, extrude(outline, 0.4, 0.09), body);

  add(group, slab(1.72, 1.24, 0.05, 0.1, 0.015), dark, 0, 0.04, 0.2);
  const screen = screenMaterial(environment, 240, 160, "#d7f3c4", "#3aaa4a");
  add(group, new PlaneGeometry(1.38, 0.92), screen, 0, 0.08, 0.228);
  dpad(group, control, 0.42, -1.17, 0.12, 0.22);
  const face = roundButton(0.13);
  add(group, face, control, 1.03, 0.02, 0.23);
  add(group, face, control, 1.31, 0.2, 0.23);
  const slot = slab(0.24, 0.028, 0.02, 0.01, 0.004);
  for (let i = 0; i < 4; i++) {
    const vent = add(group, slot, dark, 1.12, -0.33 - i * 0.07, 0.2);
    vent.rotation.z = 0.25;
  }
  const shoulder = slab(0.62, 0.14, 0.26, 0.05, 0.03);
  for (const side of [-1, 1]) {
    add(group, shoulder, control, side * 1.02, 0.8, -0.03).rotation.z = side * -0.09;
  }
  return { group, glow: [screen] };
}

/** Shared geometry and materials for every cartridge, so a big batch stays cheap. */
export class CartFactory {
  private readonly cardBody: BufferGeometry;
  private readonly chipBody: BufferGeometry;
  private readonly pin = new BoxGeometry(0.05, 0.05, 0.012);
  private readonly cardLabel = slab(0.44, 0.34, 0.015, 0.03, 0.005);
  private readonly wideBody = slab(0.92, 0.56, 0.15, 0.05, 0.025);
  private readonly wideLabel = slab(0.7, 0.32, 0.015, 0.03, 0.005);
  private readonly tallBody: BufferGeometry;
  private readonly tallLabel = slab(0.54, 0.44, 0.015, 0.03, 0.005);
  private readonly rib = new BoxGeometry(0.5, 0.018, 0.02);
  private readonly contacts = new BoxGeometry(0.6, 0.07, 0.05);
  private readonly brass = new MeshStandardMaterial({
    color: 0xd6b25e,
    roughness: 0.3,
    metalness: 0.9,
  });
  private readonly bodies: MeshStandardMaterial[];
  private readonly labels: MeshStandardMaterial[];

  constructor(environment: Texture) {
    const card = new Shape();
    card.moveTo(-0.26, -0.26);
    card.lineTo(0.26, -0.26);
    card.lineTo(0.26, 0.14);
    card.lineTo(0.31, 0.17);
    card.lineTo(0.31, 0.26);
    card.lineTo(-0.26, 0.26);
    card.closePath();
    this.cardBody = extrude(card, 0.08, 0.018);

    const chip = new Shape();
    chip.moveTo(-0.26, -0.28);
    chip.lineTo(0.19, -0.28);
    chip.lineTo(0.26, -0.21);
    chip.lineTo(0.26, 0.28);
    chip.lineTo(-0.26, 0.28);
    chip.closePath();
    this.chipBody = extrude(chip, 0.07, 0.016);

    const tall = new Shape();
    tall.moveTo(-0.34, -0.38);
    tall.lineTo(0.34, -0.38);
    tall.lineTo(0.34, 0.28);
    tall.lineTo(0.27, 0.28);
    tall.lineTo(0.27, 0.38);
    tall.lineTo(-0.34, 0.38);
    tall.closePath();
    this.tallBody = extrude(tall, 0.15, 0.025);

    // Weaker reflections than the consoles, so the colours stay saturated when facing the camera.
    this.bodies = CART_COLORS.map(
      (hex) =>
        new MeshStandardMaterial({
          color: hex,
          roughness: 0.3,
          metalness: 0.05,
          envMap: environment,
          envMapIntensity: 0.4,
        }),
    );
    this.labels = CART_COLORS.map(
      (hex) =>
        new MeshStandardMaterial({
          color: new Color(hex).lerp(new Color(0xffffff), 0.6),
          roughness: 0.5,
          envMap: environment,
          envMapIntensity: 0.4,
        }),
    );
  }

  card(color: number): Group {
    const group = new Group();
    add(group, this.cardBody, this.bodies[color]);
    add(group, this.cardLabel, this.labels[color], 0, 0.02, 0.042);
    return group;
  }

  /** The flat card a DS takes: no side tab, clipped lower corner. */
  chip(color: number): Group {
    const group = new Group();
    const model = new Group();
    model.scale.setScalar(1.3);
    group.add(model);
    add(model, this.chipBody, this.bodies[color]);
    add(model, this.cardLabel, this.labels[color], 0, 0.05, 0.036);
    for (let i = 0; i < 5; i++) {
      add(model, this.pin, this.brass, -0.18 + i * 0.09, -0.235, 0.034);
    }
    return group;
  }

  cart(system: RomSystem, color: number): Group {
    const group = new Group();
    if (system === "gba") {
      add(group, this.wideBody, this.bodies[color]);
      add(group, this.wideLabel, this.labels[color], 0, -0.04, 0.077);
      add(group, this.contacts, this.brass, 0, -0.28, 0);
      for (let i = 0; i < 2; i++) {
        add(group, this.rib, this.labels[color], 0, 0.2 - i * 0.04, 0.076);
      }
    } else {
      add(group, this.tallBody, this.bodies[color]);
      add(group, this.tallLabel, this.labels[color], 0, -0.06, 0.077);
      for (let i = 0; i < 3; i++) {
        add(group, this.rib, this.labels[color], -0.02, 0.33 - i * 0.045, 0.076);
      }
    }
    return group;
  }

  dispose() {
    for (const g of [
      this.cardBody,
      this.chipBody,
      this.pin,
      this.cardLabel,
      this.wideBody,
      this.wideLabel,
      this.tallBody,
      this.tallLabel,
      this.rib,
      this.contacts,
    ]) {
      g.dispose();
    }
    for (const m of [...this.bodies, ...this.labels, this.brass]) m.dispose();
  }
}

export type Portal = { group: Group; disc: ShaderMaterial; halo: SpriteMaterial; glow: Sprite };

export function buildPortal(): Portal {
  const group = new Group();
  const disc = new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPulse: { value: 0 },
      uFrom: { value: new Color(0x2f7bff) },
      uTo: { value: new Color(0xff5a3c) },
    },
    vertexShader: `
      varying vec2 vPos;
      void main() {
        vPos = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uPulse;
      uniform vec3 uFrom;
      uniform vec3 uTo;
      varying vec2 vPos;
      void main() {
        float r = length(vPos) / 1.2;
        float a = atan(vPos.y, vPos.x);
        float swirl = a + 3.2 * (1.0 - r) + uTime * 0.9;
        float arms = sin(swirl * 3.0) * 0.5 + 0.5;
        float fine = sin(swirl * 7.0 - r * 16.0 + uTime * 1.6) * 0.5 + 0.5;
        float energy = mix(arms, fine, 0.35);
        vec3 col = mix(uFrom * 0.12, uFrom, energy * smoothstep(0.0, 0.75, r));
        col = mix(col, uTo, smoothstep(0.62, 1.0, r) * (0.35 + 0.65 * energy));
        float core = 1.0 - smoothstep(0.0, 0.34 + uPulse * 0.3, r);
        col += vec3(0.75, 0.9, 1.0) * core * (0.55 + uPulse * 1.3);
        gl_FragColor = vec4(col * (1.0 + uPulse * 0.5), 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  add(group, new CircleGeometry(1.2, 56), disc);
  const frame = new MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.18, metalness: 0.95 });
  add(group, new TorusGeometry(1.27, 0.1, 16, 64), frame);
  const rim = new MeshBasicMaterial({ color: 0xffffff });
  add(group, new TorusGeometry(1.2, 0.025, 8, 64), rim, 0, 0, 0.07);

  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const glow = ctx.createRadialGradient(64, 64, 20, 64, 64, 64);
    glow.addColorStop(0, "rgba(47,97,220,0.6)");
    glow.addColorStop(0.55, "rgba(47,97,220,0.16)");
    glow.addColorStop(1, "rgba(47,97,220,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 128, 128);
  }
  const halo = new SpriteMaterial({
    map: new CanvasTexture(canvas),
    transparent: true,
    depthWrite: false,
    opacity: 0.55,
  });
  // Kept outside the group: it always faces the camera, so it must sit clear of the angled disc.
  const glow = new Sprite(halo);
  glow.scale.set(5.2, 5.2, 1);
  return { group, disc, halo, glow };
}

/** Soft contact shadow, painted once. Real-time shadows would cost far more for the same read. */
export function buildFloorShadow(): Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const shade = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    shade.addColorStop(0, "rgba(24,30,42,0.55)");
    shade.addColorStop(0.5, "rgba(24,30,42,0.2)");
    shade.addColorStop(1, "rgba(24,30,42,0)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 128, 128);
  }
  return new Sprite(
    new SpriteMaterial({ map: new CanvasTexture(canvas), transparent: true, depthWrite: false }),
  );
}
