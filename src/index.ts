import { type Plugin, EventType } from "@elizaos/core";
import { mem0Actions } from "./actions";
import { Mem0Service } from "./mem0";
import { mem0Provider } from "./provider";

export const mem0Plugin: Plugin = {
  name: "mem0",
  description: "Mem0 Platform integration (memory add/search/get/update/delete).",
  services: [Mem0Service],
  actions: mem0Actions,
  providers: [mem0Provider],
  events: {
    [EventType.MESSAGE_RECEIVED]: [
      async ({ runtime, message }) => {
        const service = runtime.getService<Mem0Service>(Mem0Service.serviceType);
        if (!service?.isEnabled() || !service.getAutoSaveEnabled()) return;

        try {
          const text = (message.content?.text ?? "").toString().trim();
          if (!text.length) return;

          await service.addMemories(service.buildDefaultAddRequest(message, [{ role: "user", content: text }]));
        } catch (error) {
          runtime.logger.warn({ error }, "mem0 auto-save failed");
        }
      },
    ],
  },
};

export default mem0Plugin;
