/**
 * What: Registers market-data routes under the market API prefix.
 * Why: Keeps route paths separate from request-controller logic.
 */
import { Router } from "express";
import { getCandles, getCarryReport, getDataStatus, getMarketReport } from "../controllers/market.controller.js";

const router = Router();

router.get("/candles", getCandles);
router.get("/data-status", getDataStatus);
router.get("/report", getMarketReport);
router.get("/carry", getCarryReport);

export default router;