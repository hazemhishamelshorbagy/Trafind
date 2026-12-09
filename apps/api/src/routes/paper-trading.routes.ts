import { Router } from "express";
import {
  createPaperAccount,
  getPaperAccount,
  getPaperAccounts,
  getRecentPaperTrades,
  rearmPaperAccountRiskLock,
  updatePaperAccountStatus
} from "../controllers/paper-trading.controller.js";

const router = Router();

router.post("/accounts", createPaperAccount);
router.get("/accounts", getPaperAccounts);
router.get("/accounts/:id", getPaperAccount);
router.patch("/accounts/:id", updatePaperAccountStatus);
router.post("/accounts/:id/rearm-risk-lock", rearmPaperAccountRiskLock);
router.get("/trades", getRecentPaperTrades);
export default router;
