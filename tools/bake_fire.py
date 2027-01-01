"""Burns a small wood fire in a box of air and films it, for the flames in the game.

    pip install numpy scipy numba pillow
    python3 tools/bake_fire.py src/assets/tex/flames.webp

The air is solved on a grid: gas leaves the logs, burns where it meets air, heats it, and the
hot air rises, rolls up and pulls in more. What is kept is only the light of the glowing soot,
seen from the front and from the side, 64 frames of each at 30 a second, as one sheet.
It takes about 10 minutes on four cores. A second number makes the grid coarser for a quick look:
0.5 takes seconds.
"""
import os, sys, time
import numpy as np
from numba import get_num_threads, njit, prange
from scipy.fft import dct, dst
from PIL import Image

OUT=sys.argv[1]
S=float(sys.argv[2]) if len(sys.argv)>2 else 2.0
FRAMES,OVERLAP,WARM=64,20,40
W=get_num_threads()
# Fuel, how far heat and gas spread, seconds gas takes to burn out, how much eddies are kept up, lift.
FU,DIFF,TAU,EPS,BUOY=1.35,.022,.38,4.,1.15
NX=NY=int(64*S)-1; NZ=int(96*S)
L=.9; h=L/NX
FPS=30; SUB=4; dt=1/FPS/SUB
rng=np.random.default_rng(5)
f32=np.float32
@njit(parallel=True,fastmath=True,cache=True)
def sample(q,X,Y,Z,out):
    nx,ny,nz=q.shape
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                x=min(max(X[i,j,k],0.),nx-1.001);y=min(max(Y[i,j,k],0.),ny-1.001);z=min(max(Z[i,j,k],0.),nz-1.001)
                a=int(x);b=int(y);c=int(z);u=x-a;v=y-b;w=z-c
                out[i,j,k]=((q[a,b,c]*(1-w)+q[a,b,c+1]*w)*(1-v)+(q[a,b+1,c]*(1-w)+q[a,b+1,c+1]*w)*v)*(1-u)+((q[a+1,b,c]*(1-w)+q[a+1,b,c+1]*w)*(1-v)+(q[a+1,b+1,c]*(1-w)+q[a+1,b+1,c+1]*w)*v)*u
@njit(parallel=True,fastmath=True,cache=True)
def back(u,v,w,s,X,Y,Z):
    nx,ny,nz=u.shape
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                X[i,j,k]=i-s*u[i,j,k];Y[i,j,k]=j-s*v[i,j,k];Z[i,j,k]=k-s*w[i,j,k]
@njit(parallel=True,fastmath=True,cache=True)
def clampmc(q,X,Y,Z,hat,rev,out):
    nx,ny,nz=q.shape
    for i in prange(nx):
        for j in range(ny):
            for k in range(nz):
                x=min(max(X[i,j,k],0.),nx-1.001);y=min(max(Y[i,j,k],0.),ny-1.001);z=min(max(Z[i,j,k],0.),nz-1.001)
                a=int(x);b=int(y);c=int(z)
                lo=1e9;hi=-1e9
                for p in range(2):
                    for r in range(2):
                        for s in range(2):
                            t=q[a+p,b+r,c+s]
                            if t<lo: lo=t
                            if t>hi: hi=t
                e=hat[i,j,k]+.5*(q[i,j,k]-rev[i,j,k])
                out[i,j,k]=min(max(e,lo),hi)
def adv(q,F,B,tmp):
    hat=np.empty_like(q);sample(q,*F,hat)
    rev=np.empty_like(q);sample(hat,*B,rev)
    o=np.empty_like(q);clampmc(q,*F,hat,rev,o);return o
# pressure: open sides and top (p=0), solid floor
kx=2-2*np.cos(np.pi*np.arange(1,NX+1)/(NX+1)); ky=kx[:NY]
kz=2-2*np.cos(np.pi*(np.arange(NZ)+.5)/NZ)
lam=(kx[:,None,None]+ky[None,:,None]+kz[None,None,:]).astype(f32)
def solve(d):
    a=dst(dst(d,1,axis=0,workers=W,norm='ortho'),1,axis=1,workers=W,norm='ortho')
    a=dct(a,4,axis=2,workers=W,norm='ortho')   # quarter wave: Neumann floor, Dirichlet top
    a/=-lam
    a=dct(a,4,axis=2,workers=W,norm='ortho')
    return dst(dst(a,1,axis=0,workers=W,norm='ortho'),1,axis=1,workers=W,norm='ortho')
