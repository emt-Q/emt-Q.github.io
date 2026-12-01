// Live BTCUSDT book + a simulated limit order the visitor can rest in it.
//
// Data: Binance's public combined stream (partial depth every 100 ms plus
// every trade). If the socket can't connect, a clearly labelled simulated
// book and tape take over so the page still works.
//
// The visitor's order never leaves the browser. Queue model, simplified from
// LOB Execution Lab: you join the back of the level; prints at your price eat
// the queue in front of you; if the displayed level shrinks below the queue in
// front of you, the difference is treated as cancels ahead (the optimistic
// case); a print through your price, or the far side reaching it, fills you.
(() => {
  const $ = (id) => document.getElementById(id);
  const canvas = $("depth"), ladder = $("ladder"), status = $("book-status");
  const qiFill = $("qi-fill"), qiVal = $("qi-val"), tickPx = $("tick-px"), tickDir = $("tick-dir");
  const tape = $("tape"), orderBox = $("order");
  if (!canvas) return;

  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ctx = canvas.getContext("2d");
  const css = getComputedStyle(document.documentElement);
  const BID = css.getPropertyValue("--bid").trim() || "#ccf477";
  const ASK = css.getPropertyValue("--ask").trim() || "#ff7a59";
  const MUTED = css.getPropertyValue("--muted").trim() || "#7d8d85";
  const LEVELS = 7, QTY = 0.001, TICK = 0.01, MARKOUT_MS = 5000;

  let book = null, lastMid = null, dirty = false, mode = "connecting";
  let order = null;            // the visitor's simulated order
  const prints = [];           // recent trades for the tape
  let tapeDirty = false;

  const fmt = (x, d = 2) => x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  const mid = () => (book.bids[0][0] + book.asks[0][0]) / 2;
  const same = (a, b) => Math.abs(a - b) < TICK / 2;
  // "+$1.23 / BTC (+0.20 bps)"
  const money = (d, px) => {
    const s = d >= 0 ? "+" : "−";
    return s + "$" + fmt(Math.abs(d)) + " / BTC (" + s + (Math.abs(d) / px * 1e4).toFixed(2) + " bps)";
  };

  // ---- incoming data -------------------------------------------------------
  function onDepth(bids, asks) {
    if (!bids.length || !asks.length) return;
    book = { bids, asks };
    dirty = true;
    if (order && order.state === "resting") checkBook();
  }

  function onTrade(price, qty, sellerAggressor) {
    prints.push({ price, qty, s: sellerAggressor, t: performance.now() });
    if (prints.length > 40) prints.shift();
    tapeDirty = true;
    if (!order || order.state !== "resting") return;
    const o = order;
    // a buy rests on the bid side: it is hit by seller-initiated prints
    const hitsUs = o.side === "buy" ? sellerAggressor : !sellerAggressor;
    const through = o.side === "buy" ? price < o.price - TICK / 2 : price > o.price + TICK / 2;
    if (through) return fill(o.price, "a print traded through your price");
    if (hitsUs && same(price, o.price)) {
      o.ahead -= qty;
      if (o.ahead < 0) fill(o.price, "the queue in front of you was traded away");
      else renderOrder();
    }
  }

  function checkBook() {
    const o = order;
    const far = o.side === "buy" ? book.asks[0][0] : book.bids[0][0];
    if (o.side === "buy" ? far <= o.price + TICK / 2 : far >= o.price - TICK / 2)
      return fill(o.price, "the other side of the book moved onto your price");
    const level = (o.side === "buy" ? book.bids : book.asks).find((l) => same(l[0], o.price));
    if (level && level[1] < o.ahead) o.ahead = level[1];      // cancels ahead
    renderOrder();
  }

  // ---- the visitor's order ---------------------------------------------------
  function place(side, price) {
    if (!book) return;
    const level = (side === "buy" ? book.bids : book.asks).find((l) => same(l[0], price));
    order = {
      side, price, state: "resting", placed: performance.now(),
      ahead: level ? level[1] : 0, ahead0: level ? level[1] : 0,
      // what a market order would have paid at the moment you clicked
      takePx: side === "buy" ? book.asks[0][0] : book.bids[0][0],
      midAtPlace: mid(),
    };
    dirty = true;
    renderOrder();
  }

  function fill(price, why) {
    const o = order;
    o.state = "filled"; o.fillPx = price; o.fillAt = performance.now(); o.why = why;
    o.midAtFill = mid();
    renderOrder();
    setTimeout(() => {
      if (order !== o) return;
      o.state = "done"; o.midLater = mid();
      renderOrder();
    }, MARKOUT_MS);
  }

  function cancel() { order = null; orderBox.hidden = true; dirty = true; }

  function renderOrder() {
    const o = order;
    if (!o) { orderBox.hidden = true; return; }
    orderBox.hidden = false;
    const sgn = o.side === "buy" ? 1 : -1;
    const head = `<div class="row"><span>your ${o.side === "buy" ? "bid" : "ask"} · ${QTY} BTC @ ${fmt(o.price)}</span>`;
    if (o.state === "resting") {
      const secs = ((performance.now() - o.placed) / 1000).toFixed(1);
      const pct = o.ahead0 > 0 ? Math.max(0, Math.min(100, (1 - o.ahead / o.ahead0) * 100)) : 100;
      orderBox.innerHTML = head + `<span class="k">${secs}s</span></div>` +
        `<div class="row"><span class="k">queue ahead of you</span><span>${Math.max(o.ahead, 0).toFixed(4)} BTC</span></div>` +
        `<div class="q"><i style="width:${pct.toFixed(0)}%"></i></div>` +
        `<button type="button" data-act="cancel">cancel</button>`;
      return;
    }
    const waited = ((o.fillAt - o.placed) / 1000).toFixed(1);
    // price improvement vs crossing the spread when you clicked, $ per BTC
    const saved = sgn * (o.takePx - o.fillPx);
    let html = head + `<span class="good">filled</span></div>` +
      `<div class="row"><span class="k">waited</span><span>${waited}s</span></div>` +
      `<div class="row"><span class="k">vs. a market order when you clicked</span><span class="${saved >= 0 ? "good" : "bad"}">${money(saved, o.fillPx)}</span></div>`;
    if (o.state === "filled") {
      html += `<div class="row"><span class="k">5 s markout</span><span>measuring…</span></div>`;
    } else {
      const mk = sgn * (o.midLater - o.fillPx);
      html += `<div class="row"><span class="k">5 s markout (mid vs. your price)</span><span class="${mk >= 0 ? "good" : "bad"}">${money(mk, o.fillPx)}</span></div>`;
      html += `<p>${mk < 0
        ? "You saved the spread, but the price moved against you right after the fill. That is adverse selection: resting orders tend to fill exactly when they shouldn't. It is why naive joining loses to market orders in my live results."
        : "This one worked out: you saved the spread and the price didn't run against you. Try a few more; on average resting orders fill in the states where the price is about to move against them."}</p>`;
    }
    html += `<button type="button" data-act="cancel">${o.state === "done" ? "try again" : "clear"}</button>`;
    orderBox.innerHTML = html;
  }

  ladder.addEventListener("click", (e) => {
    const b = e.target.closest(".lvl");
    if (b) place(b.dataset.side, +b.dataset.px);
  });
  orderBox.addEventListener("click", (e) => { if (e.target.dataset.act === "cancel") cancel(); });

  // ---- live feed -----------------------------------------------------------
  let ws, gotData = false, simTimer = null;
  function connect() {
    try {
      ws = new WebSocket("wss://data-stream.binance.vision/stream?streams=btcusdt@depth20@100ms/btcusdt@trade");
    } catch (e) { startSim(); return; }
    ws.onmessage = (ev) => {
      const { stream, data } = JSON.parse(ev.data);
      if (!data) return;
      if (!gotData) { gotData = true; mode = "live"; status.textContent = "live · Binance"; status.className = "status live"; }
      if (stream.endsWith("@trade")) onTrade(+data.p, +data.q, data.m === true);
      else if (data.bids) onDepth(data.bids.map(([p, q]) => [+p, +q]), data.asks.map(([p, q]) => [+p, +q]));
    };
    ws.onerror = () => { if (!gotData) startSim(); };
    ws.onclose = () => { if (gotData && mode === "live") setTimeout(connect, 3000); };
    setTimeout(() => { if (!gotData) startSim(); }, 5000);
  }

  // ---- simulated fallback ---------------------------------------------------
  function startSim() {
    if (simTimer || gotData) return;
    if (ws) try { ws.close(); } catch (e) {}
    mode = "sim"; status.textContent = "simulated · offline"; status.className = "status sim";
    let m = 60000 + Math.random() * 500, press = 0;
    const step = () => {
      press = 0.9 * press + 0.3 * (Math.random() - 0.5);
      m += press * 2 + (Math.random() - 0.5) * 1.5;
      const best = Math.round(m * 100) / 100, bids = [], asks = [];
      for (let i = 0; i < 20; i++) {
        bids.push([best - TICK - i * (TICK + Math.random() * 0.6), Math.random() ** 2 * (i === 0 ? 2 + 3 * Math.max(press, 0) : 1.5)]);
        asks.push([best + i * (TICK + Math.random() * 0.6), Math.random() ** 2 * (i === 0 ? 2 + 3 * Math.max(-press, 0) : 1.5)]);
      }
      bids.sort((a, b) => b[0] - a[0]); asks.sort((a, b) => a[0] - b[0]);
      onDepth(bids, asks);
      const n = Math.floor(Math.random() * 3);
      for (let k = 0; k < n; k++) {
        const sell = Math.random() < 0.5 - press;      // pressure tilts the flow
        onTrade(sell ? bids[0][0] : asks[0][0], Math.random() ** 3 * 0.5, sell);
      }
    };
    step();
    simTimer = setInterval(step, reduce ? 2000 : 250);
  }

  // ---- drawing ---------------------------------------------------------------
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvas.clientWidth * dpr; canvas.height = canvas.clientHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dirty = true;
  }

  function drawDepth() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    ctx.clearRect(0, 0, w, h);
    const { bids, asks } = book, mp = mid();
    const lo = bids[bids.length - 1][0], hi = asks[asks.length - 1][0];
    const half = Math.max(mp - lo, hi - mp) || 1;
    const x = (p) => w / 2 + ((p - mp) / half) * (w / 2 - 6);
    const cum = (side) => { let s = 0; return side.map(([p, q]) => [p, (s += q)]); };
    const cb = cum(bids), ca = cum(asks);
    const maxQ = Math.max(cb[cb.length - 1][1], ca[ca.length - 1][1]) || 1;
    const y = (q) => h - 18 - (q / maxQ) * (h - 34);
    const area = (pts, color, dir) => {
      ctx.beginPath(); ctx.moveTo(x(mp), h - 18);
      let prevX = x(mp);
      for (const [p, q] of pts) { const px = x(p); ctx.lineTo(prevX, y(q)); ctx.lineTo(px, y(q)); prevX = px; }
      ctx.lineTo(dir < 0 ? 6 : w - 6, y(pts[pts.length - 1][1])); ctx.lineTo(dir < 0 ? 6 : w - 6, h - 18);
      ctx.closePath(); ctx.fillStyle = color + "26"; ctx.fill();
      ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.stroke();
    };
    area(cb, BID, -1); area(ca, ASK, 1);
    ctx.strokeStyle = MUTED; ctx.setLineDash([3, 4]); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(w / 2, 4); ctx.lineTo(w / 2, h - 18); ctx.stroke(); ctx.setLineDash([]);
    if (order && order.state === "resting") {           // mark the visitor's price
      const ox = x(order.price);
      ctx.strokeStyle = "#f2f6f3"; ctx.beginPath(); ctx.moveTo(ox, 16); ctx.lineTo(ox, h - 18); ctx.stroke();
      ctx.fillStyle = "#f2f6f3"; ctx.font = "11px 'IBM Plex Mono', monospace"; ctx.textAlign = "center";
      ctx.fillText("you", Math.min(Math.max(ox, 14), w - 14), 26);
    }
    ctx.fillStyle = MUTED; ctx.font = "11px 'IBM Plex Mono', monospace";
    ctx.textAlign = "left"; ctx.fillText(fmt(lo), 6, h - 4);
    ctx.textAlign = "right"; ctx.fillText(fmt(hi), w - 6, h - 4);
    ctx.textAlign = "center"; ctx.fillText("mid " + fmt(mp), w / 2, h - 4);
    ctx.textAlign = "left"; ctx.fillText("cumulative size", 6, 12);
  }

  function drawLadder() {
    const { bids, asks } = book;
    const top = Math.max(...bids.slice(0, LEVELS).map((l) => l[1]), ...asks.slice(0, LEVELS).map((l) => l[1])) || 1;
    const mine = (side, p) => order && order.state === "resting" && order.side === side && same(order.price, p);
    const row = (cls, side, [p, q]) =>
      `<button type="button" class="lvl ${cls}${mine(side, p) ? " mine" : ""}" data-side="${side}" data-px="${p}" aria-label="${side} 0.001 BTC at ${fmt(p)}"><b style="width:${Math.min(100, (q / top) * 100).toFixed(1)}%"></b><span>${fmt(p)}</span><span>${q.toFixed(4)}</span></button>`;
    const mp = mid(), spread = asks[0][0] - bids[0][0];
    ladder.innerHTML =
      asks.slice(0, LEVELS).reverse().map((l) => row("ask", "sell", l)).join("") +
      `<div class="spread"><strong>${fmt(mp)}</strong> &nbsp;spread ${fmt(spread)}</div>` +
      bids.slice(0, LEVELS).map((l) => row("bid", "buy", l)).join("");
    const qb = bids[0][1], qa = asks[0][1], qi = (qb - qa) / (qb + qa || 1);
    qiVal.textContent = (qi >= 0 ? "+" : "") + qi.toFixed(2);
    qiFill.style.left = qi >= 0 ? "50%" : 50 + qi * 50 + "%";
    qiFill.style.width = Math.abs(qi) * 50 + "%";
    qiFill.style.background = qi >= 0 ? BID : ASK;
    tickPx.textContent = fmt(mp);
    if (lastMid !== null && mp !== lastMid) {
      tickDir.textContent = mp > lastMid ? "▲" : "▼";
      tickDir.className = "dir " + (mp > lastMid ? "up" : "down");
    }
    lastMid = mp;
  }

  function drawTape() {
    tape.innerHTML = prints.slice(-18).reverse().map((p, i) =>
      `<span class="${p.s ? "s" : "b"}${i === 0 && !reduce ? " new" : ""}">${fmt(p.price)} <small>${p.qty.toFixed(4)}</small></span>`).join("");
  }

  let lastDraw = 0, lastTape = 0, lastOrder = 0;
  function frame(t) {
    if (book && dirty && t - lastDraw > (reduce ? 2000 : 120)) {
      // don't rebuild the ladder under a pressed button
      if (!ladder.matches(":active")) { drawDepth(); drawLadder(); dirty = false; lastDraw = t; }
    }
    if (tapeDirty && t - lastTape > (reduce ? 2000 : 300)) { drawTape(); tapeDirty = false; lastTape = t; }
    if (order && order.state === "resting" && t - lastOrder > 250) { renderOrder(); lastOrder = t; }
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
