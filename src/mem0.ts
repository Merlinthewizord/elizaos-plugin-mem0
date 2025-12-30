import {
  type IAgentRuntime,
  type Memory as ElizaMemory,
  type ProviderResult,
  Service,
} from "@elizaos/core";

export type Mem0Role = "user" | "assistant" | "system";

export type Mem0ScopeMode = "user" | "agent" | "both";

export type Mem0Filters = Record<string, unknown>;

export type Mem0Message = {
  role: Mem0Role;
  content: string;
};

export type Mem0AddMemoriesRequest = {
  user_id?: string;
  agent_id?: string;
  run_id?: string;
  app_id?: string;
  project_id?: string;
  org_id?: string;
  messages: Mem0Message[];
  metadata?: Record<string, unknown>;
  infer?: boolean;
  async_mode?: boolean;
  output_format?: string;
  enable_graph?: boolean;
};

export type Mem0SearchMemoriesRequest = {
  query: string;
  filters?: Mem0Filters;
  limit?: number;
  output_format?: string;
};

export type Mem0GetMemoriesRequest = {
  filters: Mem0Filters;
  limit?: number;
  offset?: number;
  output_format?: string;
};

export type Mem0UpdateMemoryRequest = {
  memory: string;
  metadata?: Record<string, unknown>;
  output_format?: string;
};

export type Mem0DeleteMemoriesRequest = {
  filters: Mem0Filters;
};

export type Mem0Config = {
  apiKey?: string;
  baseUrl: string;
  scopeMode: Mem0ScopeMode;
  defaultUserId?: string;
  defaultAgentId?: string;
  appId?: string;
  projectId?: string;
  orgId?: string;
  useRoomIdAsRunId: boolean;
  autoSave: boolean;
  recallLimit: number;
};

const DEFAULT_BASE_URL = "https://api.mem0.ai";

function coerceString(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length ? trimmed : undefined;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  return undefined;
}

function readSetting(runtime: IAgentRuntime, key: string): string | undefined {
  const fromRuntime = coerceString(runtime.getSetting(key));
  if (fromRuntime) return fromRuntime;
  const fromEnv = coerceString(process.env[key]);
  if (fromEnv) return fromEnv;
  return undefined;
}

function readBooleanSetting(
  runtime: IAgentRuntime,
  key: string,
  defaultValue: boolean
): boolean {
  const raw = readSetting(runtime, key);
  if (!raw) return defaultValue;
  return ["1", "true", "yes", "y", "on"].includes(raw.toLowerCase());
}

function readNumberSetting(
  runtime: IAgentRuntime,
  key: string,
  defaultValue: number
): number {
  const raw = readSetting(runtime, key);
  if (!raw) return defaultValue;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : defaultValue;
}

function readScopeMode(runtime: IAgentRuntime): Mem0ScopeMode {
  const raw = readSetting(runtime, "MEM0_SCOPE_MODE")?.toLowerCase();
  if (raw === "agent") return "agent";
  if (raw === "both") return "both";
  return "user";
}

export function readMem0Config(runtime: IAgentRuntime): Mem0Config {
  return {
    apiKey: readSetting(runtime, "MEM0_API_KEY"),
    baseUrl: readSetting(runtime, "MEM0_BASE_URL") ?? DEFAULT_BASE_URL,
    scopeMode: readScopeMode(runtime),
    defaultUserId: readSetting(runtime, "MEM0_USER_ID"),
    defaultAgentId: readSetting(runtime, "MEM0_AGENT_ID"),
    appId: readSetting(runtime, "MEM0_APP_ID"),
    projectId: readSetting(runtime, "MEM0_PROJECT_ID"),
    orgId: readSetting(runtime, "MEM0_ORG_ID"),
    useRoomIdAsRunId: readBooleanSetting(runtime, "MEM0_USE_ROOM_ID_AS_RUN_ID", false),
    autoSave: readBooleanSetting(runtime, "MEM0_AUTO_SAVE", false),
    recallLimit: readNumberSetting(runtime, "MEM0_RECALL_LIMIT", 8),
  };
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
}

