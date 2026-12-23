// Homepage hero: an interactive potential-flow background.
// The photo and the pointer act as cylinders in a uniform stream, and visitors can add
// obstacles, vortices, jets and dye. Controls are in _includes/hero.liquid.
(function () {
  const hero = document.querySelector(".hero");
  const canvas = hero && hero.querySelector(".hero-flow");
  const g = canvas && canvas.getContext("2d");
  if (!g) return;

  const POINTER_RADIUS = 80;
  const STREAMLINES = 44;
  const MAX_ITEMS = 6;
  const FONT = getComputedStyle(document.body).fontFamily;

  const photo = hero.querySelector(".hero-photo");
  const controls = hero.querySelector(".flow-controls");
  const pauseButton = controls.querySelector("[data-flow-pause]");
  const navbar = document.getElementById("navbar");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  let width = 0;
  let height = 0;
  let scale = 1;
  let photoBody = null;
  let tool = "body";
  let view = "lines";
  let paused = false;
  let visible = true;
  let frame = 0;
  let touchTimer = 0;
  let grab = null; // item being dragged
  let skipClick = false; // the click that ends a drag
  let shed = 0; // pointer travel since the last eddy
  let side = 1;
  let items = [];
  let eddies = [];
  let dye = [];
  let heatmap = null;
  const tracers = [];
  const pointer = { x: 0, y: 0, tx: 0, ty: 0, R: 0, on: false, probe: false, spin: 0 };

  // ---------------------------------------------------------------- Flow field

  // Ideal flow: a uniform stream, a doublet per cylinder, and a soft-cored vortex or source for the rest.
  function velocity(x, y, bodies) {
    let u = 1;
    let v = 0;
    for (const o of items) {
      if (o.kind !== "vortex" && o.kind !== "jet") continue;
      const dx = x - o.x;
      const dy = y - o.y;
      const k = ((o.R / o.max) * (o.kind === "vortex" ? 95 : 60)) / (dx * dx + dy * dy + 160);
      if (o.kind === "vortex") {
        u -= k * dy;
        v += k * dx;
      } else {
        u += k * dx;
        v += k * dy;
      }
    }
    for (const b of bodies) {
      const dx = x - b.x;
      const dy = y - b.y;
      const r2 = Math.max(dx * dx + dy * dy, b.R * b.R);
      const k = (b.R * b.R) / (r2 * r2);
      u -= k * (dx * dx - dy * dy);
      v -= k * 2 * dx * dy;
      if (b.spin) {
        u -= (b.spin * b.R * dy) / r2;
        v += (b.spin * b.R * dx) / r2;
      }
    }
    for (const w of eddies) {
      const dx = x - w.x;
      const dy = y - w.y;
      const k = (w.g * Math.min(1, w.life * 1.6) * Math.min(1, (1 - w.life) * 8)) / (dx * dx + dy * dy + 500);
      u -= k * dy;
      v += k * dx;
    }
    return [u, v];
  }

  // Moves a point that ended up inside a cylinder back to its surface.
  function pushOut(p, bodies) {
    for (const o of bodies) {
      const dx = p.x - o.x;
      const dy = p.y - o.y;
      const r2 = dx * dx + dy * dy;
      if (r2 >= o.R * o.R) continue;
      const k = o.R / (Math.sqrt(r2) || 1);
      p.x = o.x + dx * k;
      p.y = o.y + dy * k;
    }
  }

  // ------------------------------------------------------------------- Drawing

  function draw(dt) {
    if (!photoBody) return;
    const placed = [photoBody, ...items.filter((o) => o.kind === "body" && o.R > 1)];
    const bodies = pointer.R > 1 ? [...placed, pointer] : placed;
    const gap = Math.max(6, height / STREAMLINES);

    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.clearRect(0, 0, width, height);
    if (view !== "lines") drawHeatmap(bodies);
    drawStreamlines(bodies, gap);
    items.filter((o) => o.R > 1).forEach(drawItem);
    drawDye(dt, placed);
    drawTracers(dt, bodies, gap);
    drawProbe(placed);
  }

  function drawStreamlines(bodies, gap) {
    const step = 7;
    const slow = new Path2D();
    const fast = new Path2D();
    const peak = new Path2D();
    const jets = items.filter((o) => o.kind === "jet" && o.R > 1);
    const vortices = items.filter((o) => o.kind === "vortex" && o.R > 1);
    const longest = (width / step) * 1.6;
    const exits = [];

    const trace = (x, y, dir, limit = longest) => {
      const p = { x, y };
      slow.moveTo(x, y);
      for (let i = 0; i < limit && p.x > -60 && p.x < width + 12; i++) {
        const a = velocity(p.x, p.y, bodies);
        const m = (Math.sqrt(a[0] * a[0] + a[1] * a[1]) || 1) * dir;
        const b = velocity(p.x + ((a[0] / m) * step) / 2, p.y + ((a[1] / m) * step) / 2, bodies);
        const s = Math.sqrt(b[0] * b[0] + b[1] * b[1]);
        if (s < 0.02) break;
        const px = p.x;
        const py = p.y;
        p.x += (b[0] / s) * step * dir;
        p.y += (b[1] / s) * step * dir;
        pushOut(p, bodies);
        if ((p.x - px) ** 2 + (p.y - py) ** 2 < 2.25) break; // stalled against a cylinder
        if (dir < 0 && jets.some((o) => Math.hypot(p.x - o.x, p.y - o.y) < 14)) break;
        slow.lineTo(p.x, p.y);
        if (s > 1.15) {
          const path = s > 1.5 ? peak : fast;
          path.moveTo(px, py);
          path.lineTo(p.x, p.y);
        }
      }
      if (dir > 0 && p.x >= width) exits.push(p.y);
    };

    for (let y = gap / 2 - gap * 3; y < height + gap * 3; y += gap) trace(-10, y, 1);

    // Where the flow leaves a gap downstream, fill it with lines traced back from the right edge.
    const edges = [-gap, ...exits.sort((p, q) => p - q), height + gap];
    for (let i = 1; i < edges.length; i++) {
      const open = edges[i] - edges[i - 1];
      const n = Math.round(open / gap);
      if (n > 2) for (let j = 1; j < n; j++) trace(width + 10, edges[i - 1] + (open * j) / n, -1);
    }
    for (const o of jets) {
      for (let a = 0; a < 12; a++) trace(o.x + Math.cos((a * Math.PI) / 6) * 14, o.y + Math.sin((a * Math.PI) / 6) * 14, 1);
    }
    for (const o of vortices) {
      for (const r of [16, 28, 42]) trace(o.x, o.y - r, 1, Math.ceil((r * 6.6) / step));
    }

    g.lineCap = "butt";
    g.lineWidth = 1;
    g.strokeStyle = "rgba(29, 95, 166, 0.17)";
    g.stroke(slow);
    g.lineWidth = 1.4;
    g.strokeStyle = "rgba(29, 95, 166, 0.3)";
    g.stroke(fast);
    g.lineWidth = 1.8;
    g.strokeStyle = "rgba(21, 74, 131, 0.5)";
    g.stroke(peak);
  }

  function drawTracers(dt, bodies, gap) {
    const count = Math.round(Math.min(120, (width * height) / 5200));
    const rows = Math.ceil(height / gap);
    const randomRow = () => (Math.floor(Math.random() * rows) + 0.5) * gap;
    while (tracers.length < count) tracers.push({ x: Math.random() * width, y: randomRow() });
    tracers.length = count;

    const streaks = new Path2D();
    for (const p of tracers) {
      const a = velocity(p.x, p.y, bodies);
      p.x += a[0] * 1.5 * dt;
      p.y += a[1] * 1.5 * dt;
      if (p.x > width + 20 || bodies.some((o) => Math.hypot(p.x - o.x, p.y - o.y) < o.R)) {
        p.x = -20 - Math.random() * 80;
        p.y = randomRow();
        continue;
      }
      streaks.moveTo(p.x - a[0] * 14, p.y - a[1] * 14);
      streaks.lineTo(p.x, p.y);
    }
    g.lineCap = "round";
    g.lineWidth = 2;
    g.strokeStyle = "rgba(29, 95, 166, 0.42)";
    g.stroke(streaks);
  }

  // Colours the field on a coarse grid, then lets the browser smooth it.
  function drawHeatmap(bodies) {
    const cell = 9;
    const nx = Math.ceil(width / cell) + 1;
    const ny = Math.ceil(height / cell) + 1;
    heatmap = heatmap || document.createElement("canvas");
    if (heatmap.width !== nx || heatmap.height !== ny) {
      heatmap.width = nx;
      heatmap.height = ny;
    }
    const q = heatmap.getContext("2d");
    const img = q.createImageData(nx, ny);
    const speed = view === "speed";
    for (let j = 0, i = 0; j < ny; j++) {
      for (let k = 0; k < nx; k++, i += 4) {
        const a = velocity(k * cell, j * cell, bodies);
        const s2 = a[0] * a[0] + a[1] * a[1];
        // Bernoulli: the pressure coefficient is 1 where the flow stops and negative where it speeds up.
        const f = speed ? Math.min(Math.sqrt(s2) / 2, 1) : Math.max(-1, s2 < 1 ? 1 - s2 : (1 - s2) / 3);
        const rgb = speed || f < 0 ? [29, 95, 166] : [222, 110, 38];
        img.data[i] = rgb[0];
        img.data[i + 1] = rgb[1];
        img.data[i + 2] = rgb[2];
        img.data[i + 3] = 255 * (speed ? f * f * 0.62 : Math.abs(f) * 0.55);
      }
    }
    q.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(heatmap, -cell / 2, -cell / 2, nx * cell, ny * cell);
    if (pointer.R > 1) {
      g.fillStyle = "#ffffff";
      g.beginPath();
      g.arc(pointer.x, pointer.y, pointer.R, 0, 7);
      g.fill();
    }
  }

  function drawItem(o) {
    const grown = o.R / o.max;
    g.save();
    g.translate(o.x, o.y);
    g.lineWidth = 1.5;
    g.lineCap = "round";
    g.strokeStyle = o.kind === "dye" ? "#b4531a" : "#1d5fa6";
    g.fillStyle = o.kind === "body" ? "#e4eef8" : "#ffffff";
    g.beginPath();
    g.arc(0, 0, Math.max(o.R - (o.kind === "body" ? 5 : 3), 0.5), 0, 7);
    g.fill();
    g.stroke();
    g.scale(grown, grown);
    g.beginPath();
    if (o.kind === "vortex") {
      g.arc(0, 0, 7, -2.4, 2);
      g.moveTo(-6.5, 1.5);
      g.lineTo(-2.9, 6.4);
      g.lineTo(-8, 8.4);
      g.stroke();
    } else if (o.kind === "jet") {
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        g.moveTo(Math.cos(a) * 4, Math.sin(a) * 4);
        g.lineTo(Math.cos(a) * 9, Math.sin(a) * 9);
      }
      g.stroke();
    } else if (o.kind === "dye") {
      g.fillStyle = "#d9692a";
      g.arc(0, 0, 7, 0, 7);
      g.fill();
    }
    g.restore();
  }

  function drawDye(dt, placed) {
    const alphas = [0.12, 0.24, 0.38, 0.55]; // fades as the dye ages
    const puffs = alphas.map(() => new Path2D());
    const bodies = [...placed, pointer];
    for (const p of dye) {
      const a = velocity(p.x, p.y, bodies);
      p.x += a[0] * 1.5 * dt;
      p.y += a[1] * 1.5 * dt;
      p.life -= 0.0017 * dt;
      pushOut(p, bodies);
      if (p.life <= 0) continue;
      const r = 1.6 + (1 - p.life) * 3.2;
      const path = puffs[Math.min(3, Math.floor(p.life * 4))];
      path.moveTo(p.x + r, p.y);
      path.arc(p.x, p.y, r, 0, 7);
    }
    dye = dye.filter((p) => p.life > 0 && p.x < width + 20);
    puffs.forEach((path, i) => {
      g.fillStyle = `rgba(217, 105, 42, ${alphas[i]})`;
      g.fill(path);
    });
  }

  // Local speed and pressure at the pointer, as if the pointer itself were not there.
  function drawProbe(placed) {
    if (!pointer.on || !pointer.probe || pointer.R < 45 || grab) return;
    const a = velocity(pointer.x, pointer.y, placed);
    const s = Math.hypot(a[0], a[1]);
    g.textAlign = "center";
    g.fillStyle = "#17202b";
    g.font = `600 17px ${FONT}`;
    g.fillText(`${s.toFixed(2)}× speed`, pointer.x, pointer.y - 2);
    g.fillStyle = "#55606e";
    g.font = `500 13px ${FONT}`;
    g.fillText(`Cp ${(1 - s * s).toFixed(2).replace("-", "−")}`, pointer.x, pointer.y + 18);
  }

  // ----------------------------------------------------------------- Animation

  const still = () => reducedMotion.matches || paused;

  // With motion off or paused, changes still show, drawn once.
  function refresh() {
    if (!still()) return;
    items = items.filter((o) => !o.out);
    items.forEach((o) => (o.R = o.max));
    draw(0);
  }

  function update(dt) {
    const ease = 1 - Math.pow(0.86, dt);
    const oldX = pointer.x;
    const oldY = pointer.y;
    pointer.x += (pointer.tx - pointer.x) * ease;
    pointer.y += (pointer.ty - pointer.y) * ease;
    const overItem = items.some((o) => !o.out && Math.hypot(pointer.tx - o.x, pointer.ty - o.y) < o.max + 14);
    const target = pointer.on && !overItem && !grab ? POINTER_RADIUS : 0;
    pointer.R += (target - pointer.R) * ease * 0.7;

    // Moving up or down spins the pointer cylinder, which lifts the flow like a curveball.
    const elapsed = Math.max(dt, 0.2);
    const spin = Math.max(-1, Math.min(1, (pointer.y - oldY) / elapsed / 9));
    pointer.spin += (spin - pointer.spin) * 0.08 * dt;

    // Moving also sheds eddies on alternating sides, which drift downstream and fade.
    shed += (Math.hypot(pointer.x - oldX, pointer.y - oldY) / elapsed) * dt;
    if (shed > 85 && pointer.R > 20) {
      shed = 0;
      side = -side;
      eddies.push({ x: pointer.x + pointer.R * 0.5, y: pointer.y + side * pointer.R * 0.75, g: side * 38, life: 1 });
      if (eddies.length > 8) eddies.shift();
    }
    for (const w of eddies) {
      w.x += 1.5 * dt;
      w.life -= 0.0065 * dt;
    }
    eddies = eddies.filter((w) => w.life > 0 && w.x < width + 80);

    for (const o of items) o.R += ((o.out ? 0 : o.max) - o.R) * ease * 0.8;
    items = items.filter((o) => !o.out || o.R > 1);
    for (const o of items) {
      if (o.kind !== "dye" || o.out) continue;
      for (let i = 0; i < 2; i++) {
        dye.push({ x: o.x + (Math.random() - 0.5) * 16, y: o.y + (Math.random() - 0.5) * 16, life: 1 });
      }
    }
    if (dye.length > 1400) dye.splice(0, dye.length - 1400);
  }

  function start() {
    if (frame) return;
    if (still()) {
      refresh();
      return;
    }
    if (!visible) return;
    let last = performance.now();
    const tick = (now) => {
      frame = 0;
      if (!visible || still()) return;
      const dt = Math.max(0, Math.min(now - last, 40)) / 16.7;
      last = now;
      update(dt);
      draw(dt);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }

  function measure() {
    width = hero.offsetWidth;
    height = hero.offsetHeight;
    scale = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const h = hero.getBoundingClientRect();
    const p = photo.getBoundingClientRect();
    photoBody = { x: p.left + p.width / 2 - h.left, y: p.top + p.height / 2 - h.top, R: p.width / 2 + 12 };
  }

  // --------------------------------------------------------------------- Input

  const position = (e) => {
    const r = hero.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const itemAt = (x, y) => items.find((o) => !o.out && Math.hypot(x - o.x, y - o.y) < o.max + 8);
  const leave = () => (pointer.on = false);

  function onMove(e) {
    const [x, y] = position(e);
    if (grab) {
      if (Math.hypot(x - grab.x, y - grab.y) > 4) grab.moved = true;
      if (grab.moved) {
        grab.item.x = x;
        grab.item.y = y;
        refresh();
      }
      return;
    }
    pointer.tx = x;
    pointer.ty = y;
    pointer.probe = e.pointerType === "mouse" && !e.target.closest("a, button, img, p, h1, .flow-controls");
    hero.style.cursor = itemAt(x, y) ? "grab" : "";
    if (!pointer.on && pointer.R < 2) {
      pointer.x = x;
      pointer.y = y;
    }
    pointer.on = true;
    clearTimeout(touchTimer);
    if (e.pointerType === "touch") touchTimer = setTimeout(leave, 1800);
    refresh();
  }

  hero.addEventListener("pointermove", onMove);
  hero.addEventListener("pointerdown", (e) => {
    skipClick = false;
    const [x, y] = position(e);
    const item = !e.target.closest("a, button") && itemAt(x, y);
    if (item) {
      grab = { item, x, y, moved: false };
      pointer.on = false;
      e.preventDefault();
    } else {
      onMove(e);
    }
  });
  hero.addEventListener("pointerleave", (e) => {
    if (e.pointerType !== "touch") leave();
  });
  // Keep the page from scrolling while a finger drags an item.
  hero.addEventListener("touchmove", (e) => grab && e.preventDefault(), { passive: false });
  const release = () => {
    skipClick = Boolean(grab && grab.moved);
    grab = null;
  };
  window.addEventListener("pointerup", release);
  window.addEventListener("pointercancel", release);

  hero.addEventListener("click", (e) => {
    if (skipClick || e.target.closest("a, button, img, .flow-controls")) {
      skipClick = false;
      return;
    }
    const [x, y] = position(e);
    const hit = itemAt(x, y);
    if (hit) {
      hit.out = true;
    } else {
      const live = items.filter((o) => !o.out);
      if (live.length >= MAX_ITEMS) live[0].out = true;
      items.push({ kind: tool, x, y, R: 0, max: tool === "body" ? 34 : 18, out: false });
      pointer.on = false;
    }
    refresh();
  });

  // ------------------------------------------------------------------ Controls

  function pressOne(buttons, onPress) {
    buttons.forEach((button) =>
      button.addEventListener("click", () => {
        buttons.forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
        onPress(button);
        refresh();
      })
    );
  }

  pressOne(controls.querySelectorAll("[data-flow-tool]"), (button) => {
    tool = button.dataset.flowTool;
    controls.querySelector("[data-flow-tool-name]").textContent = button.title;
  });
  pressOne(controls.querySelectorAll("[data-flow-view]"), (button) => {
    view = controls.dataset.view = button.dataset.flowView;
    controls.querySelector("[data-flow-scale-low]").textContent = view === "speed" ? "Slow" : "Low";
    controls.querySelector("[data-flow-scale-high]").textContent = view === "speed" ? "Fast" : "High";
  });
  pauseButton.addEventListener("click", () => {
    paused = !paused;
    pauseButton.title = paused ? "Play" : "Pause";
    pauseButton.setAttribute("aria-label", pauseButton.title);
    pauseButton.querySelector("path").setAttribute("d", paused ? "M6 3.5v11l8-5.5z" : "M6 4v10M12 4v10");
    start();
  });
  controls.querySelector("[data-flow-clear]").addEventListener("click", () => {
    items.forEach((o) => (o.out = true));
    refresh();
  });

  // --------------------------------------------------------------------- Setup

  // The flow shows through the navbar until the page scrolls.
  const onScroll = () => navbar.classList.toggle("navbar-over-flow", window.scrollY < 8);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  reducedMotion.addEventListener("change", start);
  new ResizeObserver(() => {
    measure();
    draw(0);
  }).observe(hero);
  new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;
    start();
  }).observe(hero);
})();
