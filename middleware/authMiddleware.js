const jwt = require('jsonwebtoken');
const asyncHandler = require('express-async-handler'); // Need to install this or use try-catch
const User = require('../models/User');

const protect = async (req, res, next) => {
    let token;

    // Check for token in cookies first, then in headers
    const scoped = req.get('X-Admin-Session') === '1';
    if (scoped) token = req.cookies?.rapAdmin;
    else if (req.cookies && req.cookies.jwt) {
        token = req.cookies.jwt;
    } else if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
        token = req.headers.authorization.split(' ')[1];
    }

    if (token) {
        try {
            const secret = process.env.JWT_SECRET;
            if (!secret) throw new Error('JWT configuration required');

            const decoded = jwt.verify(token, secret);

            req.user = await User.findById(decoded.id).select('-password');

            if (!req.user || (scoped && !req.user.isAdmin))
                return res.status(401).json({ message: 'Session invalid' });
            next();
        } catch (error) {
            res.status(401);
            res.json({ message: 'Not authorized, token failed' });
        }
    } else {
        res.status(401);
        res.json({ message: 'Not authorized, no token' });
    }
};

const admin = (req, res, next) => {
    if (req.user && req.user.isAdmin) {
        next();
    } else {
        res.status(401);
        res.json({ message: 'Not authorized as an admin' });
    }
};

module.exports = { protect, admin };
