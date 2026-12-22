const messages = JSON.parse(
  document.getElementById("website-messages")?.textContent ?? "{}",
);

export function t(message, values = {}) {
  const translated = messages[message] ?? message;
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
