// 3D views of the DroneLabs page. Lengths are in metres and z points up; every rotor lifts along z.
// The shapes and the wake come from app/export_web.py in DRONE_SUI_ENDURANCE.
import * as THREE from "../moka-lab/lib/three.module.min.js";
import { OrbitControls } from "../moka-lab/lib/OrbitControls.min.js";

const BLADE = 0x3d4a57;
const RADIUS = 0.13918; // of the APC 11x7
const DOWNWASH = ["#0d366b", "#2a78d6", "#9ec5f4", "#f3f5f8", "#f2a7a0", "#d03b3b", "#7d1717"];
const SWIRL = ["#f3f7fc", "#cde2fb", "#9ec5f4", "#5598e7", "#256abf", "#104281", "#0a2547"];
export const RAMPS = { uz: DOWNWASH, vort: SWIRL, cp: DOWNWASH };

function rampTexture(colors) {
  const data = new Uint8Array(256 * 4);
  const rgb = colors.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
  for (let i = 0; i < 256; i++) {
    const at = (i / 255) * (rgb.length - 1);
    const k = Math.min(rgb.length - 2, Math.floor(at));
    for (let c = 0; c < 3; c++) data[4 * i + c] = rgb[k][c] + (at - k) * (rgb[k + 1][c] - rgb[k][c]);
    data[4 * i + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, 256, 1);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// buffer: positions, triangles and, for some shapes, one pressure byte per point
export function shapeGeometry(buffer, { points, indices, cp }, unit) {
  const steps = new Int16Array(buffer, 0, points * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(
      Float32Array.from(steps, (v) => (v * unit) / 1000),
      3
    )
  );
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(buffer, points * 6, indices), 1));
  if (cp) geometry.setAttribute("value", new THREE.BufferAttribute(new Uint8Array(buffer, points * 6 + indices * 2, points), 1, true));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  return geometry;
}

const solid = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide });

// Pressure bytes run from cp[0] to cp[1]; the colours are centred on zero.
function pressureMaterial([low, high]) {
  const most = Math.max(-low, high);
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ramp: { value: rampTexture(RAMPS.cp) }, scale: { value: (high - low) / (2 * most) }, offset: { value: (low + most) / (2 * most) } },
    vertexShader: `
      attribute float value;
      varying float vValue;
      varying vec3 vView;
      void main() {
        vValue = value;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vView = view.xyz;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      uniform sampler2D ramp;
      uniform float scale, offset;
      varying float vValue;
      varying vec3 vView;
      void main() {
        vec3 color = texture2D(ramp, vec2(clamp(vValue * scale + offset, 0.002, 0.998), 0.5)).rgb;
        vec3 normal = normalize(cross(dFdx(vView), dFdy(vView)));
        gl_FragColor = vec4(color * (0.68 + 0.36 * abs(dot(normal, normalize(vec3(0.25, 0.35, 1.0))))), 1.0);
      }`,
  });
}

// A scene that can be turned. It is drawn only when something changes.
class Stage {
  // view: { target, size: [width, height] in metres that must stay in sight, turn, tilt }
  constructor(host, view) {
    this.host = host;
    this.view = view;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the colours are given as they should appear
    THREE.ColorManagement.enabled = false;
    host.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x9fb0c2, 2.4));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(1, -1.5, 2.5);
    this.scene.add(sun);
    this.camera = new THREE.PerspectiveCamera(28, 1, 0.01, 50);
    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableZoom = false; // the wheel and vertical swipes keep scrolling the page
    this.controls.enablePan = false;
    this.controls.minPolarAngle = 0.15;
    this.controls.maxPolarAngle = Math.PI - 0.15;
    this.renderer.domElement.style.touchAction = "pan-y";
    this.controls.addEventListener("change", () => this.render());
    this.zoom = 1;
    new ResizeObserver(() => this.resize()).observe(host);
  }

  look(view) {
    this.view = { ...this.view, ...view };
    this.placed = false;
    this.zoom = 1;
    this.resize();
  }

  zoomBy(factor) {
    this.zoom = Math.min(4, Math.max(0.6, this.zoom * factor));
    this.resize();
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const { target, size, turn, tilt } = this.view;
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const distance = Math.max(size[1] / 2 / half, size[0] / 2 / (half * this.camera.aspect)) / this.zoom;
    const direction = this.placed
      ? this.camera.position.clone().sub(this.controls.target).normalize()
      : new THREE.Vector3(Math.cos(turn) * Math.cos(tilt), Math.sin(turn) * Math.cos(tilt), Math.sin(tilt));
    this.controls.target.set(...target);
    this.placed = true;
    this.camera.position.copy(this.controls.target).addScaledVector(direction, distance);
    this.controls.update();
    this.render();
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}

