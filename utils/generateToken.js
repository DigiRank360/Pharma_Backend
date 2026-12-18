
const jwt = require('jsonwebtoken');

const generateToken = (id) => {
    const secret = process.env.JWT_SECRET || 'laptopwale_dev_secret';
    if (!process.env.JWT_SECRET) {
        console.warn('Warning: JWT_SECRET not set. Using fallback secret. Set JWT_SECRET in production.');
    }
    return jwt.sign({ id }, secret, {
        expiresIn: '30d',
    });
};

module.exports = generateToken;
