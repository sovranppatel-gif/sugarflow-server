import { Router } from 'express';
import {
  checkDuplicateFarmerController,
  createFarmerController,
  createFarmerUpdateRequestController,
  exportFarmersController,
  getFarmerActivityController,
  getFarmerByIdController,
  getFarmerCardController,
  getFarmerLedgerController,
  getFarmerPaymentsController,
  getFarmerReceiptsController,
  getFarmerStatementController,
  getFarmerStatsController,
  getFarmerSummaryController,
  getFarmerTrolleysController,
  listFarmersController,
  listFarmerUpdateRequestsController,
  previewNextFarmerIdController,
  reviewFarmerUpdateRequestController,
  searchFarmersController,
  updateFarmerController,
  updateFarmerStatusController,
} from '../controllers/farmerController.js';
import {
  requireAuth,
  requirePasswordChanged,
  requireRole,
} from '../middleware/authMiddleware.js';
import { verifyCsrfToken } from '../middleware/csrfMiddleware.js';
import { validateBody } from '../middleware/validateMiddleware.js';
import {
  checkDuplicateSchema,
  createFarmerSchema,
  createFarmerUpdateRequestSchema,
  reviewFarmerApprovalSchema,
  updateFarmerSchema,
  updateFarmerStatusSchema,
} from '../validators/farmerValidators.js';

const router = Router();

router.use(requireAuth, requirePasswordChanged);

// Static routes MUST precede dynamic /:id routes
router.get('/stats', requireRole('MASTER_ADMIN'), getFarmerStatsController);
router.get('/next-id', previewNextFarmerIdController);
router.get('/search', searchFarmersController);
router.post('/check-duplicate', verifyCsrfToken, validateBody(checkDuplicateSchema), checkDuplicateFarmerController);
router.get('/export', requireRole('MASTER_ADMIN'), exportFarmersController);

router.get('/update-requests', requireRole('MASTER_ADMIN'), listFarmerUpdateRequestsController);
router.patch(
  '/update-requests/:requestId/review',
  requireRole('MASTER_ADMIN'),
  verifyCsrfToken,
  validateBody(reviewFarmerApprovalSchema),
  reviewFarmerUpdateRequestController
);

router.get('/', listFarmersController);
router.post('/', verifyCsrfToken, validateBody(createFarmerSchema), createFarmerController);

router.get('/:id', getFarmerByIdController);
router.patch(
  '/:id',
  requireRole('MASTER_ADMIN'),
  verifyCsrfToken,
  validateBody(updateFarmerSchema),
  updateFarmerController
);
router.patch(
  '/:id/status',
  requireRole('MASTER_ADMIN'),
  verifyCsrfToken,
  validateBody(updateFarmerStatusSchema),
  updateFarmerStatusController
);

router.get('/:id/summary', getFarmerSummaryController);
router.get('/:id/trolleys', getFarmerTrolleysController);
router.get('/:id/receipts', getFarmerReceiptsController);
router.get('/:id/payments', getFarmerPaymentsController);
router.get('/:id/ledger', getFarmerLedgerController);
router.get('/:id/activity', requireRole('MASTER_ADMIN'), getFarmerActivityController);
router.get('/:id/card', getFarmerCardController);
router.get('/:id/statement', getFarmerStatementController);

router.post(
  '/:id/update-request',
  verifyCsrfToken,
  validateBody(createFarmerUpdateRequestSchema),
  createFarmerUpdateRequestController
);

export default router;
