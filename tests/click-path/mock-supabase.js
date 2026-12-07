/* 믓 화면 점검용 가짜 Supabase (tests/click-path/run.js 전용). 실제 서버에 연결하지 않는다.
   window.__SESSION=1 이면 로그인된 상태로 시작, window.__DELAY=ms 이면 insert 응답을 지연시킨다. */
(()=>{const uid='u1';const D=window.__DB={profiles:[{id:uid,email:'m@x.com',name:'홍길동',role:'member',level:'초급',trainer_id:null,onboarded:true,terms_agreed_at:'2026-01-01',goal:'근력·체력',center_name:'',member_code:'M000001',is_managed:false,fat_mass:null}],
 workout_logs:[],inbody_records:[],pt_schedules:[],log_trainer_notes:[],exercises:[{id:1,body_part:'가슴',name:'벤치프레스',equipment:'바벨',primary_muscles:['chest'],secondary_muscles:['front_delt','triceps'],cue:'날개뼈를 모아 가슴을 열고, 바가 가슴 아래쪽에 닿게 내렸다 밀어요'},{id:2,body_part:'등',name:'랫풀다운(오버그립)',equipment:'케이블',primary_muscles:['lats'],secondary_muscles:['biceps','mid_back','rear_delt'],cue:'가슴을 열고 팔꿈치를 옆구리로 끌어내리듯 당겨요'}],member_notes:[],sheet_links:[],exercise_feedback:[]};
 const days=n=>{const d=new Date();d.setDate(d.getDate()-n);return d.toISOString().slice(0,10)};
 for(let i=0;i<40;i++)D.workout_logs.push({id:'l'+i,user_id:uid,log_date:days(i*3),part:'가슴',exercise:'벤치프레스',sets:[{w:40,r:10}],feedback:'',note:'',is_pt:i===1,imported:false,created_at:''});
 window.__calls=[];
 class Q{constructor(t){this.t=t;this.f=[];this.op='select'}select(){return this}eq(k,v){if(!String(k).includes('.'))this.f.push(r=>r[k]===v);return this}   /* 임베드 필터(workout_logs.user_id)는 가짜 DB에서 무시 */or(str){const ps=String(str).split(',').map(x=>{const [k,op,...v]=x.split('.');return r=>String(r[k])===v.join('.')});this.f.push(r=>ps.some(f=>f(r)));return this}in(k,vs){this.f.push(r=>vs.includes(r[k]));return this}gte(k,v){this.f.push(r=>r[k]>=v);return this}limit(){return this}order(){return this}range(a,b){this.r=[a,b];return this}
  maybeSingle(){this.one=1;return this}single(){this.one=1;return this}
  insert(v){this.op='insert';this.v=v;return this}update(v){this.op='update';this.v=v;return this}delete(){this.op='delete';return this}upsert(v){this.op='insert';this.v=v;return this}
  then(res,rej){window.__calls.push([this.t,this.op,this.v]);const T=D[this.t];let rows=T.filter(r=>this.f.every(f=>f(r)));
   if(this.op==='insert'){const a=[].concat(this.v).map(x=>({id:'n'+Math.random(),...x}));T.push(...a);rows=a}
   if(this.op==='update')rows.forEach(r=>Object.assign(r,this.v));
   if(this.op==='delete')rows.forEach(r=>T.splice(T.indexOf(r),1));
   if(this.r)rows=rows.slice(this.r[0],this.r[1]+1);
   const out={data:this.one?rows[0]||null:rows,error:null};return(this.op==='insert'&&window.__DELAY?new Promise(r=>setTimeout(()=>r(out),window.__DELAY)):Promise.resolve(out)).then(res,rej)}}
 let session=window.__SESSION?{user:{id:uid}}:null;
 window.supabase={createClient:()=>({from:t=>new Q(t),rpc:(n,a)=>{window.__calls.push(['rpc',n,a]);if(n==='agree_terms')D.profiles[0].terms_agreed_at='now';return Promise.resolve({data:n==='my_trainer_code'?'1234':null,error:null})},
  functions:{invoke:()=>Promise.resolve({data:{},error:null})},
  auth:{getSession:async()=>({data:{session}}),getUser:async()=>({data:{user:{id:uid}}}),signOut:async()=>{session=null;return{}},
   signInWithPassword:async()=>{session={user:{id:uid}};return{data:{user:{id:uid}},error:null}},signUp:async()=>({data:{},error:null}),signInWithOAuth:async()=>({error:null}),setSession:async()=>({error:null})}})};})();
