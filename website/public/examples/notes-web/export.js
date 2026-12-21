const button = document.querySelector("#export");
let pending = false;

button.addEventListener("click", async () => {
  if (pending) return;
  pending = true;
  button.disabled = true;
  const status = document.querySelector("#status");
  try {
    const response = await fetch("./notes.json");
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
    const quote = (value) => `"${String(value).replaceAll('"', '""')}"`;
    const csv =
      [
        "id,title",
        ...notes.map((note) => `${note.id},${quote(note.title)}`),
      ].join("\n") + "\n";
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "notes.csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = `Exported ${notes.length} notes to notes.csv.`;
  } catch (error) {
    status.textContent = error.message;
  } finally {
    pending = false;
    button.disabled = false;
  }
});
