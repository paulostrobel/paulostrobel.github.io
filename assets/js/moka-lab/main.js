// The moka pot page (_pages/labs.md): the 3D brew with its curves, and the instant estimate.
// The flow, the race, the path map and the taste plots are in sections.js.
import { BrewChart } from "./chart.js";
import { startFlow, startPath, startRace, startTaste } from "./sections.js";

const SPEED = 7; // seconds of brew per second of playback
const FIELDS = {
  temperature: { ramp: ["#2f6fb5", "#86c5e3", "#f7a94a", "#c92a12"], low: "20 °C", high: "130 °C" },
  speed: { ramp: ["#c4d8ec", "#6aa0d6", "#1f5fa8", "#0b2746"], low: "0", high: "0.4 m/s" },
  pressure: { ramp: ["#cfe6dc", "#79bd9f", "#2f8763", "#0f4632"], low: "0", high: "2 bar" },
};
const CURVES = {
  pressure: { series: (run) => ({ t: run.boiler.t, y: run.boiler.pressure }), ticks: [0, 0.5, 1, 1.5, 2] },
  coffee: { series: (run) => ({ t: run.chamber.t, y: run.chamber.volume }), ticks: [0, 50, 100, 150] },
  temperature: { series: (run) => ({ t: run.boiler.t, y: run.boiler.temperature }), ticks: [0, 40, 80, 120] },
};

const root = document.querySelector("[data-moka-lab]");
const base = root.dataset.mokaLab;
const $ = (selector) => root.querySelector(selector);
const $$ = (selector) => Array.from(root.querySelectorAll(selector));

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

// Frames are stored as differences from the frame before, modulo 256
const decoded = new Map();
async function frames(run, field, vertices) {
  const name = `${run.id}-${field}`;
  if (!decoded.has(name)) {
    const bytes = new Uint8Array(await binary(name)).slice();
    for (let i = vertices; i < bytes.length; i++) bytes[i] += bytes[i - vertices];
    decoded.set(name, bytes);
  }
  return decoded.get(name);
}

function interpolate(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  let i = 1;
  while (i < xs.length - 1 && xs[i] < x) i++;
  const f = Math.min(1, (x - xs[i - 1]) / (xs[i] - xs[i - 1]));
  return ys[i - 1] + f * (ys[i] - ys[i - 1]);
}

function press(buttons, active) {
  for (const button of buttons) button.setAttribute("aria-pressed", String(button === active));
}

const once = (make) => {
  let result = null;
  return () => (result ||= make());
};

// the viewers and the mesh they share, loaded when the first 3D view needs them
const tools = (data) => ({
  root,
  data,
  binary,
  frames,
  interpolate,
  press,
  FIELDS,
  CURVES,
  load3D: once(async () => {
    const [viewers, buffer] = await Promise.all([import("./viewer.js"), binary("mesh")]);
    const { vertices, indices, cutIndices } = data.mesh;
    const mesh = {
      positions: new Float32Array(buffer, 0, vertices * 3),
      index: new Uint32Array(buffer, vertices * 12, indices),
      zones: new Uint8Array(buffer, vertices * 12 + indices * 4, vertices),
      cutIndices,
    };
    return { ...viewers, mesh };
  }),
});

