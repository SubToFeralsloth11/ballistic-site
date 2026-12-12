// Ballistic build tracker. Reads status.json (fresh from raw GitHub so updates show up without
// waiting for a Pages build), redraws, and keeps the clocks ticking every second.
(() => {
  "use strict";
  const RAW = "https://raw.githubusercontent.com/SubToFeralsloth11/ballistic-site/main/";
  const POLL_MS = 30000;
  const $ = (id) => document.getElementById(id);
  let data = null;
  let filter = "all";
  let lastUpdated = "";
  let shotList = [];
  let lbIndex = 0;
  let seenShots = new Set(JSON.parse(localStorage.getItem("seenShots") || "[]"));

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");

  function dur(ms, withSeconds = true) {
    ms = Math.max(0, ms);
    const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return withSeconds ? `${d}d ${pad(h)}:${pad(m)}:${pad(sec)}` : (d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`);
  }
  function ago(iso) {
    if (!iso) return "";
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 45) return "just now";
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min ago`;
    return `${Math.floor(s / 86400)} d ago`;
  }
  function clock(iso) {
    const d = new Date(iso);
    const today = new Date();
    const t = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return d.toDateString() === today.toDateString() ? t : `${d.toLocaleDateString([], { day: "numeric", month: "short" })} ${t}`;
  }

  function weights() {
    let total = 0, done = 0, nDone = 0, nAll = 0;
    for (const p of data.phases) for (const t of p.tasks) {
      const w = t.w || 1;
      total += w; nAll++;
      if (t.status === "done") { done += w; nDone++; }
      else if (t.pct) done += w * t.pct / 100;
    }
    return { pct: total ? (100 * done) / total : 0, nDone, nAll };
  }
  function phaseStats(p) {
    let total = 0, done = 0, n = 0;
    for (const t of p.tasks) {
      const w = t.w || 1; total += w;
      if (t.status === "done") { done += w; n++; } else if (t.pct) done += w * t.pct / 100;
    }
    const state = n === p.tasks.length ? "done" : p.tasks.some((t) => t.status !== "todo") ? "active" : "todo";
    return { pct: total ? (100 * done) / total : 0, n, state };
  }

  function renderOverview() {
    const { pct, nDone, nAll } = weights();
    $("tagline").textContent = data.tagline || "";
    $("pct").textContent = pct < 10 ? pct.toFixed(1) : Math.round(pct);
    $("ringFg").style.strokeDashoffset = String(326.7 * (1 - pct / 100));
    $("bigBar").style.width = pct.toFixed(2) + "%";
    $("cDone").textContent = nDone;
    $("cLeft").textContent = nAll - nDone;
    $("cCommits").textContent = data.repo?.commits ?? "—";
    $("cTests").textContent = data.repo?.tests ?? "—";
    document.title = `${Math.round(pct)}% · Ballistic build tracker`;

    $("nowText").textContent = data.now?.text || "—";
    $("nowPhase").textContent = data.now?.phase || "";
    const active = [];
    for (const p of data.phases) for (const t of p.tasks) if (t.status === "active") active.push(t);
    $("activeList").innerHTML = active.map((t) => `
      <div class="active-item"><span class="name">${esc(t.name)}</span>
      <span class="pc">${t.pct ? t.pct + "%" : "in progress"}</span>
      <div class="bar"><i style="width:${t.pct || 6}%"></i></div></div>`).join("");

    const icons = { running: "⚙️", done: "✅", failed: "⚠️", idle: "💤" };
    $("agents").innerHTML = (data.agents || []).map((a) => `
      <div class="agent"><div class="ico">${icons[a.status] || "🤖"}</div>
      <div class="n">${esc(a.name)} <span class="chip ${esc(a.status)}">${esc(a.status)}</span></div>
      <div class="s">${esc(a.note || "")}${a.status === "running" ? ` · <span data-since="${esc(a.since)}"></span>` : ""}</div></div>`).join("");

    const r = data.repo || {};
    const stats = [
      [r.gd_lines?.toLocaleString(), "lines of GDScript"],
      [r.gd_files, "script files"],
      [r.models, "3D models"],
      [r.sounds, "sound files"],
      [(data.shots || []).length, "screenshots"],
    ].filter(([v]) => v !== undefined && v !== null);
    $("statStrip").innerHTML = stats.map(([v, l]) => `<div class="stat"><b>${esc(v)}</b><span>${l}</span></div>`).join("");
  }

  function renderPhases() {
    $("phaseList").innerHTML = data.phases.map((p, i) => {
      const s = phaseStats(p);
      const open = s.state === "active" ? " open" : "";
      const tasks = p.tasks.map((t) => {
        const when = t.status === "done" && t.done ? clock(t.done) : t.status === "active" && t.started ? `<span data-since="${esc(t.started)}"></span>` : "";
        const bar = t.status === "active" && t.pct ? `<div class="bar"><i style="width:${t.pct}%"></i></div>` : "";
        return `<li class="task ${t.status}" data-s="${t.status}"><span class="st">${t.status === "done" ? "✓" : ""}</span>
          <span class="tn">${esc(t.name)}</span><span class="when">${when}</span>${bar}</li>`;
      }).join("");
      return `<details class="phase ${s.state}"${open} data-s="${s.state}">
        <summary><span class="badge">${i}</span><h3>${esc(p.name.replace(/^Phase \d+ · /, ""))}</h3>
        <span class="count">${s.n}/${p.tasks.length}<span class="chev">›</span></span>
        <span class="meta"><span class="bar"><i style="width:${s.pct.toFixed(1)}%"></i></span>${Math.round(s.pct)}%</span></summary>
        <p class="desc">${esc(p.desc || "")}</p><ul class="tasks">${tasks}</ul></details>`;
    }).join("");
    applyFilter();
  }

  function applyFilter() {
    document.querySelectorAll(".phase").forEach((ph) => {
      let any = false;
      ph.querySelectorAll(".task").forEach((t) => {
        const show = filter === "all" || t.dataset.s === filter;
        t.classList.toggle("hide", !show);
        any = any || show;
      });
      ph.classList.toggle("hide", !any);
      if (filter !== "all" && any) ph.open = true;
    });
  }

  function renderShots() {
    shotList = data.shots || [];
    $("shotCount").textContent = shotList.length ? `${shotList.length} pictures` : "";
    $("shotsEmpty").hidden = shotList.length > 0;
    $("shots").innerHTML = shotList.map((s, i) => `
      <button class="shot${seenShots.has(s.file) ? "" : " new"}" data-i="${i}">
        <img loading="lazy" src="${esc(s.file)}" data-raw="${RAW + esc(s.file)}" alt="${esc(s.caption)}" onerror="if(!this.dataset.r){this.dataset.r=1;this.src=this.dataset.raw}">
        <div class="cap"><span>${esc(s.caption)}</span><time>${clock(s.date)}</time></div></button>`).join("");
  }

  function renderLists() {
    const done = [];
    for (const p of data.phases) for (const t of p.tasks) if (t.status === "done" && t.done) done.push({ ...t, phase: p.name });
    done.sort((a, b) => b.done.localeCompare(a.done));
    $("doneList").innerHTML = done.slice(0, 12).map((t) => `<li><span class="i">✓</span><span>${esc(t.name)}</span><time>${clock(t.done)} · ${esc(t.phase.replace(/ · .*/, ""))}</time></li>`).join("") || `<li><span class="i">·</span><span class="muted">Nothing yet</span></li>`;
    const sym = { done: "✓", start: "▶", shot: "▣", phase: "★", agent: "⚙", info: "•" };
    $("log").innerHTML = (data.log || []).slice(0, 80).map((e) => `<li><span class="i ${e.kind || "info"}">${sym[e.kind] || "•"}</span><span>${esc(e.text)}</span><time>${clock(e.date)}</time></li>`).join("");
    $("commits").innerHTML = (data.repo?.recent || []).map((c) => `<li><code>${esc(c.sha)}</code><span>${esc(c.subject)}</span><time>${clock(c.date)}</time></li>`).join("");
  }

  function render() {
    renderOverview();
    renderPhases();
    renderShots();
    renderLists();
    tick();
  }

  function tick() {
    if (!data) return;
    $("elapsed").textContent = dur(Date.now() - new Date(data.started).getTime());
    if (data.now?.since) $("nowSince").textContent = "for " + dur(Date.now() - new Date(data.now.since).getTime(), false);
    document.querySelectorAll("[data-since]").forEach((el) => {
      el.textContent = dur(Date.now() - new Date(el.dataset.since).getTime(), false);
    });
    $("updated").textContent = ago(data.updated);
    const age = (Date.now() - new Date(data.updated).getTime()) / 60000;
    const live = $("live");
    live.classList.toggle("ok", age < 60);
    live.classList.toggle("stale", age >= 60);
    $("liveText").textContent = age < 60 ? `Live · updated ${ago(data.updated)}` : `Last update ${ago(data.updated)}`;
  }

  async function load() {
    const urls = [RAW + "status.json?t=" + Date.now(), "status.json?t=" + Date.now()];
    for (const u of urls) {
      try {
        const r = await fetch(u, { cache: "no-store" });
        if (!r.ok) continue;
        const d = await r.json();
        if (!data || d.updated !== lastUpdated) {
          // Never go backwards if one source is behind the other.
          if (data && d.updated < data.updated) return;
          data = d;
          lastUpdated = d.updated;
          render();
        }
        return;
      } catch (e) { /* try next source */ }
    }
    $("liveText").textContent = "offline";
  }

  // Filters
  document.querySelectorAll(".filter button").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll(".filter button").forEach((x) => x.classList.toggle("on", x === b));
    filter = b.dataset.f;
    applyFilter();
  }));

  // Tabs follow the scroll position.
  const tabs = [...document.querySelectorAll(".tabs a")];
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) {
      tabs.forEach((a) => a.classList.toggle("on", a.getAttribute("href") === "#" + e.target.id));
    }
  }, { rootMargin: "-45% 0px -50% 0px" });
  document.querySelectorAll("main section").forEach((s) => io.observe(s));

  // Lightbox with keyboard and swipe.
  const lb = $("lightbox");
  function openLb(i) {
    lbIndex = (i + shotList.length) % shotList.length;
    const s = shotList[lbIndex];
    const img = $("lbImg");
    img.onerror = () => { if (!img.dataset.r) { img.dataset.r = 1; img.src = RAW + s.file; } };
    img.dataset.r = "";
    img.src = s.file;
    img.alt = s.caption;
    $("lbCap").textContent = `${s.caption} · ${clock(s.date)}`;
    lb.hidden = false;
    document.body.style.overflow = "hidden";
    seenShots.add(s.file);
    localStorage.setItem("seenShots", JSON.stringify([...seenShots]));
  }
  function closeLb() { lb.hidden = true; document.body.style.overflow = ""; renderShots(); }
  $("shots").addEventListener("click", (e) => { const b = e.target.closest(".shot"); if (b) openLb(+b.dataset.i); });
  $("lbClose").addEventListener("click", closeLb);
  $("lbPrev").addEventListener("click", (e) => { e.stopPropagation(); openLb(lbIndex - 1); });
  $("lbNext").addEventListener("click", (e) => { e.stopPropagation(); openLb(lbIndex + 1); });
  lb.addEventListener("click", (e) => { if (e.target === lb) closeLb(); });
  document.addEventListener("keydown", (e) => {
    if (lb.hidden) return;
    if (e.key === "Escape") closeLb();
    if (e.key === "ArrowLeft") openLb(lbIndex - 1);
    if (e.key === "ArrowRight") openLb(lbIndex + 1);
  });
  let sx = 0, sy = 0;
  lb.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  lb.addEventListener("touchend", (e) => {
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) openLb(lbIndex + (dx < 0 ? 1 : -1));
    else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) closeLb();
  }, { passive: true });

  // Refresh when the tab comes back into view (phones suspend timers in the background).
  document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });

  load();
  setInterval(load, POLL_MS);
  setInterval(tick, 1000);
})();
