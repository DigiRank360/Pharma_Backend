
const express = require('express');
const router = express.Router();
const {
    shipWithShiprocket,
    shipManually,
    getOrderTracking,
    bulkShipOrders
} = require('../controllers/shippingController');
const { protect, admin } = require('../middleware/authMiddleware');

const unavailable=(_req,res)=>res.status(503).json({message:'Carrier bookings unavailable'});
router.put('/:orderId/ship', protect, admin, unavailable);
router.put('/:orderId/manual-ship', protect, admin, shipManually);
router.post('/bulk-ship', protect, admin, unavailable);

// Authenticated owner or administrator only
router.get('/track/:orderId', protect,getOrderTracking);

module.exports = router;
