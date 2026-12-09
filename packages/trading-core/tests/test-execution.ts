import { simulateExecution } from "../src/backtesting/execution-simulator.js";

const result = simulateExecution(
  "SELL",
  100,
  0.001,
  5,
  0.001
);

console.log("Execution Result:", result);