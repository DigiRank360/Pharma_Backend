const assert = require('node:assert/strict');
module.exports = async ({ app, origin, credentials, pid }) => {
    const puppeteer = require('puppeteer-core');
    const root = process.env.RAP_WEB_ROOT;
    app.use(require('express').static(root));
    app.use((req, res) => res.sendFile(root + '/index.html'));
    const browser = await puppeteer.launch({
        executablePath: process.env.CHROME_PATH,
        headless: true,
        args: ['--disable-background-networking', '--disable-sync', '--no-first-run'],
    });
    try {
        const p = await browser.newPage();
        p.setDefaultTimeout(12000);
        await p.setRequestInterception(true);
        p.on('request', (r) =>
            r.url().startsWith(origin + '/') || r.url().startsWith('data:') ? r.continue() : r.abort(),
        );
        p.on('response', (r) => {
            if (r.status() >= 400) console.log(r.status(), new URL(r.url()).pathname);
        });
        const errors = [];
        p.on('pageerror', (e) => errors.push(e.message));
        const wait = (t) =>
            p.waitForFunction((t) => document.body.innerText.toLowerCase().includes(t.toLowerCase()), {}, t);
        const go = async (path, t) => {
            console.log(path);
            await p.goto(origin + path);
            await wait(t);
            const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            assert(overflow <= 2, 'Horizontal overflow on ' + path);
        };
        const click = async (t) => {
            await wait(t);
            assert(
                await p.evaluate((t) => {
                    const b = [...document.querySelectorAll('button,a')].find(
                        (b) => b.innerText.toLowerCase().includes(t) && b.offsetWidth && !b.disabled,
                    );
                    if (!b) return false;
                    b.click();
                    return true;
                }, t),
                t,
            );
        };
        await p.setViewport({ width: 1360, height: 900 });
        await go('/', 'Test item');
        await go('/categories', 'Fixture');
        await go('/catalogue', 'Test item');
        await go('/products/' + pid, 'Test item');
        await click('add to cart');
        await wait('cart updated');
        await go('/checkout', 'Test item');
        await click('continue to delivery');
        await p.waitForSelector('[name=email]');
        await p.type('[name=email]', credentials.email);
        await p.type('[name=password]', credentials.password);
        await p.click('.auth-form button');
        await wait('saved addresses');
        await p.waitForSelector('input[name=street]');
        for (const [k, v] of Object.entries({
            name: 'Test',
            phone: '1111111111',
            street: 'Street',
            city: 'City',
            state: 'State',
            pincode: '100000',
        }))
            await p.type('input[name=' + k + ']', v);
        await p.$eval('[name=country]', (el) => el.select());
        await p.type('[name=country]', 'India');
        await click('save address');
        await click('deliver here');
        await wait('place order');
        await click('place order');
        await wait('order received');
        await click('track order');
        await wait('tracking number unavailable');
        await p.setViewport({ width: 390, height: 844, isMobile: true });
        for (const [url, t] of [
            ['/account', 'saved addresses'],
            ['/orders', 'view details'],
            ['/returns', 'returns'],
            ['/catalogue?wishlist=1', 'Test item'],
            ['/contact', 'send message'],
            ['/', 'Test item'],
            ['/products/' + pid, 'fixture'],
            ['/checkout', 'empty'],
        ])
            await go(url, t);
        await go('/contact', 'send message');
        await p.type('[name=name]', 'Browser test');
        await p.type('[name=email]', 'browser@example.com');
        await p.type('[name=message]', 'Browser enquiry');
        await click('send message');
        await wait('message was received');
        await p.type('[name=email]', 'browser@example.com');
        await click('subscribe');
        await wait('subscription confirmed');
        await go('/services/pharma', 'Medicines');
        await go('/join-us/partnership', 'partnership');
        await p.setViewport({ width: 768, height: 1024 });
        await go('/catalogue', 'Test item');
        await go('/account', 'saved addresses');
        assert.deepEqual(errors, []);
        console.log('Browser flow passed');
    } finally {
        await browser.close();
    }
};
