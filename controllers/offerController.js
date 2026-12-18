const Offer = require('../models/Offer');

// @desc    Get active offers
// @route   GET /api/offers
// @access  Public
const getOffers = async (req, res) => {
    try {
        const now = new Date();
        const offers = await Offer.find({
            isActive: true,
            startDate: { $lte: now },
            endDate: { $gte: now },
        });

        res.json(offers.filter((o) => !o.usageLimit || o.usedCount < o.usageLimit));
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get all offers (Admin)
// @route   GET /api/admin/offers
// @access  Private/Admin
const getAllOffers = async (req, res) => {
    try {
        const offers = await Offer.find({}).sort({ createdAt: -1 });
        res.json(offers);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get single offer
// @route   GET /api/offers/:id
// @access  Private/Admin
const getOfferById = async (req, res) => {
    try {
        const offer = await Offer.findById(req.params.id);

        if (!offer) {
            return res.status(404).json({ message: 'Offer not found' });
        }

        res.json(offer);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Validate coupon code
// @route   POST /api/offers/validate
// @access  Public
async function quoteOffer(code, amount, session = null) {
    const invalid = (message) => {
        throw Object.assign(new Error(message), { status: 400 });
    };
    if (typeof code !== 'string' || !Number.isFinite(amount) || amount < 0) invalid('Invalid coupon input');
    const now = new Date();
    const offer = await Offer.findOne({
        code: code.trim().toUpperCase(),
        isActive: true,
        startDate: { $lte: now },
        endDate: { $gte: now },
    }).session(session);
    if (!offer || (offer.usageLimit && offer.usedCount >= offer.usageLimit)) invalid('Coupon unavailable');
    if (amount < offer.minOrderAmount) invalid('Minimum order amount not met');
    const raw =
        offer.discountType === 'percentage'
            ? Math.min((amount * offer.discountValue) / 100, offer.maxDiscount ?? Infinity)
            : offer.discountValue;
    return { offer, discount: Math.min(amount, Math.max(0, Math.round(raw))) };
}

const validateOffer = async (req, res) => {
    try {
        const { code, orderAmount } = req.body;

        const { offer, discount } = await quoteOffer(code, orderAmount);
        res.json({
            valid: true,
            offer: {
                code: offer.code,
                title: offer.title,
                discountType: offer.discountType,
                discountValue: offer.discountValue,
            },
            discount: Math.round(discount),
        });
    } catch (error) {
        res.status(error.status || 500).json({ message: error.message });
    }
};

// @desc    Create offer
// @route   POST /api/offers
// @access  Private/Admin
function validDates(data, prior = {}) {
    const start = new Date(data.startDate ?? prior.startDate ?? Date.now());
    const end = data.endDate === undefined ? prior.endDate : data.endDate;
    const merged = { ...(prior.toObject?.() || {}), ...data };
    if (
        !end ||
        !merged.code?.trim() ||
        !Number.isFinite(merged.discountValue) ||
        merged.discountValue <= 0 ||
        (merged.discountType === 'percentage' && merged.discountValue > 100) ||
        merged.minOrderAmount < 0 ||
        merged.maxDiscount < 0 ||
        (merged.usageLimit != null && (!Number.isSafeInteger(merged.usageLimit) || merged.usageLimit < 1))
    )
        return false;
    return (
        Number.isFinite(+start) &&
        (!end || new Date(end) >= start) &&
        (data.isActive === undefined || typeof data.isActive === 'boolean')
    );
}
const createOffer = async (req, res) => {
    if (!validDates(req.body)) return res.status(400).json({ message: 'Invalid date range' });
    try {
        const { title, code, discountType, discountValue, minOrderAmount, maxDiscount, endDate, usageLimit } =
            req.body;

        const offerExists = await Offer.findOne({ code: code.toUpperCase() });
        if (offerExists) {
            return res.status(400).json({ message: 'Coupon code already exists' });
        }

        const offer = await Offer.create({
            isActive: req.body.isActive ?? true,
            title,
            startDate: req.body.startDate || undefined,
            code: code.toUpperCase(),
            discountType,
            discountValue,
            minOrderAmount,
            maxDiscount,
            endDate,
            usageLimit,
        });

        res.status(201).json(offer);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update offer
// @route   PUT /api/offers/:id
// @access  Private/Admin
const updateOffer = async (req, res) => {
    try {
        const offer = await Offer.findById(req.params.id);

        if (!offer) {
            return res.status(404).json({ message: 'Offer not found' });
        }

        if (!validDates(req.body, offer)) return res.status(400).json({ message: 'Invalid date range' });
        if (req.body.code) offer.code = req.body.code.trim().toUpperCase();
        if (req.body.startDate) offer.startDate = req.body.startDate;
        offer.title = req.body.title || offer.title;
        offer.discountType = req.body.discountType || offer.discountType;
        offer.discountValue = req.body.discountValue !== undefined ? req.body.discountValue : offer.discountValue;
        offer.minOrderAmount =
            req.body.minOrderAmount !== undefined ? req.body.minOrderAmount : offer.minOrderAmount;
        offer.maxDiscount = req.body.maxDiscount !== undefined ? req.body.maxDiscount : offer.maxDiscount;
        offer.endDate = req.body.endDate || offer.endDate;
        offer.usageLimit = req.body.usageLimit !== undefined ? req.body.usageLimit : offer.usageLimit;
        offer.isActive = req.body.isActive !== undefined ? req.body.isActive : offer.isActive;

        const updatedOffer = await offer.save();
        res.json(updatedOffer);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Delete offer
// @route   DELETE /api/offers/:id
// @access  Private/Admin
const deleteOffer = async (req, res) => {
    try {
        const offer = await Offer.findById(req.params.id);

        if (!offer) {
            return res.status(404).json({ message: 'Offer not found' });
        }

        await offer.deleteOne();
        res.json({ message: 'Offer removed' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

module.exports = {
    getOffers,
    getAllOffers,
    getOfferById,
    validateOffer,
    createOffer,
    updateOffer,
    deleteOffer,
};

module.exports.quoteOffer = quoteOffer;
