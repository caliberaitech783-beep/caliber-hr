import {smartSearchSql} from './smart-search.mjs';
import {statusGroupSql} from './employee-master-columns.mjs';

// A line's Status as the chips of Employee Master group it (owner, 23 Dec 2026): Working, Left, Trial, Status not set,
// or the Status itself in capitals when it is in none of the four (employee-master-columns.mjs).
export const statusKeySql = statusGroupSql;

// Smart Search of Employee Master: number (CMPL and CMLL alike), name, department, designation and site.
// The parameter is normalizeSearchText of what was typed.
export const registerSearchSql = parameter => smartSearchSql(['name',"data->>'employeeId'","regexp_replace(data->>'employeeId','^CMPL','CMLL','i')",
  "data->>'department'","data->>'designation'",'site_name'],parameter);

// Read the page, count, site choices and status counts from one snapshot. Materializing lines
// prevents the expensive workbook-source filters being repeated for each read.
export async function employeeRegisterPage(pool, {lines, scope, site, search, status='', page, pageSize, numberSql, only=null, away=null}) {
  const result = await pool.query(`${lines},
    visible AS MATERIALIZED (
      SELECT * FROM lines WHERE ($1::uuid[] IS NULL OR site_id=ANY($1))
    ),
    matching AS MATERIALIZED (
      SELECT * FROM visible WHERE ($2='' OR site_code=$2)
        AND ${registerSearchSql('$3')}
        AND ($6='' OR ${statusKeySql('data')}=$6)
        AND ($7::text[] IS NULL OR id::text=ANY($7::text[]))
    ),
    page_rows AS (
      SELECT id,name,site_id,site_name,site_code,data,source FROM matching
      ORDER BY lower(name),id LIMIT $4 OFFSET $5
    ),
    page_details AS (
      SELECT p.id,p.name,p.site_name,p.site_code,p.source,
        CASE WHEN p.source='register' THEN r.data || p.data ELSE p.data END AS data,
        pay.data AS joining_pay
      FROM page_rows p LEFT JOIN hr_employee_master_register r ON p.source='register' AND r.id=p.id
      LEFT JOIN LATERAL (
        SELECT jsonb_build_object(
          'scheme',max(COALESCE(NULLIF(e.data->'officeData'->>'Salary Structure /Scheme',''),e.data->'officeData'->>'Salary Type')),
          'skill',max(e.data->'officeData'->>'Skill Category'),
          'monthlyGrossSalary',max(e.data->'officeData'->>'Monthly Gross Salary')
        ) AS data
        FROM hr_records e
        WHERE p.source='register' AND e.kind='employees' AND e.status IN ('ACTIVE','APPROVED','INACTIVE')
          AND e.data->>'siteId'=p.site_id::text
          AND ${numberSql('e.code')}=${numberSql("p.data->>'employeeId'")}
          AND ${numberSql("p.data->>'employeeId'")}<>''
        HAVING count(*)=1
      ) pay ON true
    )
    SELECT (SELECT count(*) FROM matching) AS total,
      COALESCE((SELECT jsonb_agg(to_jsonb(p)-'name' ORDER BY lower(p.name),p.id) FROM page_details p),'[]'::jsonb) AS rows,
      COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM (
        SELECT DISTINCT site_code,site_name,source FROM visible WHERE site_code<>''
      ) s),'[]'::jsonb) AS sites,
      -- The chips count the site and search whatever status is chosen, so every chip can still be picked.
      COALESCE((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.count DESC,c.key) FROM (
        SELECT ${statusKeySql('data')} AS key,min(btrim(data->>'status')) AS label,count(*) AS count FROM visible
        WHERE ($2='' OR site_code=$2)
          AND ${registerSearchSql('$3')}
        GROUP BY 1
      ) c),'[]'::jsonb) AS statuses,
      -- The Employee Status chips (only, away: the ids of the Dashboard's kept reading): counted as the Status chips are.
      (SELECT jsonb_build_object('leave',count(*) FILTER (WHERE id::text=ANY($8::text[])),'inactive',count(*) FILTER (WHERE id::text=ANY($9::text[]))) FROM visible
        WHERE $8::text[] IS NOT NULL AND ($2='' OR site_code=$2)
          AND ${registerSearchSql('$3')}) AS away`, [scope,site,search,pageSize,(page-1)*pageSize,status,only,away?.leave??null,away?.inactive??null]);
  const {total,rows,sites,statuses} = result.rows[0];
  return [{rows:[{total}]},{rows},{rows:sites},{rows:statuses??[]},away?result.rows[0].away??null:null];
}

// The column names found in the workbooks and joining forms of every employee the login sees. Reading them unpacks
// every saved field of every line, which took most of the 5-second API limit when it ran with each page (10 Dec 2026).
// They change only when a file is imported or a form saved, so they are read apart from the page and kept ten minutes.
export const LABELS_KEEP_MS = 10*60*1000;
const labelsByPool = new WeakMap();
/** After a file added a column: the names are read again with the next page. */
export const forgetEmployeeRegisterLabels = pool => { labelsByPool.delete(pool); };
async function readLabels(pool, {lines, scope}) {
  const result = await pool.query(`${lines},
    visible AS MATERIALIZED (
      SELECT id,source,data FROM lines WHERE ($1::uuid[] IS NULL OR site_id=ANY($1))
    )
    SELECT ARRAY(SELECT DISTINCT label FROM (
        SELECT field->>0 AS label FROM visible v
          JOIN hr_employee_master_register r ON v.source='register' AND r.id=v.id
          CROSS JOIN LATERAL jsonb_array_elements(r.data->'sources') AS workbook
          CROSS JOIN LATERAL jsonb_array_elements(workbook->'fields') AS field
          WHERE (field->>1) ~ '[^[:space:]]'
        UNION ALL
        SELECT jsonb_object_keys(COALESCE(v.data->'officeData','{}'::jsonb)) AS label FROM visible v
      ) employee_labels WHERE label<>'' ORDER BY 1) AS labels`, [scope]);
  return result.rows[0]?.labels ?? [];
}

// A page never waits for a re-read: the kept names are given while new ones are read. Only the first read for a
// login's sites is waited for, and if that fails the page still opens and the next page tries again.
export async function employeeRegisterLabels(pool, {lines, scope}, now=Date.now) {
  let kept = labelsByPool.get(pool);
  if (!kept) labelsByPool.set(pool, kept=new Map());
  const key = scope===null ? '*' : [...scope].sort().join(',');
  let entry = kept.get(key);
  if (!entry) kept.set(key, entry={labels:null,readAt:0,reading:null});
  if (!entry.reading && (entry.labels===null || now()-entry.readAt>=LABELS_KEEP_MS)) {
    entry.reading = readLabels(pool, {lines, scope})
      .then(labels=>{entry.labels=labels; entry.readAt=now();})
      .catch(error=>console.error('Employee Master column names could not be read:',error?.code??'',String(error?.message??error).slice(0,200)))
      .finally(()=>{entry.reading=null;});
  }
  if (entry.labels===null) await entry.reading;
  return entry.labels ?? [];
}
