const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');

const OUT = '/workspace/petfinder/video2';
fs.rmSync(OUT, {recursive: true, force: true});
fs.mkdirSync(OUT, {recursive: true});

const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars',
           '--window-size=1600,900', '--force-device-scale-factor=1']
  });
  const page = await browser.newPage();
  await page.setViewport({width: 1600, height: 900, deviceScaleFactor: 1});

  const client = await page.target().createCDPSession();
  const frames = [];
  client.on('Page.screencastFrame', async f => {
    frames.push({ts: f.metadata.timestamp, data: f.data});
    try { await client.send('Page.screencastFrameAck', {sessionId: f.sessionId}); } catch (e) {}
  });

  await page.goto('https://mrx94783.github.io/pawfund/?v=demo2', {waitUntil: 'networkidle2', timeout: 60000});
  await client.send('Page.startScreencast', {format: 'jpeg', quality: 92, everyNthFrame: 1});
  await sleep(7000);

  // fill the fresh-pet form, one field at a time, slowly enough to read
  const setVal = async (sel, val) => {
    await page.click(sel, {clickCount: 3});
    await page.type(sel, String(val), {delay: 60});
  };
  await setVal('#f_photo', '0.92'); await sleep(900);
  await setVal('#f_age', '6'); await sleep(900);
  await setVal('#f_breed', '0.80'); await sleep(900);
  await setVal('#f_desc', '720'); await sleep(900);
  await page.select('#f_city', '1'); await sleep(900);
  await page.click('#f_urgent'); await sleep(600);
  await setVal('#f_name', 'Kopi'); await sleep(1200);

  await page.click('#newPet button[type=submit]');
  await sleep(3000);
  await page.evaluate(() => document.getElementById('newResult').scrollIntoView({block: 'center'}));
  await sleep(9000);

  // sponsor flow with the freshly scored pet
  await page.evaluate(() => document.getElementById('pay').scrollIntoView({block: 'center'}));
  await sleep(2000);
  await page.click('#donor');
  await page.type('#donor', 'Nurul H.', {delay: 90});
  await sleep(1500);
  await page.click('#pay');
  await sleep(6000);

  // receipt check
  const rid = await page.evaluate(() => {
    const m = document.getElementById('receipt').textContent.match(/PF-[A-Z0-9]+-\d+-[0-9A-F]{6}/);
    return m ? m[0] : '';
  });
  await page.evaluate(() => document.getElementById('receiptCheck').scrollIntoView({block: 'center'}));
  await sleep(2000);
  await page.click('#receiptCheck');
  await page.type('#receiptCheck', rid, {delay: 45});
  await sleep(800);
  await page.click('#checkBtn');
  await sleep(7000);

  // dashboard
  await page.evaluate(() => document.querySelector('#board').scrollIntoView({block: 'center'}));
  await sleep(8000);

  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(6000);

  await client.send('Page.stopScreencast').catch(() => {});
  await sleep(500);

  frames.forEach((f, i) => {
    fs.writeFileSync(path.join(OUT, `f${String(i).padStart(5, '0')}.jpg`), Buffer.from(f.data, 'base64'));
  });
  const t0 = frames.length ? frames[0].ts : 0;
  const lines = frames.map((f, i) => {
    const next = frames[i + 1] ? frames[i + 1].ts : f.ts + 0.1;
    const dur = Math.max(0.02, next - f.ts);
    return `file 'f${String(i).padStart(5, '0')}.jpg'\nduration ${dur.toFixed(3)}`;
  });
  lines.push(`file 'f${String(frames.length - 1).padStart(5, '0')}.jpg'`);
  fs.writeFileSync(path.join(OUT, 'list.txt'), lines.join('\n') + '\n');
  console.log(JSON.stringify({frames: frames.length, span: (frames[frames.length - 1].ts - t0).toFixed(1), rid}));
  await browser.close();
})();
