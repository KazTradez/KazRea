const search = document.querySelector("[data-contributors-search]");
const input = document.getElementById("contributor-search");
const status = document.querySelector("[data-contributors-status]");
const empty = document.querySelector("[data-contributors-empty]");
const people = Array.from(document.querySelectorAll("[data-contributor]"));

if (search && input && status && empty) {
  // Keep filtering independent of optional localization.
  let t = (message) => message;
  let numberFormat = null;
  try {
    numberFormat = new Intl.NumberFormat(document.documentElement.lang);
  } catch {
    // The count must stay available when the language tag is invalid.
  }
  let count = 0;
  function showCount() {
    const formatted = numberFormat?.format(count) ?? String(count);
    let label;
    try {
      label = t("Contributors: {count}", { count: "{count}" });
    } catch {
      // Use the same authored fallback as an unavailable module.
    }
    status.textContent =
      typeof label === "string" && label.split("{count}").length === 2
        ? label.replace("{count}", () => formatted)
        : `Contributors: ${formatted}`;
  }
  function filterContributors() {
    const query = input.value.trim().replace(/^@/, "").toLowerCase();
    count = 0;
    for (const person of people) {
      const matches = person
        .getAttribute("data-contributor")
        .toLowerCase()
        .includes(query);
      person.hidden = !matches;
      if (matches) count += 1;
    }
    showCount();
    empty.hidden = count !== 0;
  }

  input.addEventListener("input", filterContributors);
  input.addEventListener("search", filterContributors);
  filterContributors();
  search.hidden = false;
  import("./i18n.js")
    .then(({ t: translate }) => {
      if (typeof translate !== "function") throw new Error("Invalid website translator");
      t = translate;
      showCount();
    })
    .catch(() => {
      console.error("Contributor translations unavailable; using authored count.");
    });
}
