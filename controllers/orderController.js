const asyncHandler = require('express-async-handler');
const Order = require('../models/Order');
const Product = require('../models/Product');

// @desc    Create new order
// @route   POST /api/orders
// @access  Private
const addOrderItems = async (req, res) => {
    try {
        const { orderItems: lines, shippingAddress, paymentMethod = 'COD', coupon, totalPrice } = req.body;
        const invalid = (message) => {
            throw Object.assign(new Error(message), { status: 400 });
        };
        if (
            req.body.cartId !== undefined &&
            (typeof req.body.cartId !== 'string' || !/^[a-f0-9]{24}$/.test(req.body.cartId))
        )
            invalid('Invalid cart');
        if (paymentMethod !== 'COD' || !Array.isArray(lines) || !lines.length || lines.length > 100)
            invalid('Select COD and valid items');
        if (
            !['name', 'phone', 'city', 'state', 'address', 'postalCode', 'country'].every(
                (k) =>
                    typeof shippingAddress?.[k] === 'string' &&
                    shippingAddress[k].trim() &&
                    shippingAddress[k].length <= 150,
            )
        )
            invalid('Invalid address');
        if (shippingAddress.country.trim().toLowerCase() !== 'india')
            invalid('International delivery unavailable');
        const quantities = new Map();
        for (const line of lines) {
            if (
                !Number.isSafeInteger(line?.qty) ||
                line.qty < 1 ||
                typeof line.product !== 'string' ||
                !/^[a-f0-9]{24}$/.test(line.product) ||
                quantities.has(line.product)
            )
                invalid('Invalid order item');
            quantities.set(line.product, line.qty);
        }
        const createdOrder = await Order.db.transaction(async (session) => {
            const orderItems = [];
            for (const [product, qty] of quantities) {
                const p = await Product.findOneAndUpdate(
                    { _id: product, isActive: true, isCODAvailable: { $ne: false }, stock: { $gte: qty } },
                    { $inc: { stock: -qty } },
                    { new: true, session },
                );
                if (!p || !Number.isFinite(p.price) || p.price < 0) invalid('Product unavailable for COD');
                if (!p.stock) await Product.updateOne({ _id: product }, { $set: { inStock: false } }, { session });
                orderItems.push({
                    product,
                    qty,
                    name: p.name,
                    image: p.images[0] || 'unavailable',
                    price: p.price,
                });
            }
            const itemsPrice = orderItems.reduce((n, i) => n + i.price * i.qty, 0);
            const taxPrice = Math.round(itemsPrice * 0.18);
            let savings = 0;
            if (coupon) {
                const { offer, discount } = await require('./offerController').quoteOffer(
                    coupon,
                    itemsPrice,
                    session,
                );
                savings = discount;
                offer.usedCount++;
                await offer.save({ session });
            }
            const due = itemsPrice + taxPrice - savings;
            if (totalPrice !== due) invalid('Total changed. Refresh cart and review.');
            const order = await new Order({
                user: req.user._id,
                orderItems,
                shippingAddress,
                paymentMethod,
                itemsPrice,
                taxPrice,
                shippingPrice: 0,
                totalPrice: due,
            }).save({ session });
            if (req.body.cartId) {
                const cart = await require('../models/Cart').findOneAndDelete(
                    { _id: req.body.cartId, user: req.user._id },
                    { session },
                );
                if (
                    !cart ||
                    cart.items.length !== lines.length ||
                    cart.items.some((i) => quantities.get(String(i.product)) !== i.quantity)
                )
                    invalid('Cart changed. Refresh and review.');
            }
            return order;
        });

        // Send order confirmation email (non-blocking, should not fail order)
        try {
            const { sendOrderConfirmation } = require('../utils/emailService');
            await sendOrderConfirmation(createdOrder, req.user.email);
        } catch (emailErr) {
            console.error('Email send failed (non-critical):', emailErr.message);
        }

        res.status(201).json(createdOrder);
    } catch (error) {
        res.status(error.status || 500).json({
            message: error.status ? error.message : 'Order could not be placed',
        });
    }
};

// @desc    Get logged in user orders
// @route   GET /api/orders/myorders?page=1&limit=10
// @access  Private
const getMyOrders = asyncHandler(async (req, res) => {
    const { page = 1, limit = 10 } = req.query;

    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;

    const orders = await Order.find({ user: req.user._id })
        .select('-paymentResult')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum);

    const totalOrders = await Order.countDocuments({ user: req.user._id });

    res.json({
        orders,
        page: pageNum,
        pages: Math.ceil(totalOrders / limitNum),
        total: totalOrders,
    });
});

