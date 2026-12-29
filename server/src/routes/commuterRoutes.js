import { Router } from "express";
import {
  updateCommuterLocationHandler,
  updateCommuterLocationSchema,
} from "../controllers/commuterController.js";
import { validate } from "../middleware/validate.js";

const router = Router();

router.post("/location", validate(updateCommuterLocationSchema), updateCommuterLocationHandler);

export default router;
