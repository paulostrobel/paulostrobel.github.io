// The DroneLabs page (_pages/dronelabs.md). The data is written by app/export_web.py in DRONE_SUI_ENDURANCE.
import { Chart } from "./chart.js";

const root = document.querySelector("[data-drone-labs]");
const base = root.dataset.droneLabs;
const $ = (selector) => root.querySelector(selector);
const $$ = (selector) => Array.from(root.querySelectorAll(selector));
const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const signed = (value, digits = 1) => `${value < 0 ? "−" : "+"}${Math.abs(value).toFixed(digits)}`;

const cache = new Map();
function binary(name) {
  if (!cache.has(name)) {
    const load = fetch(`${base}/${name}.bin`).then((response) => {
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      return new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    });
    load.catch(() => cache.delete(name));
    cache.set(name, load);
  }
  return cache.get(name);
}

// Buttons of which one is chosen: <button data-<name>="value">
function choice(name, onPick) {
  const buttons = $$(`[data-${name}]`);
  const value = (button) => button.getAttribute(`data-${name}`);
  for (const button of buttons) {
    button.addEventListener("click", () => {
      for (const other of buttons) other.setAttribute("aria-pressed", String(other === button));
      onPick(value(button));
    });
  }
}

// Runs `start` when the element comes near the screen. A failure is shown in its status line.
function whenNear(element, start) {
  const status = element.parentElement.querySelector("[data-drone-status]");
  const observer = new IntersectionObserver(
    async ([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      try {
        await start();
        status.hidden = true;
      } catch (error) {
        status.textContent = "This 3D view could not be loaded. It needs WebGL and a recent browser.";
        console.error(error);
      }
    },
    { rootMargin: "400px" }
  );
  observer.observe(element);
}

// Calls `step(seconds)` for every frame while the element is on screen and `running()` is true
function animate(element, running, step) {
  let visible = false;
  let before = null;
  const loop = (now) => {
    if (!visible || !running()) {
      before = null;
      return;
    }
    if (before !== null) step(Math.min(0.1, (now - before) / 1000));
    before = now;
    requestAnimationFrame(loop);
  };
  const wake = () => before === null && requestAnimationFrame(loop);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) wake();
  }).observe(element);
  return wake;
}

const viewers = () => import("./viewer.js");
const shapes = new Map();
async function shape(data, name) {
  if (!shapes.has(name)) {
    const [{ shapeGeometry }, buffer] = await Promise.all([viewers(), binary(name)]);
    shapes.set(name, shapeGeometry(buffer, data.shapes[name], data.unit));
  }
  return shapes.get(name);
}

// ---------------------------------------------------------------------------
// The propeller and its wake
// ---------------------------------------------------------------------------
function startWake(data) {
  const host = $("[data-drone-wake]");
  const play = $("[data-drone-play]");
  const FIELDS = { uz: ["−18", "+18 m/s"], vort: ["0", "1500 1/s"] };
  let viewer = null;
  let frame = 0;
  let playing = !still;

  const wake = animate(
    host,
    () => playing && viewer,
    (seconds) => viewer.show((frame = (frame + 18 * seconds) % data.wake.frames))
  );
  function setPlaying(on) {
    playing = on;
    play.textContent = on ? "Pause" : "Play";
    wake();
  }
  async function setField(name) {
    const [{ RAMPS }, buffer] = await Promise.all([viewers(), binary(`wake-${name}`)]);
    viewer.setField(name, new Uint8Array(buffer));
    $("[data-drone-ramp]").style.background = `linear-gradient(90deg, ${RAMPS[name].join(", ")})`;
    $("[data-drone-low]").textContent = FIELDS[name][0];
    $("[data-drone-high]").textContent = FIELDS[name][1];
  }
  play.addEventListener("click", () => setPlaying(!playing));
  choice("drone-field", (name) => viewer && setField(name));
  whenNear(host, async () => {
    const [{ WakeViewer }, geometry] = await Promise.all([viewers(), shape(data, "apc")]);
    viewer = new WakeViewer(host, geometry, data.wake);
    await setField("uz");
    setPlaying(playing);
  });
}

