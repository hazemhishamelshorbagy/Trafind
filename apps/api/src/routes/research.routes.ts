/**
 * What: Registers the research routes.
 * Why: Keeps route paths separate from request-controller logic.
 */
import { Router } from "express";
import { getDiscovery, getLina } from "../controllers/research.controller.js";

const router = Router();

router.get("/discovery", getDiscovery);
router.get("/lina", getLina);

export default router;
