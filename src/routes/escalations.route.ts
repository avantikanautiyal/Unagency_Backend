import { Router } from "express";
import {
  CreateEscalation,
  ListEscalations,
  UpdateEscalation,
} from "../controllers/escalations.controller";
import { VerifyRole } from "../middlewares/verifyUser.middleware";

const router = Router();
const STAFF = ["servicing", "resource", "admin", "superadmin"];

// Raised from CS Job Tracker, Resource Task Workspace and Admin QC.
router.post("/", VerifyRole(STAFF), CreateEscalation);
// Escalation Center list + counts.
router.get("/", VerifyRole(STAFF), ListEscalations);
// Assign / resolve.
router.patch("/:id", VerifyRole(["servicing", "admin", "superadmin"]), UpdateEscalation);

export default router;