// ---------------------------------------------------------------------------
// 3D brew and curves
// ---------------------------------------------------------------------------
function startBrew({ data, load3D }, onRun) {
  const { runs } = data;
  const state = { run: runs[0], time: 0, field: "temperature", curve: "pressure", playing: false, water: null, values: null };
  const slider = $("[data-moka-time]");
  const play = $("[data-moka-play]");
  const status = $("[data-moka-status]");
  let viewer = null;
  let request = 0;

  const chart = new BrewChart($("[data-moka-chart]"), runs, {
    onTime: (time) => {
      setPlaying(false);
      setTime(time);
    },
    onPick: (id) => selectRun(id),
  });

  function setTime(time) {
    const { run } = state;
    state.time = Math.min(run.times.at(-1), Math.max(0, time));
    const t = state.time;
    slider.value = t;
    slider.setAttribute("aria-valuetext", `${Math.round(t)} seconds`);
    $("[data-moka-clock]").textContent = `${Math.round(t)} s`;
    $("[data-moka-stage]").textContent = t < run.first ? "Heating" : t < run.gurgle ? "Brewing" : "Gurgle";
    const at = (name) => {
      const { t: xs, y } = CURVES[name].series(run);
      return Math.max(0, interpolate(xs, y, t));
    };
    $("[data-moka-now=temperature]").textContent = at("temperature").toFixed(0);
    $("[data-moka-now=pressure]").textContent = at("pressure").toFixed(2);
    $("[data-moka-now=coffee]").textContent = at("coffee").toFixed(0);
    chart.setTime(t, at(state.curve));
    if (viewer && state.water) {
      const index = run.times.map((_, i) => i);
      viewer.show(state.water, state.values, interpolate(run.times, index, t));
    }
  }

  function setPlaying(on) {
    state.playing = on;
    play.dataset.playing = String(on);
    play.setAttribute("aria-label", on ? "Pause the brew" : "Play the brew");
    if (on) {
      if (state.time >= state.run.times.at(-1) - 0.1) setTime(0);
      let before = null;
      requestAnimationFrame(function step(now) {
        if (!state.playing) return;
        if (before !== null && state.water) setTime(state.time + Math.min(0.1, (now - before) / 1000) * SPEED);
        before = now;
        if (state.time >= state.run.times.at(-1)) setPlaying(false);
        else requestAnimationFrame(step);
      });
    }
  }

  async function loadFrames() {
    if (!viewer) return;
    const { run, field } = state;
    const mine = ++request;
    try {
      const [water, values] = await Promise.all([frames(run, "water", viewer.count), frames(run, field, viewer.count)]);
      if (mine !== request) return;
      Object.assign(state, { water, values });
      viewer.setRamp(FIELDS[field].ramp);
      status.hidden = true;
      setTime(state.time);
    } catch (error) {
      if (mine !== request) return;
      status.textContent = "This brew could not be loaded. Check your connection and pick it again.";
      status.hidden = false;
      console.error(error);
    }
  }

  function updateChart() {
    chart.set({ ...CURVES[state.curve], selected: state.run });
  }

  function selectRun(id) {
    const run = runs.find((r) => r.id === id);
    // stay at the same point of the brew, not at the same second
    const progress = state.time / state.run.times.at(-1);
    state.run = run;
    state.water = null;
    for (const button of $$("[data-moka-run]")) button.setAttribute("aria-pressed", String(button.dataset.mokaRun === id));
    slider.max = run.times.at(-1);
    $("[data-moka-settings]").textContent = `${run.grind} µm grind, ${Math.round(run.porosity * 100)}% porosity, ${run.stove} W stove`;
    for (const name of ["first", "gurgle"]) $(`[data-moka-total=${name}]`).textContent = Math.round(run[name]);
    $("[data-moka-total=cup]").textContent = Math.round(run.cup);
    $("[data-moka-total=extraction]").textContent = run.extraction.toFixed(1);
    updateChart();
    setTime(progress * run.times.at(-1));
    onRun(run);
    return loadFrames();
  }

  for (const button of $$("[data-moka-run]")) button.addEventListener("click", () => selectRun(button.dataset.mokaRun));
  for (const button of $$("[data-moka-field]")) {
    button.addEventListener("click", () => {
      state.field = button.dataset.mokaField;
      press($$("[data-moka-field]"), button);
      showScale();
      loadFrames();
    });
  }
  for (const button of $$("[data-moka-curve]")) {
    button.addEventListener("click", () => {
      state.curve = button.dataset.mokaCurve;
      press($$("[data-moka-curve]"), button);
      updateChart();
      setTime(state.time);
    });
  }
  slider.addEventListener("input", () => {
    setPlaying(false);
    setTime(Number(slider.value));
  });
  play.addEventListener("click", () => setPlaying(!state.playing));

  function showScale() {
    const { ramp, low, high } = FIELDS[state.field];
    $("[data-moka-scale]").style.background = `linear-gradient(90deg, ${ramp.join(", ")})`;
    $("[data-moka-low]").textContent = low;
    $("[data-moka-high]").textContent = high;
  }

  async function startViewer() {
    try {
      const { BrewViewer, mesh } = await load3D();
      viewer = new BrewViewer($("[data-moka-view]"), mesh);
    } catch (error) {
      status.textContent = "The 3D view needs WebGL and a recent browser. The curves and the estimate still work.";
      console.error(error);
      return;
    }
    await loadFrames();
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) setPlaying(true);
  }

  showScale();
  selectRun(runs[0].id);
  // open part way through, so that the first picture shows water on the move
  setTime(100);
  startViewer();

  // no need to keep drawing off screen
  let resume = false;
  new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting && state.playing) {
      setPlaying(false);
      resume = true;
    } else if (entry.isIntersecting && resume) {
      resume = false;
      setPlaying(true);
    }
  }).observe($("[data-moka-view]"));

  const scrollToPot = () => {
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    $("[data-moka-view]").scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "center" });
  };
  return {
    pick: selectRun,
    async watch(id) {
      resume = false;
      setPlaying(false);
      setTime(0);
      scrollToPot();
      await selectRun(id);
      setPlaying(true);
    },
    async seek(id, time) {
      resume = false;
      setPlaying(false);
      scrollToPot();
      await selectRun(id);
      setTime(time);
    },
  };
}

