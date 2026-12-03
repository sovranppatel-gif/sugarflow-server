import { Router } from 'express';
import {
  bulkAssignShiftController,
  getCurrentShift,
  getHandoverQueueController,
  getShiftByIdController,
  getShiftEmployeesController,
  getShiftOverviewController,
  getShiftSummaryController,
  listShiftsController,
  updateShiftScheduleController,
} from '../controllers/shiftController.js';
import {
  requireAuth,
  requirePasswordChanged,
  requireRole,
} from '../middleware/authMiddleware.js';
import { verifyCsrfToken } from '../middleware/csrfMiddleware.js';
import { validateBody } from '../middleware/validateMiddleware.js';
import {
  bulkAssignShiftSchema,
  updateShiftScheduleSchema,
} from '../validators/shiftValidators.js';

const router = Router();

router.use(requireAuth, requirePasswordChanged);

// Static routes before dynamic /:id routes
router.get('/', listShiftsController);
router.get('/current', getCurrentShift);
router.get('/overview', requireRole('MASTER_ADMIN'), getShiftOverviewController);
router.get('/handover', getHandoverQueueController);

router.put(
  '/schedule',
  requireRole('MASTER_ADMIN'),
  verifyCsrfToken,
  validateBody(updateShiftScheduleSchema),
  updateShiftScheduleController
);
router.post(
  '/bulk-assign',
  requireRole('MASTER_ADMIN'),
  verifyCsrfToken,
  validateBody(bulkAssignShiftSchema),
  bulkAssignShiftController
);

router.get('/:id', getShiftByIdController);
router.get('/:id/employees', requireRole('MASTER_ADMIN'), getShiftEmployeesController);
router.get('/:id/summary', getShiftSummaryController);

export default router;
