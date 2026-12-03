import { Router } from 'express';
import {
  checkVehiclePendingController,
  completeWeighmentController,
  createLoadedWeightController,
  exportReceiptsController,
  getActiveRateForWeighmentController,
  getCompletedReceiptController,
  getLoadedSlipController,
  getWeighmentActivityController,
  getWeighmentDetailsController,
  getWeighmentStatsController,
  listAllReceiptsController,
  listPendingWeighmentsController,
  searchWeighmentsController,
} from '../controllers/weighmentController.js';
import {
  requireAuth,
  requirePasswordChanged,
  requireRole,
} from '../middleware/authMiddleware.js';
import { verifyCsrfToken } from '../middleware/csrfMiddleware.js';
import { validateBody } from '../middleware/validateMiddleware.js';
import {
  completeWeighmentSchema,
  loadedWeightSchema,
} from '../validators/weighmentValidators.js';

const router = Router();

router.use(requireAuth, requirePasswordChanged);

// Static routes MUST precede dynamic /:id routes
router.get('/stats', getWeighmentStatsController);
router.get('/active-rate', getActiveRateForWeighmentController);
router.get('/check-vehicle', checkVehiclePendingController);
router.get('/pending', listPendingWeighmentsController);
router.get('/search', searchWeighmentsController);
router.get('/export', requireRole('MASTER_ADMIN'), exportReceiptsController);
router.post(
  '/loaded',
  verifyCsrfToken,
  validateBody(loadedWeightSchema),
  createLoadedWeightController
);

router.get('/', listAllReceiptsController);
router.post(
  '/:id/complete',
  verifyCsrfToken,
  validateBody(completeWeighmentSchema),
  completeWeighmentController
);
router.get('/:id/loaded-slip', getLoadedSlipController);
router.get('/:id/receipt', getCompletedReceiptController);
router.get('/:id/activity', getWeighmentActivityController);
router.get('/:id', getWeighmentDetailsController);

export default router;
