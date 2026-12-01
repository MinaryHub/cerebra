const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
(async () => {
  const [, , svgFile, size, out, scaleArg] = process.argv;
  const b = await chromium.launch();
  const s = Number(size);
  const p = await b.newPage({ viewport: { width: s, height: s }, deviceScaleFactor: Number(scaleArg || 1) });
  const data = fs.readFileSync(path.resolve(svgFile), 'utf8');
  await p.setContent(`<html><body style="margin:0;background:transparent">${data.replace('<svg ', `<svg width="${s}" height="${s}" `)}</body></html>`);
  await p.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width: s, height: s } });
  await b.close();
})();
