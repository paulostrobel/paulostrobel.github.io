// Small SVG charts of the DroneLabs page: lines and points on one pair of axes, with a legend and a readout on hover.
const NS = "http://www.w3.org/2000/svg";
const KEYS = { line: "drone-key", points: "drone-key is-points" };
const MARGIN = { left: 46, right: 18, top: 12, bottom: 40 };

function add(parent, tag, attributes, text) {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text !== undefined) node.textContent = text;
  parent.appendChild(node);
  return node;
}

function html(parent, tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  parent.appendChild(node);
  return node;
}

export class Chart {
  // host: empty element. options: { title, x, y, series }
  //   x, y: { label, ticks, format, flip }; the first and last tick are the ends of the axis
  //   series: [{ name, kind: "line" | "points", style, points: [[x, y, error]], dots, size }]
  //     style is a class with the colour, dots puts a point on every corner of a line, size is the radius of the points
  constructor(host, options) {
    host.classList.add("drone-chart");
    this.title = html(host, "p", "drone-chart-title");
    this.legend = html(host, "ul", "drone-legend");
    const plot = html(host, "div", "drone-plot");
    this.svg = add(plot, "svg", { role: "img" });
    this.tip = html(plot, "div", "drone-tip");
    this.tip.hidden = true;
    this.svg.addEventListener("pointermove", (event) => this.read(event));
    this.svg.addEventListener("pointerdown", (event) => this.read(event));
    this.svg.addEventListener("pointerleave", () => this.leave());
    this.set(options);
    new ResizeObserver(() => this.draw()).observe(plot);
  }

  set(options) {
    this.options = options;
    const { title, series, x, y } = options;
    this.title.textContent = title;
    this.svg.setAttribute("aria-label", `${title}. ${y.label} against ${x.label.toLowerCase()}, for ${series.map((s) => s.name).join(", ")}.`);
    this.legend.replaceChildren();
    if (series.length > 1) {
      for (const s of series) {
        const item = html(this.legend, "li", s.style);
        html(item, "span", KEYS[s.kind]);
        item.append(s.name);
      }
    }
    this.draw();
  }

  px(v) {
    const { ticks } = this.options.x;
    return MARGIN.left + ((v - ticks[0]) / (ticks.at(-1) - ticks[0])) * (this.width - MARGIN.left - MARGIN.right);
  }

  py(v) {
    const { ticks, flip } = this.options.y;
    const f = (v - ticks[0]) / (ticks.at(-1) - ticks[0]);
    return MARGIN.top + (flip ? f : 1 - f) * (this.height - MARGIN.top - MARGIN.bottom);
  }

  draw() {
    const { svg } = this;
    const { clientWidth, clientHeight } = svg;
    if (!clientWidth || !this.options) return;
    this.width = clientWidth;
    this.height = clientHeight;
    const { x, y, series } = this.options;
    svg.setAttribute("viewBox", `0 0 ${clientWidth} ${clientHeight}`);
    svg.replaceChildren();
    const text = (value, axis) => (axis.format ? axis.format(value) : String(value).replace("-", "−"));
    for (const v of y.ticks) {
      add(svg, "line", { class: "drone-grid", x1: MARGIN.left, x2: this.width - MARGIN.right, y1: this.py(v), y2: this.py(v) });
      add(svg, "text", { x: MARGIN.left - 8, y: this.py(v) + 4, "text-anchor": "end" }, text(v, y));
    }
    for (const v of x.ticks) {
      add(svg, "text", { x: this.px(v), y: this.height - MARGIN.bottom + 18, "text-anchor": "middle" }, text(v, x));
    }
    add(svg, "text", { x: (MARGIN.left + this.width - MARGIN.right) / 2, y: this.height - 4, "text-anchor": "middle" }, x.label);
    this.cursor = add(svg, "line", { class: "drone-cursor", y1: MARGIN.top, y2: this.height - MARGIN.bottom, visibility: "hidden" });
    for (const s of series) {
      const group = add(svg, "g", { class: s.style });
      if (s.kind === "line") {
        const d = s.points.map(([a, b], i) => `${i ? "L" : "M"}${this.px(a).toFixed(1)} ${this.py(b).toFixed(1)}`).join("");
        add(group, "path", { d });
      }
      if (s.kind === "points" || s.dots) {
        for (const [a, b, error] of s.points) {
          if (error) add(group, "line", { x1: this.px(a), x2: this.px(a), y1: this.py(b - error), y2: this.py(b + error) });
          add(group, "circle", { cx: this.px(a), cy: this.py(b), r: s.size ?? 4.5 });
        }
      }
    }
    this.mark();
  }

  // the chosen point of a slider: shown as a ring
  setMark(point) {
    this.point = point;
    this.mark();
  }

  mark() {
    this.ring?.remove();
    if (this.point && this.width)
      this.ring = add(this.svg, "circle", { class: "drone-ring", cx: this.px(this.point[0]), cy: this.py(this.point[1]), r: 8 });
  }

  read(event) {
    const { x, y, series } = this.options;
    const box = this.svg.getBoundingClientRect();
    const at = event.clientX - box.left;
    let best = null;
    for (const s of series) for (const [a] of s.points) if (best === null || Math.abs(this.px(a) - at) < Math.abs(this.px(best) - at)) best = a;
    if (best === null) return;
    const near = 14; // px: points of other series this close are read together
    this.tip.replaceChildren();
    html(this.tip, "strong", "", `${x.label}: ${x.read ? x.read(best) : best}`);
    for (const s of series) {
      const point = s.points.reduce((p, q) => (Math.abs(q[0] - best) < Math.abs(p[0] - best) ? q : p));
      if (Math.abs(this.px(point[0]) - this.px(best)) > near) continue;
      const row = html(this.tip, "span", s.style);
      html(row, "i", KEYS[s.kind]);
      const value = y.read ? y.read(point[1]) : point[1];
      row.append(`${s.name}: ${value}${point[2] ? ` ± ${y.read ? y.read(point[2]) : point[2]}` : ""}`);
    }
    this.tip.hidden = false;
    const left = this.px(best);
    this.tip.style.left = `${Math.max(0, Math.min(left + 12, this.width - this.tip.offsetWidth))}px`;
    if (left + 12 + this.tip.offsetWidth > this.width) this.tip.style.left = `${Math.max(0, left - 12 - this.tip.offsetWidth)}px`;
    this.cursor.setAttribute("x1", left);
    this.cursor.setAttribute("x2", left);
    this.cursor.setAttribute("visibility", "visible");
  }

  leave() {
    this.tip.hidden = true;
    this.cursor?.setAttribute("visibility", "hidden");
  }
}
