\timing off
\echo == Adjusted closes since Sep 2024: compared, differing
create temp table d as select a.symbol,a.trade_date,a.close ac,b.close bc,a.factor af,b.factor bf from before.daily_bar a left join adjusted.daily_bar b using(symbol,trade_date);
select count(*), count(*) filter (where bc is null) gone, count(*) filter (where abs(ac/nullif(bc,0)-1)>1e-9) differ from d;
select symbol,min(trade_date),max(trade_date),count(*),round(min(bc/ac),4) lo,round(max(bc/ac),4) hi from d where abs(ac/nullif(bc,0)-1)>1e-9 group by 1 order by 1;
\echo == new rows since Sep 2024
select trade_date,count(*) from adjusted.daily_bar b where trade_date>='2024-09-01' and not exists(select 1 from before.daily_bar a where a.symbol=b.symbol and a.trade_date=b.trade_date) group by 1 order by 1;
\echo == Factors
create temp table f as select a.symbol,a.trade_date,a.in_universe au,b.in_universe bu,b.symbol is null gone,a.sharpe_return_1y a1,b.sharpe_return_1y b1,a.beta_1y a2,b.beta_1y b2,a.volatility_1y a3,b.volatility_1y b3,a.absolute_return_1y a4,b.absolute_return_1y b4,a.median_turnover_1y a5,b.median_turnover_1y b5 from before.screen_factor a left join adjusted.screen_factor b using(symbol,trade_date);
select count(*),count(*) filter(where gone) gone,count(*) filter(where au and not bu) left_universe,count(*) filter(where bu and not au) joined_universe,count(distinct symbol) filter(where bu and not au) joined_symbols,
 count(*) filter(where a1 is null and b1 is not null) sharpe_new, count(*) filter(where a1 is not null and b1 is null) sharpe_lost,
 count(*) filter(where abs(a1-b1)>1e-6*greatest(1,abs(a1))) sharpe_diff, count(*) filter(where abs(a4-b4)>1e-6*greatest(1,abs(a4))) ret_diff, count(*) filter(where abs(a2-b2)>1e-6) beta_diff, count(*) filter(where a5 is distinct from b5) turnover_diff from f;
select symbol,min(trade_date),max(trade_date),count(*) from f where abs(a4-b4)>1e-6*greatest(1,abs(a4)) group by 1 order by 4 desc limit 40;
select symbol,count(*),max(abs(a1-b1)) from f where abs(a1-b1)>1e-6*greatest(1,abs(a1)) group by 1 order by 3 desc limit 25;
