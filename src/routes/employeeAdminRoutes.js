import { Router } from 'express';
import {
  assignEmployeeShiftController,
  createEmployeeController,
  exportEmployeesController,
  getEmployeeActivityController,
  getEmployeeApprovalRequestsController,
  getEmployeeByIdController,
  getEmployeeEntriesController,
  getEmployeeShiftHistoryController,
  getEmployeeStatsController,
  listEmployeesController,
  previewNextEmployeeController,
  resetEmployeePasswordController,
  updateEmployeeController,
  updateEmployeeStatusController,
} from '../controllers/employeeController.js';
import { requireAuth, requireRole } from '../middleware/authMiddleware.js';
import { verifyCsrfToken } from '../middleware/csrfMiddleware.js';
import { validateBody } from '../middleware/validateMiddleware.js';
import {
  assignEmployeeShiftSchema,
  createEmployeeSchema,
  resetEmployeePasswordSchema,
  updateEmployeeSchema,
  updateEmployeeStatusSchema,
} from '../validators/employeeValidators.js';

const router = Router();

router.use(requireAuth, requireRole('MASTER_ADMIN'));

// Static routes MUST precede dynamic /:id routes
router.get('/stats', getEmployeeStatsController);
router.get('/next-id', previewNextEmployeeController);
router.get('/export', exportEmployeesController);

router.get('/', listEmployeesController);
router.post('/', verifyCsrfToken, validateBody(createEmployeeSchema), createEmployeeController);

router.get('/:id', getEmployeeByIdController);
router.patch('/:id', verifyCsrfToken, validateBody(updateEmployeeSchema), updateEmployeeController);
router.patch(
  '/:id/status',
  verifyCsrfToken,
  validateBody(updateEmployeeStatusSchema),
  updateEmployeeStatusController
);
router.post(
  '/:id/reset-password',
  verifyCsrfToken,
  validateBody(resetEmployeePasswordSchema),
  resetEmployeePasswordController
);
router.patch(
  '/:id/shift',
  verifyCsrfToken,
  validateBody(assignEmployeeShiftSchema),
  assignEmployeeShiftController
);
router.get('/:id/entries', getEmployeeEntriesController);
router.get('/:id/shift-history', getEmployeeShiftHistoryController);
router.get('/:id/activity', getEmployeeActivityController);
router.get('/:id/approval-requests', getEmployeeApprovalRequestsController);

export default router;
