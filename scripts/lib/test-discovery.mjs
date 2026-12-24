import { lstat } from "node:fs/promises";
import { isAbsolute, normalize, relative, resolve, sep } from "node:path";

const controlCharacters = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u;
const repositoryPath = (root, file) =>
  relative(root, resolve(root, file)).split(sep).join("/");

const expectedTestSet = (expectedPaths) => {
  if (!Array.isArray(expectedPaths) || expectedPaths.length === 0)
    throw new TypeError("Expected test inventory must not be empty");
  const expected = new Set();
  for (const file of expectedPaths) {
    if (typeof file !== "string" || file.length === 0)
      throw new TypeError("Expected test paths must be nonempty strings");
    if (expected.has(file)) throw new TypeError("Duplicate expected test path");
    expected.add(file);
  }
  return expected;
};

/** Inspect listed Git test paths, including tracked paths missing on disk. */
export const inspectExpectedTestPaths = async (listedPaths, root) => {
  const paths = listedPaths.filter((file) => file.endsWith(".test.ts"));
  const expected = expectedTestSet(paths);
  for (const file of expected) {
    if (
      !/^(?:src|tests)\//u.test(file) ||
      controlCharacters.test(file) ||
      repositoryPath(root, file) !== file
    )
      throw new TypeError(
        "Expected test path must be canonical and repository-relative",
      );
    let info;
    try {
      info = await lstat(resolve(root, file));
    } catch (cause) {
      if (cause.code !== "ENOENT") throw cause;
      throw new Error(`Expected test file is missing: ${JSON.stringify(file)}`);
    }
    // A linked or special leaf is not ordinary repository-owned test evidence.
    // This does not guarantee containment of a concurrently changed ancestor.
    if (!info.isFile())
      throw new Error(
        `Expected test path is not a regular file: ${JSON.stringify(file)}`,
      );
  }
  return [...expected];
};

/** Compare actual Vitest discovery with repository-owned test paths. */
export const compareTestDiscovery = (expectedPaths, discovery, root) => {
  if (!Array.isArray(discovery))
    throw new TypeError("Vitest file discovery must be an array");
  const expected = expectedTestSet(expectedPaths);
  const projectsByFile = new Map();
  for (const entry of discovery) {
    if (
      entry === null ||
      typeof entry !== "object" ||
      typeof entry.file !== "string" ||
      entry.file.length === 0 ||
      typeof entry.projectName !== "string" ||
      entry.projectName.length === 0
    )
      throw new TypeError(
        "Vitest discovery requires file and projectName strings",
      );
    // Use the native separator: a POSIX literal backslash must never alias a
    // slash-path, while an ordinary Windows separator remains supported.
    const native = sep === "\\" ? entry.file.replaceAll("/", sep) : entry.file;
    if (
      controlCharacters.test(native) ||
      normalize(native) !== native ||
      native.endsWith(sep) ||
      (sep === "\\" && /^[A-Za-z]:[^\\]/u.test(native))
    )
      throw new TypeError("Vitest discovery file path must be canonical");
    const path = repositoryPath(root, native);
    if (!path || path === ".." || path.startsWith("../") || isAbsolute(path))
      throw new TypeError("Vitest discovery file must be inside the repository");
    const projects = projectsByFile.get(path) ?? [];
    projects.push(entry.projectName);
    projectsByFile.set(path, projects);
  }
  const sorted = (values) => [...values].sort();
  return {
    missing: sorted(expected).filter((path) => !projectsByFile.has(path)),
    unexpected: sorted(projectsByFile.keys()).filter(
      (path) => !expected.has(path),
    ),
    duplicates: sorted(projectsByFile.keys()).flatMap((file) => {
      const projects = projectsByFile.get(file);
      return projects.length > 1 ? [{ file, projects: sorted(projects) }] : [];
    }),
    discovered: projectsByFile.size,
  };
};
