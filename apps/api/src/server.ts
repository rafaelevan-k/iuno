import {
  loadEnvironmentFileIfPresent,
  readApiConfig,
} from "@iuno/config";

import { createApp } from "./app.js";

loadEnvironmentFileIfPresent(new URL("../../../.env", import.meta.url));

const config = readApiConfig();

createApp({ config }).listen(config.port);
