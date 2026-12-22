import {
  createOpenApiDocument,
  type ApiMetadata,
  type HealthResponse,
} from "@iuno/contracts";
import { Router } from "express";
import type { PortfolioOperations } from "../../portfolio/service.js";
import { createPortfolioRouter } from "./portfolio.js";

export function createV1Router(portfolioOperations?: PortfolioOperations) {
const v1Router = Router();

v1Router.get("/", (_request, response) => {
  const body: ApiMetadata = {
    name: "Iuno Investment Assistant API",
    apiVersion: "v1",
    status: "available",
  };

  response.status(200).json(body);
});

v1Router.get("/health", (_request, response) => {
  const body: HealthResponse = {
    status: "ok",
    service: "iuno-api",
    apiVersion: "v1",
    timestamp: new Date().toISOString(),
  };

  response.status(200).json(body);
});

v1Router.get("/openapi.json", (_request, response) => {
  response
    .status(200)
    .type("application/vnd.oai.openapi+json")
    .json(createOpenApiDocument());
});

v1Router.use(createPortfolioRouter(portfolioOperations));

return v1Router;
}
