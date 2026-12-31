import { satisfies } from "semver";

/** Supported Node.js security floors, kept in sync with published package engines.
 * Node 22/24 security releases: 2026-12-09; Node 26 JSON parser fix: 2026-12-17.
 * The existing 26+ admission policy does not establish future-major test or security coverage.
 */
export const SUPPORTED_NODE_VERSION_RANGE = "^22.24.0 || ^24.24.0 || >=26.15.1";

/** Bun uses JavaScriptCore rather than V8. Preserve the existing Node API
 * compatibility floor; a reported compatibility version is not a Bun security guarantee. */
export const SUPPORTED_BUN_NODE_COMPATIBILITY_RANGE =
  "^22.23.4 || ^24.22.1 || >=26.12.1";

/** Human-readable form of {@link SUPPORTED_NODE_VERSION_RANGE} for remediation. */
export const SUPPORTED_NODE_VERSION_PROSE =
  "Node.js 22.x (>=22.24.0), 24.x (>=24.24.0), or 26.15.1+";

/** Return whether a Node.js version satisfies REA's published runtime range. */
export const supportsNodeVersion = (version: string): boolean =>
  satisfies(version, SUPPORTED_NODE_VERSION_RANGE);

/** JavaScript runtime executing REA. Bun also reports a Node.js compatibility version. */
export type JavaScriptRuntime =
  | { readonly id: "node"; readonly version: string }
  | {
      readonly id: "bun";
      readonly version: string;
      readonly nodeCompatibilityVersion: string;
    };

/** Identify the runtime from `process.versions`; only Bun reports `bun`. */
export const javaScriptRuntime = (versions: {
  readonly node: string;
  readonly bun?: string | undefined;
}): JavaScriptRuntime =>
  versions.bun === undefined
    ? { id: "node", version: versions.node }
    : {
        id: "bun",
        version: versions.bun,
        nodeCompatibilityVersion: versions.node,
      };

/** The range that actually governs this runtime, including Bun's compatibility. */
export const supportedRuntimeRange = (runtime: JavaScriptRuntime): string =>
  runtime.id === "node"
    ? SUPPORTED_NODE_VERSION_RANGE
    : SUPPORTED_BUN_NODE_COMPATIBILITY_RANGE;

/** Node security floors and Bun API compatibility are distinct policies. */
export const supportsJavaScriptRuntime = (
  runtime: JavaScriptRuntime,
): boolean =>
  satisfies(
    runtime.id === "node" ? runtime.version : runtime.nodeCompatibilityVersion,
    supportedRuntimeRange(runtime),
  );

/** Shared runtime-specific recovery advice, without final punctuation. */
export const runtimeSupportRemediation = (
  runtime: JavaScriptRuntime,
): string =>
  runtime.id === "node"
    ? `Install ${SUPPORTED_NODE_VERSION_PROSE}`
    : `Use a Bun release reporting Node.js compatibility in ${SUPPORTED_BUN_NODE_COMPATIBILITY_RANGE}, or install ${SUPPORTED_NODE_VERSION_PROSE}`;
