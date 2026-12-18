const mongoose = require('mongoose');

const cartSchema = mongoose.Schema({
    // For logged-in users
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },

    // For guest users
    sessionId: {
        type: String
    },

    items: [{
        product: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Product',
            required: true
        },
        quantity: {
            type: Number,
            required: true,
            min: 1,
            default: 1
        },
        price: {
            type: Number,
            required: true
        },
        name: String,
        image: String
    }],

    // Existing cart expiration configuration
    expiresAt: {
        type: Date,
        default: () => new Date(
            Date.now() + 7 * 24 * 60 * 60 * 1000
        ),
        index: { expires: 0 }
    }
}, {
    timestamps: true
});

// One cart per registered user
cartSchema.index(
    { user: 1 },
    { unique: true, sparse: true }
);

// One cart per guest session
cartSchema.index(
    { sessionId: 1 },
    { unique: true, sparse: true }
);

module.exports = mongoose.model('Cart', cartSchema);