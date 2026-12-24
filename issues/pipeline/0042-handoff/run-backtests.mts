const W="/Users/rakesharunachalam/Documents/projects/personal/nse-analysis/web/app/";
const { SCREENS, hasMarketCapLimit } = await import(W+"screens.ts"); const { runBacktest } = await import(W+"backtest.ts");
const { parseBacktestSettings } = await import(W+"backtestSettings.ts"); const D = await import(W+"data.server.ts");
const { writeFileSync } = await import("node:fs");
const [,, start, only, out] = process.argv; const db=D.getDb(); const days=(await D.factorDays(db)).reverse(); const res:any={};
for (const s of SCREENS) { if (only && only!=="all" && s.slug!==only) continue;
 const mc=hasMarketCapLimit(s)?(await D.firstMarketCapDay(db))??undefined:undefined;
 const q=new URLSearchParams(start&&start!=="default"?{start}:{}); const p=parseBacktestSettings(q,days,mc)!;
 if(!p.settings){console.log(s.name,p.errors);continue}
 const t=performance.now(); const b=await runBacktest(D.backtestMarket(db,s),p.settings,days,await D.benchmarkCloses(db,days[days.indexOf(p.settings.startDay)-1],p.settings.endDay));
 res[s.slug]=b; const f=(x:any)=>x==null?"–":x.toFixed(1);
 console.log(`${s.name} | from ${b.days[0]} | ${f(b.returnPct)}% | nifty ${f(b.benchmarkReturnPct)}% | worst ${f(b.worstFallPct)}% | trades ${b.tradeCount} | profit ${f(b.profitableSalesPct)}% | ${((performance.now()-t)/1000).toFixed(2)}s | stopped ${(JSON.stringify(b).match(/stopped trading/g)??[]).length}`);}
if(out) writeFileSync(out,JSON.stringify(res)); await db.end?.(); process.exit(0);
