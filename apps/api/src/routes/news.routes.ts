/**
 * What: Registers the news route.
 * Why: Keeps route paths separate from request-controller logic.
 */
import { Router } from "express";
import { getNews } from "../controllers/news.controller.js";

const router = Router();

router.get("/", getNews);

export default router;
