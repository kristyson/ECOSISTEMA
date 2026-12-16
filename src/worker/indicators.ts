import {ApiError,allowed,response,type AccessEnv,type User} from './access.ts';
import {financeDay,expenseCategories} from './finance.ts';
const percent=(n:number,d:number)=>d?Math.round(n/d*1000)/10:null;
export async function indicatorRoutes(req:Request,env:AccessEnv,user:User):Promise<Response|undefined>{
 const url=new URL(req.url);if(url.pathname!=='/api/indicators')return;allowed(user,'admin','manager');if(req.method!=='GET')throw new ApiError(405,'Método não permitido.');
 const from=financeDay(url.searchParams.get('from')),to=financeDay(url.searchParams.get('to'));const days=Math.round((Date.parse(to)-Date.parse(from))/86400000)+1;if(days<1||days>366)throw new ApiError(400,'Escolha um período de 1 a 366 dias.');
 const start=from+'T03:00:00.000Z',end=new Date(Date.parse(to+'T03:00:00.000Z')+86400000).toISOString(),now=new Date().toISOString();
 // Registrations are aggregated per session before summing capacity, so a seat is never counted twice.
 const sessions=`SELECT s.id,s.title,s.kind,s.starts_at,s.ends_at,s.capacity,
  COUNT(CASE WHEN r.status!='cancelled' THEN 1 END) AS occupied,
  COUNT(CASE WHEN r.status='checked_in' THEN 1 END) AS checked_in,
  COUNT(CASE WHEN r.status='cancelled' THEN 1 END) AS cancelled_registrations
  FROM experience_sessions s LEFT JOIN experience_registrations r ON r.session_id=s.id
  WHERE s.status IN('published','closed') AND s.starts_at>=? AND s.starts_at<? GROUP BY s.id`;
 const [physical,online,expenses,series,categories,rank,occupation,byKind,sessionList]=await env.DB.batch<Record<string,any>>([
  env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN status='completed' THEN total_cents ELSE 0 END),0) AS total_cents,COUNT(CASE WHEN status='completed' THEN 1 END) AS orders,COUNT(CASE WHEN status='cancelled' THEN 1 END) AS cancelled FROM sales WHERE created_at>=? AND created_at<?").bind(start,end),
  env.DB.prepare("SELECT COALESCE(SUM(total_cents),0) AS total_cents,COUNT(*) AS orders FROM online_orders WHERE status='paid' AND mode='live' AND created_at>=? AND created_at<?").bind(start,end),
  env.DB.prepare(`SELECT COALESCE(SUM(CASE WHEN status!='cancelled' AND competence_day BETWEEN ? AND ? THEN amount_cents ELSE 0 END),0) AS committed_cents,
   COALESCE(SUM(CASE WHEN status='paid' AND payment_day BETWEEN ? AND ? THEN amount_cents ELSE 0 END),0) AS paid_cents,
   COALESCE(SUM(CASE WHEN status='pending' AND due_day BETWEEN ? AND ? THEN amount_cents ELSE 0 END),0) AS payable_cents FROM expenses`).bind(from,to,from,to,from,to),
  env.DB.prepare(`SELECT day,SUM(physical_cents) AS physical_cents,SUM(online_cents) AS online_cents,SUM(expense_cents) AS expense_cents FROM(
   SELECT date(created_at,'-3 hours') AS day,total_cents AS physical_cents,0 AS online_cents,0 AS expense_cents FROM sales WHERE status='completed' AND created_at>=? AND created_at<?
   UNION ALL SELECT date(created_at,'-3 hours'),0,total_cents,0 FROM online_orders WHERE status='paid' AND mode='live' AND created_at>=? AND created_at<?
   UNION ALL SELECT competence_day,0,0,amount_cents FROM expenses WHERE status!='cancelled' AND competence_day BETWEEN ? AND ?
  ) GROUP BY day ORDER BY day`).bind(start,end,start,end,from,to),
  env.DB.prepare("SELECT category,SUM(amount_cents) AS total_cents FROM expenses WHERE status!='cancelled' AND competence_day BETWEEN ? AND ? GROUP BY category ORDER BY total_cents DESC,category").bind(from,to),
  env.DB.prepare(`WITH lines AS(
   SELECT i.product_id,i.product_name AS name,i.sku,i.quantity,i.quantity*i.unit_price_cents AS revenue FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE s.status='completed' AND s.created_at>=? AND s.created_at<?
   UNION ALL SELECT json_extract(j.value,'$.id'),json_extract(j.value,'$.name'),json_extract(j.value,'$.sku'),json_extract(j.value,'$.quantity'),json_extract(j.value,'$.quantity')*json_extract(j.value,'$.price_cents') FROM online_orders o,json_each(o.items_json) j WHERE o.status='paid' AND o.mode='live' AND o.created_at>=? AND o.created_at<?
  ) SELECT product_id,MAX(name) AS name,MAX(sku) AS sku,SUM(quantity) AS quantity,SUM(revenue) AS revenue_cents FROM lines GROUP BY product_id ORDER BY quantity DESC,revenue_cents DESC,product_id LIMIT 10`).bind(start,end,start,end),
  env.DB.prepare(`SELECT COUNT(*) AS sessions,COALESCE(SUM(capacity),0) AS capacity,COALESCE(SUM(occupied),0) AS occupied,COALESCE(SUM(checked_in),0) AS checked_in,COALESCE(SUM(cancelled_registrations),0) AS cancelled_registrations,
   COALESCE(SUM(CASE WHEN ends_at<=? THEN occupied ELSE 0 END),0) AS concluded_enrolled,
   COALESCE(SUM(CASE WHEN ends_at<=? THEN checked_in ELSE 0 END),0) AS concluded_checked_in FROM(${sessions})`).bind(now,now,start,end),
  env.DB.prepare(`SELECT kind,COUNT(*) AS sessions,SUM(capacity) AS capacity,SUM(occupied) AS occupied,SUM(checked_in) AS checked_in FROM(${sessions}) GROUP BY kind ORDER BY kind`).bind(start,end),
  env.DB.prepare(sessions+' ORDER BY s.starts_at,s.id LIMIT 201').bind(start,end),
 ]);
 const p=physical.results[0],o=online.results[0],occupied=occupation.results[0],count=p.orders+o.orders,total=p.total_cents+o.total_cents;
 const dailyByDay=new Map(series.results.map(row=>[row.day,row]));const daily=[];for(let i=0;i<days;i++){const day=new Date(Date.parse(from)+i*86400000).toISOString().slice(0,10);daily.push(dailyByDay.get(day)||{day,physical_cents:0,online_cents:0,expense_cents:0});}
 return response({from,to,timezone:'America/Fortaleza',generated_at:now,sales:{physical_cents:p.total_cents,online_cents:o.total_cents,total_cents:total,orders:count,average_cents:count?Math.round(total/count):null,physical_cancelled:p.cancelled},expenses:expenses.results[0],daily,by_category:categories.results.map(c=>({...c,label:expenseCategories[c.category]||c.category})),top_products:rank.results,occupation:{...occupied,occupancy_percent:percent(occupied.occupied,occupied.capacity),attendance_percent:percent(occupied.concluded_checked_in,occupied.concluded_enrolled)},by_kind:byKind.results.map(r=>({...r,occupancy_percent:percent(r.occupied,r.capacity)})),sessions:sessionList.results.slice(0,200).map(r=>({...r,occupancy_percent:percent(r.occupied,r.capacity)})),sessions_has_more:sessionList.results.length>200});
}
