function readMessages() {
  try {
    const payload =
      document.getElementById("website-messages")?.textContent ?? "{}";
    const catalogue = JSON.parse(payload);
    if (
      catalogue === null ||
      typeof catalogue !== "object" ||
      Array.isArray(catalogue) ||
      Object.values(catalogue).some(
        (translation) => typeof translation !== "string" || !translation.trim(),
      )
    ) {
      throw new Error("Invalid website interaction translations");
    }
    return catalogue;
  } catch {
    // The static page is still readable. Do not disable its navigation,
    // copy feedback or other controls because the embedded catalogue failed.
    // Keep the whole interactive catalogue consistent, rather than mixing
    // a partially valid translation with fallback labels.
    console.error(
      "Website interaction translations are unavailable; using authored labels.",
    );
    return {};
  }
}

const messages = readMessages();

export function t(message, values = {}) {
  const translated = Object.hasOwn(messages, message)
    ? messages[message]
    : message;
  return translated.replace(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g, (match, key) =>
    Object.hasOwn(values, key) ? String(values[key]) : match,
  );
}

const languageLinks = document.querySelectorAll("[data-language]");
const syncFragment = (link) => {
  const target = new URL(link.href);
  target.hash = window.location.hash;
  link.href = target.href;
};
const syncLanguageLinks = () => languageLinks.forEach(syncFragment);
// A context-menu open, middle-click or copied link does not fire a click handler.
syncLanguageLinks();
window.addEventListener("hashchange", syncLanguageLinks);
languageLinks.forEach((link) => {
  link.addEventListener("click", () => syncFragment(link));
});

const picker = document.querySelector(".language-picker");
if (picker !== null) {
  document.addEventListener("click", (event) => {
    if (!picker.contains(event.target)) picker.open = false;
  });
  picker.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      picker.open = false;
      picker.querySelector("summary").focus();
    }
  });
}
