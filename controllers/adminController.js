const Order = require('../models/Order');
const Payment = require('../models/Payment');
const User = require('../models/User');
const Product = require('../models/Product');
const mongoose = require('mongoose');

// @desc    Get dashboard stats
// @route   GET /api/admin/dashboard
// @access  Private/Admin
const getDashboardStats = async (req, res) => {
    try {
        // Total orders
        const totalOrders = await Order.countDocuments();

        // Orders by status
        const ordersByStatus = await Order.aggregate([{ $group: { _id: '$orderStatus', count: { $sum: 1 } } }]);

        // Total revenue
        const revenueData = await Order.aggregate([
            { $match: { paymentStatus: 'Paid' } },
            { $group: { _id: null, total: { $sum: '$totalPrice' } } },
        ]);

        // Recent orders
        const recentOrders = await Order.find({})
            .select('-paymentResult')
            .populate('user', 'name email')
            .sort({ createdAt: -1 })
            .limit(10);

        // Total users
        const totalUsers = await User.countDocuments({ isAdmin: { $ne: true } });
        const totalCategories = await require('../models/Category').countDocuments();
        const totalProducts = await Product.countDocuments();

        // New Users this month
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        const newUsers = await User.countDocuments({ isAdmin: { $ne: true }, createdAt: { $gte: thirtyDaysAgo } });

        // Low stock products
        const outOfStockProducts = await Product.countDocuments({ stock: { $lte: 0 } });
        const lowStockProducts = await Product.countDocuments({ stock: { $gt: 0, $lte: 10 } });

        // Top Products by Revenue
        const topProducts = await Order.aggregate([
            { $match: { paymentStatus: 'Paid' } },
            { $unwind: '$orderItems' },
            {
                $group: {
                    _id: '$orderItems.product',
                    name: { $first: '$orderItems.name' },
                    sales: { $sum: '$orderItems.qty' },
                    revenue: { $sum: { $multiply: ['$orderItems.price', '$orderItems.qty'] } },
                },
            },
            { $sort: { revenue: -1 } },
            { $limit: 4 },
            {
                $project: {
                    _id: 1,
                    name: 1,
                    sales: 1,
                    revenue: 1,
                },
            },
        ]);

        res.json({
            totalOrders,
            ordersByStatus,
            totalRevenue: revenueData[0]?.total || 0,
            recentOrders,
            totalUsers,
            newUsers,
            totalProducts,
            totalCategories,
            outOfStockProducts,
            lowStockProducts,
            topProducts,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get all orders
// @route   GET /api/admin/orders?page=1&limit=20
// @access  Private/Admin
const getAllOrders = async (req, res) => {
    try {
        const { page = 1, limit = 20 } = req.query;

        const pageNum = parseInt(page);
        const limitNum = parseInt(limit);
        const skip = (pageNum - 1) * limitNum;

        const filter = {};
        if (req.query.status) filter.orderStatus = String(req.query.status);
        if (req.query.search) {
            const term = String(req.query.search).trim().slice(0, 100);
            const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            filter.$or = [
                { 'shippingAddress.name': re },
                { trackingNumber: re },
                { user: { $in: await User.find({ $or: [{ email: re }, { name: re }] }).distinct('_id') } },
            ];
            if (mongoose.isObjectIdOrHexString(term)) filter.$or.push({ _id: term });
        }
        const orders = await Order.find(filter)
            .select('-paymentResult')
            .populate('user', 'name email')
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limitNum);

        const totalOrders = await Order.countDocuments(filter);

        res.json({
            orders,
            page: pageNum,
            pages: Math.ceil(totalOrders / limitNum),
            total: totalOrders,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get order statistics
// @route   GET /api/admin/orders/stats
// @access  Private/Admin
const getOrderStats = async (req, res) => {
    try {
        // Orders by status
        const byStatus = await Order.aggregate([
            { $group: { _id: '$orderStatus', count: { $sum: 1 }, total: { $sum: '$totalPrice' } } },
        ]);

        // Orders by payment method
        const byPaymentMethod = await Order.aggregate([
            { $group: { _id: '$paymentMethod', count: { $sum: 1 }, total: { $sum: '$totalPrice' } } },
        ]);

        // Daily orders (last 30 days)
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        const dailyOrders = await Order.aggregate([
            { $match: { createdAt: { $gte: thirtyDaysAgo } } },
            {
                $group: {
                    _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
                    count: { $sum: 1 },
                    revenue: { $sum: '$totalPrice' },
                },
            },
            { $sort: { _id: 1 } },
        ]);

        res.json({
            byStatus,
            byPaymentMethod,
            dailyOrders,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get all payments
// @route   GET /api/admin/payments
// @access  Private/Admin
const getAllPayments = async (req, res) => {
    try {
        const payments = await Payment.find({})
            .select('orderId amount createdAt status')
            .populate('orderId', 'paymentMethod paymentStatus')
            .sort({ createdAt: -1 });

        res.json(payments);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get payment statistics
// @route   GET /api/admin/payments/stats
// @access  Private/Admin
const getPaymentStats = async (req, res) => {
    try {
        // Payments by status
        const byStatus = await Payment.aggregate([
            { $group: { _id: '$status', count: { $sum: 1 }, total: { $sum: '$amount' } } },
        ]);

        // Total paid amount
        const totalPaid = await Payment.aggregate([
            { $match: { status: 'Paid' } },
            { $group: { _id: null, total: { $sum: '$amount' } } },
        ]);

        res.json({
            byStatus,
            totalPaid: totalPaid[0]?.total || 0,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get all users
// @route   GET /api/admin/users
// @access  Private/Admin
const getAllUsers = async (req, res) => {
    try {
        const users = await User.find({}).select('name email isAdmin createdAt').sort({ createdAt: -1 });
        res.json(users);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Toggle user admin status
// @route   PUT /api/admin/users/:id/toggle
// @access  Private/Admin
// Both role operations touch the acting administrator to serialize conflicting demotions.
function manageUser(remove) {
    return async (req, res) => {
        const id = req.params.id;
        if (String(req.user._id) === id) return res.status(409).json({ message: 'Cannot modify your own access' });
        const result = await User.db.transaction(async (session) => {
            const actor = await User.updateOne(
                { _id: req.user._id, isAdmin: true },
                { $currentDate: { updatedAt: true } },
                { session, timestamps: false },
            );
            if (!actor.matchedCount) return { error: 'Administrator access required' };
            const user = await User.findById(id).session(session);
            if (!user) return { error: 'User unavailable' };
            if (user.isAdmin && (await User.countDocuments({ isAdmin: true }).session(session)) <= 1)
                return { error: 'Last administrator protected' };
            if (remove) {
                if (user.isAdmin) return { error: 'Remove administrator privileges first' };
                for (const model of [Order, Product, require('../models/Return'), require('../models/Review')]) {
                    if (await model.exists({ user: id }).session(session))
                        return { error: 'User has related records' };
                }
                await user.deleteOne({ session });
                return { message: 'User removed' };
            }
            if (req.body?.expectedAdmin !== undefined && req.body.expectedAdmin !== user.isAdmin)
                return { error: 'Role changed. Refresh first' };
            user.isAdmin = !user.isAdmin;
            await user.save({ session });
            return { _id: user._id, name: user.name, isAdmin: user.isAdmin };
        });
        if (result.error) return res.status(409).json({ message: result.error });
        res.json(result);
    };
}
const toggleUserAdmin = manageUser(false);
const deleteUser = manageUser(true);

module.exports = {
    getDashboardStats,
    getAllOrders,
    getOrderStats,
    getAllPayments,
    getPaymentStats,
    getAllUsers,
    toggleUserAdmin,
    deleteUser,
};
