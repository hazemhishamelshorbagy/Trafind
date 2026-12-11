import { Router } from "express";
import {
  createPaperAccount,
  getPaperAccount,
  getPaperAccounts,
  getRecentPaperTrades,
  rearmPaperAccountRiskLock,
  updatePaperAccountStatus
} from "../controllers/paper-trading.controller.js";
import { getPortfolios } from "../controllers/portfolio.controller.js";
import { getSkippedOrders, pauseAll, updatePortfolioStatus } from "../controllers/safety.controller.js";

const router = Router();

router.post("/accounts", createPaperAccount);
router.get("/accounts", getPaperAccounts);
router.get("/accounts/:id", getPaperAccount);
router.patch("/accounts/:id", updatePaperAccountStatus);
router.post("/accounts/:id/rearm-risk-lock", rearmPaperAccountRiskLock);
router.get("/trades", getRecentPaperTrades);
router.get("/portfolios", getPortfolios);
router.patch("/portfolios/:id", updatePortfolioStatus);
router.get("/skipped", getSkippedOrders);
router.post("/pause-all", pauseAll);
export default router;
