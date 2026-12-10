/**
 * What: Starts the Express API process on the configured address and port.
 * Why: Provides the runtime entry point used by development and production scripts.
 */
import { env } from "./config/env.js";
import app from "./app.js";

app.listen(env.PORT, env.HOST, (error) => {
  // Express passes listen failures, such as a port in use, to this callback.
  if (error) {
    throw error;
  }
  console.log(`Trafind API running on ${env.HOST}:${env.PORT}`);
  if (!env.API_AUTH_TOKEN) {
    console.warn("API_AUTH_TOKEN is not set; any program on this computer can use the API");
  }
});
