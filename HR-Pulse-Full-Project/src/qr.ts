/**
 * QR code (ISO/IEC 18004) for the payslip: byte mode, error correction level M, the smallest version 1–40 that holds
 * the text, and the mask with the lowest penalty. Follows Project Nayuki's reference algorithm. No dependency: adding a
 * package re-resolves the "latest" packages of pnpm-lock.yaml (29 Nov 2026), so the encoder lives here.
 * src/qr.test.ts checks it against matrices made by the qrcode npm package.
 */
const ECC_PER_BLOCK=[-1,10,16,26,18,24,16,18,22,22,26,30,22,22,24,24,28,28,26,26,26,26,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28];
const BLOCKS=[-1,1,1,1,2,2,4,4,4,5,5,5,8,9,9,10,10,11,13,14,16,17,17,18,20,21,23,25,26,28,29,31,33,35,37,38,40,43,45,47,49];
const FORMAT_M=0;

function rawModules(ver:number){
  let result=(16*ver+128)*ver+64;
  if(ver>=2){const n=Math.floor(ver/7)+2;result-=(25*n-10)*n-55;if(ver>=7)result-=36;}
  return result;
}
const dataCodewords=(ver:number)=>Math.floor(rawModules(ver)/8)-ECC_PER_BLOCK[ver]*BLOCKS[ver];

function gfMul(x:number,y:number){
  let z=0;
  for(let i=7;i>=0;i--){z=(z<<1)^((z>>>7)*0x11d);z^=((y>>>i)&1)*x;}
  return z&0xff;
}
function rsDivisor(degree:number){
  const result=new Array<number>(degree).fill(0);result[degree-1]=1;
  let root=1;
  for(let i=0;i<degree;i++){
    for(let j=0;j<degree;j++){result[j]=gfMul(result[j],root);if(j+1<degree)result[j]^=result[j+1];}
    root=gfMul(root,2);
  }
  return result;
}
function rsRemainder(data:number[],divisor:number[]){
  const result=divisor.map(()=>0);
  for(const b of data){
    const factor=b^(result.shift() as number);result.push(0);
    divisor.forEach((coef,i)=>{result[i]^=gfMul(coef,factor);});
  }
  return result;
}

function alignmentPositions(ver:number){
  if(ver===1)return [];
  const n=Math.floor(ver/7)+2,size=ver*4+17,step=Math.floor((ver*8+n*3+5)/(n*4-4))*2,result=[6];
  for(let pos=size-7;result.length<n;pos-=step)result.splice(1,0,pos);
  return result;
}

