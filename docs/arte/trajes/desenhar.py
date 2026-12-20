from PIL import Image,ImageDraw
from pathlib import Path
from math import sin,cos,pi
out=Path(__file__).parent
names='Maestrina Dev Revisora Cientista Artista Engenheira Carteira Exploradora Arquivista Guarda Bombeira Astronauta'.split()
colors='dc3052 14bda6 a568dc 71dafa 7163dd ff8925 4476bf 79aa52 943adb 456fff f34a35 ece6ff'.split()
D='#261e36';G='#ffce40';W='#fff3cf';B='#9be5ff';S='#a7abc8';P='#ff7892';M='#45efbf'
def bee(i,t,sleep):
 im=Image.new('RGB',(64,64),'#10182b')
 d=ImageDraw.Draw(im)
 a='#'+colors[i]
 u=t*pi/12
 b=round(3*sin(u));v=round(3*cos(u))
 y=round(sin(u))+(3 if sleep else 0)
 d.ellipse((14,54,48,57),fill='#080e1c')
 def r(x,z,w,h,c):d.rectangle((x,z+y,x+w-1,z+y+h-1),fill=c)
 def l(x,z,X,Z,c,w=1):d.line((x,z+y,X,Z+y),fill=c,width=w)
 def dot(x,z,h,c):d.ellipse((x-h,z-h+y,x+h,z+h+y),fill=c)
 def star(x,z):r(x-2,z,5,1,G);r(x,z-2,1,5,W)
 for x in [6,37]:
  j=6 if sleep else round(4*cos(4*u))
  r(x,24+j,14,12,'#589cce');r(x+2,22+j,10,12,B);r(x+3,23+j,7,3,W)
  l(x+7,27+j,28,36,'#77bcf2',2)
 for x in [20,32]:r(x,46,7,6,D);r(x+1,48,4,1,S)
 r(17,33,25,14,D);r(18,34,23,10,W if i==3 else a);r(20,46,19,2,G)
 r(28,35,2,9,D);r(29,36,1,6,W);r(19,41,21,3,D);r(27,41,5,3,G)
 r(12,16,34,16,D);r(15,13,28,22,D);r(14,17,30,14,'#f29522');r(16,15,26,18,'#f29522');r(15,17,28,13,G);r(17,15,24,16,G)
 for x in [21,35]:
  if sleep or t==21:r(x-1,26,5,1,D)
  else:r(x,22,3,6,D);r(x,22,2,2,W)
  r(x-2,28,4,2,P)
 r(28,28,4,1,D);r(27,27,1,1,D);r(32,27,1,1,D)
 for x,k in [(21,-1),(37,1)]:l(x,16,x+4*k,8,D,2);dot(x+4*k,8,2,'#674055')
 r(15,36,5,6,D);r(39,35,6,6,D)
 if i==0:
  r(19,12,21,5,'#f49921');r(19,12,21,3,G)
  for x in [19,27,36]:r(x,8,4,6,G);dot(x+1,8,1,W)
  r(27,12,4,4,a);r(25,35,8,3,W)
 elif i==1:
  r(16,12,26,3,a)
  for x in [11,42]:r(x,18,5,12,D);r(x,20,5,7,a)
  l(44,28,38,32,D,2)
 elif i in [2,4]:
  r(12,12,30,6,a);r(16,9,20,5,a);r(19,7,5,3,a)
  for x in [23,31]:r(x,34,5,5,a if i==2 else G)
  if i==4:
   for x,c in [(18,M),(29,P),(36,G)]:r(x,13,3,3,c)
 elif i==3:
  for x in [16,30]:r(x,11,13,9,D);r(x+2,12,9,6,a);l(x+3,17,x+7,13,W,2)
 elif i==8:
  for k in range(13):r(18-k//2,4+k,5+2*k,1,a)
  r(10,16,37,3,a);star(24,11)
 elif i==11:
  d.rounded_rectangle((10,9+y,48,35+y),9,outline=W,width=3);r(10,22,4,8,a);r(44,22,4,8,a)
 else:
  r(15,11,28,7,a);r(19,8,20,6,a);r(12,16,35,3,S if i==9 else a)
  r(26,11,6,6,G);r(28,12,2,3,W)
  if i==9:r(23,4,12,5,a);r(31,3,8,3,a)
  if i==7:r(11,16,37,3,'#cc944e')
 if i==6:
  l(18,35,35,45,'#a96741',3);r(17,12,9,4,W);l(17,12,21,15,D);l(21,15,25,12,D)
 if i==7:
  r(21,9,16,5,'#cf975d');r(20,35,4,9,'#ac723c');r(35,35,4,9,'#ac723c')
 if i==10:
  r(28,6,3,12,G);r(18,38,22,2,G)
 if i==5:
  r(22,34,3,8,W);r(34,34,3,8,W);r(27,12,4,3,W)
 if i==4:
  for x,c in [(21,P),(25,M),(32,G)]:r(x,38,3,3,c)
 if sleep:
  for x,z in [(47,12-b),(54,6-b)]:r(x,z,5,1,B);l(x+4,z,x,z+4,B);r(x,z+4,5,1,B)
 elif i==0:l(42,37,52+b,20+v,W,2);star(52+b,20+v)
 elif i==1:
  r(22,37,24,11,'#525579');r(20,47,28,2,S);r(32,41,4,3,M)
  r(17,34+b,5,4,D);r(43,34-b,5,4,D)
 elif i==2:
  x=38+b;z=26+v;l(x+4,z+4,x+10,z+12,D,3);dot(x,z,7,D);dot(x,z,6,B);dot(x,z,4,'#5e99b9');r(x-3,z-3,3,2,W)
 elif i==3:
  r(45,29,6,9,B);r(42,36,12,9,B);r(43,38,10,6,M)
  for k in range(3):dot(48+round(3*sin(u+k)),28-(t+k*8)%24,1,M)
 elif i==4:
  l(41,40,49+b,26+v,W,3);dot(49+b,25+v,3,P);dot(15,40,6,'#cf865b')
  for x,c in [(12,M),(16,P),(19,G)]:dot(x,39,1,c)
 elif i==5:
  x=49+b;z=26+v;l(40,44,x,z,S,4);dot(x,z,5,S);r(x-2,z-5,5,6,'#10182b')
 elif i==6:
  x=42+b;z=30+v;r(x,z,15,10,W);l(x,z,x+7,z+6,a);l(x+7,z+6,x+14,z,a);dot(x+7,z+6,1,P)
 elif i==7:
  r(20,35,23,12,W);l(22,43,36,37,a,2);dot(31+b,40-v,2,P)
 elif i==8:
  r(37,31+b,20,9,W);r(46,31+b,2,10,a);star(49+v,22-b)
 elif i==9:
  x=41+b;r(x,30,14,14,S);r(x+2,32,10,12,a);r(x+4,43,6,3,S);star(x+7,37)
 elif i==10:
  l(39,38,48,33,G,4)
  for k in range(6):
   q=(t+k*4)%24/24;dot(48+round(14*q),33+round(10*q*q-6*sin(q*pi)),1,B)
 else:
  x=48+b;z=24+v;l(41,39,x,z,W);dot(x,z,4,'#9974ff');star(x,z)
 return im
for rest in (False,True):
 sheets=[]
 for i,n in enumerate(names):
  frames=[bee(i,t,rest) for t in range(24)]
  sheets.append(frames)
  imgs=[f.resize((256,256),0) for f in frames]
  imgs[0].save(out/(n+('-sono' if rest else '')+'.gif'),save_all=True,append_images=imgs[1:],duration=120 if rest else 70,loop=0)
 for group in range(2):
  seq=[]
  for t in range(24):
   frame=Image.new('RGB',(192,128))
   for k in range(6):frame.paste(sheets[group*6+k][t],(k%3*64,k//3*64))
   seq.append(frame.resize((768,512),0))
  seq[0].save(out/f'grupo{group+1}-{int(rest)}.gif',save_all=True,append_images=seq[1:],duration=120 if rest else 70,loop=0)
