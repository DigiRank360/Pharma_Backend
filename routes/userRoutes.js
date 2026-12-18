
const express = require('express');
const router = express.Router();
const {
    authUser,
    registerUser,
    getUserProfile,
    updateUserProfile,
    addUserAddress,
    getUserAddresses,
    updateUserAddress,
    deleteUserAddress,
    sendOTP,
    verifyOTP,
    forgotPassword,
    logoutUser
} = require('../controllers/userController');
const { protect } = require('../middleware/authMiddleware');

const {authLimiter}=require('../middleware/rateLimitMiddleware');
router.post('/',authLimiter,registerUser);
router.post('/login', authLimiter,authUser);
router.post('/logout', logoutUser);
router.post('/send-otp', sendOTP);
router.post('/verify-otp', verifyOTP);
router.post('/forgot-password', forgotPassword);
router.route('/profile')
    .get(protect, getUserProfile)
    .put(protect, updateUserProfile);
router.route('/addresses').get(protect, getUserAddresses);
router.route('/address').post(protect, addUserAddress);
router.route('/address/:addressId')
    .put(protect, updateUserAddress)
    .delete(protect, deleteUserAddress);

module.exports = router;
