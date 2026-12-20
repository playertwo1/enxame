const fs=require('fs'), {Resvg}=require('@resvg/resvg-js'), {GIFEncoder,quantize,applyPalette}=require('gifenc')
const screens=fs.readFileSync('telas.txt','utf8').trim().split(/\r?\n/), gold='#ffca53',mint='#65e4bd',red='#ff897e',ink='#0b111e',soft='#a6b6cf',white='#f3f6ff',card='#141f32',line='#2b3b54'
let s
function box(x,y,w,h,c,r=0,b='none'){s+='<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+c+'" stroke="'+b+'"/>'}
function txt(x,y,t,n=17,c=white,b=400){s+='<text x="'+x+'" y="'+y+'" font-family="Segoe UI" font-size="'+n+'" fill="'+c+'" font-weight="'+b+'">'+t+'</text>'}
function draw(w,h){return new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'">'+s+'</svg>').render()}
function bee(x,y,k,i,t=0,m=0){
let p=Math.sin(t*Math.PI*2),a=[red,mint,'#bb98ff','#8bbaff'][i],z='#332637'
s+='<g transform="translate('+x+' '+(y+Math.round(p*3))+') scale('+k+')">'
function r(x,y,w,h,c){box(x,y,w,h,c)}
for(let j of [0,22]){let h=6+Math.round(2*Math.cos(t*12.56));r(j,16-h,10,h,'#88c8e8');r(j+2,15-h,6,h-1,'#d7f7ff')}
for(let j of [10,20]){r(j,3,2,5,z);r(j,2,2,2,gold);r(j,22,3,3,z)}
r(7,8,18,15,z);r(5,10,22,9,gold);r(8,7,16,14,gold);r(10,22,12,2,gold);r(7,12,18,7,z)
for(let j of [10,20])r(j,14,2,m===1||t>.9?1:3,white)
if(i===0){r(10,6,12,3,a);for(let j of [10,15,20])r(j,4,2,3,a)}
if(i===1){r(6,8,20,2,a);r(4,12,3,7,a);r(25,12,3,7,a)}
if(i===2){box(18,12,6,6,'none',1,a);for(let j=0;j<5;j++)r(24+j,18+j,2,2,a)}
if(i===3){r(7,8,18,3,a);r(14,7,4,4,white);r(24,19,5,5,a)}
s+='</g>'}
let pad=n=>String(n).padStart(2,'0')
screens.forEach((row,j)=>{
let [f,title,sub,list,cta]=row.split('|'),id=j+1,setup=f==8,compact=id===9,w=compact?480:setup?960:1280,h=760,x=compact?24:setup?288:272,u=w-x-32,items=list.split(';').map(v=>v.split('~')),danger=[5,17,25,27,28,33].includes(id),accent=danger?red:gold
s='';box(0,0,w,h,ink)
if(!compact){
box(0,0,x-38,h,'#101929');bee(24,23,1.5,0);txt(87,54,'Enxame',26,white,700)
let nav=setup?['Destino','Integrações','Instalação','Conclusão']:['Projetos','Colmeia','Etapas','Histórico','Alertas','Preferências']
let active=setup?[0,1,2,3,0,0,2,2,3][id-21]:id===20?5:f==7?4:id===32?2:id>=12&&id<=15?3:f==6?2:f==5?1:0
nav.forEach((n,k)=>{let y=144+k*55;if(k===active)box(14,y-30,x-66,46,'#392e1e',8,'#87652b');txt(32,y,pad(k+1),14,k===active?gold:soft);txt(70,y,n,18,k===active?gold:white,600)})
txt(30,687,setup?'Windows   /   x64':'Leitura local',16,mint);txt(30,716,'REFERÊNCIA   •   '+pad(id),13,soft)}
txt(x,53,setup?'ENXAME    /    INSTALADOR':'ENXAME    /    ESPAÇO DE TRABALHO',14,gold,700)
txt(x,116,title,compact?30:36,white,700);txt(x,156,sub,compact?16:19,soft)
let map=[6,7,10,30].includes(id)
if(map){
box(x,192,u,420,card,16,line)
for(let a=x+20;a<w-40;a+=24)for(let b=210;b<605;b+=24)box(a,b,2,2,line)
let count=id===30?12:items.length,cols=count===12?4:count===1?1:2,rows=count/cols
if(count===4){box(x+u/4,292,u/2,3,gold);box(x+u/4,292,3,210,gold);box(x+u*3/4,292,3,210,gold)}
for(let k=0;k<count;k++){
let [n,v]=items[k%4],cx=x+(k%cols+.5)*u/cols,cy=402+(Math.floor(k/cols)-(rows-1)/2)*202*2/Math.max(rows,2),wide=count===12?210:342
box(cx-wide/2,cy-53,wide,110,ink,13,k===1?gold:line)
if(id!==10)bee(cx-wide/2+13,cy-(count===12?16:29),count===12?1.25:2.35,k%4)
let l=cx-wide/2+(id===10?26:count===12?62:112)
txt(l,cy-3,n+(count===12?' '+(1+Math.floor(k/4)):''),count===12?15:21,white,600);txt(l,cy+25,v,count===12?14:17,k===2?gold:mint)
}
}else{
let rw=u-(setup||compact?0:334)
items.forEach(([n,v],k)=>{let y=203+k*101;box(x,y,rw,88,card,10,k===0?accent:line);txt(x+22,y+35,n,compact?17:20,white,600);txt(x+22,y+64,v,compact?15:17,soft)
if(id===22&&k)box(x+rw-46,y+33,20,20,ink,4,soft)})
if(!compact&&!setup){
let l=x+rw+24;box(l,203,310,390,'#101a2a',14,line);bee(l+74,259,5,id===8?1:f==6?2:f==7?3:0)
txt(l+30,449,danger?'Verifique a origem':f==6?'Registro local':f==7?'Monitoramento':'Espaço local',22,accent,600)
txt(l+30,490,id===13?'Leitura pausada':id===15?'Cópia estática':id===18?'Último estado salvo':'Somente leitura',17,soft)
txt(l+30,550,'DADOS DE EXEMPLO',14,soft)}
if([13,23,31].includes(id)){box(x,545,rw,8,line,4);box(x,545,rw*.642,8,gold,4);txt(x,587,id===13?'14:29:11   /   14:32:08':'64%',16,gold)}
}
box(x,641,u,1,line);txt(x,698,compact?'Voltar':setup?'Instalação local':'Dados de demonstração',15,soft)
box(w-282,665,250,52,accent,10);txt(w-260,698,cta,17,ink,700)
fs.writeFileSync('telas/T'+pad(id)+'.png',draw(w,h).asPng())
})

