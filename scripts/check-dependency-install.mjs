import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const REMEDIATION = "Run `npm ci`, then retry.";
const RUNTIME_REMEDIATION =
  "Use the Node.js version pinned in .nvmrc, then retry.";

// Dec 9 security releases cover Node 22 and 24. The Dec 17 Node 26
// critical JSON parser fix requires 26.15.1. Check before JSON.parse.
// https://nodejs.org/en/blog/vulnerability/december-2026-security-releases
// https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability
const NODE_SECURITY_FLOORS = new Map([
  [22, [24, 0]],
  [24, [24, 0]],
  [26, [15, 1]],
]);

/** A source-only build guard; no semver dependency or lockfile reads needed. */
export const nodeRuntimeProblem = (version) => {
  const match =
    typeof version === "string"
      ? /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u.exec(version)
      : null;
  if (!match || match[0] !== version)
    return "Expected a stable Node.js major.minor.patch version.";
  const [major, minor, patch] = match.slice(1).map(Number);
  if (![major, minor, patch].every(Number.isSafeInteger))
    return "Invalid Node.js version.";
  const floor = NODE_SECURITY_FLOORS.get(major);
  if (!floor)
    return `Node.js ${version} is not a reviewed build runtime; use a supported 22, 24 or 26 release line.`;
  const [requiredMinor, requiredPatch] = floor;
  if (minor < requiredMinor || (minor === requiredMinor && patch < requiredPatch))
    return `Node.js ${version} is below the build security floor ${major}.${requiredMinor}.${requiredPatch}.`;
  return null;
};

const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));

const directDependencies = (rootPackage) => ({
  ...rootPackage.dependencies,
  ...rootPackage.devDependencies,
});

const installedPackageKey = (name) => `node_modules/${name}`;

/** Compare root direct dependencies with npm's hidden installed lockfile. */
export const dependencyInstallProblems = (rootLock, installedLock) => {
  const rootPackage = rootLock.packages?.[""];
  if (rootPackage === undefined)
    return ["package-lock.json does not contain a root package entry"];
  const installedPackages = installedLock.packages ?? {};
  return Object.keys(directDependencies(rootPackage))
    .sort()
    .flatMap((name) => {
      const key = installedPackageKey(name);
      const expected = rootLock.packages?.[key]?.version;
      const actual = installedPackages[key]?.version;
      if (expected === undefined)
        return [`${name}: missing resolved version in package-lock.json`];
      if (actual === undefined)
        return [`${name}: missing from the installed dependency lockfile`];
      return actual === expected
        ? []
        : [`${name}: installed ${actual}, expected ${expected}`];
    });
};

const main = async () => {
  const runtimeProblem = nodeRuntimeProblem(process.versions.node);
  if (runtimeProblem !== null) {
    process.stderr.write(`${runtimeProblem}\n${RUNTIME_REMEDIATION}\n`);
    process.exitCode = 1;
    return;
  }
  const root = process.cwd();
  try {
    const [rootLock, installedLock] = await Promise.all([
      readJson(resolve(root, "package-lock.json")),
      readJson(resolve(root, "node_modules/.package-lock.json")),
    ]);
    const problems = dependencyInstallProblems(rootLock, installedLock);
    if (problems.length === 0) return;
    process.stderr.write(
      `Direct dependency installation is stale:\n${problems.map((problem) => `- ${problem}`).join("\n")}\n${REMEDIATION}\n`,
    );
    process.exitCode = 1;
  } catch (error) {
    const reason =
      error instanceof Error ? error.message : "unreadable lockfile";
    process.stderr.write(
      `Could not verify the installed direct dependencies: ${reason}\n${REMEDIATION}\n`,
    );
    process.exitCode = 1;
  }
};

// Use the native entrypoint flag (available on every supported Node version);
// argv and the module URL can differ when a checkout is reached via a link.
if (import.meta.main) await main();