// ---------------------------------------------------------------------------
// Thrust near the ground
// ---------------------------------------------------------------------------
function startGround(data) {
  const { ground } = data.apc;
  const host = $("[data-drone-ground]");
  const slider = $("[data-drone-height]");
  let viewer = null;
  let angle = 0.6;

  // between two simulated heights, on the scale of the slider (each step doubles the height)
  function thrust(height) {
    const i = Math.max(
      1,
      ground.findIndex(([h]) => h >= height - 1e-9)
    );
    const [a, b] = [ground[i - 1], ground[i]];
    const f = Math.log2(height / a[0]) / Math.log2(b[0] / a[0]);
    return [1, 2].map((k) => a[k] + f * (b[k] - a[k]));
  }

  const chart = new Chart($("[data-drone-ground-chart]"), {
    title: "Change in thrust from free air",
    x: { label: "Height in rotor radii", ticks: [0, 1, 2, 3, 4] },
    y: { label: "Change in thrust", ticks: [-2, 0, 2, 4, 6, 8, 10], format: (v) => `${v}%`.replace("-", "−"), read: (v) => `${signed(v)}%` },
    series: [
      { name: "Steady method", kind: "line", dots: true, style: "is-steady", points: ground.map(([h, , ratio]) => [h, (ratio - 1) * 100]) },
      { name: "Time-accurate check", kind: "points", style: "is-moving", points: data.apc.groundCheck.map(([h, , ratio]) => [h, (ratio - 1) * 100]) },
    ],
  });

  function update() {
    const height = 2 ** Number(slider.value);
    const [force, ratio] = thrust(height);
    const run = ground.find(([h]) => Math.abs(h - height) < 0.004);
    const change = `${signed((ratio - 1) * 100)}%`;
    $("[data-drone-out=height]").textContent = `${height.toFixed(2)} radii`;
    $("[data-drone-out=mm]").textContent = `${Math.round(height * 139.18)} mm`;
    $("[data-drone-out=thrust]").textContent = `${force.toFixed(2)} N`;
    $("[data-drone-out=change]").textContent = change;
    $("[data-drone-out=kind]").textContent = run ? "Simulated at this height" : "Interpolated between simulated heights";
    slider.setAttribute("aria-valuetext", `${height.toFixed(2)} rotor radii, thrust ${change}`);
    chart.setMark([height, (ratio - 1) * 100]);
    viewer?.setHeight(height);
  }
  slider.addEventListener("input", update);
  update();
  const wake = animate(
    host,
    () => viewer && !still,
    (seconds) => viewer.spin((angle += 5 * seconds))
  );
  whenNear(host, async () => {
    const [{ GroundViewer }, geometry] = await Promise.all([viewers(), shape(data, "apc")]);
    viewer = new GroundViewer(host, geometry);
    viewer.spin(angle);
    update();
    wake();
  });
}

