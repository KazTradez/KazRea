async function initializeWebsite() {
  // Interactive controls must work even if the optional translation module
  // is delayed or unavailable. Keep authored labels as the local fallback.
  let t = (message, values = {}) =>
    message.replace(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g, (match, key) =>
      Object.hasOwn(values, key) ? String(values[key]) : match,
    );

  async function initializeTranslations() {
    try {
      const translator = await import("./i18n.js");
      if (typeof translator.t !== "function") {
        throw new Error("Invalid website translator");
      }
      t = translator.t;
    } catch {
      // A missing module must not disable copy, contents or native links.
      console.error("Website translations unavailable; using authored labels.");
    }
  }

  function initializeCopyButtons() {
    let latest = 0;
    let resetPrevious = null;
    document.querySelectorAll("[data-copy]").forEach((button) => {
      const label = button.textContent;
      button.addEventListener("click", async () => {
        const target = document.getElementById(
          button.getAttribute("data-copy"),
        );
        if (target === null) return;

        const status = document.getElementById("copy-status");
        const revision = ++latest;
        resetPrevious?.();
        resetPrevious = () => {
          button.textContent = label;
        };
        if (status !== null) status.textContent = "";
        const content = target.textContent.trim();
        const text =
          target.closest(".terminal-prompt") === null
            ? content
            : content.replace(/\s+/g, " ");
        try {
          await navigator.clipboard.writeText(text);
          if (revision !== latest) return;
          button.textContent = t("Copied");
          if (status !== null)
            status.textContent = t("Code copied to clipboard.");
        } catch {
          // A late permission refusal must not select a previous snippet.
          if (revision !== latest) return;
          const selection = window.getSelection();
          if (selection === null) return;
          const range = document.createRange();
          range.selectNodeContents(target);
          selection.removeAllRanges();
          selection.addRange(range);
          button.textContent = t("Selected");
          if (status !== null)
            status.textContent = t(
              "Code selected. Use your keyboard to copy it.",
            );
        }

        window.setTimeout(() => {
          if (revision === latest) button.textContent = label;
        }, 2000);
      });
    });
  }

  initializeCopyButtons();

  function initializeStepComparisons() {
    document
      .querySelectorAll("[data-step-comparison]")
      .forEach((comparison) => {
        const buttons = comparison.querySelectorAll("[data-select-step]");
        const selectStep = (button) => {
          const selected = button.getAttribute("data-select-step");
          buttons.forEach((candidate) => {
            candidate.setAttribute(
              "aria-pressed",
              String(candidate === button),
            );
          });
          comparison.querySelectorAll("[data-step]").forEach((fragment) => {
            fragment.classList.toggle(
              "is-active",
              fragment.getAttribute("data-step") === selected,
            );
          });
          comparison.querySelectorAll("[data-step-note]").forEach((note) => {
            note.hidden = note.getAttribute("data-step-note") !== selected;
          });
        };
        buttons.forEach((button) => {
          button.addEventListener("click", () => selectStep(button));
        });
        const initial = Array.from(buttons).find(
          (button) => button.getAttribute("aria-pressed") === "true",
        );
        if (initial) selectStep(initial);
      });
  }

  initializeStepComparisons();

  function initializeLinkedDetails() {
    const revealTarget = (fragment) => {
      if (!fragment.startsWith("#")) return;
      let id;
      try {
        id = decodeURIComponent(fragment.slice(1));
      } catch {
        return;
      }
      const target = document.getElementById(id);
      let opened = false;
      for (let element = target; element; element = element.parentElement) {
        if (element instanceof HTMLDetailsElement && !element.open) {
          element.open = true;
          opened = true;
        }
      }
      if (opened) target.scrollIntoView({ block: "start" });
    };
    window.addEventListener("hashchange", () =>
      revealTarget(window.location.hash),
    );
    document.querySelectorAll('a[href^="#"]').forEach((link) => {
      link.addEventListener("click", () =>
        revealTarget(link.getAttribute("href")),
      );
    });
    revealTarget(window.location.hash);
  }

  initializeLinkedDetails();

  // Keep the authored in-page links native. Only their current-location
  // presentation follows the visible article section; no scroll, focus,
  // hash/history, persisted preference or network action is taken here.
  function initializeContentsLocation() {
    const fragmentId = (fragment) => {
      if (!fragment?.startsWith("#") || fragment.length === 1) return null;
      try {
        return decodeURIComponent(fragment.slice(1));
      } catch {
        return null;
      }
    };
    const groups = Array.from(document.querySelectorAll("nav.contents"))
      .map((nav) => {
        const article = nav
          .closest(".article-layout")
          ?.querySelector("article.article");
        const seen = new Set();
        const entries = [];
        if (article) {
          for (const link of nav.querySelectorAll('a[href^="#"]')) {
            const id = fragmentId(link.getAttribute("href"));
            if (id === null) continue;
            const target = document.getElementById(id);
            if (
              target === null ||
              !article.contains(target) ||
              !target.matches("section[id]") ||
              seen.has(target)
            ) {
              continue;
            }
            seen.add(target);
            entries.push({ link, target, id });
          }
        }
        return { entries, current: undefined };
      })
      .filter((group) => group.entries.length > 0);
    if (groups.length === 0) return;

    let requested = fragmentId(window.location.hash);
    const currentLocation = (entries, viewport, atEnd, hashId) => {
      const visible = [];
      for (const entry of entries) {
        const { top, bottom } = entry.target.getBoundingClientRect();
        if (
          Number.isFinite(top) &&
          Number.isFinite(bottom) &&
          bottom > top &&
          bottom > 0 &&
          top < viewport
        ) {
          visible.push({ ...entry, top, bottom });
        }
      }
      if (visible.length === 0) return null;
      // A hash jump can land a short section below the reading line.
      // Acknowledge it only when actually visible, once, then follow scrolling.
      const explicit =
        hashId === null ? null : visible.find((entry) => entry.id === hashId);
      if (explicit) return explicit.link;
      visible.sort((a, b) => a.top - b.top);
      if (atEnd) return visible.at(-1).link;
      const readingLine = Math.min(128, viewport / 4);
      const crossing = visible
        .filter((entry) => entry.top <= readingLine && entry.bottom > readingLine)
        .at(-1);
      return (
        crossing ||
        visible.find((entry) => entry.top > readingLine) ||
        visible.at(-1)
      ).link;
    };

    const update = () => {
      const viewport = window.innerHeight;
      if (!Number.isFinite(viewport) || viewport <= 0) return;
      const hashId = requested;
      requested = null;
      const atEnd =
        window.scrollY > 0 &&
        window.scrollY + viewport >= document.documentElement.scrollHeight - 2;
      for (const group of groups) {
        const next = currentLocation(group.entries, viewport, atEnd, hashId);
        if (group.current === next) continue;
        for (const { link } of group.entries) {
          if (link === next) {
            link.setAttribute("aria-current", "location");
          } else if (link.getAttribute("aria-current") === "location") {
            link.removeAttribute("aria-current");
          }
        }
        group.current = next;
      }
    };

    // Scroll handlers can fire frequently. Read geometry at most once per
    // short interval and use the latest viewport, without a persistent poll.
    let pending = false;
    const schedule = () => {
      if (pending) return;
      pending = true;
      window.setTimeout(() => {
        pending = false;
        update();
      }, 80);
    };
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    window.addEventListener("pageshow", schedule);
    window.addEventListener("load", schedule);
    window.addEventListener("hashchange", () => {
      requested = fragmentId(window.location.hash);
      schedule();
    });
    document.addEventListener("toggle", schedule, true);
    update();
  }

  initializeContentsLocation();

  function initializeBackToTop() {
    const link = document.querySelector(".back-to-top");
    if (link === null) return;

    const updateVisibility = () => {
      link.hidden = window.scrollY < 400;
    };
    window.addEventListener("scroll", updateVisibility, { passive: true });
    updateVisibility();

    link.addEventListener("click", (event) => {
      event.preventDefault();
      const reduceMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
      document
        .querySelector(".brand, .breadcrumb a")
        ?.focus({ preventScroll: true });
    });
  }

  initializeBackToTop();

  async function initializeGitHubStars() {
    const link = document.querySelector(".nav-github");
    const count = link?.querySelector(".nav-github-count");
    if (count === null || count === undefined) return;

    try {
      const response = await fetch("https://api.github.com/repos/morluto/rea", {
        headers: { Accept: "application/vnd.github+json" },
        credentials: "omit",
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return;
      const repository = await response.json();
      const stars = repository.stargazers_count;
      if (!Number.isSafeInteger(stars) || stars < 0) return;

      const formatted = new Intl.NumberFormat(
        document.documentElement.lang,
      ).format(stars);
      const label = t("REA on GitHub ({count})", { count: formatted });
      count.textContent = formatted;
      count.hidden = false;
      link.setAttribute("aria-label", label);
      link.setAttribute("title", label);
    } catch {
      // Keep the repository link usable when GitHub is unavailable.
    }
  }

  await initializeTranslations();
  return initializeGitHubStars();
}

initializeWebsite().catch((cause) => {
  console.error("Website initialization failed", cause);
});
