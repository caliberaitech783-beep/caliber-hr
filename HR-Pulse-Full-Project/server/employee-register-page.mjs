// Read the page, count and site choices from one snapshot. Materializing lines
// prevents the expensive workbook-source filters being repeated for each read.
export async function employeeRegisterPage(pool, {lines, scope, site, search, page, pageSize, numberSql}) {
  const result = await pool.query(`${lines},
    visible AS MATERIALIZED (
      SELECT * FROM lines WHERE ($1::uuid[] IS NULL OR site_id=ANY($1))
    ),
    matching AS MATERIALIZED (
      SELECT * FROM visible WHERE ($2='' OR site_code=$2)
        AND ($3='' OR strpos(lower(concat_ws(' ',name,data->>'employeeId',data->>'department',data->>'designation')),lower($3))>0)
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
      ARRAY(SELECT DISTINCT label FROM (
        SELECT field->>0 AS label FROM matching m
          JOIN hr_employee_master_register r ON m.source='register' AND r.id=m.id
          CROSS JOIN LATERAL jsonb_array_elements(r.data->'sources') AS workbook
          CROSS JOIN LATERAL jsonb_array_elements(workbook->'fields') AS field
          WHERE (field->>1) ~ '[^[:space:]]'
        UNION ALL
        SELECT jsonb_object_keys(COALESCE(m.data->'officeData','{}'::jsonb)) AS label FROM matching m
      ) employee_labels WHERE label<>'' ORDER BY 1) AS labels,
      COALESCE((SELECT jsonb_agg(to_jsonb(p)-'name' ORDER BY lower(p.name),p.id) FROM page_details p),'[]'::jsonb) AS rows,
      COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM (
        SELECT DISTINCT site_code,site_name,source FROM visible WHERE site_code<>''
      ) s),'[]'::jsonb) AS sites`, [scope,site,search,pageSize,(page-1)*pageSize]);
  const {total,rows,sites,labels=[]} = result.rows[0];
  return [{rows:[{total}]},{rows},{rows:sites},labels];
}
