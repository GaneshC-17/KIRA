import { Router } from "express";
import { getCorridorStatusForCell } from "../services/corridorService.js";
import { isValidCellId } from "../utils/gridCell.js";
import { AppError } from "../utils/AppError.js";

const router = Router();

/**
 * Edge/CDN-cacheable endpoint for extreme crowd scale (e.g. 1M devices in 600m).
 * Cloudflare / CloudFront caches each cell response for 2s so origin sees ~1 req/cell/2s.
 */
router.get("/cell/:cellId", (req, res, next) => {
  const { cellId } = req.params;
  if (!isValidCellId(cellId)) {
    return next(
      new AppError(400, "INVALID_CELL_ID", "cellId must match format cell:<latIdx>_<lngIdx>")
    );
  }

  const activeAlert = getCorridorStatusForCell(cellId);
  res.setHeader("Cache-Control", "public, max-age=2, s-maxage=2");
  res.status(200).json({
    success: true,
    data: {
      cellId,
      active: Boolean(activeAlert),
      alert: activeAlert,
    },
  });
});

export default router;
