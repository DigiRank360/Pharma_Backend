// Explicit opt-in, loopback only. Never load application env or a configured DB.
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const express = require('express');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const url = 'mongodb://127.0.0.1:27489/';
async function main() {
    assert.equal(process.env.RAP_TEST, '1');
    const seed = randomUUID().replaceAll('-', '');
    process.env.JWT_SECRET = randomUUID();
    process.env.NODE_ENV = 'test';
    delete process.env.EMAIL_USER;
    delete process.env.EMAIL_PASSWORD;
    const client = await mongoose.mongo.MongoClient.connect(
        url + '?directConnection=true&serverSelectionTimeoutMS=3000',
    );
    try {
        const admin = client.db('admin');
        const hello = await admin.command({ hello: 1 });
        assert.equal(hello.setName, 'rapTest', 'Expected initialized rapTest replica');
    } finally {
        await client.close();
    }
    await mongoose.connect(url + 'rap_fixture_' + seed + '?replicaSet=rapTest');
    const app = express();
    app.use(express.json(), require('cookie-parser')());
    for (const [path, name] of Object.entries({
        admin: 'admin',
        products: 'product',
        categories: 'category',
        users: 'user',
        cart: 'cart',
        wishlist: 'wishlist',
        banners: 'banner',
        orders: 'order',
        offers: 'offer',
        shipping: 'shipping',
        returns: 'return',
        contact: 'contact',
        newsletter: 'newsletter',
        webhooks: 'webhook',
    })) {
        app.use('/api/' + path, require('../routes/' + name + 'Routes'));
    }
    app.use(require('../middleware/errorMiddleware').errorHandler);
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
        const origin = 'http://127.0.0.1:' + server.address().port;
        const Product = require('../models/Product'),
            Order = require('../models/Order');
        const category = await require('../models/Category').create({ name: 'Fixture', imageUrl: '/test.png' });
        const product = await Product.create({
            sku: seed,
            name: 'Test item',
            description: 'Integration fixture',
            categoryId: category.id,
            categoryName: category.name,
            user: new mongoose.Types.ObjectId(),
            stock: 20,
            price: 100,
            isTrending: true,
        });
        await require('../models/Offer').create({
            code: 'SAVE',
            title: 'Savings',
            discountType: 'percentage',
            discountValue: 10,
            endDate: new Date(Date.now() + 86400000),
        });
        let cookies = {},
            count = 0;
        async function call(method, path, body, status = 200) {
            const r = await fetch(origin + '/api/' + path, {
                method,
                headers: { 'Content-Type': 'application/json', cookie: Object.values(cookies).join('; ') },
                body: JSON.stringify(body),
            });
            for (const cookie of r.headers.getSetCookie()) cookies[cookie.split('=')[0]] = cookie.split(';')[0];
            const data = await r.json();
            assert.equal(r.status, status, method + ' ' + path + ' ' + r.status + ' ' + (data.message || ''));
            count++;
            return data;
        }
        const get = (p, s) => call('GET', p, undefined, s),
            post = (p, d, s) => call('POST', p, d, s),
            put = (p, d, s) => call('PUT', p, d, s);
        const pid = product.id,
            detail = 'products/' + pid;
        for (const path of [
            'products?active=true',
            'products/trending',
            detail,
            detail + '/related',
            'categories',
            'categories/' + category.id,
            'banners',
            'offers',
        ])
            await get(path);
        await get('users/profile', 401);
        await post('users/send-otp', {}, 503);
        await post('webhooks/shiprocket', {}, 503);
        await post('cart', { productId: pid, quantity: -1 }, 400);
        const guest = await post('cart', { productId: pid, quantity: 1 }, 201);
        const item = 'cart/' + guest.items[0]._id;
        await put(item, { quantity: 21 }, 400);
        await put(item, { quantity: 2 });
        await call('DELETE', item);
        await post('cart', { productId: pid, quantity: 2 }, 201);
        const credentials = {
            name: 'Tester',
            email: 'fixture@example.com',
            password: randomUUID(),
            isAdmin: true,
        };
        assert.equal((await post('users', credentials, 201)).isAdmin, false);
        await post('users/login', credentials);
        await get('users/profile');
        await get('admin/dashboard', 401);
        await put('users/profile', { name: 'Customer' });
        const addr = {
            name: 'Fixture',
            street: 'Test',
            city: 'Test',
            state: 'Test',
            pincode: '100000',
            country: 'India',
            phone: '1000000000',
        };
        const [a] = await post('users/address', addr, 201);
        await get('users/addresses');
        await put('users/address/' + a._id, { ...addr, country: 'Nigeria' });
        await call('DELETE', 'users/address/' + a._id);
        assert.equal((await post('cart/merge', {})).total, 236);
        assert.equal((await get('cart')).itemCount, 2);
        await post('wishlist/toggle', { productId: pid });
        assert.equal((await get('wishlist')).products.length, 1);
        await post(detail + '/reviews', { rating: 5, comment: 'Fixture' }, 201);
        assert.equal((await get(detail + '/reviews')).length, 1);
        assert.equal((await get('products')).products[0].verifiedRating, 5);
        assert.equal((await post('offers/validate', { code: 'SAVE', orderAmount: 200 })).discount, 20);
        const body = {
            orderItems: [{ product: pid, qty: 2, price: 1 }],
            shippingAddress: { ...addr, address: addr.street, postalCode: addr.pincode },
            coupon: 'SAVE',
            totalPrice: 216,
        };
        await post('orders', { ...body, totalPrice: 1 }, 400);
        assert.equal((await Product.findById(pid)).stock, 20);
        const cartId = (await get('cart'))._id;
        const order = await post('orders', { ...body, cartId }, 201);
        await post('orders', { ...body, cartId }, 400);
        assert.equal((await get('cart')).itemCount, 0);
        assert.equal(order.paymentStatus, 'Pending');
        assert.equal(order.orderItems[0].price, 100);
        await get('orders/myorders');
        const path = 'orders/' + order._id;
        await get(path);
        await put(path + '/pay', {}, 403);
        await get('shipping/track/' + order._id);
        await put(path + '/cancel', {});
        await put(path + '/cancel', {}, 409);
        assert.equal((await Product.findById(pid)).stock, 20);
        await call('DELETE', 'cart/clear');
        const delivered = await post('orders', body, 201);
        await Order.updateOne(
            { _id: delivered._id },
            { isDelivered: true, orderStatus: 'Delivered', deliveredAt: new Date() },
        );
        const ret = await post(
            'returns',
            {
                orderId: delivered._id,
                reason: 'Fixture',
                returnType: 'Return',
                returnItems: [{ product: pid, quantity: 1 }],
            },
            201,
        );
        const returnPath = 'returns/' + ret.return._id;
        await get('returns/myreturns');
        await get(returnPath);
        await put(returnPath + '/cancel', {});
        await post('contact', { name: 'Test', email: credentials.email, message: 'Test enquiry' }, 201);
        await post('newsletter/subscribe', { email: credentials.email }, 201);
        await post('users/logout', {});
        await get('users/profile', 401);
        const other = { ...credentials, email: 'other@example.com' };
        await post('users', other, 201);
        await post('users/login', other);
        await get(path, 403);
        await get('shipping/track/' + order._id, 404);
        await get(returnPath, 401);
        console.log('API checks passed', count);
        if(process.env.RAP_ADMIN_TEST==='1')await require('./admin.cjs')({app,origin,credentials,pid,category});
        if (process.env.RAP_BROWSER === '1') await require('./browser.cjs')({ app, origin, credentials, pid });
    } finally {
        server.close();
        server.closeAllConnections();
    }
}
if (process.env.RAP_TEST === '1')
    main()
        .catch((e) => {
            console.error(e.message, e.stack.split('\n').slice(2, 4));
            process.exitCode = 1;
        })
        .finally(() => mongoose.disconnect())
        .then(() => process.exit(process.exitCode || 0));