shape=(NX,NY,NZ)
u,v,w,T,F=[np.zeros(shape,f32) for _ in range(5)]
x=(np.arange(NX)-NX/2+.5)*h; X0,Y0=np.meshgrid(x,x,indexing='ij'); Zc=(np.arange(NZ)+.5)*h
R=np.hypot(X0,Y0);A=np.arctan2(Y0,X0)
coords=[np.zeros(shape,f32) for _ in range(6)]
# Places on the logs where gas comes out. Each waxes and wanes.
def bed(t):
    m=np.zeros_like(R)
    for (px,py,s,a,f,ph) in spots: m+=a*np.exp(-((X0-px)**2+(Y0-py)**2)/s**2)*(.62+.38*np.sin(f*t+ph))
    return np.minimum(m,1.25),int(.07/h)
spots=[]
for i in range(15):
    a=rng.uniform(0,6.28);r=.17*np.sqrt(rng.uniform())
    spots.append((r*np.cos(a),r*np.sin(a),rng.uniform(.028,.05),rng.uniform(.55,1.1),rng.uniform(1.,4.),rng.uniform(0,6.28)))
sponge=1-.06*np.clip((np.maximum(abs(X0),abs(Y0))[:,:,None]/(L/2)-.86)/.14,0,1)-.05*np.clip((Zc/1.35-.9)/.1,0,1)[None,None,:];sponge=sponge.astype(f32)
g=9.8;t0=time.time()
burn,ox,oy,oz,om,dd=[np.zeros(shape,f32) for _ in range(6)]
sponge=np.broadcast_to(sponge,shape).copy()
@njit(parallel=True,fastmath=True)
def burnstep(u,v,w,T,F,burn,ox,oy,oz,om):
    X,Y,Z=T.shape
    for i in prange(X):
        for j in range(Y):
            for k in range(Z):
                f=F[i,j,k];t=T[i,j,k]
                b=f*(1-np.exp(-dt/TAU*(.3+1.6*min(max(1-f,0),1)*min(max(t*2,0),1))))
                burn[i,j,k]=b;F[i,j,k]=f-b;t+=b*2.3;t-=dt*(2.6*min(t,2)**4+.9*t);t=min(max(t,0),1.5);T[i,j,k]=t;w[i,j,k]+=dt*g*BUOY*t
    for i in prange(1,X-1):
        for j in range(1,Y-1):
            for k in range(1,Z-1):
                a=.5*((w[i,j+1,k]-w[i,j-1,k])-(v[i,j,k+1]-v[i,j,k-1]));b=.5*((u[i,j,k+1]-u[i,j,k-1])-(w[i+1,j,k]-w[i-1,j,k]));c=.5*((v[i+1,j,k]-v[i-1,j,k])-(u[i,j+1,k]-u[i,j-1,k]))
                ox[i,j,k]=a;oy[i,j,k]=b;oz[i,j,k]=c;om[i,j,k]=np.sqrt(a*a+b*b+c*c)
    for i in prange(2,X-2):
        for j in range(2,Y-2):
            for k in range(2,Z-2):
                a=om[i+1,j,k]-om[i-1,j,k];b=om[i,j+1,k]-om[i,j-1,k];c=om[i,j,k+1]-om[i,j,k-1];l=EPS*dt/(np.sqrt(a*a+b*b+c*c)+2e-4);a*=l;b*=l;c*=l
                u[i,j,k]+=b*oz[i,j,k]-c*oy[i,j,k];v[i,j,k]+=c*ox[i,j,k]-a*oz[i,j,k];w[i,j,k]+=a*oy[i,j,k]-b*ox[i,j,k]
@njit(parallel=True,fastmath=True)
def diverge(u,v,w,burn,d,fw):
    X,Y,Z=u.shape
    for i in prange(X):
        for j in range(Y):
            for k in range(Z):
                if fw: q=u[i,j,k]-(u[i-1,j,k] if i else u[i,j,k])+v[i,j,k]-(v[i,j-1,k] if j else v[i,j,k])+w[i,j,k]-(w[i,j,k-1] if k else 0)
                else: q=(u[i+1,j,k] if i<X-1 else u[i,j,k])-u[i,j,k]+(v[i,j+1,k] if j<Y-1 else v[i,j,k])-v[i,j,k]+(w[i,j,k+1] if k<Z-1 else w[i,j,k])-w[i,j,k]
                d[i,j,k]=q-burn[i,j,k]/dt*.042*h
@njit(parallel=True,fastmath=True)
def project(u,v,w,p,sp,fw):
    X,Y,Z=u.shape
    for i in prange(X):
        for j in range(Y):
            for k in range(Z):
                P=p[i,j,k]
                if fw: a=(p[i+1,j,k] if i<X-1 else 0)-P;b=(p[i,j+1,k] if j<Y-1 else 0)-P;c=(p[i,j,k+1] if k<Z-1 else 0)-P
                else: a=P-(p[i-1,j,k] if i else 0);b=P-(p[i,j-1,k] if j else 0);c=P-(p[i,j,k-1] if k else P)
                s=sp[i,j,k]
                u[i,j,k]=min(max((u[i,j,k]-a)*s,-7),7);v[i,j,k]=min(max((v[i,j,k]-b)*s,-7),7);w[i,j,k]=min(max((w[i,j,k]-c)*s,-7),7)
