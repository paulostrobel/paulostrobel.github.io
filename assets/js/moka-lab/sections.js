// The parts of the moka pot page below the first 3D brew: the paths of the flow, two brews side by side,
// the way of the water in one picture, and the taste plots. Each start function gets the kit of main.js.
import { BrewChart } from "./chart.js";

const NS = "http://www.w3.org/2000/svg";
const FLOW_RAMP = ["#3d93d9", "#1c56a6", "#7b3aa8", "#d42f3c"]; // darker at the slow end than the brew: thin lines need it
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function add(parent, tag, attributes, text) {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text !== undefined) node.textContent = text;
  parent.appendChild(node);
  return node;
}

// Calls load once, shortly before the element scrolls into view, and onSight each time it comes or goes
function whenNear(element, load, onSight = () => {}) {
  const near = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      near.disconnect();
      load();
    },
    { rootMargin: "400px" }
  );
  near.observe(element);
  new IntersectionObserver(([entry]) => onSight(entry.isIntersecting)).observe(element);
}

function say(status, text) {
  status.textContent = text;
  status.hidden = !text;
}

// ---------------------------------------------------------------------------
// The paths of the flow at a few moments of the baseline
// ---------------------------------------------------------------------------
export function startFlow({ root, data, binary, press, load3D }) {
  const section = root.querySelector("[data-moka-flow]");
  const status = section.querySelector("[data-moka-flow-status]");
  const buttons = Array.from(section.querySelectorAll("[data-moka-moment]"));
  const notes = Array.from(section.querySelectorAll("[data-moka-note]"));
  let viewer = null;
  let visible = false;
  let running = false;
  let request = 0;

  async function show(button) {
    const time = Number(button.dataset.mokaMoment);
    press(buttons, button);
    for (const note of notes) note.hidden = Number(note.dataset.mokaNote) !== time;
    if (!viewer) return;
    const mine = ++request;
    try {
      const { points, lines } = data.flow.find((f) => f.time === time);
      const buffer = await binary(`flow-${time}`);
      if (mine !== request) return;
      const bytes = points * 6 + lines * 2;
      viewer.setPaths({
        steps: new Int16Array(buffer, 0, points * 3),
        sizes: new Uint16Array(buffer, points * 6, lines),
        speed: new Uint8Array(buffer, bytes, points),
        water: new Uint8Array(buffer, bytes + points, points),
      });
      say(status, "");
    } catch (error) {
      if (mine === request) say(status, "The flow could not be loaded. Check your connection and pick a moment again.");
      console.error(error);
    }
  }

  function run() {
    if (running || !viewer || !visible || still()) return;
    running = true;
    requestAnimationFrame(function step(now) {
      if (!visible) {
        running = false;
        return;
      }
      viewer.setTime(now / 1600);
      requestAnimationFrame(step);
    });
  }

  for (const button of buttons) button.addEventListener("click", () => show(button));
  whenNear(
    section,
    async () => {
      try {
        const { FlowViewer, mesh } = await load3D();
        viewer = new FlowViewer(section.querySelector("[data-moka-flow-view]"), mesh);
        viewer.setRamp(FLOW_RAMP);
      } catch (error) {
        say(status, "The 3D view needs WebGL and a recent browser.");
        console.error(error);
        return;
      }
      await show(buttons.find((b) => b.getAttribute("aria-pressed") === "true"));
      run();
    },
    (on) => {
      visible = on;
      run();
    }
  );
}

