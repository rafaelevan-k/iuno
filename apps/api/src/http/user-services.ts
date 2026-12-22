import { PROBLEM_CODES } from "@iuno/contracts";
import {
  FinancialProfileRepository,
  GoalRepository,
  IdempotencyRepository,
  PortfolioRepository,
  RiskAssessmentRepository,
  type IunoDatabase,
} from "@iuno/db";
import type { RequestHandler, Response } from "express";

import { PortfolioService, type PortfolioOperations } from "../portfolio/service.js";
import {
  FinancialBaselineService,
  type FinancialBaselineOperations,
} from "../profile/financial-baselines.js";
import {
  RiskAssessmentService,
  type RiskAssessmentOperations,
} from "../profile/risk-assessments.js";
import { GoalService, type GoalOperations } from "../goals/service.js";
import { ApiError } from "./errors.js";
import type { IdempotencyStore } from "./idempotency.js";
import { getSignedInUser } from "./session.js";

/** Everything here can only reach the data of one user. */
export type UserServices = {
  portfolio: PortfolioOperations;
  financialBaselines: FinancialBaselineOperations;
  riskAssessments: RiskAssessmentOperations;
  goals: GoalOperations;
  idempotencyStore: IdempotencyStore;
};

export type CreateUserServices = (userId: string) => UserServices;

export const createUserServices =
  (db: IunoDatabase): CreateUserServices =>
  (userId) => ({
    portfolio: new PortfolioService(new PortfolioRepository(db, userId)),
    financialBaselines: new FinancialBaselineService(new FinancialProfileRepository(db, userId)),
    riskAssessments: new RiskAssessmentService(
      new RiskAssessmentRepository(db, userId),
      new FinancialProfileRepository(db, userId),
    ),
    goals: new GoalService(
      new GoalRepository(db, userId),
      new RiskAssessmentRepository(db, userId),
    ),
    idempotencyStore: new IdempotencyRepository(db, userId),
  });

/** Routes get their services here, so none can choose another user. */
export function provideUserServices(create?: CreateUserServices): RequestHandler {
  return (_request, response, next) => {
    if (create === undefined) throw new ApiError(PROBLEM_CODES.serviceUnavailable);
    response.locals.userServices = create(getSignedInUser(response).id);
    next();
  };
}

export function getUserServices(response: Response): UserServices {
  return response.locals.userServices as UserServices;
}
