import { Router } from 'express';
import {
  adminLogin,
  changePassword,
  employeeLogin,
  getMe,
  logout,
} from '../controllers/authController.js';
import { optionalAuth, requireAuth } from '../middleware/authMiddleware.js';
import { verifyCsrfIfAuthenticated, verifyCsrfToken } from '../middleware/csrfMiddleware.js';
import { loginRateLimiter } from '../middleware/rateLimitMiddleware.js';
import { validateBody } from '../middleware/validateMiddleware.js';
import {
  adminLoginSchema,
  changePasswordSchema,
  employeeLoginSchema,
} from '../validators/authValidators.js';

const router = Router();

router.post('/admin/login', loginRateLimiter, validateBody(adminLoginSchema), adminLogin);
router.post('/employee/login', loginRateLimiter, validateBody(employeeLoginSchema), employeeLogin);
router.get('/me', requireAuth, getMe);
router.post('/logout', optionalAuth, verifyCsrfIfAuthenticated, logout);
router.post('/change-password', requireAuth, verifyCsrfToken, validateBody(changePasswordSchema), changePassword);

export default router;
