const assert = require('node:assert/strict');
module.exports = async ({ app, origin, login, pid }) => {
    const root = process.env.RAP_ADMIN_WEB;
    app.use(require('express').static(root));
    app.use((req, res) => res.sendFile(root + '/index.html'));
    const browser = await require('puppeteer-core').launch({
        headless: true,
        executablePath: process.env.CHROME_PATH,
        args: ['--disable-background-networking', '--no-first-run'],
    });
    try {
        const page = await browser.newPage(),
            errors = [];
        page.setDefaultTimeout(12000);
        await page.setRequestInterception(true);
        page.on('request', (r) =>
            r.url().startsWith(origin + '/') || r.url().startsWith('data:') ? r.continue() : r.abort(),
        );
        page.on('pageerror', (e) => {
            console.log(e.message.slice(0, 90));
            errors.push(e.message);
        });
        page.on('response', (r) => {
            if (r.status() >= 400 && r.status() !== 401) errors.push(new URL(r.url()).pathname);
        });
        page.on('dialog', (d) => d.accept());
        const wait = (text) =>
            page.waitForFunction((t) => document.body.innerText.toLowerCase().includes(t.toLowerCase()), {}, text);
        await page.setViewport({ width: 1366, height: 860 });
        await page.goto(origin + '/inventory');
        await page.waitForSelector('#email');
        await page.type('#email', login.email);
        await page.type('#password', login.password);
        await page.click('button[type=submit]');
        await wait('Dashboard Overview');
        assert(!(await page.evaluate(() => localStorage.getItem('adminToken'))));
        await page.reload();
        await wait('Dashboard Overview');
        const go = async (route, text) => {
            console.log('Checking', route);
            await page.goto(origin + route);
            await wait(text);
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            if (overflow > 3) console.log('overflow', route, overflow);
        };
        for (const [route, text] of [
            ['/products', 'Test item'],
            ['/products/create', 'SKU'],
            ['/products/edit/' + pid, 'Product reviews'],
            ['/categories', 'Fixture'],
            ['/categories/create', 'Category name'],
            ['/banners/create', 'Banner'],
            ['/offers', 'SAVE'],
            ['/offers/create', 'Coupon'],
            ['/orders', 'Customer'],
            ['/reports', 'Analytics'],
            ['/shipping', 'Manual dispatch'],
            ['/users', 'fixture@example.com'],
            ['/returns', 'Details'],
            ['/settings', 'Administrator profile'],
        ])
            await go(route, text);
        await go('/products/edit/' + pid, 'Product reviews');
        await page.waitForFunction(() => document.querySelector('#price')?.value === '100');
        await page.$eval('#price', (el) => el.select());
        await page.type('#price', '125');
        assert.equal(await page.$eval('#isCODAvailable', (el) => el.checked), true, 'initial COD flag');
        const hit = await page.$eval('#isCODAvailable', (el) => {
            el.scrollIntoView({ block: 'center', behavior: 'instant' });
            const b = el.getBoundingClientRect();
            return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.id;
        });
        assert.equal(hit, 'isCODAvailable', 'COD hit target');
        await page.click('#isCODAvailable');
        assert.equal(await page.$eval('#isCODAvailable', (el) => el.checked), false, 'COD checkbox interaction');
        await page.evaluate(() =>
            [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Save changes').click(),
        );
        await page.waitForFunction(() => location.pathname === '/products');
        const updated = await page.evaluate(async (id) => (await fetch('/api/products/' + id)).json(), pid);
        assert.equal(updated.price, 125);
        assert.equal(updated.isCODAvailable, false, 'saved COD value');
        await go('/products/edit/' + pid, 'Product reviews');
        await page.waitForFunction(() => document.querySelector('#price')?.value === '125');
        assert.equal(await page.$eval('#isCODAvailable', (el) => el.checked), false, 'reopened COD form');
        await page.setViewport({ width: 390, height: 844, isMobile: true });
        await go('/inventory', 'Stock levels');
        await page.click('main button');
        await wait('Test item');
        await go('/payments', 'Recorded payments');
        await go('/contact', 'Test enquiry');
        await go('/newsletter', 'fixture@example.com');
        await page.setViewport({ width: 768, height: 1024 });
        await go('/dashboard', 'Payment records');
        await page.click('header button[aria-haspopup="menu"]');
        await page.waitForSelector('[role=menuitem]');
        await page.evaluate(() =>
            [...document.querySelectorAll('[role=menuitem]')]
                .find((el) => el.innerText.includes('Logout'))
                .click(),
        );
        await page.waitForSelector('#email');
        assert.deepEqual(errors, []);
        console.log('Admin browser checks passed');
    } finally {
        await browser.close();
    }
};