// The propeller with a slice through its wake, played over half a turn (two blades, so it repeats)
export class WakeViewer extends Stage {
  constructor(host, geometry, wake) {
    const middle = (wake.z[0] + wake.z[1]) / 2;
    super(host, { target: [0, 0, middle + 0.035], size: [0.62, 0.53], turn: -0.5, tilt: 0.36 });
    this.wake = wake;
    this.rotor = new THREE.Mesh(geometry, solid(BLADE));
    this.scene.add(this.rotor);
    const texture = () => {
      const t = new THREE.DataTexture(new Uint8Array(wake.ny * wake.nz), wake.ny, wake.nz, THREE.RedFormat);
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.unpackAlignment = 1;
      return t;
    };
    this.ramps = { uz: rampTexture(RAMPS.uz), vort: rampTexture(RAMPS.vort) };
    this.uniforms = { now: { value: texture() }, next: { value: texture() }, blend: { value: 0 }, ramp: { value: null } };
    const material = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      uniforms: this.uniforms,
      vertexShader: "varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      // the slice fades out at its edges
      fragmentShader: `
        uniform sampler2D now, next, ramp;
        uniform float blend;
        varying vec2 at;
        void main() {
          float value = mix(texture2D(now, at).r, texture2D(next, at).r, blend);
          vec2 edge = smoothstep(vec2(0.0), vec2(0.07), at) * smoothstep(vec2(0.0), vec2(0.07), 1.0 - at);
          gl_FragColor = vec4(texture2D(ramp, vec2(clamp(value, 0.002, 0.998), 0.5)).rgb, 0.82 * edge.x * edge.y);
        }`,
    });
    const plane = new THREE.PlaneGeometry(wake.y[1] - wake.y[0], wake.z[1] - wake.z[0]);
    // from the xy plane of the geometry to the yz plane of the slice
    plane.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
    plane.translate(0, 0, middle);
    this.scene.add(new THREE.Mesh(plane, material));
  }

  setField(name, bytes) {
    this.bytes = bytes;
    this.uniforms.ramp.value = this.ramps[name];
    this.shown = null;
    this.show(this.at || 0);
  }

  // at: frame, may be fractional
  show(at) {
    this.at = at;
    if (!this.bytes) return;
    const { frames, ny, nz, step } = this.wake;
    const i = Math.floor(at) % frames;
    if (this.shown !== i) {
      const copy = (name, k) => {
        const { value } = this.uniforms[name];
        value.image.data.set(this.bytes.subarray(k * ny * nz, (k + 1) * ny * nz));
        value.needsUpdate = true;
      };
      copy("now", i);
      copy("next", (i + 1) % frames);
      this.shown = i;
    }
    this.uniforms.blend.value = at - Math.floor(at);
    this.rotor.rotation.z = -THREE.MathUtils.degToRad(at * step); // clockwise from above
    this.render();
  }
}

const faint = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });
const line = (points, opacity = 0.6) =>
  new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(points.map((p) => new THREE.Vector3(...p))),
    new THREE.LineBasicMaterial({ color: 0x4a6078, transparent: true, opacity })
  );

function grid(half, step) {
  const points = [];
  for (let k = -half; k <= half + 1e-9; k += step) points.push([k, -half, 0], [k, half, 0], [-half, k, 0], [half, k, 0]);
  return line(points, 0.22);
}

// The propeller above a ground: the ground stays and the propeller moves
export class GroundViewer extends Stage {
  constructor(host, geometry) {
    super(host, { target: [0, 0, 0.25], size: [0.72, 0.8], turn: -0.9, tilt: 0.2 });
    this.rotor = new THREE.Mesh(geometry, solid(BLADE));
    const half = 2 * RADIUS;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(2 * half, 2 * half), faint(0x9fb6cc, 0.55));
    ground.position.z = -0.002;
    this.height = line([[0, 0, 0], [0, 0, 1]], 0.8); // prettier-ignore
    this.scene.add(this.rotor, ground, grid(half, RADIUS / 2), this.height);
  }

  // height: above the ground, in rotor radii
  setHeight(height) {
    this.rotor.position.z = height * RADIUS;
    this.height.scale.z = height * RADIUS;
    this.render();
  }

  spin(angle) {
    this.rotor.rotation.z = -angle;
    this.render();
  }
}

