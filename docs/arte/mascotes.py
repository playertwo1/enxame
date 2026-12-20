from PIL import Image,ImageDraw
from pathlib import Path
roles=['guia','codigo','revisao','testes']
for i,name in enumerate(roles):
 frames=[]
 for t in range(12):
  im=Image.new('RGB',(40,40),'#151b28');d=ImageDraw.Draw(im)
  y=[0,0,-1,-2,-2,-2,-1,0,1,1,1,0][t]
  ink='#302338';gold='#ffb938';white='#fff1c8';a=['#ff826d','#68decb','#ba9cff','#82bdff'][i]
  d.ellipse((9,33,30,35),fill='#090f19')
  def r(x,b,w,h,c):d.rectangle((x,b+y,x+w-1,b+y+h-1),fill=c)
  for x in [4,26]:
   r(x,12+t%2*3,10,8,'#78b7cd');r(x+2,11+t%2*3,6,7,'#c5f3ff')
  for x in [14,24]:r(x,6,2,6,ink);r(x-1,5,4,3,gold);r(x,28,3,3,ink)
  r(11,11,18,17,ink);r(9,14,22,11,ink);r(12,10,16,13,gold);r(10,13,20,8,gold);r(13,23,14,3,gold)
  r(12,14,16,7,ink);r(14,13,12,9,ink)
  for x in [15,23]:r(x,16,2,1 if t==9 else 4,white)
  r(11,21,3,1,'#ff8870');r(26,21,3,1,'#ff8870')
  if i==0:
   r(14,8,12,3,a)
   for x in [14,19,24]:r(x,5,2,4,a)
   r(19,8,2,2,white)
  if i==1:
   r(10,10,20,3,a);r(14,8,12,3,a);r(8,14,3,6,a);r(29,14,3,6,a);r(28,22,5,2,white)
  if i==2:
   r(21,14,8,8,a);r(22,15,6,6,ink);r(23,16,2,4,white)
   for k in range(5):r(28+k,21+k,2,2,a)
  if i==3:
   r(11,11,18,2,a);r(14,9,12,2,a);r(18,8,4,4,white);r(26,23,8,8,a)
   for k in range(5):r(27+k,26+(k if k<2 else 4-k),1,2,ink)
  frames.append(im.resize((240,240),Image.Resampling.NEAREST))
 frames[0].save(Path(__file__).with_name(name+'.gif'),save_all=True,append_images=frames[1:],duration=100,loop=0)
