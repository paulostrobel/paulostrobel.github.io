// Line chart of every run on one x axis, with the shown run in front and a cursor at the shown x.
// By default x is the time of the brew.
const NS = "http://www.w3.org/2000/svg";
const MARGIN = { left: 38, right: 10, top: 10, bottom: 26 };

function add(parent, tag, attributes, text) {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text !== undefined) node.textContent = text;
  parent.appendChild(node);
  return node;
}

export class BrewChart {
  constructor(svg, runs, { onTime, onPick, tMax, zero = "0 s", hover = false }) {
    this.svg = svg;
    this.runs = runs;
    this.tMax = tMax || Math.max(...runs.map((r) => r.times.at(-1)));
    this.zero = zero;
    this.onPick = onPick;

    const toTime = (event) => {
      const x = event.clientX - svg.getBoundingClientRect().left;
      return ((x - MARGIN.left) / (this.width - MARGIN.left - MARGIN.right)) * this.tMax;
    };
    let dragging = false;
    svg.addEventListener("pointerdown", (event) => {
      if (event.target.dataset.run) return;
      dragging = true;
      svg.setPointerCapture(event.pointerId);
      onTime(toTime(event));
    });
    svg.addEventListener("pointermove", (event) => (dragging || hover) && onTime(toTime(event)));
    for (const type of ["pointerup", "pointercancel"]) svg.addEventListener(type, () => (dragging = false));
    new ResizeObserver(() => this.draw()).observe(svg);
  }

  // series: run -> { t, y }; ticks: values on the y axis, the last one is its top
  set({ series, ticks, selected }) {
    Object.assign(this, { series, ticks, selected });
    this.draw();
  }

  x(t) {
    return MARGIN.left + (t / this.tMax) * (this.width - MARGIN.left - MARGIN.right);
  }

  y(v) {
    return MARGIN.top + (1 - v / this.ticks.at(-1)) * (this.height - MARGIN.top - MARGIN.bottom);
  }

  draw() {
    const { clientWidth, clientHeight } = this.svg;
    if (!clientWidth || !this.series) return;
    this.width = clientWidth;
    this.height = clientHeight;
    this.svg.replaceChildren();
    this.svg.setAttribute("viewBox", `0 0 ${clientWidth} ${clientHeight}`);
    for (const v of this.ticks) {
      add(this.svg, "line", { class: "moka-grid", x1: MARGIN.left, x2: this.width - MARGIN.right, y1: this.y(v), y2: this.y(v) });
      add(this.svg, "text", { x: MARGIN.left - 6, y: this.y(v) + 4, "text-anchor": "end" }, v);
    }
    for (let t = 0; t <= this.tMax; t += 50) {
      add(this.svg, "text", { x: this.x(t), y: this.height - 8, "text-anchor": "middle" }, t ? t : this.zero);
    }
    const path = (run) => {
      const { t, y } = this.series(run);
      return t.map((time, i) => `${i ? "L" : "M"}${this.x(time).toFixed(1)} ${this.y(Math.max(0, y[i])).toFixed(1)}`).join("");
    };
    const others = this.runs.filter((run) => run !== this.selected);
    for (const run of [...others, this.selected])
      add(this.svg, "path", { class: `moka-line${run === this.selected ? " is-selected" : ""}`, d: path(run) });
    for (const run of others) {
      const hit = add(this.svg, "path", { class: "moka-line-hit", d: path(run), "data-run": run.id });
      add(hit, "title", {}, run.label);
      hit.addEventListener("click", () => this.onPick(run.id));
    }
    this.cursor = add(this.svg, "line", { class: "moka-cursor", y1: MARGIN.top, y2: this.height - MARGIN.bottom });
    this.dot = add(this.svg, "circle", { class: "moka-dot", r: 4.5 });
    this.setTime(this.time || 0, this.value || 0);
  }

  setTime(time, value) {
    this.time = time;
    this.value = value;
    if (!this.cursor) return;
    const x = this.x(time);
    this.cursor.setAttribute("x1", x);
    this.cursor.setAttribute("x2", x);
    this.dot.setAttribute("cx", x);
    this.dot.setAttribute("cy", this.y(Math.max(0, value)));
  }
}
