import { z } from "zod";
import { CommuterPresence } from "../models/CommuterPresence.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { toGeoJsonPoint } from "../utils/geoUtils.js";
import { latSchema, lngSchema } from "../middleware/validate.js";

export const updateCommuterLocationSchema = z.object({
  body: z.object({
    socketId: z.string().trim().min(1).max(128),
    lng: lngSchema,
    lat: latSchema,
  }),
});

export const updateCommuterLocationHandler = asyncHandler(async (req, res) => {
  const { socketId, lng, lat } = req.body;

  const presence = await CommuterPresence.findOneAndUpdate(
    { socketId },
    {
      $set: {
        location: toGeoJsonPoint(lng, lat),
        updatedAt: new Date(),
      },
    },
    { upsert: true, new: true, runValidators: true }
  );

  res.status(200).json({
    success: true,
    data: { presence },
  });
});
