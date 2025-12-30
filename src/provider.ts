import type { Provider } from "@elizaos/core";
import { Mem0Service, extractMemoriesFromSearchResponse } from "./mem0";

export const mem0Provider: Provider = {
  name: "mem0",
  description: "Retrieves relevant memories from Mem0 (long-term memory).",
  dynamic: true,
  position: 10,
  get: async (runtime, message) => {
    const service = runtime.getService<Mem0Service>(Mem0Service.serviceType);
    if (!service?.isEnabled()) return {};

    try {
      const query = (message.content?.text ?? "").toString().trim();
      if (!query.length) return {};

      const filters = service.buildDefaultReadFilters(message);
      const response = await service.searchMemories({
        query,
        filters,
        limit: service.getRecallLimit(),
      });

      const memories = extractMemoriesFromSearchResponse(response);
      return service.formatProviderResult(memories);
    } catch (error) {
      runtime.logger.warn({ error }, "mem0Provider failed");
      return {};
    }
  },
};
