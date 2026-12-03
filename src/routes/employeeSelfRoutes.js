import { Router } from 'express';
import {
  getSelfEntriesController,
  getSelfProfileController,
  getSelfRequestsController,
  getSelfShiftSummaryController,
} from '../controllers/employeeController.js';
import {
  requireAuth,
  requirePasswordChanged,
  requireRole,
} from '../middleware/authMiddleware.js';

const router = Router();

router.use(requireAuth, requireRole('EMPLOYEE'));

// Profile remains accessible even when mustChangePassword is true
router.get('/profile', getSelfProfileController);

// Operational self-service endpoints require password change completion first
router.get('/shift-summary', requirePasswordChanged, getSelfShiftSummaryController);
router.get('/my-entries', requirePasswordChanged, getSelfEntriesController);
router.get('/my-requests', requirePasswordChanged, getSelfRequestsController);

export default router;
