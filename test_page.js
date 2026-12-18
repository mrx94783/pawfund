const puppeteer = require('puppeteer-core');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1400,1000']
  });
  const page = await browser.newPage();
  await page.setViewport({width: 1400, height: 1000, deviceScaleFactor: 1});
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto('http://127.0.0.1:8123/index.html', {waitUntil: 'networkidle0'});
  const out = {};
  out.footer = await page.$eval('#foot', e => e.textContent.slice(0, 110));
  out.initialAppeal = await page.$eval('#appeal', e => e.textContent);
  out.initialExp = await page.$eval('#exp', e => e.textContent);

  await page.evaluate(() => {
    document.getElementById('f_photo').value = '0.92';
    document.getElementById('f_age').value = '6';
    document.getElementById('f_breed').value = '0.80';
    document.getElementById('f_desc').value = '720';
    document.getElementById('f_city').value = '1';
    document.getElementById('f_urgent').checked = true;
    document.getElementById('f_vax').checked = true;
    document.getElementById('f_name').value = 'Kopi';
  });
  await page.click('#newPet button[type=submit]');
  await sleep(600);
  out.customVerdict = await page.$eval('#newVerdict', e => e.textContent.trim());
  out.customAsk = await page.$eval('#newAsk', e => e.textContent);
  out.petName = await page.$eval('#name', e => e.textContent);
  out.appealNow = await page.$eval('#appeal', e => e.textContent);
  out.expNow = await page.$eval('#exp', e => e.textContent);
  out.askLine = await page.$eval('#askLine', e => e.textContent);
  out.progressLine = await page.$eval('#progressLine', e => e.textContent);
  await page.screenshot({path: '/workspace/petfinder/test_custom.png'});

  await page.click('#donor');
  await page.type('#donor', 'Aisyah R.', {delay: 15});
  await page.click('#pay');
  await sleep(400);
  out.receipt = await page.$eval('#receipt', e => e.textContent.trim());
  out.receiptDisplay = await page.$eval('#receipt', e => getComputedStyle(e).display);
  await page.click('#pay');
  await sleep(300);
  out.dupAlert = await page.$eval('#payAlert', e => ({text: e.textContent, display: getComputedStyle(e).display}));
  await page.screenshot({path: '/workspace/petfinder/test_dup.png'});

  const rid = (out.receipt.match(/PF-[A-Z0-9]+-\d+-[0-9A-F]{6}/) || [''])[0];
  out.receiptId = rid;
  await page.type('#receiptCheck', rid);
  await page.click('#checkBtn');
  await sleep(200);
  out.verifyValid = await page.$eval('#checkOut', e => e.textContent);
  await page.evaluate(() => { document.getElementById('receiptCheck').value = ''; });
  const tampered = rid.slice(0, -1) + (rid.endsWith('A') ? 'B' : 'A');
  await page.type('#receiptCheck', tampered);
  await page.click('#checkBtn');
  await sleep(200);
  out.verifyInvalid = await page.$eval('#checkOut', e => e.textContent);
  await page.evaluate(() => { document.getElementById('receiptCheck').value = ''; });

  await page.select('#picker', '4');
  await sleep(300);
  out.sampleName = await page.$eval('#name', e => e.textContent);
  out.sampleAppeal = await page.$eval('#appeal', e => e.textContent);
  await page.click('#pay');
  await sleep(300);
  out.sampleReceipt = await page.$eval('#receipt', e => e.textContent.slice(0, 150));
  out.boardRows = await page.$$eval('#board tr', r => r.length);
  out.boardFirst = await page.$eval('#board tr', r => r.textContent.replace(/\s+/g, ' ').trim());
  out.boardLast = await page.$$eval('#board tr', r => r[r.length - 1].textContent.replace(/\s+/g, ' ').trim());
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(200);
  await page.screenshot({path: '/workspace/petfinder/test_full.png', fullPage: true});

  for (let i = 0; i < 25; i++) await page.click('#newPet button[type=submit]');
  await sleep(300);
  out.rateLimit = await page.$eval('#newAlert', e => ({text: e.textContent, display: getComputedStyle(e).display}));
  await page.evaluate(() => document.getElementById('newAlert').scrollIntoView({block: 'center'}));
  await page.screenshot({path: '/workspace/petfinder/test_rate.png'});
  out.errors = errors;
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})();
