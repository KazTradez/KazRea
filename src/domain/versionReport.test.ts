import { describe, expect, it } from "vitest";

import {
  SUPPORTED_BUN_NODE_COMPATIBILITY_RANGE,
  SUPPORTED_NODE_VERSION_RANGE,
} from "./runtimeVersion.js";
import { versionReport, versionReportSchema } from "./versionReport.js";

const host = {
  packageName: "rea-agents",
  packageVersion: "6.7.0",
  platform: "linux",
  architecture: "x64",
} as const;

describe("version report", () => {
  it("reports the package, Node.js runtime, platform and support", () => {
    const report = versionReport({ ...host, versions: { node: "24.24.0" } });

    expect(versionReportSchema.parse(report)).toEqual({
      name: "rea-agents",
      version: "6.7.0",
      runtime: { id: "node", version: "24.24.0" },
      platform: "linux",
      architecture: "x64",
      supported_runtime: {
        range: SUPPORTED_NODE_VERSION_RANGE,
        satisfied: true,
      },
    });
  });

  it("judges Bun by its Node.js compatibility version", () => {
    const report = versionReport({
      ...host,
      versions: { node: "24.22.1", bun: "1.4.2" },
    });

    expect(versionReportSchema.parse(report)).toMatchObject({
      runtime: {
        id: "bun",
        version: "1.4.2",
        node_compatibility_version: "24.22.1",
      },
      supported_runtime: {
        range: SUPPORTED_BUN_NODE_COMPATIBILITY_RANGE,
        satisfied: true,
      },
    });
  });

  it("reports an unsupported Bun compatibility version without applying Node patch floors", () => {
    const report = versionReport({
      ...host,
      versions: { node: "24.18.0", bun: "1.4.2" },
    });
    expect(report.supported_runtime).toEqual({
      range: SUPPORTED_BUN_NODE_COMPATIBILITY_RANGE,
      satisfied: false,
    });
  });

  it("reports the actual Node.js security floor rather than the Bun compatibility floor", () => {
    const report = versionReport({ ...host, versions: { node: "24.22.1" } });
    expect(report.supported_runtime).toEqual({
      range: SUPPORTED_NODE_VERSION_RANGE,
      satisfied: false,
    });
  });

  it("rejects fields outside the documented schema", () => {
    const report = versionReport({ ...host, versions: { node: "24.24.0" } });

    expect(
      versionReportSchema.safeParse({ ...report, home: "/home/user" }).success,
    ).toBe(false);
  });
});
