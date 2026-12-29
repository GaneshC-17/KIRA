import { Router } from "express";
import {
  getNearestHospitalsHandler,
  nearestHospitalsSchema,
} from "../controllers/hospitalController.js";
import { validate } from "../middleware/validate.js";

const router = Router();

router.get("/nearest", validate(nearestHospitalsSchema), getNearestHospitalsHandler);

export default router;
