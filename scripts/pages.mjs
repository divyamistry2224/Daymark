import {readFileSync,writeFileSync,mkdirSync,copyFileSync,readdirSync} from 'node:fs';
const out='dist/pages/';
mkdirSync(out+'assets',{recursive:true});
const read=f=>readFileSync(f,'utf8');
const save=(f,v)=>writeFileSync(out+f,v);
const app='https://daymark.divyamistry2224-642.workers.dev';
const {checked,series}=JSON.parse(read('economic.json'));
save('catalog.json',JSON.stringify({series}));
for(const f of ['mark.svg','series.js','home.css',...readdirSync('assets').filter(f=>/\.(woff2|txt)$/.test(f)).map(f=>'assets/'+f)]) copyFileSync(f,out+f);
save('theme.css',read('theme.css').replaceAll('url(/assets/','url(./assets/'));
save('index.html',read('home.html')
 .replaceAll('href="/workspace','href="'+app+'/workspace')
 .replaceAll('href="/?demo','href="'+app+'/?demo')
 .replace('href="/source.zip" download>Download source','href="https://github.com/divyamistry2224/Daymark">Source code')
 .replaceAll('href="/','href="./').replaceAll('src="/','src="./')
 .replace('href="'+app+'/workspace" class="button mainAction">Start planning','href="#data" class="button mainAction">Explore forecasts')
 .replace('Operations planning</div>','Operations planning · Snapshot '+checked.slice(0,10)+'</div>')
 .replace('Loading the latest release','Loading the snapshot')
 .replace('Open forecast lab','Open full workspace')
 .replace('12 reported months in Daymark’s snapshot.', '12 reported months and a three-month forecast. This preview runs here. The full workspace opens on Cloudflare.'));
save('home.js',read('home.js').replace('"/api/catalog"','"./catalog.json"')
 .replace('"/workspace?', '"'+app+'/workspace?').replace('href="/#data"', 'href="./#data"')
 .replace('    node("lab").href', '    const projection = forecast(series[id]);\n    node("lab").href')
 .replace(' <small>${provider}', ' <h3>Three-month forecast</h3>${projection.path.map((v,i)=>\'<div class="range"><span>\'+month(shiftMonth(rows.at(-1)[0],i+1))+\'</span><strong>\'+format(v)+\' \'+unit+\'</strong></div>\').join("")}<small>${projection.leaderboard[0].name} · Lowest mean absolute error in historical testing</small><br> <small>${provider}'));