// ---------------------------------------------------------------------------
// Instant estimate: power laws fitted to the seven runs (mokaLab/lab/estimate.py)
// ---------------------------------------------------------------------------
const permeability = (grind, porosity) => ((grind * 1e-6) ** 2 * porosity ** 3) / (150 * (1 - porosity) ** 2);

function estimate({ K0, dose, coef, spread }, { grind, porosity, stove }) {
  const terms = [1, Math.log(stove / 400), Math.log(permeability(grind, porosity) / K0), Math.log(grind / 9.2)];
  const out = {};
  for (const [name, c] of Object.entries(coef)) {
    out[name] = { value: Math.exp(c.reduce((sum, a, i) => sum + a * terms[i], 0)), spread: spread[name] };
  }
  const dissolved = (out.ey.value / 100) * dose;
  out.strength = { value: (dissolved / (out.cup.value + dissolved)) * 100, spread: spread.ey };
  return out;
}

function startEstimate(data, watch) {
  const inputs = Object.fromEntries($$("[data-moka-input]").map((input) => [input.dataset.mokaInput, input]));
  const digits = { first: 0, gurgle: 0, peak: 2, cup: 0, ey: 1, strength: 2 };
  const button = $("[data-moka-watch]");
  let nearest = null;

  function update() {
    // the tamp slider runs from light to hard, so the porosity falls along it
    const setting = { grind: Number(inputs.grind.value), porosity: (80 - Number(inputs.tamp.value)) / 100, stove: Number(inputs.stove.value) };
    const texts = { grind: `${setting.grind.toFixed(1)} µm`, tamp: `${Math.round(setting.porosity * 100)}% porosity`, stove: `${setting.stove} W` };
    for (const [name, text] of Object.entries(texts)) {
      $(`[data-moka-setting=${name}]`).textContent = text;
      inputs[name].setAttribute("aria-valuetext", text);
    }
    const result = estimate(data.estimate, setting);
    for (const [name, { value, spread }] of Object.entries(result)) {
      $(`[data-moka-result=${name}]`).textContent = value.toFixed(digits[name]);
      $(`[data-moka-range=${name}]`).textContent = `${(value * (1 - spread)).toFixed(digits[name])} to ${(value * (1 + spread)).toFixed(
        digits[name]
      )}`;
    }
    // compare by what drives the brew: heat, resistance of the puck and grain size
    const features = (r) => [
      Math.log(r.stove / 400) / 0.35,
      Math.log(permeability(r.grind, r.porosity) / data.estimate.K0) / 0.55,
      Math.log(r.grind / 9.2) / 0.27,
    ];
    const mine = features(setting);
    const distance = (r) => features(r).reduce((sum, v, i) => sum + (v - mine[i]) ** 2, 0);
    nearest = data.runs.reduce((a, b) => (distance(b) < distance(a) ? b : a));
    button.textContent = `Watch the closest simulation: ${nearest.label.toLowerCase()}`;
  }

  for (const input of Object.values(inputs)) input.addEventListener("input", update);
  button.addEventListener("click", () => watch(nearest.id));
  update();
}

fetch(`${base}/runs.json`)
  .then((response) => {
    if (!response.ok) throw new Error(`runs.json: ${response.status}`);
    return response.json();
  })
  .then((data) => {
    const kit = tools(data);
    const followers = [startPath(kit), startTaste(kit, (id) => brew.pick(id))];
    const brew = startBrew(kit, (run) => followers.forEach((follow) => follow(run)));
    startEstimate(data, brew.watch);
    for (const button of $$("[data-moka-seek]")) {
      button.addEventListener("click", () => brew.seek("baseline", Number(button.dataset.mokaSeek)));
    }
    startFlow(kit);
    startRace(kit);
  })
  .catch((error) => {
    $("[data-moka-status]").textContent = "The simulations could not be loaded. Reload the page to try again.";
    console.error(error);
  });
