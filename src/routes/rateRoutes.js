import { Router } from 'express';
import {
  createRateConfigController,
  getCurrentRateController,
  listRateConfigsController,
} from '../controllers/rateController.js';
import {
  requireAuth,
  requirePasswordChanged,
  requireRole,
} from '../middleware/authMiddleware.js';
import { verifyCsrfToken } from '../middleware/csrfMiddleware.js';
import { validateBody } from '../middleware/validateMiddleware.js';
import { createRateSchema } from '../validators/rateValidators.js';

const router = Router();

router.use(requireAuth, requirePasswordChanged);

router.get('/current', getCurrentRateController);
router.get('/', listRateConfigsController);
router.post(
  '/',
  requireRole('MASTER_ADMIN'),
  verifyCsrfToken,
  validateBody(createRateSchema),
  createRateConfigController
);

export default router;
