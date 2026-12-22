const i=bu.input; const R=bu.world.land.roads; const V=new bu.THREE.Vector3(); window.ctl={};
i.poll=()=>{ const t=g.truck,f=t.forward(V),m=g.mission; const a=R.at(g.road,g.s+m.dir*(9+t.speed*.75)); const dx=a.x-a.tz*2.4*m.dir-t.p.x,dz=a.z+a.tx*2.4*m.dir-t.p.z; const lx=dx*f.z-dz*f.x; Object.assign(i,{back:1,brake:0,boost:false,hand:false,anchor:false,glance:false,steer:Math.max(-1,Math.min(1,-(2*lx*3.4)/(dx*dx+dz*dz)/(0.62/(1+t.speed*.066))))},ctl); };
const run=(s)=>{for(let k=0;k<s*60;k++){g.update(1/60);bu.world.storm(1/60);bu.world.debris.update(1/60);bu.U.uTime.value+=1/60;}}; const pic=()=>{for(let k=0;k<4;k++){run(1/60);bu.draw(1/60);}};
const gap=()=>g.tornado.gapTo(g.truck.p.x,g.truck.p.z);
