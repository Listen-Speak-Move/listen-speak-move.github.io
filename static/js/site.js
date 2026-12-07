{
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

  // Header: two conversation lanes (agent above, partner below) that take turns.
  const lanes = document.getElementById("lanes");
  if (lanes) {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const turns = [[0, 22, "a"], [22, 41, "b"], [41, 47, "a"], [47, 70, "b"], [70, 100, "a"]];
    let bars = "";
    const N = 240, W = 1600 / N;
    for (let i = 0; i < N; i++) {
      const p = (i / N) * 100;
      const who = turns.find(([s, e]) => p >= s && p < e)[2];
      const amp = 0.3 + 0.7 * Math.abs(Math.sin(i * 0.41) * rnd());
      const a = who === "a" ? 5 + 42 * amp : 1.6 + 1.6 * rnd();
      const b = who === "b" ? 5 + 42 * amp : 1.6 + 1.6 * rnd();
      const x = (i * W + 1.4).toFixed(1), w = (W - 3.2).toFixed(1);
      bars += `<rect x="${x}" y="${(52 - a).toFixed(1)}" width="${w}" height="${a.toFixed(1)}" rx="1.6" fill="#2f63b5" fill-opacity="${who === "a" ? 0.85 : 0.35}"/>`;
      bars += `<rect x="${x}" y="58" width="${w}" height="${b.toFixed(1)}" rx="1.6" fill="#d9732f" fill-opacity="${who === "b" ? 0.85 : 0.35}"/>`;
    }
    lanes.innerHTML = bars;
  }

  // One visible clip at a time. Explicit playback takes precedence over autoplay.
  const videos = [...document.querySelectorAll("video")];
  const demos = videos.filter((v) => v.hasAttribute("data-demo"));
  const toggle = document.getElementById("toggle-autoplay");
  const userPaused = new WeakSet(), automaticPauses = new WeakSet();
  const visible = new Map(), targets = new Map();
  let autoPlay = !reducedMotion.matches && !navigator.connection?.saveData;
  let automatic = null, manual = null;
  function pause(v) {
    if (!v.paused) { automaticPauses.add(v); v.pause(); }
  }
  function ratio(v) {
    return Math.max(0, ...[...targets].filter(([, video]) => video === v).map(([el]) => visible.get(el) || 0));
  }
  function onScreen(v) {
    const stage = v.closest(".viewer")?.querySelector(".stage");
    return [v, stage].filter(Boolean).some((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
    });
  }
  // The name stays "Auto-play"; aria-pressed carries the state and the icon shows the next action.
  function updateLabel() {
    toggle.setAttribute("aria-pressed", String(autoPlay));
    toggle.title = autoPlay ? "Pause auto-play" : "Resume auto-play";
  }
  function updatePlayback() {
    const next = autoPlay && !document.hidden && !manual ?
      demos.filter((v) => ratio(v) >= 0.4 && !userPaused.has(v)).sort((a, b) => ratio(b) - ratio(a))[0] || null : null;
    if (automatic && automatic !== next) pause(automatic);
    if (next && next !== automatic) {
      automatic = next;
      next.muted = true;
      next.play().then(() => {
        if (document.hidden || (automatic !== next && manual !== next)) pause(next);
      }).catch(() => {});
    }
    automatic = next;
  }
  videos.forEach((v) => {
    v.addEventListener("play", () => {
      // A delayed play event may arrive after a fast scroll has hidden its player.
      if (document.hidden || (!document.fullscreenElement && !onScreen(v))) { pause(v); return; }
      if (v !== automatic) { manual = v; automatic = null; }
      videos.filter((other) => other !== v).forEach(pause);
    });
    v.addEventListener("pause", () => {
      if (automaticPauses.has(v)) { automaticPauses.delete(v); return; }
      userPaused.add(v);
      if (manual === v) manual = null;
      if (automatic === v) automatic = null;
    });
    v.addEventListener("ended", () => { if (manual === v) manual = null; updatePlayback(); });
    v.addEventListener("volumechange", () => {
      if (!v.muted && !v.paused) { manual = v; automatic = null; }
    });
  });
  if ("IntersectionObserver" in window) {
    toggle.hidden = false;
    updateLabel();
    const io = new IntersectionObserver((entries) => {
      entries.forEach(({ target, intersectionRatio }) => visible.set(target, intersectionRatio));
      if (manual && ratio(manual) === 0 && !document.fullscreenElement) { pause(manual); manual = null; }
      updatePlayback();
    }, { threshold: [0, 0.1, 0.4, 0.6, 0.8, 1] });
    videos.forEach((v) => {
      targets.set(v, v);
      const stage = v.closest(".viewer")?.querySelector(".stage");
      if (stage) targets.set(stage, v);
    });
    targets.forEach((v, el) => io.observe(el));
    toggle.addEventListener("click", () => {
      autoPlay = !autoPlay;
      if (autoPlay) demos.forEach((v) => userPaused.delete(v));
      updateLabel(); updatePlayback();
    });
  }
  reducedMotion.addEventListener("change", () => {
    if (reducedMotion.matches) { autoPlay = false; updateLabel(); updatePlayback(); }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { videos.forEach(pause); automatic = null; manual = null; }
    updatePlayback();
  });

  // Anchor links clear the sticky bar whatever its height.
  const topbar = document.querySelector(".topbar");
  const setBar = () => document.documentElement.style.setProperty("--bar", `${topbar.offsetHeight}px`);
  if ("ResizeObserver" in window) new ResizeObserver(setBar).observe(topbar);
  setBar();

  // Viewers: one strip video, enlarged panels drawn on canvases from the same frames.
  document.querySelectorAll(".viewer").forEach((box) => {
    const video = box.querySelector(".strip video");
    const hi = box.querySelector(".hi");
    const canvases = [...box.querySelectorAll("canvas")];
    const n = +box.dataset.panels;
    const pick = box.querySelector(".pick");
    const chip = box.querySelector(".chip");
    const pp = box.querySelector(".pp");
    const sound = box.querySelector(".sound"), seek = box.querySelector(".seek");
    const roleBtns = [...box.querySelectorAll("[data-role]")];
    const stopBtns = [...box.querySelectorAll("[data-panel]")];
    const exampleBtns = [...box.querySelectorAll("[data-example]")];
    // Each role may list several clips; they share one layout.
    const sources = { speaking: box.dataset.speaking.trim().split(/\s+/), listening: box.dataset.listening.trim().split(/\s+/) };
    let panel = +box.dataset.start, role = "speaking", example = 0, raf = 0, pendingTime = 0, pendingFraction = null;
    const poster = new Image();
    poster.src = video.poster;

    function draw() {
      const src = video.readyState >= 2 ? video : poster;
      const w = src.videoWidth || src.naturalWidth, h = src.videoHeight || src.naturalHeight;
      if (!w) return;
      const pw = w / n;
      canvases.forEach((c) => {
        const k = c.dataset.fixed !== undefined ? +c.dataset.fixed : panel;
        if (c.width !== Math.round(pw) || c.height !== h) { c.width = Math.round(pw); c.height = h; }
        c.getContext("2d").drawImage(src, k * pw, 0, pw, h, 0, 0, c.width, h);
      });
    }
    function progress() {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        const percent = (video.currentTime / video.duration) * 100;
        seek.value = percent;
        seek.style.setProperty("--p", `${percent}%`);
        seek.setAttribute("aria-valuetext", `${video.currentTime.toFixed(1)} of ${video.duration.toFixed(1)} seconds`);
      }
    }
    function loop() { draw(); progress(); raf = video.paused ? 0 : requestAnimationFrame(loop); }
    video.addEventListener("play", () => { pp.classList.remove("paused"); pp.setAttribute("aria-label", "Pause"); if (!raf) raf = requestAnimationFrame(loop); });
    video.addEventListener("pause", () => {
      pp.classList.add("paused"); pp.setAttribute("aria-label", "Play");
      cancelAnimationFrame(raf); raf = 0;
    });
    ["loadeddata", "seeked", "pause"].forEach((e) => video.addEventListener(e, () => { draw(); progress(); }));
    pp.classList.toggle("paused", video.paused);
    pp.setAttribute("aria-label", video.paused ? "Play" : "Pause");
    pp.addEventListener("click", () => { if (video.paused) { video.play().catch(() => {}); } else { video.pause(); } });
    box.querySelector(".stage").addEventListener("click", (e) => { if (e.target.closest("button, input")) return; pp.click(); });
    poster.addEventListener("load", draw);
    const updateSound = () => sound.setAttribute("aria-pressed", String(!video.muted));
    sound.addEventListener("click", () => { video.muted = !video.muted; });
    video.addEventListener("volumechange", updateSound);
    updateSound();
    seek.addEventListener("input", () => {
      seek.style.setProperty("--p", `${seek.value}%`);
      if (Number.isFinite(video.duration) && video.duration > 0) {
        video.currentTime = (+seek.value / 100) * video.duration;
      } else {
        // Nothing loaded yet: fetch metadata once, then seek there.
        pendingFraction = +seek.value / 100;
        if (video.preload === "none") { video.preload = "metadata"; video.load(); }
      }
    });
    video.addEventListener("loadedmetadata", () => {
      const t = pendingFraction !== null ? pendingFraction * video.duration : pendingTime;
      video.currentTime = Math.min(t, Math.max(0, video.duration - 0.05));
      pendingTime = 0; pendingFraction = null;
      video.preload = "none"; // later role changes still load only a poster until played
    });

    function setPanel(k) {
      panel = k;
      hi.style.left = `${(k / n) * 100}%`;
      stopBtns.forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.panel === k)));
      const label = stopBtns.find((b) => +b.dataset.panel === k).textContent.replace(/^s = /, "");
      if (pick) pick.textContent = label;
      updateChip();
      draw();
      const strip = box.querySelector(".strip"), content = box.querySelector(".strip-content");
      strip.scrollLeft = Math.max(0, (k + 0.5) * content.clientWidth / n - strip.clientWidth / 2);
    }
    function updateChip() {
      const label = stopBtns.find((b) => +b.dataset.panel === panel).textContent.replace(/^s = /, "");
      const roleName = role === "speaking" ? "Speaking" : "Listening";
      if (chip) chip.textContent = `${roleName} · ${pick ? label : `s = ${label}`}`;
      canvases.forEach((c) => c.setAttribute("aria-label", `${roleName}: ${c.dataset.fixed === "0" ? "recorded motion" : pick ? label : `activity s = ${label}`}, enlarged`));
      const clip = sources[role].length > 1 ? `, clip ${example + 1} of ${sources[role].length}` : "";
      video.setAttribute("aria-label", `${roleName}: ${pick ? "recorded motion and four methods from a seated start" : "all five activity levels"}${clip}`);
    }
    function showSource() {
      const playing = !video.paused;
      pendingTime = video.readyState ? video.currentTime : pendingTime;
      if (playing) pause(video);
      video.src = sources[role][example];
      video.poster = video.src.replace(/\.mp4$/, ".jpg");
      poster.src = video.poster;
      // No load() on a paused change: the new poster is sufficient until play.
      if (playing) video.play().catch(() => {});
    }
    function updateExamples() {
      exampleBtns.forEach((b) => {
        b.hidden = +b.dataset.example >= sources[role].length;
        b.setAttribute("aria-pressed", String(+b.dataset.example === example));
      });
    }
    function setRole(r) {
      if (r === role) return;
      role = r;
      example = Math.min(example, sources[r].length - 1);
      box.classList.toggle("listening", r === "listening");
      box.classList.toggle("speaking", r === "speaking");
      roleBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.role === r)));
      updateExamples(); updateChip(); showSource();
    }
    function setExample(k) {
      if (k === example) return;
      example = k;
      updateExamples(); updateChip(); showSource();
    }
    roleBtns.forEach((b) => b.addEventListener("click", () => setRole(b.dataset.role)));
    exampleBtns.forEach((b) => b.addEventListener("click", () => setExample(+b.dataset.example)));
    exampleBtns[0]?.parentElement.removeAttribute("hidden");
    updateExamples();
    stopBtns.forEach((b) => b.addEventListener("click", () => setPanel(+b.dataset.panel)));
    box.querySelector(".strip-content").addEventListener("click", (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      const k = Math.min(n - 1, Math.floor(((e.clientX - r.left) / r.width) * n));
      if (stopBtns.some((b) => +b.dataset.panel === k)) setPanel(k);
    });
    box.classList.add("speaking", "enhanced");
    video.removeAttribute("controls"); // Enhanced play, sound and seek controls replace the native bar.
    setPanel(panel);
  });

  // Figures from the paper: tabs when scripts run, all figures stacked without them.
  document.querySelectorAll("[data-figtabs]").forEach((box) => {
    const nav = box.querySelector(".figtabs-nav");
    const tabs = [...nav.querySelectorAll("[data-tab]")];
    const panels = tabs.map((t) => document.getElementById(t.dataset.tab));
    nav.setAttribute("role", "tablist");
    nav.setAttribute("aria-label", "Figures from the paper");
    tabs.forEach((t, k) => {
      t.id = `${t.dataset.tab}-tab`;
      t.setAttribute("role", "tab");
      t.setAttribute("aria-controls", t.dataset.tab);
      panels[k].setAttribute("role", "tabpanel");
      panels[k].setAttribute("aria-labelledby", t.id);
    });
    function select(k, focus) {
      tabs.forEach((t, i) => {
        t.setAttribute("aria-selected", String(i === k));
        t.tabIndex = i === k ? 0 : -1;
        panels[i].hidden = i !== k;
      });
      if (focus) tabs[k].focus();
    }
    tabs.forEach((t, k) => {
      t.addEventListener("click", () => select(k));
      t.addEventListener("keydown", (e) => {
        const next = { ArrowRight: k + 1, ArrowLeft: k - 1, Home: 0, End: tabs.length - 1 }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        select((next + tabs.length) % tabs.length, true);
      });
    });
    nav.hidden = false;
    box.classList.add("enhanced");
    select(0);
  });

  // Clip selectors on plain players: same layout, another recording.
  document.querySelectorAll("[data-clips]").forEach((box) => {
    const video = box.querySelector("video");
    const buttons = [...box.querySelectorAll("[data-clip]")];
    buttons.forEach((b) => b.addEventListener("click", () => {
      if (video.getAttribute("src") === b.dataset.clip) return;
      const playing = !video.paused;
      if (playing) pause(video);
      video.src = b.dataset.clip;
      video.poster = b.dataset.clip.replace(/\.mp4$/, ".jpg");
      buttons.forEach((o) => o.setAttribute("aria-pressed", String(o === b)));
      video.setAttribute("aria-label", `${video.getAttribute("aria-label").replace(/, clip \d+$/, "")}, clip ${buttons.indexOf(b) + 1}`);
      if (playing) video.play().catch(() => {});
    }));
    buttons[0].parentElement.hidden = false;
  });

  // Copy BibTeX.
  const copy = document.getElementById("copy");
  copy.hidden = false;
  copy.addEventListener("click", async () => {
    const out = document.getElementById("copied");
    try { await navigator.clipboard.writeText(document.getElementById("citation").textContent); out.textContent = "Copied."; }
    catch { const r = document.createRange(); r.selectNodeContents(document.getElementById("citation"));
      const s = getSelection(); s.removeAllRanges(); s.addRange(r); out.textContent = "Selected; press Copy."; }
  });
}
