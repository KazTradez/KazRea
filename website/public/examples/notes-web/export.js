const button = document.querySelector("#export");
let pending = false;

button.addEventListener("click", async () => {
  if (pending) return;
  pending = true;
  button.disabled = true;
  const status = document.querySelector("#status");
  const controller = new AbortController();
  const deadline = window.setTimeout(() => controller.abort(), 30_000);
  status.textContent = "Preparing notes.csv…";
  try {
    const response = await fetch("./notes.json", { signal: controller.signal });
    if (!response.ok)
      throw new Error(`Notes request failed: ${response.status}`);
    const data = await response.json();
    const notes = data?.notes;
    if (
      !Array.isArray(notes) ||
      !notes.every(
        (note) => Number.isSafeInteger(note?.id) && typeof note.title === "string",
      )
    ) {
      throw new Error("Invalid notes data; no CSV was exported.");
    }
    // CSV quoting preserves literal field boundaries, but does not stop
    // spreadsheet programs interpreting a leading formula marker. Refuse
    // the demo export rather than change the authored note text.
    if (notes.some((note) => /^\s*[=+\-@＝＋－＠\t\r\n]/u.test(note.title))) {
      throw new Error("A note title could be interpreted as a spreadsheet formula; no CSV was exported.");
    }
    const quote = (value) => `"${String(value).replaceAll('"', '""')}"`;
    const csv =
      [
        "id,title",
        ...notes.map((note) => `${note.id},${quote(note.title)}`),
      ].join("\n") + "\n";
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    try {
      const link = document.createElement("a");
      link.href = url;
      link.download = "notes.csv";
      link.click();
    } catch {
      URL.revokeObjectURL(url);
      throw new Error("Could not start the notes.csv download. Try exporting again.");
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    const count = `${notes.length} ${notes.length === 1 ? "note" : "notes"}`;
    status.textContent = `Requested download of notes.csv (${count}). Check your browser’s downloads.`;
  } catch (error) {
    status.textContent = controller.signal.aborted
      ? "Loading notes timed out. Try exporting again."
      : error.message;
  } finally {
    window.clearTimeout(deadline);
    pending = false;
    button.disabled = false;
  }
});
