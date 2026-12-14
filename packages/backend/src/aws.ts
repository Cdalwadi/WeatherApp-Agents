import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";
import { GetScheduleCommand, SchedulerClient, UpdateScheduleCommand } from "@aws-sdk/client-scheduler";
import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import type { Invoker, Scheduler } from "./api.js";

export const SCHEDULE_PREFIX = "wpm-";

export class EventBridgeScheduler implements Scheduler {
  constructor(private client = new SchedulerClient({}), private group = "default") {}

  async getState(agent: string) {
    try {
      const r = await this.client.send(new GetScheduleCommand({ Name: SCHEDULE_PREFIX + agent, GroupName: this.group }));
      return r.State === "ENABLED" ? "ENABLED" as const : "DISABLED" as const;
    } catch (e) {
      if ((e as Error).name === "ResourceNotFoundException") return undefined;
      throw e;
    }
  }

  async update(agent: string, change: { state?: "ENABLED" | "DISABLED"; expression?: string }) {
    const name = SCHEDULE_PREFIX + agent;
    let current;
    try {
      current = await this.client.send(new GetScheduleCommand({ Name: name, GroupName: this.group }));
    } catch (e) {
      if ((e as Error).name === "ResourceNotFoundException") return;
      throw e;
    }
    // UpdateSchedule replaces the whole schedule, so everything else is passed back as it was.
    await this.client.send(new UpdateScheduleCommand({
      Name: name, GroupName: this.group,
      ScheduleExpression: change.expression ?? current.ScheduleExpression!,
      ScheduleExpressionTimezone: current.ScheduleExpressionTimezone,
      FlexibleTimeWindow: current.FlexibleTimeWindow!,
      Target: current.Target!,
      State: change.state ?? current.State,
      Description: current.Description,
    }));
  }
}

export class LambdaInvoker implements Invoker {
  constructor(private functionName: string, private client = new LambdaClient({})) {}
  async runNow(agent: string, inputs: Record<string, unknown>) {
    await this.client.send(new InvokeCommand({
      FunctionName: this.functionName, InvocationType: "Event",
      Payload: Buffer.from(JSON.stringify({ agent, trigger: "manual", inputs })),
    }));
  }
}

/** A key replaced in the GUI reaches a warm runner within this long. */
const SECRET_TTL_MS = 5 * 60_000;
const cache = new Map<string, { value: string; at: number }>();

/** A secret from SSM Parameter Store (SecureString), kept for a few minutes per warm Lambda. */
export async function readSecret(name: string, client = new SSMClient({}), now = Date.now()): Promise<string> {
  const hit = cache.get(name);
  if (hit && now - hit.at < SECRET_TTL_MS) return hit.value;
  const r = await client.send(new GetParameterCommand({ Name: name, WithDecryption: true }));
  const value = r.Parameter?.Value ?? "";
  if (!value) throw new Error(`SSM parameter ${name} is empty`);
  cache.set(name, { value, at: now });
  return value;
}

export function forgetSecret(name: string) {
  cache.delete(name);
}
