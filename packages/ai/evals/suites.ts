import { ASSISTANT } from "./assistant/suite.js";
import { EXPLANATION } from "./explanation/suite.js";
import type { BaseCase, BaseData, Suite } from "./suite.js";

/** Runs the same for each task of a model. They differ too much in what goes in and out to be in a list. */
export const forEachSuite = async <Result>(run: <Case extends BaseCase, Data extends BaseData, Output>(suite: Suite<Case, Data, Output>) => Promise<Result>): Promise<Result[]> =>
  [await run(EXPLANATION), await run(ASSISTANT)];
