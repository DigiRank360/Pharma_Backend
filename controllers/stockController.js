const Product = require('../models/Product');

// @desc    Get low stock products
// @route   GET /api/admin/stock/low?threshold=10
// @access  Private/Admin
const getLowStockProducts = async (req, res) => {
    try {
        const threshold = Number(req.query.threshold ?? 10);
        if (!Number.isSafeInteger(threshold) || threshold < 0)
            return res.status(400).json({ message: 'Invalid threshold' });

        const lowStockProducts = await Product.find({
            stock: { $lte: threshold },
        }).sort({ stock: 1 });

        res.json({
            threshold,
            count: lowStockProducts.length,
            products: lowStockProducts,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update product stock
// @route   PUT /api/admin/stock/:id
// @access  Private/Admin
const valid = ({ productId, stock, expectedStock } = {}) =>
    typeof productId === 'string' &&
    /^[a-f0-9]{24}$/.test(productId) &&
    Number.isSafeInteger(stock) &&
    stock >= 0 &&
    (expectedStock === undefined || Number.isSafeInteger(expectedStock));
async function adjust({ productId, stock, expectedStock }, session) {
    const product = await Product.findOneAndUpdate(
        { _id: productId, ...(expectedStock === undefined ? {} : { stock: expectedStock }) },
        { $set: { stock, inStock: stock > 0 } },
        { new: true, session },
    );
    if (!product) throw Object.assign(new Error('Inventory changed. Refresh before saving.'), { status: 409 });
    return product;
}
const updateStock = async (req, res) => {
    const update = { ...req.body, productId: req.params.id };
    if (!valid(update)) return res.status(400).json({ message: 'Invalid stock' });
    try {
        res.json(await adjust(update, null));
    } catch (e) {
        res.status(e.status || 500).json({ message: e.message });
    }
};
const bulkUpdateStock = async (req, res) => {
    const list = req.body.updates;
    if (
        !Array.isArray(list) ||
        !list.length ||
        list.length > 100 ||
        !list.every((x) => x && valid(x)) ||
        new Set(list.map((x) => x.productId)).size !== list.length
    )
        return res.status(400).json({ message: 'Invalid stock updates' });
    try {
        const results = await Product.db.transaction(async (session) => {
            const changed = [];
            for (const item of list) changed.push(await adjust(item, session));
            return changed;
        });
        res.json({ message: 'Stock saved', results });
    } catch (e) {
        res.status(e.status || 500).json({ message: e.message });
    }
};

module.exports = {
    getLowStockProducts,
    updateStock,
    bulkUpdateStock,
};