fs.readFileSync('movimento.txt','utf8').trim().split(/\r?\n/).forEach((row,j)=>{
let [name,trigger,desc,ms]=row.split('|'),m=j+1,g=GIFEncoder(),repeat=[1,2,3,9,14].includes(m),N=ms<=300?6:12
for(let k=0;k<N;k++){
let t=k/(N-1),q=1-(1-t)**3,a=m===5||m===16?red:m===6?mint:gold
s='';box(0,0,480,270,ink);txt(24,36,name,21,a,700);txt(24,246,desc,16,soft)
box(20,58,440,150,card,12,line)
bee(48,83,3,m===14?2:m===15?3:m===2?1:0,repeat?t:0,m)
if(m===1)txt(180,132-t*36,'Z z',22,soft)
if(m===2||m===14){box(213,82,193,104,ink,7);for(let i=0;i<4;i++)box(232,99+i*20,i===3?15+100*t:135-i*19,6,i%2?mint:gold)
if(m===14){box(245+t*78,109,42,42,'none',21,white);for(let b=0;b<22;b++)box(280+t*78+b,145+b,3,3,white)}}
if(m===3){for(let i=0;i<9;i++){box(270+i*4,84+i*5,80-i*8,4,i/9>t?gold:line);box(302-i*4,137+i*5,16+i*8,4,i/9>1-t?gold:line)}box(307,128+t*38,5,5,gold)}
if(m===4){box(278,67+25*q,54,55,ink,16,gold);box(261,120,88,58,gold,6);box(301,137,8,24,ink)}
if(m===5){for(let b=0;b<60*q;b++){box(270+b,99+b,9,9,red);box(330-b,99+b,9,9,red)}}
if(m===6){for(let b=0;b<72*q;b++)box(270+b,141+(b<22?b:44-b),8,8,mint);for(let b=0;b<10;b++)box(93+Math.cos(b*2)*q*100,130-Math.sin(Math.PI*t)*70+t*b*5,6,6,b%2?gold:mint)}
if(m===7){bee(330,86,3,2,0);box(155,133,174,3,line);box(155+156*t,125,18,18,gold,4)}
if(m===8||m===12){let x=480-260*q;box(x,77,221,110,ink,10,a);txt(x+15,118,m===8?'Código':'Ação necessária',18,a);txt(x+15,155,m===8?'Tentativa 2':'Abrir no T3',16,soft)}
if([9,10,11,13,16].includes(m)){let p=m===16?(1-q)/4:m===11?.25+.25*q:t;box(194,143,229,8,line,4);box(194,143,229*p,8,a,4);txt(194,117,m===9?'Reconectando…':m===10?'Evento '+Math.round(60+21*t):m===13?Math.round(100*t)+'%':m===16?'Prova vencida': '2 de 4 verificadas',18,a);if(m===10)box(188+229*t,137,16,20,a,5)}
if(m===15)for(let b=0;b<3;b++)txt(218,104+32*b,'Caso '+(b+1)+'     '+(t>(b+1)/4?'PASS':'…'),17,t>(b+1)/4?mint:soft)
let data=draw(480,270).pixels,pal=quantize(data,128)
g.writeFrame(applyPalette(data,pal),480,270,{palette:pal,delay:Math.round(ms/N/10)*10,repeat:repeat?0:-1})
}
g.finish();fs.writeFileSync('movimento/M'+pad(m)+'.gif',g.bytes())
})