// ---------------------------------------------------------------------------
// Compared with measurements
// ---------------------------------------------------------------------------
function startCompare({ apc, ct, sui }) {
  const three = (v) => v.toFixed(3);
  const rpm = { label: "Rotor speed, RPM", ticks: [1000, 2000, 3000, 4000, 5000, 6000] };
  const span = { label: "Position along the blade, r/R", ticks: [0, 0.2, 0.4, 0.6, 0.8, 1], read: (v) => v.toFixed(2) };
  const point = (k) => [
    { name: "Measured (UIUC)", kind: "points", style: "is-measured", points: apc.measured.map((r) => [r[0], r[k]]) },
    { name: "Steady (MRF)", kind: "points", size: 7, style: "is-steady", points: [[apc.rpm, apc.mrf[k === 1 ? "CT" : "CP"]]] },
    { name: "Sliding mesh", kind: "points", style: "is-moving", points: [[apc.rpm, apc.sliding[k === 1 ? "CT" : "CP"]]] },
  ];
  new Chart($("[data-drone-chart=ct]"), {
    title: "Thrust coefficient",
    x: rpm,
    y: { label: "Thrust coefficient", ticks: [0.14, 0.145, 0.15, 0.155, 0.16, 0.165, 0.17], format: three, read: (v) => v.toFixed(4) },
    series: point(1),
  });
  new Chart($("[data-drone-chart=cp]"), {
    title: "Power coefficient (from the torque)",
    x: rpm,
    y: { label: "Power coefficient", ticks: [0.065, 0.07, 0.075, 0.08, 0.085, 0.09], format: three, read: (v) => v.toFixed(4) },
    series: point(2),
  });
  new Chart($("[data-drone-chart=load]"), {
    title: "Thrust along the blade, N per m",
    x: span,
    y: { label: "Thrust per metre", ticks: [0, 25, 50, 75, 100, 125, 150], read: (v) => v.toFixed(1) },
    series: [
      { name: "Steady (MRF)", kind: "line", style: "is-steady", points: apc.mrf.loading.map(([r, t]) => [r, t]) },
      { name: "Sliding mesh", kind: "line", style: "is-moving", points: apc.sliding.loading.map(([r, t]) => [r, t]) },
    ],
  });
  new Chart($("[data-drone-chart=cl]"), {
    title: "Lift coefficient along the blade",
    x: span,
    y: { label: "Lift coefficient", ticks: [0, 0.1, 0.2, 0.3, 0.4, 0.5], read: three },
    series: [
      { name: "Measured (NASA)", kind: "points", style: "is-measured", points: ct.cl.test },
      { name: "Steady (MRF)", kind: "line", style: "is-steady", points: ct.cl.mrf },
      { name: "Blade-element", kind: "line", style: "is-quick", points: ct.cl.bemt },
    ],
  });
  const pressure = (station) => {
    const both = (source) => [...ct.cp[station][source].upper].reverse().concat(ct.cp[station][source].lower);
    return {
      title: "Pressure coefficient around the blade section",
      x: { label: "Position along the chord, x/c", ticks: [0, 0.2, 0.4, 0.6, 0.8, 1], read: (v) => v.toFixed(2) },
      y: { label: "Pressure coefficient", ticks: [-1.5, -1, -0.5, 0, 0.5, 1], flip: true, read: (v) => v.toFixed(2) },
      series: [
        { name: "Measured (NASA)", kind: "points", style: "is-measured", points: both("test") },
        { name: "Steady (MRF)", kind: "line", style: "is-steady", points: both("mrf") },
      ],
    };
  };
  const section = new Chart($("[data-drone-chart=section]"), pressure("0.8"));
  choice("drone-station", (station) => section.set(pressure(station)));
  new Chart($("[data-drone-chart=sui]"), {
    title: "Thrust, N",
    x: { ...rpm, ticks: [1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000] },
    y: { label: "Thrust", ticks: [0, 2, 4, 6, 8, 10, 12], read: (v) => v.toFixed(2) },
    series: [
      { name: "Measured (NASA), with uncertainty", kind: "points", style: "is-measured", points: sui.measured },
      { name: "Steady (MRF), older set-up", kind: "points", style: "is-steady", points: [[sui.mrf.rpm, sui.mrf.T]] },
    ],
  });
  choice("drone-rotor", (name) => {
    for (const panel of $$("[data-drone-panel]")) panel.hidden = panel.dataset.dronePanel !== name;
  });
}