// ---------------------------------------------------------------------------
// Two brews on the same clock
// ---------------------------------------------------------------------------
export function startRace({ root, data, frames, interpolate, FIELDS, CURVES, load3D }) {
  const SPEED = 9; // seconds of brew per second of playback
  const section = root.querySelector("[data-moka-race]");
  const slider = section.querySelector("[data-moka-race-time]");
  const play = section.querySelector("[data-moka-race-play]");
  const clock = section.querySelector("[data-moka-race-clock]");
  const status = section.querySelector("[data-moka-race-status]");
  const sides = Array.from(section.querySelectorAll("[data-moka-side]")).map((element) => ({
    element,
    select: element.querySelector("select"),
    viewer: null,
    water: null,
    request: 0,
  }));
  const state = { time: 110, playing: false, resume: false };

  const run = (side) => data.runs.find((r) => r.id === side.select.value);
  const end = () => Math.max(...sides.map((side) => run(side).times.at(-1)));

  function setTime(time) {
    state.time = Math.min(end(), Math.max(0, time));
    slider.max = end();
    slider.value = state.time;
    slider.setAttribute("aria-valuetext", `${Math.round(state.time)} seconds`);
    clock.textContent = `${Math.round(state.time)} s`;
    for (const side of sides) {
      const r = run(side);
      const t = Math.min(state.time, r.times.at(-1));
      const now = (name) => {
        const { t: xs, y } = CURVES[name].series(r);
        return Math.max(0, interpolate(xs, y, t));
      };
      const stage = t < r.first ? "Heating" : t < r.gurgle ? "Brewing" : state.time > r.times.at(-1) ? "Done" : "Gurgle";
      side.element.querySelector("[data-moka-side-stage]").textContent = stage;
      side.element.querySelector("[data-moka-side-pressure]").textContent = now("pressure").toFixed(2);
      side.element.querySelector("[data-moka-side-coffee]").textContent = now("coffee").toFixed(0);
      if (side.water) side.viewer.show(side.water, side.values, interpolate(r.times, Array.from(r.times.keys()), t));
    }
  }

  function setPlaying(on) {
    state.playing = on;
    play.dataset.playing = String(on);
    play.setAttribute("aria-label", on ? "Pause both brews" : "Play both brews");
    if (!on) return;
    if (state.time >= end() - 0.1) setTime(0);
    let before = null;
    requestAnimationFrame(function step(now) {
      if (!state.playing) return;
      if (before !== null && sides.every((side) => side.water)) setTime(state.time + Math.min(0.1, (now - before) / 1000) * SPEED);
      before = now;
      if (state.time >= end()) setPlaying(false);
      else requestAnimationFrame(step);
    });
  }

  async function load(side) {
    if (!side.viewer) return;
    const mine = ++side.request;
    side.water = null;
    try {
      const r = run(side);
      const [water, values] = await Promise.all([frames(r, "water", side.viewer.count), frames(r, "temperature", side.viewer.count)]);
      if (mine !== side.request) return;
      Object.assign(side, { water, values });
      say(status, "");
      setTime(state.time);
    } catch (error) {
      if (mine === side.request) say(status, "This brew could not be loaded. Check your connection and pick it again.");
      console.error(error);
    }
  }

  for (const side of sides) {
    side.select.addEventListener("change", () => {
      setTime(state.time);
      load(side);
    });
  }
  slider.addEventListener("input", () => {
    setPlaying(false);
    setTime(Number(slider.value));
  });
  play.addEventListener("click", () => setPlaying(!state.playing));
  setTime(state.time);

  whenNear(
    section,
    async () => {
      try {
        const { BrewViewer, mesh } = await load3D();
        for (const side of sides) {
          side.viewer = new BrewViewer(side.element.querySelector("[data-moka-side-view]"), mesh);
          side.viewer.setRamp(FIELDS.temperature.ramp);
        }
        // turning one pot turns the other
        const [a, b] = sides.map((side) => side.viewer);
        for (const [from, to] of [
          [a, b],
          [b, a],
        ]) {
          from.controls.addEventListener("change", () => {
            if (from.camera.position.distanceTo(to.camera.position) < 1e-3) return;
            to.camera.position.copy(from.camera.position);
            to.controls.update();
          });
        }
      } catch (error) {
        say(status, "The 3D view needs WebGL and a recent browser.");
        console.error(error);
        return;
      }
      await Promise.all(sides.map(load));
    },
    (on) => {
      if (!on && state.playing) {
        setPlaying(false);
        state.resume = true;
      } else if (on && state.resume) {
        state.resume = false;
        setPlaying(true);
      }
    }
  );
}

