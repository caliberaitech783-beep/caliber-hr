/**
 * A ZIP archive of files stored as they are (no compression: the payslip PDFs are compressed and locked already).
 * Dependency-free; names are UTF-8. files: [{name, data: Buffer}].
 */
const TABLE=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
export function crc32(data){let c=0xffffffff;for(const b of data)c=TABLE[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}

export function zipFiles(files,date=new Date()){
  const time=(date.getHours()<<11)|(date.getMinutes()<<5)|(date.getSeconds()>>1);
  const day=((date.getFullYear()-1980)<<9)|((date.getMonth()+1)<<5)|date.getDate();
  const parts=[],central=[];let offset=0;
  for(const f of files){
    const name=Buffer.from(f.name,'utf8'),data=Buffer.from(f.data),crc=crc32(data);
    const head=Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50,0);head.writeUInt16LE(20,4);head.writeUInt16LE(0x0800,6);head.writeUInt16LE(0,8);
    head.writeUInt16LE(time,10);head.writeUInt16LE(day,12);head.writeUInt32LE(crc,14);head.writeUInt32LE(data.length,18);head.writeUInt32LE(data.length,22);
    head.writeUInt16LE(name.length,26);head.writeUInt16LE(0,28);
    parts.push(head,name,data);
    const dir=Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50,0);dir.writeUInt16LE(20,4);dir.writeUInt16LE(20,6);dir.writeUInt16LE(0x0800,8);dir.writeUInt16LE(0,10);
    dir.writeUInt16LE(time,12);dir.writeUInt16LE(day,14);dir.writeUInt32LE(crc,16);dir.writeUInt32LE(data.length,20);dir.writeUInt32LE(data.length,24);
    dir.writeUInt16LE(name.length,28);dir.writeUInt32LE(offset,42);
    central.push(dir,name);
    offset+=30+name.length+data.length;
  }
  const dirSize=central.reduce((a,b)=>a+b.length,0),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(dirSize,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...parts,...central,end]);
}
