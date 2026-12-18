const Cart = require('../models/Cart');
const Product = require('../models/Product');

// Robust cart lookup: try user first, then sessionId as fallback
// This ensures we ALWAYS find the cart regardless of auth state
const findCart = async (req, sessionId, populate = true) => {
    let cart = null;

    // Try user cart first
    if (req.user) {
        cart = await Cart.findOne({ user: req.user._id });
    }

    if (!req.user && sessionId) cart = await Cart.findOne({ sessionId, user: { $exists: false } });

    if (cart && populate) {
        await cart.populate({path:'items.product',match:{isActive:true},select:'name images price stock'});
    }

    return cart;
};

// Find or create cart
const findOrCreateCart = async (req, sessionId) => {
    let cart = await findCart(req, sessionId, false);

    if (!cart) {
        if (req.user) {
            cart = new Cart({ user: req.user._id, items: [], expiresAt: null });
        } else if (sessionId) {
            cart = new Cart({ sessionId, items: [] });
        }
    }

    return cart;
};

// Build standardized response with all totals calculated
const buildCartResponse = (cart) => {
    if (!cart || !cart.items || cart.items.length === 0) {
        return { items: [], itemCount: 0, subtotal: 0, discount: 0, shipping: 0, tax: 0, total: 0 };
    }

    const items = cart.items.filter(item=>item.product).map((item) => {
        const product = item.product;
        const price = product?.price ?? item.price;
        const lineTotal = price * item.quantity;
        return {
            _id: item._id,
            product: product || { _id: item.product, name: item.name, images: [item.image], price: item.price },
            stock: product?.stock ?? null,
            quantity: item.quantity,
            price: price,
            lineTotal: lineTotal,
        };
    });

    const subtotal = items.reduce((sum, i) => sum + i.lineTotal, 0);
    const itemCount = items.reduce((count, i) => count + i.quantity, 0);
    const shipping = 0;
    const tax = Math.round(subtotal * 0.18);
    const total = subtotal + shipping + tax;

    return { _id: cart._id, items, itemCount, subtotal, discount: 0, shipping, tax, total };
};

const getSessionId = (req) => {
    const id = req.cookies?.guestCart || req.body?.sessionId || req.query?.sessionId;
    return typeof id === 'string' && /^[a-zA-Z0-9_-]{20,128}$/.test(id) ? id : null;
};

const getCart = async (req, res) => {
    try {
        const sessionId = getSessionId(req);
        if (!req.user && !sessionId) return res.json(buildCartResponse(null));

        const cart = await findCart(req, sessionId);
        res.json(buildCartResponse(cart));
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// POST /api/cart/add
const addToCart = async (req, res) => {
    try {
        const { productId, quantity = 1 } = req.body;
        if (!Number.isSafeInteger(quantity) || quantity < 1)
            return res.status(400).json({ message: 'Invalid quantity' });
        let sessionId = getSessionId(req);
        if (!req.user && !sessionId) {
            sessionId = require('crypto').randomUUID();
            res.cookie('guestCart', sessionId, {
                httpOnly: true,
                sameSite: 'strict',
                secure: process.env.NODE_ENV === 'production',
                maxAge: 604800000,
            });
        }

        const product = await Product.findById(productId);
        if (!product || product.isActive === false) return res.status(404).json({ message: 'Product not found' });
        if (!req.user && !sessionId) return res.status(400).json({ message: 'Login or session required' });

        let cart = await findOrCreateCart(req, sessionId);

        const existingItem = cart.items.find((item) => item.product.toString() === productId);
        const requestedQuantity = (existingItem?.quantity || 0) + (quantity || 1);
        if (requestedQuantity > product.stock) {
            return res.status(400).json({
                message: `Only ${product.stock} unit(s) of ${product.name} available`,
            });
        }

        if (existingItem) {
            existingItem.quantity = requestedQuantity;
        } else {
            cart.items.push({
                product: productId,
                quantity: quantity || 1,
                price: product.price,
                name: product.name,
                image: product.images?.[0] || '',
            });
        }

        await cart.save();
        await cart.populate({path:'items.product',match:{isActive:true},select:'name images price stock'});
        res.status(201).json(buildCartResponse(cart));
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// PUT /api/cart/:itemId
const updateCartItem = async (req, res) => {
    try {
        const { itemId } = req.params;
        const { quantity } = req.body;
        const sessionId = getSessionId(req);

        if (!Number.isSafeInteger(quantity) || quantity < 1)
            return res.status(400).json({ message: 'Quantity must be at least 1' });

        const cart = await findCart(req, sessionId, false);
        if (!cart) return res.status(404).json({ message: 'Cart not found' });

        const item = cart.items.id(itemId);
        if (!item) return res.status(404).json({ message: 'Item not found in cart' });

        const product = await Product.findById(item.product);
        if (!product || product.isActive === false) return res.status(404).json({ message: 'Product not found' });
        if (quantity > product.stock) {
            return res.status(400).json({
                message: `Only ${product.stock} unit(s) of ${product.name} available`,
            });
        }

        item.quantity = quantity;
        await cart.save();
        await cart.populate({path:'items.product',match:{isActive:true},select:'name images price stock'});
        res.json(buildCartResponse(cart));
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// DELETE /api/cart/:itemId
const removeFromCart = async (req, res) => {
    try {
        const { itemId } = req.params;
        const sessionId = getSessionId(req);

        const cart = await findCart(req, sessionId, false);
        if (!cart) return res.json(buildCartResponse(null));

        cart.items = cart.items.filter((item) => item._id.toString() !== itemId);
        await cart.save();
        await cart.populate({path:'items.product',match:{isActive:true},select:'name images price stock'});
        res.json(buildCartResponse(cart));
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// DELETE /api/cart/clear
const clearCart = async (req, res) => {
    try {
        const sessionId = getSessionId(req);
        const cart = await findCart(req, sessionId, false);
        if (cart) {
            cart.items = [];
            await cart.save();
        }
        res.json(buildCartResponse(null));
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// POST /api/cart/merge (requires login)
const mergeCart = async (req, res) => {
    try {
        const sessionId = getSessionId(req);

        let userCart = await Cart.findOne({ user: req.user._id });
        if (!userCart) {
            userCart = new Cart({ user: req.user._id, items: [], expiresAt: null });
        }

        // Merge guest cart items if exists
        if (sessionId) {
            const guestCart = await Cart.findOne({ sessionId, user: { $exists: false } });
            if (guestCart && guestCart.items.length > 0) {
                for (const guestItem of guestCart.items) {
                    const existing = userCart.items.find(
                        (item) => item.product.toString() === guestItem.product.toString(),
                    );
                    const stock = await Product.findById(guestItem.product);
                    if (!stock?.isActive || stock.stock < 1) continue;
                    if (existing) {
                        existing.quantity = Math.min(stock.stock, existing.quantity + guestItem.quantity);
                    } else {
                        guestItem.quantity = Math.min(stock.stock, guestItem.quantity);
                        userCart.items.push(guestItem);
                    }
                }
            }
        }

        userCart.expiresAt = null;
        await userCart.save();
        if (sessionId) {
            await Cart.deleteOne({ sessionId, user: { $exists: false } });
            res.clearCookie('guestCart');
        }
        await userCart.populate({path:'items.product',match:{isActive:true},select:'name images price stock'});
        res.json(buildCartResponse(userCart));
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

module.exports = { getCart, addToCart, updateCartItem, removeFromCart, clearCart, mergeCart };
