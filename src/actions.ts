import type { Action, IAgentRuntime, Memory as ElizaMemory, State } from "@elizaos/core";
import { Mem0Service, type Mem0AddMemoriesRequest, type Mem0Message } from "./mem0";

type Mem0ActionArgs = Record<string, unknown>;

function getMem0Service(runtime: IAgentRuntime): Mem0Service | null {
  return runtime.getService<Mem0Service>(Mem0Service.serviceType) ?? null;
}

function coerceString(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length ? trimmed : undefined;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

function tryParseJson(text: string | undefined): Mem0ActionArgs | null {
  if (!text) return null;
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Mem0ActionArgs;
    return { value: parsed };
  } catch {
    return null;
  }
}

function getArgs(message: ElizaMemory, state?: State): Mem0ActionArgs {
  const content = (message.content ?? {}) as Record<string, unknown>;

  for (const key of ["args", "params", "parameters", "input", "data"]) {
    const value = content[key];
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Mem0ActionArgs;
  }

  const fromText = tryParseJson(coerceString(content.text));
  if (fromText) return fromText;

  const stateArgs = (state?.values?.mem0Args ?? state?.values?.args) as unknown;
  if (stateArgs && typeof stateArgs === "object" && !Array.isArray(stateArgs)) return stateArgs as Mem0ActionArgs;

  return {};
}

function getText(message: ElizaMemory): string {
  const text = (message.content?.text ?? "") as string;
  return typeof text === "string" ? text : "";
}

function buildSingleUserMessage(message: ElizaMemory): Mem0Message[] {
  const text = getText(message).trim();
  return [{ role: "user", content: text }];
}

async function isMem0Enabled(runtime: IAgentRuntime): Promise<boolean> {
  const service = getMem0Service(runtime);
  return Boolean(service?.isEnabled());
}

