const {execFileSync}=require('node:child_process')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
process.chdir(__dirname)
const names='Maestrina Dev Revisora Cientista Artista Engenheira Carteira Exploradora Arquivista Guarda Bombeira Astronauta'.split(' ')
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'colmeia-'))
const render=(...args)=>execFileSync('magick',args.map(String))
const cell=(i,k)=>path.join(temp,i+'-'+k+'.png')
function cycle(files,rest,out){
 const order=rest?[6,7,8,7]:[0,1,2,3,4,5,4,3,2,1]
 const times=rest?[75,38,85,38]:[24,13,13,16,13,22,13,16,13,13]
 render(...order.flatMap((k,j)=>['-delay',times[j],files[k]]),'-loop',0,'-dither','None','-colors',256,out)
}
try{
 for(const [i,n] of names.entries()){
  const src='poses/'+n+'.png'
  const size=render('identify','-format','%w %h',src).toString().split(' ').map(Number)
  console.log(n,size)
  if(size[0]!==size[1])throw Error(src)
  render(src,'-resize','1152x1152!','-crop','384x384','+repage',cell(i,'%d'))
  const tiles=Array.from({length:9},(_,k)=>cell(i,k))
  cycle(tiles,false,n+'.gif')
  cycle(tiles,true,n+'-sono.gif')
 }
 for(let i=0;i<2;i++){
  const arr=Array.from({length:9},(_,k)=>cell(20+i,k))
  arr.forEach((file,k)=>render('montage',...Array.from({length:6},(_,j)=>cell(i*6+j,k)),'-tile','3x2','-geometry','288x288+0+0',file))
  for(let r=0;r<2;r++)cycle(arr,r,'grupo'+(i+1)+'-'+r+'.gif')
 }
}finally{
 for(const f of fs.readdirSync(temp))fs.unlinkSync(path.join(temp,f))
 fs.rmdirSync(temp)
}