@njit(parallel=True,fastmath=True)
def diffuse(q,o):
    X,Y,Z=q.shape
    for i in prange(X):
        for j in range(Y):
            for k in range(Z):
                c=q[i,j,k]
                o[i,j,k]=c+DIFF*((q[i-1,j,k] if i else c)+(q[i+1,j,k] if i<X-1 else c)+(q[i,j-1,k] if j else c)+(q[i,j+1,k] if j<Y-1 else c)+(q[i,j,k-1] if k else c)+(q[i,j,k+1] if k<Z-1 else c)-6*c)
def view(ax,T,F):
    """Light from glowing soot along each line of sight, and how hot it is on average."""
    hot=np.clip((T-.30)/.70,0,1.3)
    e=hot**2.0*(.25+F*1.2)     # soot is there while there is fuel
    I=e.sum(ax)*h*16
    return I
lst=[]
for n in range(WARM+FRAMES+OVERLAP):
    for s in range(SUB):
        t=(n*SUB+s)*dt
        m,kz0=bed(t);m=m.astype(f32)
        n2=max(2,int(.05/h))
        for k in range(kz0,kz0+n2):
            F[:,:,k]=np.maximum(F[:,:,k],m*FU);T[:,:,k]=np.maximum(T[:,:,k],.75*np.minimum(m,1))
            w[:,:,k]+= (m*.5-w[:,:,k])*(m>.2)*.3
        burnstep(u,v,w,T,F,burn,ox,oy,oz,om)
        # a little wind and a little unrest in the air
        u+=dt*.35*np.sin(1.3*t)*(Zc/1.35)[None,None,:].astype(f32); v+=dt*.3*np.cos(1.7*t)*(Zc/1.35)[None,None,:].astype(f32)
        if s%2==0:
            k=rng.integers(2,7,3);p=rng.uniform(0,6.28,3)
            nx=np.sin(X0*k[0]*6+p[0]+Y0*k[1]*5)[:,:,None]*np.sin(Zc*k[2]*3+p[2])[None,None,:]
            u+=(.05*nx).astype(f32);v+=(.05*np.roll(nx,NX//5,0)).astype(f32)
        fw=(n*SUB+s)%2==0
        diverge(u,v,w,burn,dd,fw)
        p=solve(dd)
        project(u,v,w,p,sponge,fw)
        back(u,v,w,dt/h,*coords[:3]);back(u,v,w,-dt/h,*coords[3:])
        Fw,Bw=coords[:3],coords[3:]
        u,v,w,T,F=[adv(q,Fw,Bw,None) for q in (u,v,w,T,F)]
        for q in (u,v,w,T,F): diffuse(q,ox);q[:]=ox
        np.clip(F,0,None,out=F)
    if n>=WARM:
        lst.append(np.stack([view(1,T,F),view(0,T,F)]))
    if n%20==0: print(n,'t%.0f'%(time.time()-t0),'w',w.max(),'T',T.max(),flush=True)
light=np.array(lst,f32)

# Laid out on one sheet: 64 from the front, then 64 from the side, 16 to a row. The end fades into the start, so it loops.
W, H, ACROSS = 80, 160, 16
sheet = np.zeros((H * (2 * FRAMES // ACROSS), W * ACROSS), 'f4')
ease = lambda t: np.clip(t, 0, 1) ** 2 * (3 - 2 * np.clip(t, 0, 1))
for view in (0, 1):
    for i in range(FRAMES):
        frame = light[i, view]
        if i < OVERLAP:
            k = ease(i / OVERLAP)
            frame = frame * k + light[FRAMES + i, view] * (1 - k)
        nx, nz = frame.shape
        # The middle 60 percent across, and all but the top tenth.
        half = int(nx * .31)
        frame = frame[nx // 2 - half: nx // 2 + half + 1, : int(nz * .92)]
        picture = np.sqrt(1 - np.exp(-1.15 * frame)).T[::-1]
        picture = np.asarray(Image.fromarray(picture).resize((W, H), Image.LANCZOS))
        x, y = np.meshgrid(np.linspace(-1, 1, W), np.linspace(1, 0, H))
        picture = np.clip(picture, 0, 1) * ease((1 - np.abs(x)) / .2) * ease((1 - y) / .25)
        picture[:, [0, -1]] = 0
        picture[0] = 0
        n = view * FRAMES + i
        sheet[(n // ACROSS) * H: (n // ACROSS + 1) * H, (n % ACROSS) * W: (n % ACROSS + 1) * W] = picture
Image.fromarray((sheet * 255 + .5).astype('u1')).convert('RGB').save(OUT, quality=72, method=6)
