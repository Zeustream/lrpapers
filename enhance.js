(function () {
  "use strict";

  const pageCache = new Map();
  const inflight = new Map();
  let mermaidInitialized = false;
  let navToken = 0;

  function normalizePageKey(urlLike) {
    try {
      const u = new URL(urlLike, window.location.href);
      if (u.origin !== window.location.origin) return null;
      let p = u.pathname;
      if (p.endsWith("/")) p += "index.html";
      if (!p.endsWith(".html")) return null;
      return p;
    } catch {
      return null;
    }
  }

  function extractPageData(htmlText, fallbackTitle) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(htmlText, "text/html");
    const article = doc.querySelector("article");
    const headFirst = doc.querySelector(".page-head > div:first-child");
    return {
      title: doc.title || fallbackTitle || "lrpapers",
      isIndex: doc.body ? doc.body.classList.contains("index-page") : false,
      breadcrumbHtml: headFirst ? headFirst.innerHTML : "",
      articleHtml: article ? article.innerHTML : "",
    };
  }

  function fetchAndCache(urlLike, priority) {
    const key = normalizePageKey(urlLike);
    if (!key) return Promise.resolve(null);
    if (pageCache.has(key)) return Promise.resolve(pageCache.get(key));
    if (inflight.has(key)) return inflight.get(key);

    const opts = { credentials: "same-origin" };
    if (priority) opts.priority = priority;

    const p = fetch(key, opts)
      .then((res) => {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.text();
      })
      .then((text) => {
        const data = extractPageData(text);
        pageCache.set(key, data);
        return data;
      })
      .catch(() => null)
      .finally(() => {
        inflight.delete(key);
      });

    inflight.set(key, p);
    return p;
  }

  function renderMermaid(container) {
    if (!window.mermaid || !container) return;
    const nodes = container.querySelectorAll(".mermaid:not([data-processed])");
    if (!nodes.length) return;
    try {
      if (!mermaidInitialized) {
        window.mermaid.initialize({
          startOnLoad: false,
          theme: "neutral",
          securityLevel: "loose",
          flowchart: { htmlLabels: true, useMaxWidth: true, curve: "basis" },
          themeVariables: {
            fontSize: "14px",
            primaryColor: "#eef3ff",
            primaryBorderColor: "#2f5fd6",
            lineColor: "#7b879b",
          },
        });
        mermaidInitialized = true;
      }
      window.mermaid.init(undefined, nodes);
    } catch (err) {
      console.warn("[lrpapers] Mermaid render failed:", err);
    }
  }

  function renderMathJax(container) {
    if (!container) return;
    if (window.MathJax && window.MathJax.startup && window.MathJax.startup.promise) {
      window.MathJax.startup.promise = window.MathJax.startup.promise
        .then(() => {
          if (window.MathJax.typesetClear) {
            window.MathJax.typesetClear([container]);
          }
          if (window.MathJax.typesetPromise) {
            return window.MathJax.typesetPromise([container]);
          }
        })
        .catch((err) => {
          console.warn("[lrpapers] MathJax typeset failed:", err);
        });
    }
  }

  function rebuildToc() {
    const toc = document.getElementById("toc");
    if (!toc) return;
    toc.innerHTML = "";
    const heads = Array.prototype.slice.call(
      document.querySelectorAll("article h2[id], article h3[id]")
    );
    heads.forEach((h) => {
      const a = document.createElement("a");
      a.href = "#" + h.id;
      a.textContent = (h.dataset.title || h.textContent).replace(/\s+/g, " ").trim();
      a.className = "lvl-" + h.tagName.charAt(1);
      a.dataset.id = h.id;
      toc.appendChild(a);
    });
    if (heads.length) {
      const first = toc.querySelector("a");
      if (first) first.classList.add("active");
    }
  }

  function updateTocHighlight() {
    const toc = document.getElementById("toc");
    if (!toc) return;
    const heads = document.querySelectorAll("article h2[id], article h3[id]");
    if (!heads.length) return;
    let active = heads[0];
    for (let i = 0; i < heads.length; i++) {
      if (heads[i].getBoundingClientRect().top <= 130) {
        active = heads[i];
      }
    }
    if (active) {
      toc.querySelectorAll("a").forEach((a) => {
        a.classList.toggle("active", a.dataset.id === active.id);
      });
    }
  }

  function updateSidebarActive(targetPath) {
    const fileName = targetPath.split("/").pop() || "index.html";
    document.querySelectorAll("#reportNav .nav-item").forEach((a) => {
      const href = a.getAttribute("href") || "";
      const isMatch = href === fileName || href.endsWith("/" + fileName);
      a.classList.toggle("active", isMatch);
      if (isMatch) {
        const sec = a.closest(".nav-section");
        if (sec) sec.classList.remove("collapsed");
      }
    });
  }

  function closeMobileNav() {
    const sidebar = document.getElementById("sidebar");
    const scrim = document.getElementById("scrim");
    if (sidebar) sidebar.classList.remove("open");
    if (scrim) scrim.classList.remove("show");
  }

  function setupDelegatedArticleEvents() {
    const main = document.querySelector("main");
    if (!main || main.dataset.lrDelegated === "1") return;
    main.dataset.lrDelegated = "1";

    main.addEventListener("click", (e) => {
      // Lightbox on paper figures
      const img = e.target.closest("figure.paper-fig img");
      if (img) {
        const lightbox = document.getElementById("lightbox");
        const lbImg = document.getElementById("lightboxImg");
        const lbCap = document.getElementById("lightboxCap");
        if (lightbox && lbImg && lbCap) {
          lbImg.src = img.src;
          lbImg.alt = img.alt || "";
          const fig = img.closest("figure");
          const cap = fig ? fig.querySelector("figcaption") : null;
          lbCap.textContent = cap ? cap.textContent : img.alt || "";
          lightbox.classList.add("open");
          lightbox.setAttribute("aria-hidden", "false");
        }
        return;
      }

      // Index page type & batch filter tabs (combined)
      const tabBtn = e.target.closest(".type-tab");
      const batchBtn = e.target.closest(".batch-tab");
      if (tabBtn || batchBtn) {
        if (tabBtn) {
          document.querySelectorAll(".type-tab").forEach((b) => b.classList.remove("active"));
          tabBtn.classList.add("active");
        }
        if (batchBtn) {
          document.querySelectorAll(".batch-tab").forEach((b) => b.classList.remove("active"));
          batchBtn.classList.add("active");
        }
        const activeType = document.querySelector(".type-tab.active");
        const activeBatch = document.querySelector(".batch-tab.active");
        const t = activeType ? activeType.dataset.type : "all";
        const b = activeBatch ? activeBatch.dataset.batch : "all";
        document.querySelectorAll(".paper-card").forEach((card) => {
          const okType = t === "all" || card.dataset.type === t;
          const okBatch = b === "all" || card.dataset.added === b;
          card.style.display = okType && okBatch ? "" : "none";
        });
      }
    });
  }

  function applyPageSwap(data, targetUrl) {
    const article = document.querySelector("article");
    const headFirst = document.querySelector(".page-head > div:first-child");
    if (!article) return;

    const doSwap = () => {
      document.title = data.title;
      document.body.classList.toggle("index-page", data.isIndex);
      if (headFirst && data.breadcrumbHtml) {
        headFirst.innerHTML = data.breadcrumbHtml;
      }
      article.innerHTML = data.articleHtml;
      rebuildToc();
      updateSidebarActive(targetUrl.pathname);
      closeMobileNav();

      if (targetUrl.hash) {
        const anchor = document.getElementById(decodeURIComponent(targetUrl.hash.slice(1)));
        if (anchor) {
          anchor.scrollIntoView({ behavior: "auto" });
        } else {
          window.scrollTo(0, 0);
        }
      } else {
        window.scrollTo(0, 0);
      }

      const progress = document.getElementById("progress");
      if (progress) progress.style.width = "0%";
      updateTocHighlight();
    };

    if (document.startViewTransition && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const transition = document.startViewTransition(doSwap);
      transition.finished.finally(() => {
        renderMermaid(article);
        renderMathJax(article);
      });
    } else {
      doSwap();
      requestAnimationFrame(() => {
        renderMermaid(article);
        renderMathJax(article);
      });
    }
  }

  async function navigateTo(href, pushHistory) {
    const targetUrl = new URL(href, window.location.href);
    const key = normalizePageKey(targetUrl.href);
    if (!key) {
      window.location.href = href;
      return;
    }

    const currentKey = normalizePageKey(window.location.href);
    if (key === currentKey && targetUrl.hash) {
      const anchor = document.getElementById(decodeURIComponent(targetUrl.hash.slice(1)));
      if (anchor) {
        anchor.scrollIntoView({ behavior: "smooth" });
        if (pushHistory) history.pushState({ key }, "", targetUrl.href);
        return;
      }
    }

    const token = ++navToken;
    const progress = document.getElementById("progress");
    const cached = pageCache.has(key);
    if (!cached && progress) {
      progress.style.width = "35%";
    }

    const data = await fetchAndCache(key, "high");
    if (token !== navToken) return;

    if (!data || !data.articleHtml) {
      window.location.href = href;
      return;
    }

    if (pushHistory) {
      history.pushState({ key }, "", targetUrl.href);
    }

    applyPageSwap(data, targetUrl);
  }

  function scheduleSilentPreload() {
    const urls = new Set();
    urls.add("index.html");
    document.querySelectorAll("#reportNav a.nav-item, a.paper-card").forEach((a) => {
      const href = a.getAttribute("href");
      if (href) urls.add(href);
    });

    const currentKey = normalizePageKey(window.location.href);
    const queue = Array.from(urls)
      .map((u) => normalizePageKey(u))
      .filter((k) => k && k !== currentKey && !pageCache.has(k));

    if (!queue.length) return;

    const startPreload = () => {
      const concurrency = 2;
      let idx = 0;
      function next() {
        if (idx >= queue.length) return;
        const target = queue[idx++];
        fetchAndCache(target, "low").finally(() => {
          setTimeout(next, 60);
        });
      }
      for (let i = 0; i < Math.min(concurrency, queue.length); i++) {
        next();
      }
    };

    if ("requestIdleCallback" in window) {
      window.requestIdleCallback(startPreload, { timeout: 1500 });
    } else {
      setTimeout(startPreload, 400);
    }
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    if (window.location.protocol !== "https:" && window.location.hostname !== "127.0.0.1" && window.location.hostname !== "localhost") {
      return;
    }
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    });
  }

  function init() {
    // Seed cache with current page
    const currentKey = normalizePageKey(window.location.href);
    const article = document.querySelector("article");
    const headFirst = document.querySelector(".page-head > div:first-child");
    if (currentKey && article) {
      pageCache.set(currentKey, {
        title: document.title,
        isIndex: document.body.classList.contains("index-page"),
        breadcrumbHtml: headFirst ? headFirst.innerHTML : "",
        articleHtml: article.innerHTML,
      });
    }

    // Ensure Mermaid renders on initial deferred load
    renderMermaid(article);
    setupDelegatedArticleEvents();

    // Keep right TOC active state accurate after SPA swaps
    let scrollTick = false;
    window.addEventListener(
      "scroll",
      () => {
        if (!scrollTick) {
          scrollTick = true;
          requestAnimationFrame(() => {
            updateTocHighlight();
            scrollTick = false;
          });
        }
      },
      { passive: true }
    );

    // Hover / touch prefetch
    document.addEventListener(
      "pointerenter",
      (e) => {
        const a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
        if (!a) return;
        const href = a.getAttribute("href");
        if (!href || href.startsWith("#") || href.startsWith("javascript:")) return;
        if (normalizePageKey(href)) {
          fetchAndCache(href, "high");
        }
      },
      true
    );

    // Intercept internal HTML link clicks for instant SPA navigation
    document.addEventListener("click", (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
      if (!a) return;
      if (a.target && a.target !== "_self") return;
      if (a.hasAttribute("download")) return;

      const href = a.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("javascript:") || href.startsWith("mailto:")) {
        return;
      }
      if (!normalizePageKey(href)) return;

      e.preventDefault();
      navigateTo(href, true);
    });

    // Handle browser back/forward
    window.addEventListener("popstate", () => {
      navigateTo(window.location.href, false);
    });

    registerServiceWorker();
    scheduleSilentPreload();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