/** Version, then the matrix (true = dark), for a fixed mask 0–7 or the best mask. */
export function qrMatrix(text:string,fixedMask?:number):{version:number;mask:number;modules:boolean[][]}{
  const bytes=Array.from(new TextEncoder().encode(text));
  let ver=1;
  for(;;ver++){
    if(ver>40)throw new Error('Text too long for a QR code.');
    if(4+(ver<=9?8:16)+bytes.length*8<=dataCodewords(ver)*8)break;
  }
  const cap=dataCodewords(ver)*8,bits:number[]=[];
  const put=(value:number,len:number)=>{for(let i=len-1;i>=0;i--)bits.push((value>>>i)&1);};
  put(4,4);put(bytes.length,ver<=9?8:16);for(const b of bytes)put(b,8);
  put(0,Math.min(4,cap-bits.length));put(0,(8-bits.length%8)%8);
  const data:number[]=[];
  for(let i=0;i<bits.length;i+=8)data.push(bits.slice(i,i+8).reduce((a,b)=>a<<1|b,0));
  for(let pad=0xec;data.length<cap/8;pad^=0xec^0x11)data.push(pad);

  const numBlocks=BLOCKS[ver],eccLen=ECC_PER_BLOCK[ver],raw=Math.floor(rawModules(ver)/8);
  const numShort=numBlocks-raw%numBlocks,shortLen=Math.floor(raw/numBlocks),divisor=rsDivisor(eccLen),blocks:number[][]=[];
  for(let i=0,k=0;i<numBlocks;i++){
    const dat=data.slice(k,k+shortLen-eccLen+(i<numShort?0:1));k+=dat.length;
    const ecc=rsRemainder(dat,divisor);if(i<numShort)dat.push(0);blocks.push(dat.concat(ecc));
  }
  const codewords:number[]=[];
  for(let i=0;i<blocks[0].length;i++)blocks.forEach((block,j)=>{if(i!==shortLen-eccLen||j>=numShort)codewords.push(block[i]);});

  const size=ver*4+17;
  const modules=Array.from({length:size},()=>new Array<boolean>(size).fill(false));
  const fixed=Array.from({length:size},()=>new Array<boolean>(size).fill(false));
  const set=(x:number,y:number,dark:boolean)=>{modules[y][x]=dark;fixed[y][x]=true;};
  for(let i=0;i<size;i++){set(6,i,i%2===0);set(i,6,i%2===0);}
  for(const [cx,cy] of [[3,3],[size-4,3],[3,size-4]])
    for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){
      const d=Math.max(Math.abs(dx),Math.abs(dy)),x=cx+dx,y=cy+dy;
      if(x>=0&&x<size&&y>=0&&y<size)set(x,y,d!==2&&d!==4);
    }
  const align=alignmentPositions(ver),n=align.length;
  for(let i=0;i<n;i++)for(let j=0;j<n;j++){
    if((i===0&&j===0)||(i===0&&j===n-1)||(i===n-1&&j===0))continue;
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(align[i]+dx,align[j]+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);
  }
  const format=(mask:number)=>{
    const value=FORMAT_M<<3|mask;let rem=value;
    for(let i=0;i<10;i++)rem=(rem<<1)^((rem>>>9)*0x537);
    const f=(value<<10|rem)^0x5412,bit=(i:number)=>((f>>>i)&1)!==0;
    for(let i=0;i<=5;i++)set(8,i,bit(i));
    set(8,7,bit(6));set(8,8,bit(7));set(7,8,bit(8));
    for(let i=9;i<15;i++)set(14-i,8,bit(i));
    for(let i=0;i<8;i++)set(size-1-i,8,bit(i));
    for(let i=8;i<15;i++)set(8,size-15+i,bit(i));
    set(8,size-8,true);
  };
  format(0);
  if(ver>=7){
    let rem=ver;for(let i=0;i<12;i++)rem=(rem<<1)^((rem>>>11)*0x1f25);
    const v=ver<<12|rem;
    for(let i=0;i<18;i++){const dark=((v>>>i)&1)!==0,a=size-11+i%3,b=Math.floor(i/3);set(a,b,dark);set(b,a,dark);}
  }
  for(let right=size-1,i=0;right>=1;right-=2){
    if(right===6)right=5;
    for(let vert=0;vert<size;vert++)for(let j=0;j<2;j++){
      const x=right-j,y=((right+1)&2)===0?size-1-vert:vert;
      if(!fixed[y][x]&&i<codewords.length*8){modules[y][x]=((codewords[i>>>3]>>>(7-(i&7)))&1)!==0;i++;}
    }
  }
  const flip=(mask:number)=>{
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const c=[(x+y)%2===0,y%2===0,x%3===0,(x+y)%3===0,(Math.floor(x/3)+Math.floor(y/2))%2===0,x*y%2+x*y%3===0,(x*y%2+x*y%3)%2===0,((x+y)%2+x*y%3)%2===0][mask];
      if(!fixed[y][x]&&c)modules[y][x]=!modules[y][x];
    }
  };
  let best=fixedMask??-1;
  if(best<0){
    let low=Infinity;
    for(let m=0;m<8;m++){flip(m);format(m);const p=penalty(modules);if(p<low){low=p;best=m;}flip(m);}
  }
  flip(best);format(best);
  return {version:ver,mask:best,modules};
}

function penalty(m:boolean[][]){
  const size=m.length;let result=0;
  const addHistory=(len:number,h:number[])=>{if(h[0]===0)len+=size;h.pop();h.unshift(len);};
  const count=(h:number[])=>{const n=h[1],core=n>0&&h[2]===n&&h[3]===n*3&&h[4]===n&&h[5]===n;return (core&&h[0]>=n*4&&h[6]>=n?1:0)+(core&&h[6]>=n*4&&h[0]>=n?1:0);};
  const line=(get:(i:number)=>boolean)=>{
    let color=false,run=0;const h=[0,0,0,0,0,0,0];
    for(let i=0;i<size;i++){
      if(get(i)===color){run++;if(run===5)result+=3;else if(run>5)result++;}
      else{addHistory(run,h);if(!color)result+=count(h)*40;color=get(i);run=1;}
    }
    if(color){addHistory(run,h);run=0;}
    run+=size;addHistory(run,h);result+=count(h)*40;
  };
  for(let y=0;y<size;y++)line(x=>m[y][x]);
  for(let x=0;x<size;x++)line(y=>m[y][x]);
  let dark=0;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    if(m[y][x])dark++;
    if(y<size-1&&x<size-1){const c=m[y][x];if(c===m[y][x+1]&&c===m[y+1][x]&&c===m[y+1][x+1])result+=3;}
  }
  const total=size*size;
  return result+(Math.ceil(Math.abs(dark*20-total*10)/total)-1)*10;
}

/** One SVG path of the dark modules, with a 4-module quiet zone; viewBox is 0 0 size+8 size+8. */
export function qrPath(modules:boolean[][]){
  let d='';
  modules.forEach((row,y)=>row.forEach((dark,x)=>{if(dark)d+=`M${x+4} ${y+4}h1v1h-1z`;}));
  return d;
}
