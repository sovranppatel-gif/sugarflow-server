import { Router } from 'express';
import { getAdminDashboard, getEmployeeDashboard } from '../controllers/dashboardController.js';
import {
  requireAuth,
  requirePasswordChanged,
  requireRole,
} from '../middleware/authMiddleware.js';

const router = Router();

router.get('/admin', requireAuth, requireRole('MASTER_ADMIN'), getAdminDashboard);
router.get(
  '/employee',
  requireAuth,
  requireRole('EMPLOYEE'),
  requirePasswordChanged,
  getEmployeeDashboard
);

export default router;
