const cors = require('cors');
module.exports = function origins(app) {
    const dev = process.env.NODE_ENV !== 'production';
    const admin = process.env.ADMIN_ORIGIN || (dev ? 'http://localhost:5174' : null);
    const allowed = new Set(
        [admin, process.env.FRONTEND_ORIGIN || (dev ? 'http://localhost:5173' : null)].filter(Boolean),
    );
    app.use((req, res, next) => {
        const origin = req.get('Origin');
        if (origin && (!allowed.has(origin) || (req.get('X-Admin-Session') === '1' && origin !== admin)))
            return res.status(403).json({ message: 'Origin not allowed' });
        next();
    });
    app.use(cors({ origin: true, credentials: true }));
};
