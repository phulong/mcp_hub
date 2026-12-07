import type { Integration, ToolDef } from "./types.js";
import { github } from "./github/index.js";
import { gmail } from "./gmail/index.js";
import { slackIntegration } from "./slack/index.js";
import { notion } from "./notion/index.js";
import { telegram } from "./telegram/index.js";

export const integrations: Integration[] = [github, gmail, slackIntegration, notion, telegram];
export const allTools: ToolDef[] = integrations.flatMap((i) => i.tools);

export const findTool = (name: string) => allTools.find((t) => t.name === name);
export const findIntegration = (id: string) => integrations.find((i) => i.id === id);
export const integrationOfTool = (toolName: string) =>
  integrations.find((i) => i.tools.some((t) => t.name === toolName));
