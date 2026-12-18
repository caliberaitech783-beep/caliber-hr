/** "2 d 3 h 15 m" between two times; blank when either is missing or the order is wrong (owner, 15 Dec 2026: how much time taken). */
export function timeTaken(from: string, to: string|number): string {
  const start=Date.parse(from),end=typeof to==='number'?to:Date.parse(to);
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<start)return '';
  const minutes=Math.floor((end-start)/60000);
  if(minutes<1)return 'under 1 m';
  const d=Math.floor(minutes/1440),h=Math.floor(minutes%1440/60),m=minutes%60;
  return [d&&d+' d',h&&h+' h',m&&m+' m'].filter(Boolean).join(' ');
}
