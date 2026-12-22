import type { Express } from "express";
import request from "supertest";

import type { Authenticate } from "../http/session.js";

export const WEB_ORIGIN = "http://localhost:3000";

/** Sends requests the way our own web app does. */
export const browser = (app: Express) => request.agent(app).set("Origin", WEB_ORIGIN);

export const signedInAs =
  (id: string, signedInAt = new Date()): Authenticate =>
  async () => ({ id, signedInAt });
