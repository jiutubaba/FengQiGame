import { Router } from "express";
import { loadApiKey, requireApiPermission } from "../middleware/auth.js";
import { validate } from "../middleware/validation.js";
import {
  analyticsEventSchema,
  recordAnalyticsEvent,
} from "../services/analytics.js";
import { registerArchives } from "./game/archives.js";
import { registerReports } from "./game/reports.js";
import { registerLeaderboards } from "./game/leaderboards.js";
import { registerOperations } from "./game/operations.js";

const router = Router();
router.use(loadApiKey);

router.post(
  "/analytics/events",
  requireApiPermission("game.metrics.write"),
  validate(analyticsEventSchema),
  async (req, res) => {
    await recordAnalyticsEvent(req.apiKey.map_id, req.body);
    res.json({ success: true });
  },
);

registerArchives(router);
registerReports(router);
registerLeaderboards(router);
registerOperations(router);

export default router;
