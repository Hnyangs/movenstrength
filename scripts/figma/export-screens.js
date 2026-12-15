/* 믓 화면을 Figma 보드용 SVG로 뽑는다 (네트워크 없이 가짜 Supabase로 index.html 을 연다).
   실행: node scripts/figma/export-screens.js <출력 폴더> [폰트 폴더]
   폰트 폴더 = npm pack pretendard @fontsource/ibm-plex-mono 를 푼 곳 (없으면 시스템 글꼴로 잰다).
   결과: <출력>/screens/<ID>.svg, <출력>/screens/<ID>.png(확인용), <출력>/screens.json */
const {chromium}=require('playwright');const fs=require('fs');const path=require('path');
const root=path.join(__dirname,'..','..'),out=path.resolve(process.argv[2]||'figma-out'),fontDir=process.argv[3];
fs.mkdirSync(path.join(out,'screens'),{recursive:true});
const mock=fs.readFileSync(path.join(root,'tests/click-path/mock-supabase.js'),'utf8');
const conv=fs.readFileSync(path.join(__dirname,'dom2svg.js'),'utf8');
const fontCss=`<style>@font-face{font-family:'Pretendard Variable';font-weight:45 920;src:url(/fonts/pretendard.woff2) format('woff2')}
@font-face{font-family:'IBM Plex Mono';font-weight:500;src:url(/fonts/plex-500.woff2) format('woff2')}@font-face{font-family:'IBM Plex Mono';font-weight:700;src:url(/fonts/plex-700.woff2) format('woff2')}</style>`;
let html=fs.readFileSync(path.join(root,'index.html'),'utf8')
  .replace(/<link rel="stylesheet" href="https:\/\/cdn[^>]+>/,fontCss).replace(/<link[^>]+fonts\.googleapis[^>]+>/g,'')
  .replace(/<script src="https:\/\/cdn[^>]+><\/script>/,'<script>'+mock+'</script>');
const trainerHtml=html.replace("role:'member',level:'초급',trainer_id:null","role:'trainer',level:'고급',trainer_id:null");
const fontFiles=fontDir?{'pretendard.woff2':'pretendard-1.3.9/package/dist/web/variable/woff2/PretendardVariable.woff2','plex-500.woff2':'fontsource-ibm-plex-mono-5.0.8/package/files/ibm-plex-mono-latin-500-normal.woff2','plex-700.woff2':'fontsource-ibm-plex-mono-5.0.8/package/files/ibm-plex-mono-latin-700-normal.woff2'}:{};

/* 화면에 보일 예시 데이터 (가짜 DB에 넣는다) */
const SEED=`(trainer)=>{const D=__DB,d=n=>addDays(today(),-n),me=D.profiles[0];
 me.name=trainer?'박코치':'김지은';me.gender='여성';me.height=163;
 const EX=[['가슴','벤치프레스'],['가슴','인클라인 덤벨 프레스'],['등','랫풀다운(오버그립)'],['등','바벨 로우'],['하체','스쿼트'],['하체','루마니안 데드리프트'],['하체','레그 프레스'],['어깨','숄더 프레스'],['어깨','사이드 레터럴 레이즈'],['삼두','케이블 푸시다운'],['이두','덤벨 컬']];
 EX.forEach(([p,n],i)=>{if(!D.exercises.find(e=>e.name===n))D.exercises.push({id:100+i,body_part:p,name:n,equipment:'바벨',primary_muscles:['quads'],secondary_muscles:['glutes'],cue:'등을 곧게 펴고 천천히 내려갔다 올라와요'})});
 const uid=trainer?'m1':me.id;D.workout_logs.length=0;
 const plan=[[0,[0,1,9]],[2,[4,5,6]],[3,[2,3,10]],[5,[7,8,9]],[6,[0,1]],[8,[4,5]],[9,[2,3]],[12,[7,8]],[13,[0,9]],[15,[4,6]],[16,[2,10]],[19,[0,1,9]],[20,[4,5,6]],[23,[2,3]],[26,[7,8]],[30,[0,1]],[33,[4,5]],[40,[2,3]],[50,[0,1]],[60,[4,5]],[95,[0]]];
 let k=0;plan.forEach(([n,xs])=>xs.forEach((x,j)=>{const [p,e]=EX[x],w=[40,16,45,40,60,50,120,25,6,20,8][x]+(n<10?2.5:0);
  D.workout_logs.push({id:'g'+(k++),user_id:uid,log_date:d(n),part:p,exercise:e,sets:[{w,r:10},{w,r:9},{w,r:8}],feedback:n===0&&j===0?'마지막 세트 자세가 흔들렸어요. 다음엔 2.5kg 유지':'',note:'',is_pt:trainer?n%3===0:n===3,imported:false,created_at:d(n)+'T10:0'+j,seq:j})}));
 D.inbody_records=[[0,58.2,23.1,16.4,5],[30,59.0,22.8,17.3,6],[60,59.6,22.4,18.1,6]].map(([n,w,m,f,v],i)=>({id:'ib'+i,user_id:uid,measured_on:d(n),weight:w,muscle:m,fat_mass:f,fat_pct:+(f/w*100).toFixed(1),visceral_fat:v,created_at:d(n)}));
 if(trainer){
  [['m2','이서준','M222222',[1,4,7,9]],['m3','최민아','M333333',[0,2,5,8,11,13,16]],['m4','정하늘','M444444',[12,19]]].forEach(([id,name,code,ds])=>{
   D.profiles.push({id,email:id+'@y.com',name,role:'member',level:'루티너',trainer_id:me.id,onboarded:true,terms_agreed_at:'2026-01-01',member_code:code,is_managed:false,goal:'다이어트',center_name:''});
   ds.forEach((n,i)=>D.workout_logs.push({id:id+'l'+i,user_id:id,log_date:d(n),part:'하체',exercise:'스쿼트',sets:[{w:40,r:12}],feedback:'',note:'',is_pt:i%2===0,imported:false,created_at:d(n)}))});
  if(!D.profiles.find(p=>p.id==='m1'))D.profiles.push({id:'m1',email:'m@y.com',name:'김지은',role:'member',level:'빌더',trainer_id:me.id,onboarded:true,terms_agreed_at:'2026-01-01',member_code:'M111111',is_managed:false,goal:'근력·체력',center_name:''});
  const m1=D.profiles.find(p=>p.id==='m1');m1.name='김지은';m1.goal='근력·체력';m1.level='빌더';
  me.center_name='믓 스튜디오 성수';me.career='8년';me.specialty='체형 교정, 근력';me.bio='무게보다 자세부터 같이 잡아요.';
  D.pt_schedules=[['m1',0,'10:00','하체 근력'],['m3',0,'14:00','다이어트 서킷'],['m2',0,'19:00','상체 밀기'],['m1',2,'10:00',''],['m3',3,'15:00',''],['m4',4,'20:00','']].map(([m,n,t,g],i)=>({id:'p'+i,member_id:m,trainer_id:me.id,pt_date:addDays(today(),n),pt_time:t,goal:g,status:'scheduled'}));
 }else{
  me.trainer_id='t1';me.goal='근력·체력';
  D.profiles.push({id:'t1',email:'t@y.com',name:'박코치',role:'trainer',level:'고급',trainer_id:null,onboarded:true,terms_agreed_at:'2026-01-01',center_name:'믓 스튜디오 성수',career:'8년',specialty:'체형 교정, 근력',bio:'무게보다 자세부터 같이 잡아요.'});
  D.pt_schedules=[{id:'p1',member_id:me.id,trainer_id:'t1',pt_date:addDays(today(),1),pt_time:'19:00',goal:'하체 근력',status:'scheduled'},{id:'p2',member_id:me.id,trainer_id:'t1',pt_date:addDays(today(),4),pt_time:'19:00',goal:'',status:'scheduled'}];
 }
 return loadExercises().then(()=>loadData()).then(()=>render())}`;

/* 화면 목록: [ID, 이름, 상태 라벨, 역할(m|t|anon), 준비 코드] */
const S=[
 ['C01','로그인','기본','anon',''],
 ['C01-2','로그인','이메일 펼침 · 회원가입','anon',"st.emailOpen=true;st.authMode='signup';render()"],
 ['C02','온보딩','간편 로그인 첫 가입','m',"st.me.onboarded=false;render()"],
 ['C03','약관 동의','동의 기록 없는 기존 사용자','m',"st.me.terms_agreed_at=null;render()"],
 ['C04','운동 목표','목표 미선택','m',"st.me.goal='';render()"],
 ['M01','홈','오늘 운동함','m',"go('home')"],
 ['M01-2','홈','쉬는 중 · 빈 상태','m',"__DB.workout_logs.length=0;loadData().then(()=>{go('home')})"],
 ['M02','기록','운동 선택 전','m',"go('record')"],
 ['M02-2','기록','검색 중','m',"go('record');setTimeout(()=>{const i=document.querySelector('#ex-q-0');i.value='프레스';i.dispatchEvent(new Event('input',{bubbles:true}))},50)"],
 ['M02-3','기록','추천 루틴으로 시작','m',"go('home');startRoutine()"],
 ['M03','PT','예정 PT · 지난 PT 기록','m',"go('pt')"],
 ['M04','마이','기본','m',"go('my')"],
 ['M05','운동 기록','전체','m',"st.histFrom='my';go('history')"],
 ['M05-2','운동 기록','운동 하나 골랐을 때','m',"st.histFrom='my';st.hf.ex='벤치프레스';go('history')"],
 ['M06','인바디','기록 3개','m',"go('inbody')"],
 ['M07','운동 등급','현재 등급 표시','m',"go('level')"],
 ['M08','내 정보','회원','m',"go('profile')"],
 ['M09','운동 가이드','전체','m',"go('guide')"],
 ['S01','다른 추천 보기','바텀시트','m',"go('home');openAlt()"],
 ['S02','운동 설명','바텀시트','m',"go('record');exGuideOpen('가슴','벤치프레스')"],
 ['S03','회원 탈퇴','바텀시트','m',"go('profile');st.wd=true;render()"],
 ['S08','토스트','저장 완료','m',"go('record');toast('오늘도 한 건 했다.')"],
 ['T01','홈','회원 현황','t',"go('home')"],
 ['T02','수업 기록','회원 선택 후','t',"openPT('m1')"],
 ['T03','일정','일 보기','t',"st.ptMode='day';go('pt')"],
 ['T03-2','일정','주 보기','t',"st.ptMode='week';go('pt')"],
 ['T04','마이','트레이너','t',"go('my')"],
 ['T05','회원 관리','회원 선택','t',"go('members');pickMember('m1')"],
 ['T06','회원 운동 기록','김지은','t',"openMember('m1')"],
 ['T07','회원 인바디','김지은','t',"go('members');pickMember('m1');setTimeout(()=>go('inbody'),200)"],
 ['T08','내 정보','트레이너 프로필','t',"go('profile')"],
 ['S04','PT 일정 등록','바텀시트','t',"go('pt');ptOpenForm('16:00')"],
 ['S05','PT 상세','바텀시트','t',"go('pt');ptShow('p0')"],
 ['S06','회원 등록','검색 모달','t',"go('members');st.reg=true;render()"],
];

(async()=>{const b=await chromium.launch();const meta=[];
 for(const [id,name,state,role,code] of S){
  const ctx=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:1});const p=await ctx.newPage();
  p.on('pageerror',e=>console.log(id,'PAGEERROR',e.message));
  await p.addInitScript((r)=>{window.__SESSION=r==='anon'?0:1;Math.random=(s=>()=>(s=(s*16807)%2147483647)/2147483647)(7)},role);
  await p.route('http://app.test/fonts/*',r=>{const f=fontFiles[path.basename(r.request().url())];return f?r.fulfill({path:path.join(fontDir,f),contentType:'font/woff2'}):r.fulfill({status:404})});
  await p.route('http://app.test/brand/**',r=>{const f=path.join(root,new URL(r.request().url()).pathname);return fs.existsSync(f)?r.fulfill({path:f}):r.fulfill({status:404})});
  await p.route('http://app.test/',r=>r.fulfill({contentType:'text/html',body:role==='t'?trainerHtml:html}));
  await p.goto('http://app.test/');await p.addStyleTag({content:'*,*::before,*::after{animation:none!important;transition:none!important}'});await p.waitForTimeout(400);
  if(role!=='anon')await p.evaluate(`(${SEED})(${role==='t'})`);
  await p.waitForTimeout(250);
  if(code)await p.evaluate(code);
  await p.waitForTimeout(500);await p.evaluate(()=>document.fonts.ready);
  await p.evaluate(()=>{document.activeElement?.blur();window.scrollTo(0,0)});
  const MAXH=id.startsWith('S')?844:2200,h=await p.evaluate(M=>Math.min(M,Math.max(844,Math.ceil(document.documentElement.scrollHeight))),MAXH);
  await p.setViewportSize({width:390,height:h});await p.waitForTimeout(200);
  const h2=await p.evaluate(M=>Math.min(M,Math.max(844,Math.ceil(document.documentElement.scrollHeight))),MAXH);
  if(h2!==h){await p.setViewportSize({width:390,height:h2});await p.waitForTimeout(150)}
  const H=Math.max(h,h2);
  await p.addScriptTag({content:conv});
  const svg=await p.evaluate(([H])=>__dom2svg(390,H,getComputedStyle(document.body).backgroundColor),[H]);
  fs.writeFileSync(path.join(out,'screens',id+'.svg'),svg);
  await p.screenshot({path:path.join(out,'screens',id+'.png')});
  meta.push({id,name,state,role,h:H});console.log(id,name,state,H);await ctx.close()}
 fs.writeFileSync(path.join(out,'screens.json'),JSON.stringify(meta,null,1));await b.close()})();
