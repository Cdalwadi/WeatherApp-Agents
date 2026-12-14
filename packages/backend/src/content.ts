import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { AgentConfig, AgentState } from "./types.js";

/**
 * Agent prompts and the brand files are plain files in git. In the cloud they are copied next to the handler at deploy
 * (see infra), so a prompt change reaches the runner by a deploy, never by an edit in the GUI.
 */
export class Content {
  constructor(readonly root: string) {}

  agentNames(): string[] {
    const dir = join(this.root, "agents");
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, "config.json")))
      .map((d) => d.name)
      .sort();
  }

  config(name: string): AgentConfig {
    assertSafeName(name);
    const raw = JSON.parse(readFileSync(join(this.root, "agents", name, "config.json"), "utf8"));
    return {
      name,
      description: raw.description ?? "",
      enabled: raw.enabled === true,
      schedule: raw.schedule ?? "",
      scheduleTimezone: raw.scheduleTimezone ?? "America/New_York",
      model: raw.model ?? "claude-sonnet-5-5",
      effort: raw.effort ?? "medium",
      maxOutputTokens: raw.maxOutputTokens ?? 16000,
      monthlyBudgetUsd: raw.monthlyBudgetUsd ?? 3,
      inputs: { files: [], ...(raw.inputs ?? {}) },
      precheck: raw.precheck,
      notes: raw.notes,
    };
  }

  prompt(name: string): string {
    assertSafeName(name);
    return readFileSync(join(this.root, "agents", name, "agent.md"), "utf8");
  }

  file(relativePath: string): string {
    if (relativePath.includes("..") || relativePath.startsWith("/")) throw new Error(`Unsafe path: ${relativePath}`);
    const full = join(this.root, relativePath);
    return existsSync(full) ? readFileSync(full, "utf8") : "";
  }
}

export function assertSafeName(name: string): void {
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(name)) throw new Error(`Bad agent name: ${name}`);
}

/** The config the runner uses: the file in git with the GUI's operational settings laid over it. */
export function effectiveConfig(base: AgentConfig, state: AgentState | undefined): AgentConfig {
  if (!state) return base;
  // Only inputs the agent's own config already has can be overridden, so a saved value can never add one.
  const inputs = { ...base.inputs };
  for (const [k, v] of Object.entries(state.inputs ?? {})) if (k in base.inputs && k !== "files") inputs[k] = v;
  return {
    ...base,
    inputs,
    enabled: state.enabled ?? base.enabled,
    schedule: state.schedule ?? base.schedule,
    model: state.model ?? base.model,
    monthlyBudgetUsd: state.monthlyBudgetUsd ?? base.monthlyBudgetUsd,
  };
}
