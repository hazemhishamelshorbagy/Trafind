/**
 * What: Registers the research routes.
 * Why: Keeps route paths separate from request-controller logic.
 */
import { Router } from "express";
import { getDiscovery } from "../controllers/research.controller.js";

const router = Router();

router.get("/discovery", getDiscovery);

export default router;