export const mem0AddMemoriesAction: Action = {
  name: "MEM0_ADD_MEMORIES",
  description:
    "Add new memories to Mem0 (Mem0 Platform). If no explicit messages are provided, stores the current user message.",
  validate: async (runtime) => isMem0Enabled(runtime),
  handler: async (runtime: IAgentRuntime, message: ElizaMemory, state?: State) => {
    try {
      const service = getMem0Service(runtime);
      if (!service?.isEnabled()) {
        return { success: false, error: "Mem0 is not configured (missing MEM0_API_KEY)" };
      }

      const args = getArgs(message, state);
      const explicit = (args.request ?? args.body ?? args) as Record<string, unknown>;

      const messages = Array.isArray(explicit.messages)
        ? (explicit.messages as unknown[]).filter(Boolean).map((m) => m as Mem0Message)
        : buildSingleUserMessage(message);

      const base: Mem0AddMemoriesRequest = service.buildDefaultAddRequest(message, messages);
      const merged: Mem0AddMemoriesRequest = { ...base, ...(explicit as Partial<Mem0AddMemoriesRequest>), messages };

      const response = await service.addMemories(merged);
      return { success: true, data: { response } };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
};

export const mem0SearchMemoriesAction: Action = {
  name: "MEM0_SEARCH_MEMORIES",
  description:
    "Search Mem0 for relevant memories. If no query is provided, uses the current user message text.",
  validate: async (runtime) => isMem0Enabled(runtime),
  handler: async (runtime: IAgentRuntime, message: ElizaMemory, state?: State) => {
    try {
      const service = getMem0Service(runtime);
      if (!service?.isEnabled()) {
        return { success: false, error: "Mem0 is not configured (missing MEM0_API_KEY)" };
      }

      const args = getArgs(message, state);
      const query =
        coerceString(args.query) ??
        coerceString((args.request as Record<string, unknown> | undefined)?.query) ??
        getText(message).trim();

      if (!query.length) return { success: false, error: "Missing search query" };

      const filters =
        (args.filters as Record<string, unknown> | undefined) ?? service.buildDefaultReadFilters(message);

      const response = await service.searchMemories({
        query,
        filters,
        limit: Number.isFinite(Number(args.limit)) ? Number(args.limit) : undefined,
      });

      return { success: true, data: { response } };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
};

export const mem0GetMemoriesAction: Action = {
  name: "MEM0_GET_MEMORIES",
  description: "List memories from Mem0 using v2 filters (no search query).",
  validate: async (runtime) => isMem0Enabled(runtime),
  handler: async (runtime: IAgentRuntime, message: ElizaMemory, state?: State) => {
    try {
      const service = getMem0Service(runtime);
      if (!service?.isEnabled()) {
        return { success: false, error: "Mem0 is not configured (missing MEM0_API_KEY)" };
      }

      const args = getArgs(message, state);
      const filters =
        (args.filters as Record<string, unknown> | undefined) ?? service.buildDefaultReadFilters(message);
      if (!filters) return { success: false, error: "Missing filters" };

      const response = await service.getMemories({
        filters,
        limit: Number.isFinite(Number(args.limit)) ? Number(args.limit) : undefined,
        offset: Number.isFinite(Number(args.offset)) ? Number(args.offset) : undefined,
      });

      return { success: true, data: { response } };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
};

export const mem0GetMemoryAction: Action = {
  name: "MEM0_GET_MEMORY",
  description: "Fetch a single memory from Mem0 by its memory_id.",
  validate: async (runtime) => isMem0Enabled(runtime),
  handler: async (runtime: IAgentRuntime, message: ElizaMemory, state?: State) => {
    try {
      const service = getMem0Service(runtime);
      if (!service?.isEnabled()) {
        return { success: false, error: "Mem0 is not configured (missing MEM0_API_KEY)" };
      }

      const args = getArgs(message, state);
      const memoryId = coerceString(args.memory_id ?? args.memoryId ?? args.id);
      if (!memoryId) return { success: false, error: "Missing memory_id" };

      const response = await service.getMemory(memoryId);
      return { success: true, data: { response } };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
};

export const mem0UpdateMemoryAction: Action = {
  name: "MEM0_UPDATE_MEMORY",
  description: "Update a memory in Mem0 by memory_id.",
  validate: async (runtime) => isMem0Enabled(runtime),
  handler: async (runtime: IAgentRuntime, message: ElizaMemory, state?: State) => {
    try {
      const service = getMem0Service(runtime);
      if (!service?.isEnabled()) {
        return { success: false, error: "Mem0 is not configured (missing MEM0_API_KEY)" };
      }

      const args = getArgs(message, state);
      const memoryId = coerceString(args.memory_id ?? args.memoryId ?? args.id);
      const memoryText = coerceString(args.memory ?? args.text ?? args.value) ?? getText(message).trim();

      if (!memoryId) return { success: false, error: "Missing memory_id" };
      if (!memoryText.length) return { success: false, error: "Missing updated memory text" };

      const response = await service.updateMemory(memoryId, {
        memory: memoryText,
        metadata: (args.metadata as Record<string, unknown> | undefined) ?? undefined,
      });

      return { success: true, data: { response } };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
};

export const mem0DeleteMemoryAction: Action = {
  name: "MEM0_DELETE_MEMORY",
  description: "Delete a memory in Mem0 by memory_id.",
  validate: async (runtime) => isMem0Enabled(runtime),
  handler: async (runtime: IAgentRuntime, message: ElizaMemory, state?: State) => {
    try {
      const service = getMem0Service(runtime);
      if (!service?.isEnabled()) {
        return { success: false, error: "Mem0 is not configured (missing MEM0_API_KEY)" };
      }

      const args = getArgs(message, state);
      const memoryId = coerceString(args.memory_id ?? args.memoryId ?? args.id);
      if (!memoryId) return { success: false, error: "Missing memory_id" };

      const response = await service.deleteMemory(memoryId);
      return { success: true, data: { response } };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
};

export const mem0Actions: Action[] = [
  mem0AddMemoriesAction,
  mem0SearchMemoriesAction,
  mem0GetMemoriesAction,
  mem0GetMemoryAction,
  mem0UpdateMemoryAction,
  mem0DeleteMemoryAction,
];
