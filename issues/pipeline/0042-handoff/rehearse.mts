const P="/Users/rakesharunachalam/Documents/projects/personal/nse-analysis/pipeline/";
const { connect } = await import(P+"src/db.ts"); const { load } = await import(P+"src/load.ts"); const { build } = await import(P+"src/build.ts"); const { migrate } = await import(P+"src/migrate.ts"); const { review } = await import(P+"src/review.ts");
const db=connect(); const t=(l:string)=>console.log(new Date().toISOString().slice(11,19),l); const startDate="2019-10-01";
const steps=process.argv.slice(2); const o={startDate,referenceDir:"/private/tmp/claude-501/-Users-rakesharunachalam-Documents-projects-personal-nse-analysis/fc367f9a-ff3e-4a99-a710-2fdcfdd91500/scratchpad/ref/reference",reviewDir:"/private/tmp/claude-501/-Users-rakesharunachalam-Documents-projects-personal-nse-analysis/fc367f9a-ff3e-4a99-a710-2fdcfdd91500/scratchpad/ref/review"};
try {
 if(steps.includes("load")){ await migrate(db,P+"migrations"); t("load"); console.log(await load(db,{filesDir:process.env.FILES_DIR!,startDate})); }
 if(steps.includes("build")){ t("build"); const r=await build(db,{...o,factorStartDate:process.env.FACTOR_FROM??"2099-01-01"}); console.log(r.bars,"bars",r.skippedActions.length,"skipped",r.pendingTexts,r.rejectedInterpretations,r.decisions); }
 if(steps.includes("review")){ t("review"); const items=await review(db,o); (await import("node:fs")).writeFileSync("/private/tmp/claude-501/-Users-rakesharunachalam-Documents-projects-personal-nse-analysis/fc367f9a-ff3e-4a99-a710-2fdcfdd91500/scratchpad/items.json",JSON.stringify(items)); console.log(items.length); }
 t("done");
} finally { await db.end(); }