export function extractMemoriesFromSearchResponse(response: unknown): string[] {
  const obj = response as Record<string, unknown> | null;
  if (!obj) return [];

  const candidates = [
    obj["memories"],
    obj["results"],
    (obj["data"] as Record<string, unknown> | null)?.["memories"],
    (obj["data"] as Record<string, unknown> | null)?.["results"],
  ];

  for (const candidate of candidates) {
    if (!Array.isArray(candidate)) continue;
    const memories = candidate
      .map((item) => {
        if (typeof item === "string") return item;
        if (!item || typeof item !== "object") return undefined;
        return coerceString((item as Record<string, unknown>)["memory"]);
      })
      .filter((m): m is string => typeof m === "string" && m.trim().length > 0);
    if (memories.length) return memories;
  }

  return [];
}

function buildEntityFilter(
  entityKey: "user_id" | "agent_id",
  entityValue: string,
  extras: { app_id?: string; project_id?: string; org_id?: string; run_id?: string }
): Mem0Filters {
  const andParts: Mem0Filters[] = [{ [entityKey]: entityValue }];
  if (extras.app_id) andParts.push({ app_id: extras.app_id });
  if (extras.project_id) andParts.push({ project_id: extras.project_id });
  if (extras.org_id) andParts.push({ org_id: extras.org_id });
  if (extras.run_id) andParts.push({ run_id: extras.run_id });
  return andParts.length === 1 ? andParts[0] : { AND: andParts };
}

export class Mem0Service extends Service {
  static serviceType = "mem0";
  capabilityDescription = "Mem0 Platform memory service";

  private readonly mem0Config: Mem0Config;

  constructor(runtime?: IAgentRuntime, config?: Mem0Config) {
    super(runtime);
    const resolved =
      config ??
      (runtime
        ? readMem0Config(runtime)
        : {
            baseUrl: DEFAULT_BASE_URL,
            scopeMode: "user",
            useRoomIdAsRunId: false,
            autoSave: false,
            recallLimit: 8,
          });
    this.mem0Config = { ...resolved, baseUrl: normalizeBaseUrl(resolved.baseUrl) };
  }

  static async start(runtime: IAgentRuntime): Promise<Service> {
    return new Mem0Service(runtime, readMem0Config(runtime));
  }

  async stop(): Promise<void> {}

  isEnabled(): boolean {
    return Boolean(this.mem0Config.apiKey);
  }

  getScopeMode(): Mem0ScopeMode {
    return this.mem0Config.scopeMode;
  }

  getAutoSaveEnabled(): boolean {
    return this.mem0Config.autoSave;
  }

  getRecallLimit(): number {
    return this.mem0Config.recallLimit;
  }

  private getFetch(): typeof fetch {
    return this.runtime.fetch ?? fetch;
  }

  private requireApiKey(): string {
    if (!this.mem0Config.apiKey) throw new Error("MEM0_API_KEY is not set");
    return this.mem0Config.apiKey;
  }

  private getDefaultIds(message: ElizaMemory): {
    user_id?: string;
    agent_id?: string;
    run_id?: string;
    app_id?: string;
    project_id?: string;
    org_id?: string;
  } {
    const user_id = this.mem0Config.defaultUserId ?? message.entityId;
    const agent_id = this.mem0Config.defaultAgentId ?? this.runtime.agentId;
    const run_id = this.mem0Config.useRoomIdAsRunId ? message.roomId : undefined;

    return {
      user_id,
      agent_id,
      run_id,
      app_id: this.mem0Config.appId,
      project_id: this.mem0Config.projectId,
      org_id: this.mem0Config.orgId,
    };
  }

