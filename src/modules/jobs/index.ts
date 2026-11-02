import { registerCrmConsumer } from "@/modules/crm";
import { registerInventoryConsumer } from "@/modules/inventory";
import { registerMailConsumers } from "@/modules/mail";
import { registerKitchenFlagConsumer, registerUnpaidCloseConsumer } from "@/modules/orders";
import { registerUsageConsumer } from "@/modules/subscriptions";

/**
 * Everything that reacts to outbox events (Tech_5.5.2, Tech_7.6.3), registered in one call. Each job
 * route that dispatches events calls this first, so email, usage counts, stock and guest loyalty all follow the same events. Safe to call repeatedly.
 */
export function registerAllOutboxConsumers(): void {
  registerMailConsumers();
  registerCrmConsumer();
  registerUsageConsumer();
  registerInventoryConsumer();
  registerUnpaidCloseConsumer();
  registerKitchenFlagConsumer();
}
