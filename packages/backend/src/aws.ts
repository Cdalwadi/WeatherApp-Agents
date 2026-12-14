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

const cache = new Map<string, string>();
/** A secret from SSM Parameter Store (SecureString), read once per warm Lambda. */
export async function readSecret(name: string, client = new SSMClient({})): Promise<string> {
  const hit = cache.get(name);
  if (hit) return hit;
  const r = await client.send(new GetParameterCommand({ Name: name, WithDecryption: true }));
  const value = r.Parameter?.Value ?? "";
  if (!value) throw new Error(`SSM parameter ${name} is empty`);
  cache.set(name, value);
  return value;
}