// ---------------------------------------------------------------------------
// The way of the water: each part of the pot as a band, height upwards and time to the right
// ---------------------------------------------------------------------------
export function startPath({ root, data, binary, interpolate, FIELDS }) {
  const section = root.querySelector("[data-moka-path]");
  const svg = section.querySelector("[data-moka-path-plot]");
  const status = section.querySelector("[data-moka-path-status]");
  const canvas = document.createElement("canvas");
  const LABELS = { boiler: "Boiler", funnel: "Funnel", coffee: "Coffee bed", spout: "Spout", chamber: "Upper chamber" };
  const GAP = 5;
  const tMax = Math.max(...data.runs.map((r) => r.times.at(-1)));
  const rows = data.path.reduce((sum, band) => sum + band.rows, 0);
  const stops = FIELDS.temperature.ramp.map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));
  let maps = null;
  let selected = data.runs[0];

  const colour = (value) => {
    const f = (value / 255) * 3;
    const i = Math.min(2, Math.floor(f));
    return stops[i].map((c, k) => c + (stops[i + 1][k] - c) * (f - i));
  };
  const ramp = Array.from({ length: 256 }, (_, v) => colour(v));

  // the bands from the top of the pot down, one pixel per mm of height and per second
  function paint(run) {
    const height = rows + GAP * (data.path.length - 1);
    const width = Math.ceil(run.times.at(-1));
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    const image = context.createImageData(width, height);
    const { water, temperature } = maps.get(run.id);
    const frames = Array.from(run.times.keys());
    for (let x = 0; x < width; x++) {
      const at = interpolate(run.times, frames, x + 0.5);
      const i = Math.floor(at);
      const j = Math.min(i + 1, frames.length - 1);
      let row = 0;
      let bottom = height;
      for (const band of data.path) {
        for (let k = 0; k < band.rows; k++, row++) {
          const mix = (values) => values[i * rows + row] * (1 - (at - i)) + values[j * rows + row] * (at - i);
          const wet = mix(water) / 255;
          const [r, g, b] = ramp[Math.round(mix(temperature))];
          const p = 4 * ((bottom - 1 - k) * width + x);
          const dry = band.name === "coffee" ? [226, 214, 204] : [240, 244, 248];
          [r, g, b].forEach((c, n) => (image.data[p + n] = dry[n] + (c - dry[n]) * wet));
          image.data[p + 3] = 255;
        }
        bottom -= band.rows + GAP;
      }
    }
    context.putImageData(image, 0, 0);
    return height;
  }

  function draw() {
    const { clientWidth: width, clientHeight: height } = svg;
    if (!maps || !width) return;
    const margin = { left: width < 520 ? 102 : 112, right: 10, top: 26, bottom: 28 };
    const size = paint(selected);
    const x = (t) => margin.left + (t / tMax) * (width - margin.left - margin.right);
    const y = (v) => margin.top + (v / size) * (height - margin.top - margin.bottom);
    svg.replaceChildren();
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    add(svg, "image", {
      href: canvas.toDataURL(),
      x: x(0),
      y: y(0),
      width: x(selected.times.at(-1)) - x(0),
      height: y(size) - y(0),
      preserveAspectRatio: "none",
    });
    let bottom = size;
    for (const band of data.path) {
      add(svg, "text", { x: margin.left - 8, y: y(bottom - band.rows / 2) + 4, "text-anchor": "end" }, LABELS[band.name]);
      bottom -= band.rows + GAP;
    }
    for (let t = 0; t <= tMax; t += 50) {
      add(svg, "text", { x: x(t), y: height - 8, "text-anchor": "middle" }, t ? t : "0 s");
    }
    for (const [t, text, anchor] of [
      [selected.first, "First coffee", "end"],
      [selected.gurgle, "Gurgle", "start"],
    ]) {
      add(svg, "line", { class: "moka-cursor", x1: x(t), x2: x(t), y1: margin.top - 6, y2: y(size) });
      add(svg, "text", { x: x(t) + (anchor === "end" ? 4 : -4), y: 14, "text-anchor": anchor, class: "moka-mark" }, text);
    }
  }

  whenNear(section, async () => {
    try {
      const bytes = new Uint8Array(await binary("path"));
      maps = new Map();
      let start = 0;
      for (const run of data.runs) {
        const length = run.times.length * rows;
        maps.set(run.id, { water: bytes.subarray(start, start + length), temperature: bytes.subarray(start + length, start + 2 * length) });
        start += 2 * length;
      }
      say(status, "");
      draw();
    } catch (error) {
      say(status, "This picture could not be loaded. Reload the page to try again.");
      console.error(error);
    }
  });
  new ResizeObserver(draw).observe(svg);

  return (run) => {
    selected = run;
    draw();
  };
}

