export async function payrollClassification(grant, site, numbers, request = fetch) {
  const url = new URL('/api/integrations/hr/salary-classification','https://pulse-ll.cmll.in');
  url.search = new URLSearchParams({site,numbers:numbers.join(',')});
  try {
    const response = await request(url,{
      headers:{Authorization:'Bearer '+grant,Accept:'application/json'},
      redirect:'error',signal:AbortSignal.timeout(2500),
    });
    if (!response.ok) return new Map();
    const {people} = await response.json();
    if (!Array.isArray(people)) return new Map();
    return new Map(people.filter(row=>numbers.includes(row?.number) &&
      ['HPC','FIX'].includes(row.scheme) && /^[A-D]$/.test(row.skill)).map(row=>[row.number,row]));
  } catch {
    return new Map();
  }
}
