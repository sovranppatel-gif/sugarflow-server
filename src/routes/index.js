import { Router } from 'express';
import authRoutes from './authRoutes.js';
import dashboardRoutes from './dashboardRoutes.js';
import healthRoutes from './healthRoutes.js';
import shiftRoutes from './shiftRoutes.js';
import employeeAdminRoutes from './employeeAdminRoutes.js';
import employeeSelfRoutes from './employeeSelfRoutes.js';
import farmerRoutes from './farmerRoutes.js';
import rateRoutes from './rateRoutes.js';
import weighmentRoutes from './weighmentRoutes.js';

const router = Router();

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/shifts', shiftRoutes);
router.use('/employees', employeeAdminRoutes);
router.use('/employee', employeeSelfRoutes);
router.use('/farmers', farmerRoutes);
router.use('/rates', rateRoutes);
router.use('/weighments', weighmentRoutes);

export default router;