// ---------------------------------------------------------------------------
// Taste: strength and extraction as the pot fills, and where each brew ends up
// ---------------------------------------------------------------------------
export function startTaste({ root, data, interpolate }, onPick) {
  const section = root.querySelector("[data-moka-taste]");
  const scatter = section.querySelector("[data-moka-scatter]");
  let selected = data.runs[0];
  let volume = 40;

  const plots = [
    { name: "strength", ticks: [0, 5, 10, 15, 20], digits: 1 },
    { name: "extraction", ticks: [0, 10, 20, 30], digits: 1 },
  ].map((plot) => ({
    ...plot,
    series: (run) => ({ t: run.taste.volume, y: run.taste[plot.name] }),
    chart: new BrewChart(section.querySelector(`[data-moka-taste-plot=${plot.name}]`), data.runs, {
      onTime: setVolume,
      onPick,
      tMax: 150,
      zero: "0 ml",
      hover: true,
    }),
  }));

  function setVolume(at) {
    const { volume: xs } = selected.taste;
    volume = Math.min(xs.at(-1), Math.max(xs[0], at));
    for (const { name, digits, series, chart } of plots) {
      const { t, y } = series(selected);
      const value = interpolate(t, y, volume);
      chart.setTime(volume, value);
      section.querySelector(`[data-moka-taste-value=${name}]`).textContent = value.toFixed(digits);
    }
    for (const node of section.querySelectorAll("[data-moka-taste-volume]")) node.textContent = Math.round(volume);
  }

  function drawScatter() {
    const { clientWidth: width, clientHeight: height } = scatter;
    if (!width) return;
    const margin = { left: 38, right: 14, top: 14, bottom: 40 };
    const x = (v) => margin.left + ((v - 12) / 16) * (width - margin.left - margin.right);
    const y = (v) => margin.top + ((3 - v) / 1.75) * (height - margin.top - margin.bottom);
    scatter.replaceChildren();
    scatter.setAttribute("viewBox", `0 0 ${width} ${height}`);
    for (const v of [1.5, 2, 2.5, 3]) {
      add(scatter, "line", { class: "moka-grid", x1: margin.left, x2: width - margin.right, y1: y(v), y2: y(v) });
      add(scatter, "text", { x: margin.left - 6, y: y(v) + 4, "text-anchor": "end" }, v);
    }
    for (const v of [15, 20, 25]) add(scatter, "text", { x: x(v), y: height - 22, "text-anchor": "middle" }, v);
    add(scatter, "text", { x: (margin.left + width - margin.right) / 2, y: height - 5, "text-anchor": "middle" }, "Extraction, %");
    // labels sit on the side with room
    const left = new Set(["low", "high", "fine"]);
    for (const run of data.runs) {
      const group = add(scatter, "g", { class: `moka-point${run === selected ? " is-selected" : ""}` });
      const [px, py] = [x(run.extraction), y(run.strength)];
      const side = left.has(run.id) ? -1 : 1;
      add(group, "circle", { cx: px, cy: py, r: 14, class: "moka-point-hit" });
      add(group, "circle", { cx: px, cy: py, r: 5.5 });
      const drop = { baseline: 9, light: 15 }[run.id] || 4;
      add(group, "text", { x: px + side * 10, y: py + drop, "text-anchor": side < 0 ? "end" : "start" }, run.label);
      group.addEventListener("click", () => onPick(run.id));
    }
  }
  new ResizeObserver(drawScatter).observe(scatter);

  return (run) => {
    selected = run;
    for (const { chart, series, ticks } of plots) chart.set({ series, ticks, selected });
    setVolume(volume);
    drawScatter();
  };
}
