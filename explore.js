// Ladder-style explorer: pick a row (click or arrow keys) and its full text
// shows in the panel. Without JavaScript the rows are plain links and every
// item is listed in the panel, so nothing is hidden.
(() => {
  const rows = [...document.querySelectorAll(".rows .row")];
  const items = new Map([...document.querySelectorAll(".panel .item")].map((el) => [el.id, el]));
  if (!rows.length) return;
  document.documentElement.classList.add("js");
  const narrow = matchMedia("(max-width: 860px)");
  const panel = document.querySelector(".panel");

  function select(id, { focus = false, reveal = false } = {}) {
    if (!items.has(id)) return;
    rows.forEach((r) => {
      const on = r.hash === "#" + id;
      r.classList.toggle("on", on);
      if (on) { r.setAttribute("aria-current", "true"); if (focus) r.focus(); }
      else r.removeAttribute("aria-current");
    });
    items.forEach((el, k) => el.classList.toggle("on", k === id));
    panel.scrollTop = 0;
    if (reveal && narrow.matches) panel.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  rows.forEach((r, i) => {
    r.addEventListener("click", (e) => {
      e.preventDefault();
      select(r.hash.slice(1), { reveal: true });
      history.replaceState(null, "", r.hash);
    });
    r.addEventListener("keydown", (e) => {
      const go = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rows.length - 1 }[e.key];
      if (go === undefined) return;
      e.preventDefault();
      const next = rows[Math.max(0, Math.min(rows.length - 1, go))];
      select(next.hash.slice(1), { focus: true });
      history.replaceState(null, "", next.hash);
    });
  });

  // links inside the panel ("See the project") and the top nav
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || a.closest(".rows")) return;
    const id = a.hash.slice(1);
    if (items.has(id)) { e.preventDefault(); select(id); document.getElementById("explore").scrollIntoView({ behavior: "smooth" }); }
  });

  function fromHash() {
    const id = location.hash.slice(1);
    if (items.has(id)) return select(id);
    const group = document.getElementById(id);
    if (group && group.classList.contains("group")) {   // #work, #experience, #recognition
      let n = group.nextElementSibling;
      while (n && !n.classList.contains("row")) n = n.nextElementSibling;
      if (n) return select(n.hash.slice(1));
    }
  }
  addEventListener("hashchange", fromHash);
  select(rows[0].hash.slice(1));
  fromHash();
})();
