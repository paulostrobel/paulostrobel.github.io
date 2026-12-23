// Homepage: expertise tags filter the project cards. One tag at a time; pressing it again clears it.
(function () {
  const root = document.querySelector(".project-filter");
  if (!root) return;

  const limit = Number(root.dataset.limit);
  const tags = Array.from(root.querySelectorAll(".project-tag"));
  const tiles = Array.from(root.querySelectorAll(".project-tile"));
  const status = root.querySelector("[role=status]");
  const clear = root.querySelector(".project-clear");
  const allText = status.textContent;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let selected = null;

  function select(tag) {
    selected = tag;
    const area = tag && tag.textContent.trim();
    let count = 0;
    tiles.forEach((tile, i) => {
      const show = area ? tile.dataset.expertise.split("|").includes(area) : i < limit;
      tile.hidden = !show;
      if (!show) return;
      count++;
      if (!reducedMotion.matches) {
        tile.animate([{ opacity: 0, transform: "translateY(8px)" }, {}], { duration: 280, easing: "ease-out" });
      }
    });
    tags.forEach((t) => t.setAttribute("aria-pressed", String(t === tag)));
    status.textContent = area ? `${count} ${count === 1 ? "project" : "projects"} in ${area}` : allText;
    clear.hidden = !area;
  }

  tags.forEach((tag) => tag.addEventListener("click", () => select(tag === selected ? null : tag)));
  clear.addEventListener("click", () => {
    const last = selected;
    select(null);
    last.focus({ preventScroll: true }); // the Clear button is hidden now
  });
})();
