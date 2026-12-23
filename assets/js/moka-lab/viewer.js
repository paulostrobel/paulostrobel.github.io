// 3D view of a simulated moka-pot brew: the pot cut open, the water coloured by a field.
// The data is one 60 degree sector (mokaLab/exportWeb.py in mokaPot3D), copied around the axis.
import * as THREE from "./vendor/three.module.min.js";
import { OrbitControls } from "./vendor/OrbitControls.min.js";

const SECTOR = Math.PI / 3;

const vertexShader = `
  attribute float zone, water0, water1, value0, value1;
  uniform float blend;
  varying float vZone, vWater, vValue;
  varying vec3 vView;
  void main() {
    vZone = zone;
    vWater = mix(water0, water1, blend);
    vValue = mix(value0, value1, blend);
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vView = view.xyz;
    gl_Position = projectionMatrix * view;
  }`;

// Open space shows only its water. The coffee (zone 1) and the filter plates (zone 2) are always
// there and take the field's colour as they get wet.
const fragmentShader = `
  uniform vec3 ramp[4];
  varying float vZone, vWater, vValue;
  varying vec3 vView;
  void main() {
    float f = clamp(vValue, 0.0, 1.0) * 3.0;
    vec3 color = mix(ramp[0], ramp[1], clamp(f, 0.0, 1.0));
    color = mix(color, ramp[2], clamp(f - 1.0, 0.0, 1.0));
    color = mix(color, ramp[3], clamp(f - 2.0, 0.0, 1.0));
    if (vZone < 0.5) {
      if (vWater < 0.5) discard;
    } else {
      vec3 dry = vZone < 1.5 ? vec3(0.36, 0.22, 0.14) : vec3(0.42, 0.44, 0.47);
      float grain = vZone < 1.5 ? fract(sin(dot(floor(gl_FragCoord.xy / 2.0), vec2(12.9898, 78.233))) * 43758.5453) : 0.5;
      color = mix(dry, color, 0.6 * smoothstep(0.1, 0.9, vWater)) * (0.92 + 0.16 * grain);
    }
    vec3 normal = normalize(cross(dFdx(vView), dFdy(vView)));
    gl_FragColor = vec4(color * (0.86 + 0.2 * abs(dot(normal, normalize(vec3(0.3, 0.5, 0.8))))), 1.0);
  }`;

const toVector = (hex) => new THREE.Vector3(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));

// Edges of a set of triangles: where two faces meet at an angle, or, with `borders`, where a face ends
function outline(positions, index, start, end, borders) {
  const key = (i) => [0, 1, 2].map((k) => Math.round(positions[3 * i + k] * 100)).join();
  const edges = new Map();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let t = start; t < end; t += 3) {
    const ids = [index[t], index[t + 1], index[t + 2]];
    [a, b, c].forEach((v, k) => v.fromArray(positions, 3 * ids[k]));
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    for (let k = 0; k < 3; k++) {
      const i = ids[k];
      const j = ids[(k + 1) % 3];
      const name = [key(i), key(j)].sort().join("|");
      const edge = edges.get(name) || { i, j, normals: [] };
      edge.normals.push(normal);
      edges.set(name, edge);
    }
  }
  const out = [];
  for (const { i, j, normals } of edges.values()) {
    const keep = normals.length === 1 ? borders : Math.abs(normals[0].dot(normals[1])) < 0.8;
    if (keep) for (const v of [i, j]) out.push(positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]);
  }
  return new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
}

export class BrewViewer {
  // mesh: { positions, index, zones, cutIndices }; the first cutIndices belong to the cut plane
  constructor(host, mesh) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    host.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(28, 1, 10, 2000);
    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableZoom = false; // the wheel and vertical swipes keep scrolling the page
    this.controls.enablePan = false;
    this.controls.minPolarAngle = Math.PI * 0.2;
    this.controls.maxPolarAngle = Math.PI * 0.62;
    this.renderer.domElement.style.touchAction = "pan-y";
    this.controls.addEventListener("change", () => this.render());

