import { Router } from 'express';
import * as orderController from '../controllers/orderController';
import { authenticateToken, requireRoles } from '../middleware/authMiddleware';

const router = Router();

// All order routes require a valid session token and authorized roles
router.use(authenticateToken);
router.use(requireRoles('ADMIN', 'MACHINE', 'VENDEDOR', 'ENCARGADO_PLANTA'));

// Creation, deletion, edit and financial cost stats (restricted to ADMIN)
router.post('/', requireRoles('ADMIN'), orderController.createOrder);
router.delete('/:id', requireRoles('ADMIN'), orderController.deleteOrder);
router.put('/:id', requireRoles('ADMIN'), orderController.updateOrder);
router.get('/stats/costs', requireRoles('ADMIN'), orderController.getCostStats);
router.post('/:id/reopen', requireRoles('ADMIN'), orderController.reopenFinishedOrder);
router.post('/:id/stages/:stage/reopen', requireRoles('ADMIN'), orderController.reopenStage);

// Export and stats
router.get('/export-csv', requireRoles('ADMIN'), orderController.exportOrdersCSV);
router.get('/export-alegon/factura', requireRoles('ADMIN'), orderController.exportAlegonFacturaPalm);
router.get('/export-alegon/detalle', requireRoles('ADMIN'), orderController.exportAlegonDetallePalm);
router.get('/stats', orderController.getDashboardStats);
router.get('/', orderController.getAllOrders);
router.get('/:id', orderController.getOrderById);

// Stage and plant operations (strictly restricted to ADMIN, MACHINE and ENCARGADO_PLANTA - VENDEDOR has no access)
const plantRoles = requireRoles('ADMIN', 'MACHINE', 'ENCARGADO_PLANTA');
router.get('/:orderId/checklists', plantRoles, orderController.getChecklists);
router.post('/:orderId/checklists', plantRoles, orderController.saveChecklist);
router.get('/:orderId/quality-controls', plantRoles, orderController.getQualityControls);
router.post('/:orderId/quality-controls', plantRoles, orderController.saveQualityControl);
router.get('/:orderId/time-logs', plantRoles, orderController.getProcessTimeLogs);
router.post('/:orderId/time-logs', plantRoles, orderController.saveProcessTimeLog);
router.get('/:orderId/final-inspections', plantRoles, orderController.getFinalInspections);
router.post('/:orderId/final-inspections', plantRoles, orderController.saveFinalInspection);
router.post('/processes', plantRoles, orderController.createProcess);
router.post('/:id/stage-action', plantRoles, orderController.updateStageAction);
router.post('/:id/finalize', plantRoles, orderController.finalizeOrder);
router.post('/:id/consumptions', plantRoles, orderController.registerConsumptions);
router.patch('/:id/status', requireRoles('ADMIN', 'ENCARGADO_PLANTA'), orderController.changeStatus);

export default router;
