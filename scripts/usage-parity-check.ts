/**
 * Compares the stored monthly order counts (`usage_records`, metric `monthly_orders`) with the same counts worked out from the
 * `orders` table (practice orders left out, months in India time). It is read-only and prints restaurant ids and counts only.
 *
 * Why: the plan to drop `usage_records` (issue #103, docs/schema-reduction-plan.md) is allowed only if the two agree for every
 * restaurant and every month, or the difference is understood and accepted. Exit code 0 means they agree; 1 means they differ.
 *
 *   pnpm db:usage-parity
 */
import { DEFAULT_SCHEMA } from "../src/lib/db/urls";
import { dbUrls, poolFor } from "./env";

const urls = dbUrls();
const schema = process.env.DB_SCHEMA ?? DEFAULT_SCHEMA;
if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error("DB_SCHEMA is not a plain schema name.");

const pool = poolFor(urls.owner);
try {
  const result = await pool.query<{
    organization_id: string;
    period: string;
    stored: number;
    derived: number;
  }>(`
    with stored as (
      select organization_id, period, sum(count)::int as n
      from "${schema}".usage_records
      where metric = 'monthly_orders'
      group by organization_id, period
    ),
    derived as (
      select organization_id,
             to_char(placed_at at time zone 'Asia/Kolkata', 'YYYY-MM') as period,
             count(*)::int as n
      from "${schema}".orders
      where not is_test
      group by organization_id, to_char(placed_at at time zone 'Asia/Kolkata', 'YYYY-MM')
    )
    select coalesce(s.organization_id, d.organization_id) as organization_id,
           coalesce(s.period, d.period) as period,
           coalesce(s.n, 0) as stored,
           coalesce(d.n, 0) as derived
    from stored s full outer join derived d
      on d.organization_id = s.organization_id and d.period = s.period
    where coalesce(s.n, 0) <> coalesce(d.n, 0)
    order by 2, 1`);

  if (result.rows.length === 0) {
    console.log("usage_records and the counts derived from orders agree for every restaurant and month.");
  } else {
    console.log(`${result.rows.length} restaurant-month(s) differ (stored vs derived from orders):`);
    for (const r of result.rows) {
      console.log(`  ${r.period}  ${r.organization_id}  stored ${r.stored}  derived ${r.derived}`);
    }
    process.exitCode = 1;
  }
} finally {
  await pool.end();
}
