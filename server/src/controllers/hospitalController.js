import { z } from "zod";
import { asyncHandler } from "../utils/asyncHandler.js";
import { latSchema, lngSchema } from "../middleware/validate.js";
import { findNearestHospitals } from "../services/dispatchService.js";

export const nearestHospitalsSchema = z.object({
  query: z.object({
    lng: lngSchema,
    lat: latSchema,
    limit: z.coerce.number().int().min(1).max(20).optional().default(3),
  }),
});

export const getNearestHospitalsHandler = asyncHandler(async (req, res) => {
  const { lng, lat, limit } = req.query;
  const hospitals = await findNearestHospitals([lng, lat], limit);

  res.status(200).json({
    success: true,
    data: { hospitals },
  });
});
