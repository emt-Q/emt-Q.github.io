// Live BTCUSDT top-of-book panel. Streams Binance's public partial-depth feed;
// if the socket cannot connect (blocked network, offline), falls back to a
// clearly labelled simulated book so the panel still works.
(() => {
  const canvas = document.getElementById("depth");
  const ladder = document.getElementById("ladder");
  const status = document.getElementById("book-status");
  const qiFill = document.getElementById("qi-fill");
  const qiVal = document.getElementById("qi-val");
  const tickPx = document.getElementById("tick-px");
  const tickDir = document.getElementById("tick-dir");
  if (!canvas) return;

  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ctx = canvas.getContext("2d");
  const css = getComputedStyle(document.documentElement);
  const BID = css.getPropertyValue("--bid").trim() || "#ccf477";
  const ASK = css.getPropertyValue("--ask").trim() || "#ff7a59";
  const MUTED = css.getPropertyValue("--muted").trim() || "#7d8d85";
  const LEVELS = 7;

  let book = null, lastMid = null, dirty = false, mode = "connecting";
  const fmt = (x, d = 2) => x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

  function setBook(bids, asks) {
    book = { bids, asks };
    dirty = true;
  }

  // ---- live feed -----------------------------------------------------------
  let ws, gotData = false;
  function connect() {
    try {
      ws = new WebSocket("wss://data-stream.binance.vision/ws/btcusdt@depth20@100ms");
    } catch (e) { startSim(); return; }
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (!m.bids || !m.asks) return;
      if (!gotData) { gotData = true; mode = "live"; status.textContent = "live · Binance"; status.className = "status live"; }
      setBook(m.bids.map(([p, q]) => [+p, +q]), m.asks.map(([p, q]) => [+p, +q]));
    };
    ws.onerror = () => { if (!gotData) startSim(); };
    ws.onclose = () => { if (gotData && mode === "live") setTimeout(connect, 3000); };
    setTimeout(() => { if (!gotData) startSim(); }, 5000);
  }

  // ---- simulated fallback ---------------------------------------------------
  let simTimer = null;
  function startSim() {
    if (simTimer || gotData) return;
    if (ws) try { ws.close(); } catch (e) {}
    mode = "sim"; status.textContent = "simulated · offline"; status.className = "status sim";
    let mid = 60000 + Math.random() * 500, press = 0;
    const step = () => {
      press = 0.9 * press + 0.3 * (Math.random() - 0.5);
      mid += press * 2 + (Math.random() - 0.5) * 1.5;
      const bids = [], asks = [];
      const best = Math.round(mid * 100) / 100;
      for (let i = 0; i < 20; i++) {
        bids.push([best - 0.01 - i * (0.01 + Math.random() * 0.6), Math.random() ** 2 * (i === 0 ? 4 + 3 * Math.max(press, 0) : 1.5)]);
        asks.push([best + i * (0.01 + Math.random() * 0.6), Math.random() ** 2 * (i === 0 ? 4 + 3 * Math.max(-press, 0) : 1.5)]);
      }
      bids.sort((a, b) => b[0] - a[0]); asks.sort((a, b) => a[0] - b[0]);
      setBook(bids, asks);
    };
    step();
    simTimer = setInterval(step, reduce ? 2000 : 250);
  }

  // ---- drawing ---------------------------------------------------------------
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dirty = true;
  }

  function drawDepth() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    ctx.clearRect(0, 0, w, h);
    const { bids, asks } = book;
    const mid = (bids[0][0] + asks[0][0]) / 2;
    const lo = bids[bids.length - 1][0], hi = asks[asks.length - 1][0];
    const half = Math.max(mid - lo, hi - mid) || 1;
    const x = (p) => w / 2 + ((p - mid) / half) * (w / 2 - 6);
    const cum = (side) => { let s = 0; return side.map(([p, q]) => [p, (s += q)]); };
    const cb = cum(bids), ca = cum(asks);
    const maxQ = Math.max(cb[cb.length - 1][1], ca[ca.length - 1][1]) || 1;
    const y = (q) => h - 18 - (q / maxQ) * (h - 34);

    const area = (pts, color, dir) => {
      ctx.beginPath();
      ctx.moveTo(x(mid), h - 18);
      let prevX = x(mid);
      for (const [p, q] of pts) { const px = x(p); ctx.lineTo(prevX, y(q)); ctx.lineTo(px, y(q)); prevX = px; }
      ctx.lineTo(dir < 0 ? 6 : w - 6, y(pts[pts.length - 1][1]));
      ctx.lineTo(dir < 0 ? 6 : w - 6, h - 18);
      ctx.closePath();
      ctx.fillStyle = color + "26"; ctx.fill();
      ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.stroke();
    };
    area(cb, BID, -1);
    area(ca, ASK, 1);

    ctx.strokeStyle = MUTED; ctx.setLineDash([3, 4]); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(w / 2, 4); ctx.lineTo(w / 2, h - 18); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = MUTED; ctx.font = "11px 'IBM Plex Mono', monospace";
    ctx.textAlign = "left"; ctx.fillText(fmt(lo), 6, h - 4);
    ctx.textAlign = "right"; ctx.fillText(fmt(hi), w - 6, h - 4);
    ctx.textAlign = "center"; ctx.fillText("mid " + fmt(mid), w / 2, h - 4);
    ctx.textAlign = "left"; ctx.fillText("cumulative size", 6, 12);
  }

  function drawLadder() {
    const { bids, asks } = book;
    const top = Math.max(...bids.slice(0, LEVELS).map((l) => l[1]), ...asks.slice(0, LEVELS).map((l) => l[1])) || 1;
    const row = (cls, [p, q]) =>
      `<div class="lvl ${cls}"><b style="width:${Math.min(100, (q / top) * 100).toFixed(1)}%"></b><span>${fmt(p)}</span><span>${q.toFixed(4)}</span></div>`;
    const spread = asks[0][0] - bids[0][0];
    const mid = (asks[0][0] + bids[0][0]) / 2;
    ladder.innerHTML =
      asks.slice(0, LEVELS).reverse().map((l) => row("ask", l)).join("") +
      `<div class="spread"><strong>${fmt(mid)}</strong> &nbsp;spread ${fmt(spread)}</div>` +
      bids.slice(0, LEVELS).map((l) => row("bid", l)).join("");

    const qb = bids[0][1], qa = asks[0][1];
    const qi = (qb - qa) / (qb + qa || 1);
    qiVal.textContent = (qi >= 0 ? "+" : "") + qi.toFixed(2);
    qiFill.style.left = qi >= 0 ? "50%" : 50 + qi * 50 + "%";
    qiFill.style.width = Math.abs(qi) * 50 + "%";
    qiFill.style.background = qi >= 0 ? BID : ASK;

    tickPx.textContent = fmt(mid);
    if (lastMid !== null && mid !== lastMid) {
      tickDir.textContent = mid > lastMid ? "▲" : "▼";
      tickDir.className = "dir " + (mid > lastMid ? "up" : "down");
    }
    lastMid = mid;
  }

  let lastDraw = 0;
  function frame(t) {
    const minGap = reduce ? 2000 : 120;
    if (dirty && book && t - lastDraw > minGap && book.bids.length && book.asks.length) {
      drawDepth(); drawLadder(); dirty = false; lastDraw = t;
    }
    requestAnimationFrame(frame);
  }

  addEventListener("resize", resize);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && ws && mode === "live") { mode = "paused"; ws.close(); }
    else if (!document.hidden && mode === "paused") { gotData = false; connect(); }
  });
  resize();
  connect();
  requestAnimationFrame(frame);
})();