    this.count = mesh.zones.length;
    this.build(mesh);
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  build({ positions, index, zones, cutIndices }) {
    const attributes = {
      position: new THREE.BufferAttribute(positions, 3),
      zone: new THREE.BufferAttribute(new Float32Array(zones), 1),
    };
    this.frames = {};
    for (const name of ["water0", "water1", "value0", "value1"]) {
      this.frames[name] = attributes[name] = new THREE.BufferAttribute(new Uint8Array(this.count), 1, true);
    }
    const geometry = (from, to) => {
      const g = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(attributes)) g.setAttribute(name, attribute);
      g.setIndex(new THREE.BufferAttribute(index.slice(from, to), 1));
      return g;
    };
    const cut = geometry(0, cutIndices);
    const walls = geometry(cutIndices, index.length);

    this.uniforms = { blend: { value: 0 }, ramp: { value: [0, 0, 0, 0].map(() => new THREE.Vector3()) } };
    const material = (offset) =>
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader,
        fragmentShader,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: offset,
        polygonOffsetUnits: offset,
      });
    const wet = material(2);
    const section = material(1);
    const glass = new THREE.MeshBasicMaterial({ color: 0x8fa9c4, transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false });
    const line = new THREE.LineBasicMaterial({ color: 0x2b3f55, transparent: true, opacity: 0.75 });
    const faint = new THREE.LineBasicMaterial({ color: 0x2b3f55, transparent: true, opacity: 0.2 });
    const wallEdges = outline(positions, index, cutIndices, index.length, false);
    const cutEdges = outline(positions, index, 0, cutIndices, true);

    const add = (object, turn, order = 0) => {
      object.rotation.z = turn * SECTOR;
      object.renderOrder = order;
      this.scene.add(object);
    };
    for (let k = 1; k < 6; k++) {
      add(new THREE.Mesh(walls, wet), k);
      add(new THREE.Mesh(walls, glass), k, 1);
      add(new THREE.LineSegments(wallEdges, faint), k, 2);
    }
    for (const k of [0, 1]) {
      add(new THREE.Mesh(cut, section), k);
      add(new THREE.LineSegments(cutEdges, line), k, 2);
    }

    const box = new THREE.Box3().setFromBufferAttribute(attributes.position);
    this.height = box.max.z - box.min.z;
    this.radius = Math.hypot(box.max.x, box.max.y);
    this.controls.target.set(0, 0, (box.min.z + box.max.z) / 2);
  }

  setRamp(colors) {
    colors.forEach((c, i) => this.uniforms.ramp.value[i].copy(toVector(c)));
  }

  // water, values: every frame of a run, one byte per vertex; frame: position in the list, may be fractional
  show(water, values, frame) {
    const last = water.length / this.count - 1;
    const i = Math.min(Math.floor(frame), last);
    const j = Math.min(i + 1, last);
    if (this.shown?.water !== water || this.shown.values !== values || this.shown.i !== i) {
      const copy = (name, source, k) => {
        this.frames[name].array.set(source.subarray(k * this.count, (k + 1) * this.count));
        this.frames[name].needsUpdate = true;
      };
      copy("water0", water, i);
      copy("water1", water, j);
      copy("value0", values, i);
      copy("value1", values, j);
      this.shown = { water, values, i };
    }
    this.uniforms.blend.value = Math.min(1, frame - i);
    this.render();
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // keep the direction of view and fit the pot to the panel
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const distance = Math.max((this.height * 0.54) / half, (this.radius * 1.1) / (half * this.camera.aspect)) + this.radius * 0.8;
    const direction = this.placed
      ? this.camera.position.clone().sub(this.controls.target).normalize()
      : new THREE.Vector3(Math.cos(SECTOR * 0.5), Math.sin(SECTOR * 0.5), 0.32).normalize();
    this.placed = true;
    this.camera.position.copy(this.controls.target).addScaledVector(direction, distance);
    this.controls.update();
    this.render();
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
