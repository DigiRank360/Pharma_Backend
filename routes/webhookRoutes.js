
const express = require('express');
const router = express.Router();
const {

    testStatusUpdate
} = require('../controllers/webhookController');
const { protect, admin } = require('../middleware/authMiddleware');

// No authenticated provider callback has been configured.
router.post('/shiprocket',(_req,res)=>res.status(503).json({message:'Webhook verification unavailable'}));

// Test webhook (admin only)
router.post('/test-update', protect, admin, testStatusUpdate);

module.exports = router;