// ---------------------------------------------------------------------------
// Blade shapes
// ---------------------------------------------------------------------------
function startShapes(data) {
  const host = $("[data-drone-shape]");
  const status = host.parentElement.querySelector("[data-drone-status]");
  const scale = $("[data-drone-pressure-scale]");
  let viewer = null;
  let request = 0;

  const SUI = [
    [-1, -1, false],
    [1, 1, false],
    [-1, 1, true],
    [1, -1, true],
  ];
  const parts = {
    apc: async () => [{ geometry: await shape(data, "apc") }],
    pressure: async () => [{ geometry: await shape(data, "apc"), cp: data.shapes.apc.cp }],
    sui: async () => [{ geometry: await shape(data, "sui") }],
    drone: async () => {
      const [rotor, body] = await Promise.all([shape(data, "sui"), shape(data, "body")]);
      return [{ geometry: body, color: 0x9eabb8 }, ...SUI.map(([x, y, mirror]) => ({ geometry: rotor, mirror, at: [x * 0.25633, y * 0.25633, 0] }))];
    },
    ct: async () => [{ geometry: await shape(data, "ct") }],
  };
  async function show(name) {
    const mine = ++request;
    for (const text of $$("[data-drone-about]")) text.hidden = text.dataset.droneAbout !== name;
    scale.hidden = name !== "pressure";
    try {
      const made = await parts[name]();
      if (mine !== request) return;
      viewer.set(made);
      status.hidden = true;
    } catch (error) {
      if (mine !== request) return;
      status.textContent = "This shape could not be loaded. Check your connection and pick it again.";
      status.hidden = false;
      console.error(error);
    }
  }
  choice("drone-part", (name) => viewer && show(name));
  for (const button of $$("[data-drone-zoom]")) button.addEventListener("click", () => viewer?.zoomBy(Number(button.dataset.droneZoom)));
  whenNear(host, async () => {
    const { ShapeViewer, RAMPS } = await viewers();
    viewer = new ShapeViewer(host);
    $("[data-drone-pressure-ramp]").style.background = `linear-gradient(90deg, ${RAMPS.cp.join(", ")})`;
    await show($("[data-drone-part][aria-pressed=true]").dataset.dronePart);
  });
}

// ---------------------------------------------------------------------------
// Quadrotor near walls
// ---------------------------------------------------------------------------
function startQuad(data) {
  const { matrix, arm } = data.quad;
  const host = $("[data-drone-quad]");
  const slider = $("[data-drone-distance]");
  const state = { surface: "ground", around: "open" };
  let viewer = null;
  let angle = 0;

  function update() {
    const distances = matrix[state.around][state.surface];
    slider.max = distances.length - 1;
    const distance = distances[Number(slider.value)];
    const text = `${distance} ${distance === 1 ? "radius" : "radii"}`;
    $("[data-drone-out=distance]").textContent = text;
    $("[data-drone-out=from]").textContent =
      state.surface === "wall" ? "From the nearest blade tip to the wall" : `From the rotor plane to the ${state.surface}`;
    slider.setAttribute("aria-valuetext", text);
    viewer?.place(state.surface, distance, state.around === "tunnel");
  }
  slider.addEventListener("input", update);
  choice("drone-surface", (surface) => {
    state.surface = surface;
    update();
  });
  choice("drone-around", (around) => {
    state.around = around;
    update();
  });
  update();
  const wake = animate(
    host,
    () => viewer && !still,
    (seconds) => viewer.spin((angle += 5 * seconds))
  );
  whenNear(host, async () => {
    const [{ QuadViewer }, geometry] = await Promise.all([viewers(), shape(data, "apc")]);
    viewer = new QuadViewer(host, geometry, arm / 1000);
    update();
    wake();
  });
}

fetch(`${base}/data.json`)
  .then((response) => {
    if (!response.ok) throw new Error(`data.json: ${response.status}`);
    return response.json();
  })
  .then((data) => {
    startWake(data);
    startGround(data);
    startCompare(data);
    startShapes(data);
    startQuad(data);
  })
  .catch((error) => {
    for (const status of $$("[data-drone-status]")) status.textContent = "The simulations could not be loaded. Reload the page to try again.";
    console.error(error);
  });
