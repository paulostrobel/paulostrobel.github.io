// 3D view of a simulated moka-pot brew: the pot cut open, the water coloured by a field.
// The data is one 60 degree sector (mokaLab/exportWeb.py in mokaPot3D), copied around the axis.
// BrewViewer shows the pot cut open with the water in it, FlowViewer the paths of the flow at one moment.
import * as THREE from "./lib/three.module.min.js";
import { OrbitControls } from "./lib/OrbitControls.min.js";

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

// Open space shows only its water, speckled where water and air are mixed. The coffee (zone 1) and the filter plates (zone 2) are always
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
    float noise = fract(sin(dot(floor(gl_FragCoord.xy / 2.0), vec2(12.9898, 78.233))) * 43758.5453);
    if (vZone < 0.5) {
      if (vWater < 0.05 || (vWater < 0.5 && noise > 1.4 * vWater)) discard;
    } else {
      vec3 dry = vZone < 1.5 ? vec3(0.36, 0.22, 0.14) : vec3(0.42, 0.44, 0.47);
      float grain = vZone < 1.5 ? noise : 0.5;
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

const lineMaterial = (opacity) => new THREE.LineBasicMaterial({ color: 0x2b3f55, transparent: true, opacity });
const glassMaterial = (color, opacity) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });

// A pot that can be turned: camera, controls and drawing. The two viewers below fill the scene.
class PotViewer {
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
    this.uniforms = { ramp: { value: [0, 0, 0, 0].map(() => new THREE.Vector3()) } };
    this.build(mesh);

    const box = new THREE.Box3().setFromArray(mesh.positions);
    this.height = box.max.z - box.min.z;
    this.radius = Math.hypot(box.max.x, box.max.y);
    this.controls.target.set(0, 0, (box.min.z + box.max.z) / 2);
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  // draw an object of the sector at one of its six places around the axis
  add(object, turn = 0, order = 0) {
    object.rotation.z = turn * SECTOR;
    object.renderOrder = order;
    this.scene.add(object);
  }

  setRamp(colors) {
    colors.forEach((c, i) => this.uniforms.ramp.value[i].copy(toVector(c)));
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

export class BrewViewer extends PotViewer {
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

    this.uniforms.blend = { value: 0 };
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
    const glass = glassMaterial(0x8fa9c4, 0.09);
    const line = lineMaterial(0.75);
    const faint = lineMaterial(0.2);
    const wallEdges = outline(positions, index, cutIndices, index.length, false);
    const cutEdges = outline(positions, index, 0, cutIndices, true);

    for (let k = 1; k < 6; k++) {
      this.add(new THREE.Mesh(walls, wet), k);
      this.add(new THREE.Mesh(walls, glass), k, 1);
      this.add(new THREE.LineSegments(wallEdges, faint), k, 2);
    }
    for (const k of [0, 1]) {
      this.add(new THREE.Mesh(cut, section), k);
      this.add(new THREE.LineSegments(cutEdges, line), k, 2);
    }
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
}

const flowVertexShader = `
  attribute float along, speed, water;
  varying float vAlong, vSpeed, vWater;
  void main() {
    vAlong = along;
    vSpeed = speed;
    vWater = water;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

// Pulses run along each path, so the direction of the flow can be seen. Air and steam stay grey.
const flowFragmentShader = `
  uniform vec3 ramp[4];
  uniform float time;
  varying float vAlong, vSpeed, vWater;
  void main() {
    float f = clamp(vSpeed, 0.0, 1.0) * 3.0;
    vec3 color = mix(ramp[0], ramp[1], clamp(f, 0.0, 1.0));
    color = mix(color, ramp[2], clamp(f - 1.0, 0.0, 1.0));
    color = mix(color, ramp[3], clamp(f - 2.0, 0.0, 1.0));
    float wet = step(0.5, vWater);
    float pulse = pow(fract(vAlong - time), 3.0);
    gl_FragColor = vec4(mix(vec3(0.5, 0.54, 0.6), color, wet), mix(0.25, 0.35, wet) + mix(0.55, 0.65, wet) * pulse);
  }`;

export class FlowViewer extends PotViewer {
  build({ positions, index, zones, cutIndices }) {
    const attribute = new THREE.BufferAttribute(positions, 3);
    const part = (ids) => new THREE.BufferGeometry().setAttribute("position", attribute).setIndex(ids);
    const walls = index.subarray(cutIndices);
    const coffee = [];
    for (let t = 0; t < walls.length; t += 3) if (zones[walls[t]] === 1) coffee.push(walls[t], walls[t + 1], walls[t + 2]);
    const glass = part(new THREE.BufferAttribute(walls.slice(), 1));
    const puck = part(coffee);
    const edges = outline(positions, index, cutIndices, index.length, false);
    for (let k = 0; k < 6; k++) {
      this.add(new THREE.Mesh(glass, glassMaterial(0x8fa9c4, 0.05)), k, 1);
      this.add(new THREE.Mesh(puck, glassMaterial(0x6b4226, 0.22)), k, 1);
      this.add(new THREE.LineSegments(edges, lineMaterial(0.22)), k, 2);
    }
    this.uniforms.time = { value: 0 };
    this.paths = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: flowVertexShader,
        fragmentShader: flowFragmentShader,
        transparent: true,
        depthWrite: false,
      })
    );
    this.paths.frustumCulled = false;
    this.add(this.paths, 0, 3);
  }

  // steps: Int16Array, the moves from point to point in 1/200 mm; sizes: points of each path; speed, water: 0 to 255
  setPaths({ steps, sizes, speed, water }) {
    const count = speed.length;
    const position = new Float32Array(count * 3);
    const along = new Float32Array(count);
    const index = [];
    let start = 0;
    for (const size of sizes) {
      const at = [0, 0, 0];
      let distance = Math.random() * 40;
      for (let i = start; i < start + size; i++) {
        const step = [0, 1, 2].map((k) => steps[3 * i + k] / 200);
        for (let k = 0; k < 3; k++) position[3 * i + k] = at[k] += step[k];
        if (i > start) {
          distance += Math.hypot(...step);
          index.push(i - 1, i);
        }
        along[i] = distance / 40; // one pulse every 40 mm
      }
      start += size;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geometry.setAttribute("along", new THREE.BufferAttribute(along, 1));
    geometry.setAttribute("speed", new THREE.BufferAttribute(speed, 1, true));
    geometry.setAttribute("water", new THREE.BufferAttribute(water, 1, true));
    geometry.setIndex(index);
    this.paths.geometry.dispose();
    this.paths.geometry = geometry;
    this.render();
  }

  setTime(time) {
    this.uniforms.time.value = time % 1;
    this.render();
  }
}