// One of the shapes at a time
export class ShapeViewer extends Stage {
  constructor(host) {
    super(host, { target: [0, 0, 0], size: [0.3, 0.3], turn: -0.9, tilt: 0.45 });
    this.group = new THREE.Group();
    this.scene.add(this.group);
  }

  // parts: [{ geometry, at, mirror, color, cp }]
  set(parts) {
    this.group.clear();
    for (const { geometry, at = [0, 0, 0], mirror, color = BLADE, cp } of parts) {
      const mesh = new THREE.Mesh(geometry, cp ? pressureMaterial(cp) : solid(color));
      mesh.position.set(...at);
      if (mirror) mesh.scale.y = -1;
      this.group.add(mesh);
    }
    const box = new THREE.Box3().setFromObject(this.group);
    const size = box.getSize(new THREE.Vector3());
    const across = Math.hypot(size.x, size.y);
    this.look({ target: box.getCenter(new THREE.Vector3()).toArray(), size: [across * 1.02, across * 0.72] });
  }
}

// Four propellers next to a ground, a ceiling or a wall, in the open or in a tunnel
export class QuadViewer extends Stage {
  constructor(host, geometry, arm) {
    super(host, { target: [0, 0, 0], size: [1.7, 1.3], turn: -1.05, tilt: 0.2 });
    this.arm = arm;
    this.rotors = [
      [1, 1, 1],
      [-1, -1, 1],
      [1, -1, -1],
      [-1, 1, -1],
    ].map(([x, y, sense]) => {
      const rotor = new THREE.Mesh(geometry, solid(BLADE));
      rotor.position.set(x * arm, y * arm, 0);
      if (sense > 0) rotor.scale.y = -1; // counter-clockwise: the mirrored propeller
      rotor.userData.sense = sense;
      this.scene.add(rotor);
      return rotor;
    });
    this.scene.add(line([[arm, arm, -0.012], [-arm, -arm, -0.012], [arm, -arm, -0.012], [-arm, arm, -0.012]], 0.7)); // prettier-ignore
    this.around = new THREE.Group();
    this.scene.add(this.around);
  }

  // surface: "ground", "ceiling" or "wall"; distance in radii: from the rotor plane, or from the outermost tip to the wall
  place(surface, distance, tunnel) {
    const d = distance * RADIUS;
    const side = 10 * RADIUS;
    const long = 0.75; // half length of the part that is drawn
    let y = [-side / 2, side / 2];
    let z = [-side / 2, side / 2];
    if (surface === "ground") z = [-d, side - d];
    if (surface === "ceiling") z = [d - side, d];
    if (surface === "wall") y = [this.arm + RADIUS + d - side, this.arm + RADIUS + d];
    this.around.clear();
    const wide = tunnel ? side : 1.3;
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(2 * long, wide), faint(0x7f9dbb, 0.5));
    if (surface === "wall") {
      plane.rotation.x = Math.PI / 2;
      plane.position.set(0, y[1], tunnel ? 0 : 0);
    } else {
      plane.position.set(0, 0, surface === "ground" ? z[0] : z[1]);
    }
    this.around.add(plane);
    if (tunnel) {
      const edges = [];
      const corners = [[y[0], z[0]], [y[1], z[0]], [y[1], z[1]], [y[0], z[1]]]; // prettier-ignore
      corners.forEach(([a, b], i) => {
        const [c, e] = corners[(i + 1) % 4];
        for (const x of [-long, long]) edges.push([x, a, b], [x, c, e]);
        edges.push([-long, a, b], [long, a, b]);
      });
      this.around.add(line(edges, 0.6));
    }
    const target = tunnel
      ? [0, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2]
      : [0, surface === "wall" ? d / 2 : 0, { ground: -d / 2, ceiling: d / 2, wall: 0 }[surface]];
    this.view = { ...this.view, target, size: tunnel ? [2.5, 2.1] : [1.8, Math.max(1.05, 0.65 + d)] };
    this.resize();
  }

  spin(angle) {
    for (const rotor of this.rotors) rotor.rotation.z = rotor.userData.sense * angle;
    this.render();
  }
}