// @desc    Get order by ID
// @route   GET /api/orders/:id
// @access  Private
const getOrderById = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id).select('-paymentResult').populate('user', 'name email');

        if (order) {
            if (!req.user.isAdmin && String(order.user?._id) !== String(req.user._id))
                return res.status(403).json({ message: 'Not authorized' });
            res.json(order);
        } else {
            res.status(404).json({ message: 'Order not found' });
        }
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update order to paid (After Razorpay verification)
// @route   PUT /api/orders/:id/pay
// @access  Private
const updateOrderToPaid = (_req, res) => res.status(403).json({ message: 'Verified settlement required' });

// Atomic predicates prevent stale admin screens reversing a cancellation.
async function moveOrder(req, res, target) {
    const from = { Processing: 'Pending', Shipped: 'Processing', Delivered: 'Shipped' }[target];
    if (target === 'Cancelled') return cancelOrder(req, res);
    if (!from || typeof from !== 'string') return res.status(400).json({ message: 'Invalid transition' });
    const set = { orderStatus: target };
    if (target === 'Shipped') {
        const { trackingNumber, courierName, courierPhone } = req.body || {};
        if (typeof trackingNumber !== 'string' || !trackingNumber.trim() || trackingNumber.length > 100)
            return res.status(400).json({ message: 'Enter a tracking number' });
        set.trackingNumber = trackingNumber.trim();
        set.courierDetails = { provider: 'Manual', courierName: courierName || 'Manual', courierPhone };
    }
    if (target === 'Delivered') Object.assign(set, { isDelivered: true, deliveredAt: new Date() });
    const filter = {
        _id: req.params.id || req.params.orderId,
        orderStatus: from,
        $or: [{ paymentMethod: 'COD', paymentStatus: 'Pending' }, { paymentStatus: 'Paid' }],
    };
    if (target === 'Shipped') filter['shippingAddress.country'] = /^India$/i;
    const order = await Order.findOneAndUpdate(
        filter,
        {
            $set: set,
            $push: {
                trackingUpdates: {
                    status: target,
                    timestamp: new Date(),
                    description: set.trackingNumber || target,
                },
            },
        },
        { new: true, runValidators: true },
    ).select('-paymentResult');
    if (!order) return res.status(409).json({ message: 'Check order state, payment and delivery region' });
    return req.params.orderId ? res.json({ message: 'Manually shipped', order }) : res.json(order);
}
const processOrder = (req, res) => moveOrder(req, res, 'Processing');
const shipOrder = (req, res) => moveOrder(req, res, 'Shipped');
const updateOrderToDelivered = (req, res) => moveOrder(req, res, 'Delivered');
const updateOrderStatusAdmin = (req, res) => moveOrder(req, res, req.body?.status);

// @desc    Cancel Order
// @route   PUT /api/orders/:id/cancel
// @access  Private
const cancelOrder = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id);

        if (order) {
            // Check if user owns order or is admin
            if (order.user.toString() !== req.user._id.toString() && !req.user.isAdmin) {
                res.status(401).json({ message: 'Not authorized' });
                return;
            }

            const updatedOrder = await Order.db.transaction(async (session) => {
                const result = await Order.findOneAndUpdate(
                    { _id: order._id, orderStatus: { $in: ['Pending', 'Processing'] }, paymentStatus: 'Pending' },
                    {
                        $set: {
                            orderStatus: 'Cancelled',
                            isCancelled: true,
                            cancelledAt: new Date(),
                            cancellationReason: req.body?.reason || 'Customer requested',
                        },
                    },
                    { new: true, session },
                );
                if (!result) return null;
                for (const item of result.orderItems)
                    await Product.updateOne(
                        { _id: item.product },
                        { $inc: { stock: item.qty }, $set: { inStock: true } },
                        { session },
                    );
                return result;
            });
            if (!updatedOrder) return res.status(409).json({ message: 'Order cannot be cancelled' });

            // Send cancellation notification email
            try {
                const { sendOrderStatusUpdate } = require('../utils/emailService');
                const User = require('../models/User');
                const user = await User.findById(order.user);
                if (user) {
                    await sendOrderStatusUpdate(updatedOrder, user.email);
                }
            } catch (emailError) {
                console.log('Email notification failed:', emailError.message);
            }

            res.json({
                message: 'Order cancelled successfully and stock restored',
                order: updatedOrder,
            });
        } else {
            res.status(404).json({ message: 'Order not found' });
        }
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

module.exports = {
    addOrderItems,
    getMyOrders,
    getOrderById,
    updateOrderToPaid,
    processOrder,
    shipOrder,
    updateOrderToDelivered,
    cancelOrder,
    updateOrderStatusAdmin,
};