  buildDefaultReadFilters(message: ElizaMemory): Mem0Filters | undefined {
    const ids = this.getDefaultIds(message);
    const extras = {
      app_id: ids.app_id,
      project_id: ids.project_id,
      org_id: ids.org_id,
      run_id: ids.run_id,
    };

    const userFilter =
      ids.user_id ? buildEntityFilter("user_id", ids.user_id, extras) : undefined;
    const agentFilter =
      ids.agent_id ? buildEntityFilter("agent_id", ids.agent_id, extras) : undefined;

    switch (this.mem0Config.scopeMode) {
      case "agent":
        return agentFilter;
      case "both": {
        if (userFilter && agentFilter) return { OR: [userFilter, agentFilter] };
        return userFilter ?? agentFilter;
      }
      case "user":
      default:
        return userFilter;
    }
  }

  buildDefaultAddRequest(message: ElizaMemory, messages: Mem0Message[]): Mem0AddMemoriesRequest {
    const ids = this.getDefaultIds(message);
    const body: Mem0AddMemoriesRequest = {
      messages,
    };

    if (this.mem0Config.scopeMode === "agent" && ids.agent_id) body.agent_id = ids.agent_id;
    if (this.mem0Config.scopeMode === "user" && ids.user_id) body.user_id = ids.user_id;
    if (this.mem0Config.scopeMode === "both") {
      if (ids.user_id) body.user_id = ids.user_id;
      if (ids.agent_id) body.agent_id = ids.agent_id;
    }

    if (ids.run_id) body.run_id = ids.run_id;
    if (ids.app_id) body.app_id = ids.app_id;
    if (ids.project_id) body.project_id = ids.project_id;
    if (ids.org_id) body.org_id = ids.org_id;

    return body;
  }

  private async requestJson<T>(path: string, init: RequestInit): Promise<T> {
    const apiKey = this.requireApiKey();
    const url = new URL(`${this.mem0Config.baseUrl}${path}`);
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Token ${apiKey}`);
    headers.set("Accept", "application/json");
    if (init.body != null && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const response = await this.getFetch()(url.toString(), { ...init, headers });
    const rawText = await response.text();

    if (!response.ok) {
      const summary = rawText.trim().length ? rawText : response.statusText;
      throw new Error(`Mem0 API error (${response.status}): ${summary}`);
    }

    if (!rawText.trim().length) return undefined as T;

    try {
      return JSON.parse(rawText) as T;
    } catch {
      return rawText as unknown as T;
    }
  }

  async addMemories(body: Mem0AddMemoriesRequest): Promise<unknown> {
    return this.requestJson("/v1/memories/", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async searchMemories(body: Mem0SearchMemoriesRequest): Promise<unknown> {
    return this.requestJson("/v2/memories/search/", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async getMemories(body: Mem0GetMemoriesRequest): Promise<unknown> {
    return this.requestJson("/v2/memories/", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async getMemory(memoryId: string): Promise<unknown> {
    const encoded = encodeURIComponent(memoryId);
    return this.requestJson(`/v1/memories/${encoded}/`, { method: "GET" });
  }

  async updateMemory(memoryId: string, body: Mem0UpdateMemoryRequest): Promise<unknown> {
    const encoded = encodeURIComponent(memoryId);
    return this.requestJson(`/v1/memories/${encoded}/`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
  }

  async deleteMemory(memoryId: string): Promise<unknown> {
    const encoded = encodeURIComponent(memoryId);
    return this.requestJson(`/v1/memories/${encoded}/`, { method: "DELETE" });
  }

  async deleteMemories(body: Mem0DeleteMemoriesRequest): Promise<unknown> {
    return this.requestJson("/v1/memories/", {
      method: "DELETE",
      body: JSON.stringify(body),
    });
  }

  formatProviderResult(memories: string[]): ProviderResult {
    if (!memories.length) return {};
    const lines = memories.map((m) => `- ${m}`);
    return {
      text: `Mem0 memories:\n${lines.join("\n")}`,
      values: { mem0Memories: memories },
      data: { mem0Memories: memories },
    };
  }
}
