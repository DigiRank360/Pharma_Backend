const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const User = require('../models/User');
module.exports = async ({ app, origin, credentials, pid }) => {
    assert.match(User.db.name, /^rap_fixture_/);
    process.env.RAP_UPLOAD_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'rap-fixture-'));
    app.use('/api/admin/stock', require('../routes/stockRoutes'));
    app.use('/api/upload', require('../routes/uploadRoutes'));
    const probe = require('express')();
    delete process.env.FRONTEND_ORIGIN;
    delete process.env.ADMIN_ORIGIN;
    require('../middleware/origins')(probe);
    probe.use((_req, res) => res.sendStatus(200));
    app.use('/origin-test', probe);
    for (const [port, status] of [
        [5173, 403],
        [5174, 200],
        [5175, 403],
    ]) {
        const res = await fetch(origin + '/origin-test', {
            headers: { Origin: 'http://localhost:' + port, 'X-Admin-Session': '1' },
        });
        assert.equal(res.status, status);
        if (port === 5174) assert.equal(res.headers.get('access-control-allow-credentials'), 'true');
    }
    const preflight = await fetch(origin + '/origin-test', {
        method: 'OPTIONS',
        headers: {
            Origin: 'http://localhost:5174',
            'Access-Control-Request-Headers': 'x-admin-session',
            'Access-Control-Request-Method': 'POST',
        },
    });
    assert.equal(preflight.status, 204);
    assert.equal(
        (await fetch(origin + '/origin-test', { headers: { Origin: 'http://localhost:5173' } })).status,
        200,
    );
    const login = { name: 'Manager', email: 'manager@example.com', password: randomUUID() };
    const actor = await User.create({ ...login, isAdmin: true });
    let jar = {},
        checks = 5;
    async function request(method, route, body, status = 200, admin = true) {
        const multipart = body instanceof FormData;
        const r = await fetch(origin + '/api/' + route, {
            method,
            headers: {
                ...(admin && { 'X-Admin-Session': '1' }),
                ...(!multipart && { 'Content-Type': 'application/json' }),
                cookie: Object.values(jar).join('; '),
            },
            body: multipart ? body : JSON.stringify(body),
        });
        for (const cookie of r.headers.getSetCookie()) jar[cookie.split('=')[0]] = cookie.split(';')[0];
        const result = await r.json();
        assert.equal(
            r.status,
            status,
            method + ' ' + route + ' returned ' + r.status + ' ' + (result.message || ''),
        );
        checks++;
        return result;
    }
    const get = (p, s) => request('GET', p, undefined, s),
        customer = (p, s) => request('GET', p, undefined, s, false),
        post = (p, d, s) => request('POST', p, d, s),
        put = (p, d, s) => request('PUT', p, d, s),
        del = (p, s) => request('DELETE', p, undefined, s),
        buy = (p, d, s) => request('POST', p, d, s, false);
    await buy('users/login', credentials);
    await post('users/login', credentials, 403);
    await customer('products?scope=admin', 401);
    await customer('admin/users', 401);
    await post('users/login', login);
    const uid = (await customer('users/profile'))._id;
    assert.equal((await get('users/profile'))._id, actor.id);
    await put('users/profile', { name: 'Manager Updated' });
    for (const r of ['admin/dashboard', 'admin/orders/stats', 'admin/payments/stats', 'admin/payments'])
        await get(r);
    const users = await get('admin/users');
    assert(!users.some((x) => x.password || x.addresses || x.otp));
    await put('admin/users/' + actor.id + '/toggle', {}, 409);
    await del('admin/users/' + actor.id, 409);
    await del('admin/users/' + uid, 409);
    const extra = await User.create({ email: 'unused@example.com', name: 'Role test', password: randomUUID() });
    const role = 'admin/users/' + extra.id;
    assert((await put(role + '/toggle', { expectedAdmin: false })).isAdmin);
    await put(role + '/toggle', { expectedAdmin: false }, 409);
    await put(role + '/toggle', { expectedAdmin: true });
    await del(role);
    for (const multi of [false, true]) {
        const files = new FormData();
        files.append(
            multi ? 'images' : 'image',
            new Blob(
                [
                    Buffer.from(
                        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
                        'base64',
                    ),
                ],
                { type: 'image/png' },
            ),
            'test.png',
        );
        const r = await post(multi ? 'upload/multiple' : 'upload', files);
        assert((multi ? r.imageUrls[0] : r.imageUrl).startsWith('/uploads/'));
    }
    const invalid = new FormData();
    invalid.append('image', new Blob(['invalid'], { type: 'image/png' }), 'test.png');
    await post('upload', invalid, 400);
    const cat = await post('categories', { name: 'Admin category', imageUrl: '/image.png', isActive: false }, 201);
    const c = 'categories/' + cat._id;
    assert(!(await customer('categories')).some((x) => x._id === cat._id));
    await customer(c, 404);
    await get('categories?scope=admin');
    await get(c + '?scope=admin');
    await put(c, { isActive: true, name: 'Published' });
    const item = await post(
        'products',
        {
            name: 'Admin item',
            description: 'Test',
            price: 50,
            stock: 4,
            categoryId: cat._id,
            sku: randomUUID(),
            isActive: false,
            isTrending: true,
        },
        201,
    );
    const p = 'products/' + item._id;
    assert(!(await customer('products?active=false')).products.some((x) => x._id === item._id));
    assert(!(await customer('products/trending')).some((x) => x._id === item._id));
    await customer(p, 404);
    await get(p + '?scope=admin');
    await get('products?scope=admin&active=false');
    await put(p, { isActive: true });
    assert((await customer('products')).products.some((x) => x._id === item._id));
    await put(p, { price: 60 });
    assert.equal((await customer(p)).price, 60);
    await del(c, 409);
    await buy(p + '/reviews', { rating: 4, comment: 'Review test' }, 201);
    const [review] = await get(p + '/reviews?scope=admin');
    await del(p + '/reviews/' + review._id);
    assert.equal((await customer(p + '/reviews')).length, 0);
    const stock = 'admin/stock/' + item._id;
    await put(stock, { stock: -1 }, 400);
    await put(stock, { stock: 3.5 }, 400);
    await put(stock, { stock: 0, expectedStock: 4 });
    assert.equal((await customer(p)).inStock, false);
    assert((await get('admin/stock/low?threshold=0')).products.some((x) => x._id === item._id));
    await post(
        'admin/stock/bulk',
        {
            updates: [
                { productId: item._id, stock: 5, expectedStock: 0 },
                { productId: pid, stock: 10, expectedStock: 999 },
            ],
        },
        409,
    );
    assert.equal((await customer(p)).stock, 0);
    await post('admin/stock/bulk', { updates: [{ productId: item._id, stock: 5, expectedStock: 0 }] });
    await put(stock, { stock: 1, expectedStock: 0 }, 409);
    assert.equal((await customer(p)).stock, 5);
    const banner = await post(
        'banners',
        { title: 'Campaign', imageUrl: '/test.png', isActive: false, startDate: new Date(Date.now() - 1000) },
        201,
    );
    const b = 'banners/' + banner._id;
    await get('banners/admin');
    await get(b);
    await put(b, { title: 'Updated' });
    await put(b + '/toggle', {});
    assert((await customer('banners')).some((x) => x.title === 'Updated'));
    await put(b, { startDate: '2020-01-01', endDate: '2020-02-01' });
    assert(!(await customer('banners')).some((x) => x._id === banner._id));
    await del(b);
    const offer = await post(
        'offers',
        {
            title: 'Deal',
            code: 'DEAL',
            discountType: 'fixed',
            discountValue: 5,
            endDate: new Date(Date.now() + 86400000),
        },
        201,
    );
    const o = 'offers/' + offer._id;
    await get('offers/admin');
    await get(o);
    assert.equal((await buy('offers/validate', { code: 'DEAL', orderAmount: 100 })).discount, 5);
    await put(o, { isActive: false });
    await buy('offers/validate', { code: 'DEAL', orderAmount: 100 }, 400);
    await del(o);
    const payload = {
        orderItems: [{ product: item._id, qty: 1 }],
        shippingAddress: {
            name: 'Test',
            phone: '1234567890',
            country: 'India',
            city: 'City',
            address: 'Test',
            state: 'Region',
            postalCode: '100000',
        },
        totalPrice: 71,
    };
    const order = await buy('orders', payload, 201),
        key = 'orders/' + order._id;
    assert.equal((await get('admin/orders?status=Pending&search=' + order._id)).total, 1);
    await put(key + '/deliver', {}, 409);
    await put(key + '/status', { status: 'Delivered' }, 409);
    await put(key + '/process', {});
    assert.equal((await customer(key)).orderStatus, 'Processing');
    await put('shipping/' + order._id + '/ship', {}, 503);
    await post('shipping/bulk-ship', {}, 503);
    await put('shipping/' + order._id + '/manual-ship', { trackingNumber: 'FIXTURE', courierName: 'Test' });
    assert.equal((await customer('shipping/track/' + order._id)).trackingNumber, 'FIXTURE');
    await put(key + '/cancel', {}, 409);
    await put(key + '/deliver', {});
    assert.equal((await customer(key)).paymentStatus, 'Pending');
    const ret = await buy(
        'returns',
        {
            orderId: order._id,
            returnType: 'Return',
            returnItems: [{ product: item._id, quantity: 1 }],
            reason: 'Fixture',
        },
        201,
    );
    const rid = ret.return._id,
        r = 'returns/admin/' + rid;
    assert((await get('returns/admin/all')).returns.some((x) => x._id === rid));
    await get('returns/' + rid);
    await put(r + '/status', { status: 'Completed' }, 409);
    for (const status of ['Approved', 'PickupScheduled', 'Picked', 'Completed'])
        await put(r + '/status', { status, adminNotes: 'Internal', pickupDate: new Date() });
    await put(r + '/status', { status: 'Completed' }, 409);
    await put(r + '/refund', {}, 503);
    assert.equal((await customer('returns/' + rid)).adminNotes, undefined);
    assert.equal((await customer(p)).stock, 4);
    const second = await buy('orders', payload, 201);
    const secondPath = 'orders/' + second._id;
    await get(secondPath);
    await put(secondPath + '/status', { status: 'Processing' });
    await put(secondPath + '/ship', { trackingNumber: 'TEST2' });
    await get('shipping/track/' + second._id);
    await put(secondPath + '/status', { status: 'Delivered' });
    assert.equal((await customer(secondPath)).paymentStatus, 'Pending');
    const cancel = await buy('orders', payload, 201);
    await put('orders/' + cancel._id + '/cancel', {});
    await put('orders/' + cancel._id + '/cancel', {}, 409);
    assert.equal((await customer(p)).stock, 3);
    assert((await get('contact')).some((x) => x.email === credentials.email));
    assert((await get('newsletter')).some((x) => x.email === credentials.email));
    await del(p);
    await del(c);
    await post('users/logout', {});
    await get('users/profile', 401);
    assert.equal((await customer('users/profile'))._id, uid);
    console.log('Admin HTTP checks passed', checks);
    if (process.env.RAP_ADMIN_WEB) await require('./adminBrowser.cjs')({ app, origin, login, pid });
};
