/* Shared page behaviour: mobile menu, collapsible side panel on small screens, footer with version and DOI,
   and accessible names for form fields that have no visible label. */
(function () {
  "use strict";
  const DOI = "10.5281/zenodo.25418534";
  const BASE = ((document.currentScript && document.currentScript.src) || "").replace(/assets\/site\.js.*$/, "");

  function menu() {
    const wrap = document.querySelector(".top .wrap"), nav = wrap && wrap.querySelector(".nav");
    if (!nav || wrap.querySelector(".menu-btn")) return;
    nav.id = nav.id || "site-nav";
    const b = document.createElement("button");
    b.className = "menu-btn"; b.type = "button";
    b.setAttribute("aria-controls", nav.id); b.setAttribute("aria-expanded", "false"); b.setAttribute("aria-label", "Menu");
    b.innerHTML = "<span></span><span></span><span></span>";
    b.addEventListener("click", () => {
      const open = !wrap.classList.contains("open");
      wrap.classList.toggle("open", open); b.setAttribute("aria-expanded", String(open));
    });
    wrap.appendChild(b);
  }

  function sidePanel() {
    const side = document.querySelector("aside.side");
    if (!side || side.previousElementSibling?.classList?.contains("side-toggle")) return;
    const b = document.createElement("button");
    b.type = "button"; b.className = "side-toggle";
    b.setAttribute("aria-expanded", String(side.classList.contains("open")));   // a page can start with the panel open
    const label = side.id === "side" ? "Filters and options" : "Inputs and options";
    b.textContent = label;
    b.addEventListener("click", () => {
      const open = !side.classList.contains("open");
      side.classList.toggle("open", open); b.setAttribute("aria-expanded", String(open));
    });
    side.parentNode.insertBefore(b, side);
  }

  async function footer() {
    let f = document.querySelector("footer");
    if (!f) {
      f = document.createElement("footer");
      f.className = "wrap";
      f.textContent = "FATLAS · Halid Can Yıldırım";
      (document.querySelector("main.main") || document.body).appendChild(f);
    }
    let s = {};
    try { s = await (await fetch(BASE + "data/summary.json", { cache: "no-cache" })).json(); } catch (e) { /* offline */ }
    const p = document.createElement("div");
    p.className = "foot-meta";
    p.innerHTML = `${s.version ? `Version ${s.version}` : "FATLAS"}${s.built ? ` · data built ${s.built}` : ""} · ` +
      `cite as <a href="https://doi.org/${DOI}">doi:${DOI}</a> · ` +
      `<a href="https://github.com/halidcan/fatlas/blob/main/CHANGELOG.md">changes</a> · ` +
      `<a href="${BASE}about.html#cite">how to cite</a>`;
    f.appendChild(p);
  }

  // Give every form field an accessible name: placeholder, title, or the text just before it.
  function nameFields(root) {
    root.querySelectorAll("input, select, textarea").forEach((el) => {
      if (el.type === "hidden" || el.getAttribute("aria-label") || el.getAttribute("aria-labelledby")) return;
      if (el.labels && el.labels.length) return;
      let t = el.placeholder || el.title || "";
      if (!t) {
        let p = el.previousElementSibling;
        while (p && !p.textContent.trim()) p = p.previousElementSibling;
        t = p ? p.textContent.trim() : "";
      }
      if (!t && el.parentElement) {
        const h = el.closest("div, fieldset, section, aside")?.querySelector("h3, h4, legend, label, .lab");
        t = h ? h.textContent.trim() : "";
      }
      if (t) el.setAttribute("aria-label", t.slice(0, 80));
    });
  }

  function init() {
    menu(); sidePanel(); footer(); nameFields(document);
    let pend = 0;
    new MutationObserver(() => {
      if (pend) return;
      pend = setTimeout(() => { pend = 0; nameFields(document); }, 300);
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
