import type { UserServices } from "../http/user-services.js";
import { createMemoryIdempotencyStore } from "./memory-idempotency-store.js";

/** For tests without a database: give the services that the test uses. */
export const stubUserServices = (services: Partial<UserServices> = {}) =>
  ({ idempotencyStore: createMemoryIdempotencyStore(), ...services }) as UserServices;
