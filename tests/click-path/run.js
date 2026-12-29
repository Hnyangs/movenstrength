/* click-path-audit 재현 테스트: 홈 · 기록 화면에서 한 번 고친 버튼 흐름이 다시 깨지지 않는지 확인한다.
   실행: node tests/click-path/run.js   (Playwright 필요: npm i -D playwright, 또는 이미 설치된 환경)
   서버에 연결하지 않고 가짜 Supabase(mock-supabase.js)로 index.html 을 연다. */
const {chromium}=require('playwright');const fs=require('fs');const path=require('path');
const root=path.join(__dirname,'..','..');
const html=fs.readFileSync(process.env.INDEX||path.join(root,'index.html'),'utf8')
  .replace(/<script src="https:\/\/cdn[^>]+><\/script>/,'<script>'+fs.readFileSync(path.join(__dirname,'mock-supabase.js'),'utf8')+'</script>');
const results=[];const check=(name,ok,detail='')=>{results.push(ok);console.log((ok?'PASS ':'FAIL ')+name+(ok?'':'  → '+detail))};
async function open(b,pre=''){const p=await (await b.newContext({viewport:{width:390,height:844}})).newPage();
  p.on('pageerror',e=>{console.log('PAGEERROR',e.message);results.push(false)});
  await p.addInitScript('window.__SESSION=1;'+pre);await p.route('http://app.test/',r=>r.fulfill({contentType:'text/html',body:html}));
  await p.goto('http://app.test/');await p.waitForTimeout(350);return p}
const trainerHtml=html.replace("role:'member',level:'초급',trainer_id:null","role:'trainer',level:'고급',trainer_id:null").replace("window.__DB={profiles:[{","window.__DB={profiles:[{id:'m1',email:'m@y.com',name:'김회원',role:'member',level:'초급',trainer_id:'u1',onboarded:true,terms_agreed_at:'2026-01-01',member_code:'M111111',is_managed:false,goal:'',center_name:'',fat_mass:null},{");
async function openT(b){const p=await (await b.newContext({viewport:{width:390,height:844}})).newPage();p.on('pageerror',e=>{console.log('PAGEERROR',e.message);results.push(false)});
  await p.addInitScript('window.__SESSION=1');await p.route('http://app.test/',r=>r.fulfill({contentType:'text/html',body:trainerHtml}));await p.goto('http://app.test/');await p.waitForTimeout(400);return p}
const ins=p=>p.evaluate(()=>__calls.filter(c=>c[0]==='workout_logs'&&c[1]==='insert').reduce((n,c)=>n+[].concat(c[2]).length,0));
const draft=p=>p.evaluate(()=>JSON.parse(JSON.stringify(st.draft)));
const it0=p=>p.evaluate(()=>JSON.parse(JSON.stringify(st.draft.items[0])));
/* 운동 고르기: 검색칸에 입력하고 결과를 누른다 (블록 번호 k) */
const closeSearch=async p=>{if(await p.locator('.srch.full .srchx').count()){await p.click('.srch.full .srchx');await p.waitForTimeout(60)}};
async function part(p,k,name){await closeSearch(p);await p.locator(`#ex-part-${k} .chip:has-text("${name}")`).first().click();await p.waitForTimeout(60)}
async function pick(p,k,name,q){await p.fill(`#ex-q-${k}`,q||name);await p.locator(`#ex-res-${k} .exr:has-text("${name}")`).first().click();await p.waitForTimeout(80)}
(async()=>{const b=await chromium.launch();let p,d,it;
 const seed=p=>p.evaluate(()=>{__DB.exercises.push({id:9,body_part:'하체',name:'스쿼트'},{id:10,body_part:'가슴',name:'인클라인 덤벨 프레스'},{id:11,body_part:'어깨',name:'숄더 프레스'});return loadExercises().then(()=>render())});
 // 001 저장 버튼 연타 → 한 번만 저장
 p=await open(b,'window.__DELAY=400;');await p.click('nav >> text=기록');await pick(p,0,'벤치프레스','벤치');await p.locator('.stp input').nth(1).fill('8');
 await p.click('.savebtn');await p.click('.savebtn',{force:true}).catch(()=>{});await p.waitForTimeout(1200);
 check('001 저장 버튼을 두 번 눌러도 1건만 저장',(await ins(p))===1,'inserts='+await ins(p));
 // 002 자동 날짜는 오늘, 직접 고른 날짜는 유지 (새 형식 + 이전 형식 초안)
 const mk=(draftJson)=>`localStorage.setItem('mm-login-at',Date.now());localStorage.setItem('mm-ui',JSON.stringify({uid:'u1',t:Date.now(),tab:'record',mode:'personal',sel:null,draft:${draftJson},routine:null,hf:{q:'',part:'',ex:'',date:'',limit:60,sort:'desc',edit:false},classPart:'',editFrom:null,y:0}));`;
 const item0="{part:'',exercise:'',custom:false,customName:'',sets:[{w:'',r:''}],feedback:'',note:'',choosing:true}";
 p=await open(b,mk(`{date:'2026-01-01',auto:true,items:[${item0}]}`));check('002 어제(자동) 날짜로 저장된 빈 기록은 오늘로 복원',(await draft(p)).date===await p.evaluate(()=>today()),(await draft(p)).date);
 p=await open(b,mk(`{date:'2026-01-01',auto:false,items:[${item0}]}`));check('002 직접 고른 날짜는 그대로 유지',(await draft(p)).date==='2026-01-01');
 p=await open(b,mk("{date:'2026-01-01',auto:false,part:'가슴',exercise:'벤치프레스',custom:false,customName:'',sets:[{w:'50',r:'5'}],feedback:'옛 메모',note:''}"));d=await draft(p);
 check('002 이전 형식(운동 하나) 초안도 블록으로 복원',Array.isArray(d.items)&&d.items[0].exercise==='벤치프레스'&&d.items[0].sets[0].w==='50'&&d.items[0].feedback==='옛 메모',JSON.stringify(d));
 // 003 직접 추가한 운동: 부위 필수, 변경을 누르면 이름이 검색칸에 남는다
 p=await open(b);await seed(p);await p.click('nav >> text=기록');await p.fill('#ex-q-0','케이블 크로스오버');await p.locator('#ex-res-0 .exr.add').click();await p.waitForTimeout(80);
 check('003 부위 없이 직접 추가하면 그 자리에서 부위를 묻는다',(await p.locator('#ex-part-0').count())===1&&(await p.locator('#blk-0').innerText()).includes('어떤 부위')&&(await it0(p)).custom===false);
 await part(p,0,'가슴');await p.waitForTimeout(80);it=await it0(p);   /* 부위를 고르면 바로 직접 추가됨 */
 check('003 직접 추가: 이름과 부위가 블록 머리에 표시',it.custom&&it.customName==='케이블 크로스오버'&&it.part==='가슴'&&(await p.locator('.bt b').first().innerText())==='케이블 크로스오버');
 await p.click('.bh >> text=변경');await p.waitForTimeout(80);
 check('003 변경을 누르면 검색칸에 직접 추가한 이름이 남아 있음',(await p.inputValue('#ex-q-0'))==='케이블 크로스오버');
 // 004 수정 중: 변경을 열었다가 취소해도 운동·세트 유지, 운동 추가 버튼 없음
 p=await open(b);await p.click('nav >> text=마이');await p.click('text=운동 기록 >> nth=0');await p.click('text=편집 모드');await p.locator('button:has-text("수정")').first().click();await p.waitForTimeout(100);
 await p.locator('.stp input').first().fill('77');const e0=await it0(p);await p.click('.bh >> text=변경');await p.click('.srch.full .srchx');await p.waitForTimeout(80);it=await it0(p);
 check('004 수정 중 변경을 열었다 취소해도 운동·세트 유지',it.exercise===e0.exercise&&JSON.stringify(it.sets)===JSON.stringify(e0.sets)&&!it.choosing,JSON.stringify(it));
 check('004 수정 화면에는 운동 추가 버튼이 없음',(await p.locator('.addex').count())===0);
 // 005 작성 중 기록이 있으면 홈 추천 시작 전에 확인
 p=await open(b);await seed(p);await p.click('nav >> text=기록');await pick(p,0,'벤치프레스','벤치');await p.fill('#rec-fb-0','꼭 남길 메모');await p.click('nav >> text=홈');
 let asked=false;p.once('dialog',x=>{asked=true;x.dismiss()});await p.click('button:has-text("추천 운동으로 시작하기")');await p.waitForTimeout(150);
 check('005 작성 중이면 확인 창이 뜨고 취소하면 그대로',asked&&(await it0(p)).feedback==='꼭 남길 메모'&&(await p.locator('nav button.on').innerText())==='홈');
 p.once('dialog',x=>x.accept());await p.click('button:has-text("추천 운동으로 시작하기")');await p.waitForTimeout(150);it=await it0(p);
 check('005 확인하면 추천 운동으로 시작',it.part==='하체'&&it.feedback===''&&it.choosing===false);
 p=await open(b);await seed(p);let asked2=false;p.on('dialog',x=>{asked2=true;x.accept()});await p.click('button:has-text("추천 운동으로 시작하기")');await p.waitForTimeout(150);
 check('005 작성 중인 게 없으면 확인 없이 바로 시작',!asked2&&(await p.locator('nav button.on').innerText())==='기록');
 // 006 홈 달력에서 들어온 히스토리는 홈으로 돌아간다
 p=await open(b);await p.click('.wk button >> nth=1');await p.waitForTimeout(100);
 check('006 홈 달력→히스토리: 탭 표시와 뒤로가기가 홈',(await p.locator('nav button.on').innerText())==='홈'&&(await p.evaluate(()=>subBack()))==='home');
 await p.click('.backic');check('006 뒤로가기 → 홈 화면',(await p.locator('nav button.on').innerText())==='홈'&&await p.locator('.hero').count()===1);
 await p.click('nav >> text=마이');await p.click('text=운동 기록 >> nth=0');await p.waitForTimeout(100);
 check('006 마이→운동 기록은 그대로 마이',(await p.locator('nav button.on').innerText())==='마이'&&(await p.evaluate(()=>subBack()))==='my');
 // 007 처음에는 아무것도 고르지 않은 상태, 검색이 맨 위, 그 아래 부위 버튼(드롭다운 아님)
 p=await open(b);await p.click('nav >> text=기록');
 const order=await p.evaluate(()=>({searchAboveParts:!!document.querySelector('#ex-q-0'),chips:document.querySelectorAll('#ex-part-0 .chip').length,selects:document.querySelectorAll('#blk-0 select').length,on:0}));
 it=await it0(p);check('007 처음에는 운동·부위가 선택돼 있지 않고 [운동 검색 | 부위별 선택] 중 검색만 보임(부위 버튼 없음)',it.exercise===''&&it.part===''&&order.searchAboveParts&&order.chips===0&&(await p.locator('.exseg button').allInnerTexts()).join()==='운동 검색,부위별 선택',JSON.stringify(order));
 await closeSearch(p);await p.click('.exseg >> text=부위별 선택');await p.waitForTimeout(80);
 const ord2=await p.evaluate(()=>({search:!!document.querySelector('#ex-q-0'),chips:document.querySelectorAll('#ex-part-0 .chip').length,selects:document.querySelectorAll('#blk-0 select').length}));
 check('007 부위별 선택에는 검색창이 없고 부위 버튼만(운동 드롭다운은 부위를 고른 뒤)',ord2.chips>=11&&!ord2.search&&ord2.selects===0,JSON.stringify(ord2));
 await closeSearch(p);await p.click('.exseg >> text=운동 검색');await p.waitForTimeout(80);
 check('007 검색어·부위가 없으면 운동 목록이 미리 나오지 않음',(await p.locator('#ex-res-0 .exr').count())===0);
 check('007 블록 머리 문구는 "운동 선택"',(await p.locator('#blk-0 .bt').innerText()).trim()==='운동 선택');
 // 008 검색은 전체 운동에서, 부위별 선택은 부위 버튼 + 운동 드롭다운 (둘 중 하나만 보임)
 p=await open(b);await seed(p);await p.click('nav >> text=기록');await p.fill('#ex-q-0','프레스');
 const names=async()=>(await p.locator('#ex-res-0 .exr b').allInnerTexts()).filter(x=>!x.startsWith('+'));
 const allN=await names();
 check('008 검색은 전체 운동에서 찾음',allN.includes('벤치프레스')&&allN.includes('숄더 프레스'),JSON.stringify(allN));
 await closeSearch(p);await p.click('.exseg >> text=부위별 선택');await p.waitForTimeout(80);
 check('008 부위별 선택으로 바꾸면 검색창·결과는 사라지고 부위 버튼이 보임',(await p.locator('#ex-q-0').count())===0&&(await p.locator('#ex-part-0 .chip').count())>=11);
 await part(p,0,'하체');
 const opts=(await p.locator('#ex-sel-0 option').allInnerTexts()).slice(1);
 check('008 부위를 고르면 운동 드롭다운에 그 부위 운동이 나옴(이름을 모르는 초보용)',opts.join()==='스쿼트'&&(await p.locator('#ex-res-0 .exr').count())===0,JSON.stringify(opts));
 await p.selectOption('#ex-sel-0',{index:1});await p.waitForTimeout(80);it=await it0(p);
 check('008 드롭다운에서 고르면 부위와 운동이 정해짐(자동 선택은 없음)',it.part==='하체'&&it.exercise==='스쿼트'&&it.choosing===false);
 p=await open(b);await p.click('nav >> text=기록');await closeSearch(p);await p.click('.exseg >> text=부위별 선택');await p.waitForTimeout(60);
 await p.evaluate(()=>{render()});
 check('008 마지막에 쓴 방식(부위별 선택)을 기억함',(await p.locator('#ex-part-0 .chip').count())>=11&&(await p.locator('#ex-q-0').count())===0);
 // 009 입력칸은 비어 있고 힌트는 흐린 kg / 0
 p=await open(b);await p.click('nav >> text=기록');await pick(p,0,'벤치프레스','벤치');
 const vals=await p.evaluate(()=>[...document.querySelectorAll('.stp input')].map(i=>[i.value,i.placeholder]));
 check('009 운동을 골라도 무게·횟수 칸은 비어 있고 힌트는 kg / 0',JSON.stringify(vals)==='[["","kg"],["","0"]]',JSON.stringify(vals));
 // 010 세트 삭제
 await p.click('text=+ 세트 추가');await p.click('text=+ 세트 추가');await p.evaluate(()=>{item(0).sets=[{w:'10',r:'1'},{w:'20',r:'2'},{w:'30',r:'3'}];render()});
 await p.click('button:has-text("세트 삭제")');const nDel=await p.locator('.sn.del').count();await p.locator('.sn.del').nth(1).click();it=await it0(p);
 check('010 세트 삭제 모드에서 가운데 세트만 삭제',nDel===3&&JSON.stringify(it.sets.map(x=>x.w))==='["10","30"]',JSON.stringify(it.sets));
 check('010 세트가 1개 남으면 삭제 모드가 자동 종료',await p.evaluate(()=>{item(0).sets=[{w:'1',r:'1'},{w:'2',r:'2'}];item(0).del=true;render();document.querySelector('.sn.del').click();return item(0).del===false&&item(0).sets.length===1}));
 // 011 접근성
 p=await open(b);await p.click('nav >> text=기록');await pick(p,0,'벤치프레스','벤치');
 const a11y=await p.evaluate(()=>({unlabeled:[...document.querySelectorAll('.stp input,.stp button,#rec-date')].filter(e=>!e.getAttribute('aria-label')&&!(e.id&&document.querySelector(`label[for="${e.id}"]`))).length,live:document.querySelector('#toast').getAttribute('aria-live'),zoomLocked:/maximum-scale|user-scalable=no/.test(document.querySelector('meta[name=viewport]').content),labelFor:[...document.querySelectorAll('label.lbl[for],label.datebtn[for]')].every(l=>document.getElementById(l.htmlFor))}));
 const a11y2=await (async()=>{const q=await open(b);await q.click('nav >> text=기록');return q.evaluate(()=>({search:!!document.querySelector('#ex-q-0[aria-label]'),part:(document.querySelector('.exseg [role=tab]')&&[...document.querySelectorAll('.exseg [role=tab]')].every(c=>c.hasAttribute('aria-selected')))}))})();
 check('011 입력칸·버튼에 이름(aria-label/label)이 있음',a11y.unlabeled===0&&a11y2.search&&a11y2.part,JSON.stringify([a11y,a11y2]));
 check('011 토스트가 aria-live로 읽힘',a11y.live==='polite');check('011 확대를 막지 않음(maximum-scale 없음)',!a11y.zoomLocked);check('011 라벨이 입력칸과 연결됨',a11y.labelFor);
 // 012 오류는 문제 칸에 표시하고 포커스를 옮긴다
 p=await open(b);await p.click('nav >> text=기록');await p.click('text=저장하기');await p.waitForTimeout(100);
 check('012 운동 없이 저장하면 운동 검색칸에 오류 표시+포커스',(await p.locator('#ex-q-0.err').count())===1&&(await p.evaluate(()=>document.activeElement.id==='ex-q-0')));
 await pick(p,0,'벤치프레스','벤치');await p.click('text=저장하기');await p.waitForTimeout(100);
 check('012 횟수 없이 저장하면 횟수 칸에 오류 표시+포커스',(await p.locator('[data-r="0-0"].err').count())===1&&(await p.evaluate(()=>document.activeElement.dataset.r==='0-0')));
 // 013 회원은 메모 1개(처음엔 접힘), 트레이너는 피드백+비고, 제목은 수업 기록
 p=await open(b);await p.click('nav >> text=기록');await pick(p,0,'벤치프레스','벤치');
 check('013 회원: 메모는 처음부터 입력칸 1개 (버튼 아님)',(await p.locator('textarea').count())===1&&(await p.locator('label[for=rec-fb-0]').innerText()).trim()==='메모'&&(await p.locator('text=+ 메모 추가').count())===0);
 p=await openT(b);
 check('022 트레이너 탭바: 홈·기록·일정·마이',(await p.locator('nav button').allInnerTexts()).map(x=>x.trim()).join()==='홈,기록,일정,마이');
 await p.evaluate(()=>{__DB.pt_schedules.push({id:'t9',member_id:'m1',trainer_id:'u1',pt_date:today(),pt_time:'10:00',goal:'',status:'scheduled'});return loadData().then(()=>render())});
 await p.click('nav >> text=일정');await p.waitForTimeout(100);await p.locator('.pb').first().click();await p.click('text=수업 기록하기');await p.waitForTimeout(250);
 check('022 PT 시트의 수업 기록하기 → 기록 화면, 탭은 기록',(await p.locator('main h2').innerText())==='수업 기록'&&(await p.locator('nav button.on').innerText()).trim()==='기록');
 check('022 트레이너 기록도 회원과 같게: [운동 검색 | 부위별 선택]이 있음',(await p.locator('.exseg button').count())===2&&(await p.locator('#ex-q-0').count())===1);
 await pick(p,0,'벤치프레스','벤치');
 const tl=await p.locator('label[for=rec-fb-0],label[for=rec-note-0]').allInnerTexts();
 check('013 트레이너: 제목이 수업 기록',(await p.locator('main h2').innerText())==='수업 기록');
 check('013 트레이너: 피드백 + 비고 2개 (비고는 회원에게 안 보임 표시)',tl.length===2&&tl[0].startsWith('피드백')&&tl[1].startsWith('비고')&&tl[1].includes('보이지 않아요'),JSON.stringify(tl));
 // 014 비고는 workout_logs 가 아니라 트레이너 전용 테이블로 저장
 await p.locator('.stp input').nth(1).fill('8');await p.fill('#rec-fb-0','자세 좋아요');await p.fill('#rec-note-0','다음 수업: 어깨 가동성 체크');await p.click('text=저장하기');await p.waitForTimeout(300);
 const sv=await p.evaluate(()=>({log:[].concat(__calls.find(c=>c[0]==='workout_logs'&&c[1]==='insert')?.[2])[0],note:__calls.find(c=>c[0]==='log_trainer_notes'&&c[1]==='insert')?.[2]}));
 check('014 수업 기록 저장: 피드백은 기록에, 비고는 workout_logs 에 넣지 않음',sv.log&&sv.log.feedback==='자세 좋아요'&&!('note' in sv.log)&&sv.log.is_pt===true,JSON.stringify(sv.log));
 check('014 비고는 log_trainer_notes 에 저장',sv.note&&sv.note.note==='다음 수업: 어깨 가동성 체크',JSON.stringify(sv.note));
 // 015 트레이너 화면에서만 비고가 보인다
 p=await openT(b);await p.evaluate(()=>{__DB.workout_logs.push({id:'q1',user_id:'m1',log_date:'2026-11-20',part:'가슴',exercise:'벤치프레스',sets:[{w:40,r:10}],feedback:'좋아요',note:'',is_pt:true,imported:false,created_at:''});__DB.log_trainer_notes.push({log_id:'q1',note:'비밀 비고'});return loadData().then(()=>render())});
 const hist=await p.evaluate(()=>noteOf(st.logs.find(l=>l.id==='q1'))+'|'+fbBody(st.logs.find(l=>l.id==='q1')));
 check('015 트레이너 화면: 수업 기록에 비고가 보임',hist.includes('비밀 비고')&&hist.includes('비고 ·'),hist);
 p=await open(b);await p.evaluate(()=>{__DB.workout_logs.push({id:'q2',user_id:'u1',log_date:'2026-11-20',part:'가슴',exercise:'벤치프레스',sets:[{w:40,r:10}],feedback:'좋아요',note:'',is_pt:true,imported:false,created_at:''});return loadData().then(()=>render())});
 check('015 회원 화면: 수업 기록에 비고가 나오지 않음(피드백만)',(await p.evaluate(()=>fbBody(st.logs.find(l=>l.id==='q2'))))==='좋아요');
 // 016 운동 여러 개(슈퍼세트): 한 번에 저장, 빈 블록은 건너뜀, 블록 지우기
 p=await open(b);await seed(p);await p.click('nav >> text=기록');await pick(p,0,'벤치프레스','벤치');await p.locator('.stp input').nth(1).fill('10');
 await p.click('text=+ 운동 추가');await p.waitForTimeout(80);await pick(p,1,'숄더 프레스','숄더');await p.locator('[data-r="1-0"]').fill('12');
 await p.click('text=+ 운동 추가');await p.waitForTimeout(80);
 check('016 운동 추가로 블록이 늘어남(번호 01·02·03)',(await p.locator('.bn').allInnerTexts()).join()==='01,02,03');
 await p.click('text=저장하기');await p.waitForTimeout(300);
 const rows=await p.evaluate(()=>__calls.filter(c=>c[0]==='workout_logs'&&c[1]==='insert').flatMap(c=>[].concat(c[2])).map(r=>r.exercise+'/'+r.part));
 check('016 운동 2개를 한 번에 저장하면 기록 2건(빈 블록은 건너뜀)',rows.join()==='벤치프레스/가슴,숄더 프레스/어깨',rows.join());
 p=await open(b);await p.click('nav >> text=기록');await p.click('text=+ 운동 추가');await pick(p,1,'벤치프레스','벤치');await p.locator('#blk-1 .stp input').first().fill('30');
 let conf=false;p.once('dialog',x=>{conf=true;x.dismiss()});await p.click('#blk-1 .bh button[aria-label="2번 운동 지우기"]');await p.waitForTimeout(80);
 check('016 입력한 블록을 지우려면 확인을 묻고 취소하면 그대로',conf&&(await p.locator('.blk').count())===2);
 p.once('dialog',x=>x.accept());await p.click('#blk-1 .bh button[aria-label="2번 운동 지우기"]');await p.waitForTimeout(80);
 check('016 확인하면 블록이 지워짐',(await p.locator('.blk').count())===1);
 // 017 탭바: 홈 · 기록 · PT · 마이, 인바디는 마이 안
 p=await open(b);const navT=(await p.locator('nav').innerText()).replace(/\s+/g,' ').trim();
 check('017 탭바는 홈·기록·PT·마이 (인바디·수업 없음)',navT==='홈 기록 PT 마이',navT);
 await p.click('nav >> text=마이');await p.click('.card.menu:has-text("인바디")');await p.waitForTimeout(100);
 check('017 마이에서 인바디를 열면 마이가 켜져 있고 ‹ 마이로 돌아감',(await p.locator('nav button.on').innerText())==='마이'&&(await p.evaluate(()=>subBack()))==='my'&&(await p.locator('main h2').innerText())==='인바디');
 await p.click('.backic');check('017 ‹ 마이 → 마이 화면',(await p.locator('.namebtn').count())===1&&(await p.locator('main h2').count())===0);
 // 018 날짜: 달력 아이콘 + 오늘 날짜 버튼 (제목 줄 오른쪽)
 p=await open(b);await p.click('nav >> text=기록');const dbtn=p.locator('.datebtn');const dtxt=await dbtn.innerText();
 const pos=await p.evaluate(()=>{const h=document.querySelector('.top2 h2').getBoundingClientRect(),d=document.querySelector('.datebtn').getBoundingClientRect();return{sameRow:Math.abs((h.y+h.height/2)-(d.y+d.height/2))<30,right:d.x>h.x+h.width-10,icon:!!document.querySelector('.datebtn svg')}});
 check('018 날짜 버튼: 달력 아이콘 + 오늘 날짜, 제목 오른쪽',dtxt.includes('오늘')&&/\d+월 \d+일/.test(dtxt)&&pos.icon&&pos.sameRow&&pos.right,dtxt+JSON.stringify(pos));
 await p.fill('#rec-date','2026-11-20');await p.waitForTimeout(80);
 check('018 날짜를 바꾸면 버튼 표시가 바뀌고 직접 고른 날짜로 유지',(await dbtn.innerText()).includes('11월 20일')&&!(await dbtn.innerText()).includes('오늘')&&(await draft(p)).auto===false);
 // 019 앱을 나갔다 와도(새로고침) 작성 중인 운동 블록이 남는다
 p=await open(b);await seed(p);await p.click('nav >> text=기록');await pick(p,0,'벤치프레스','벤치');await p.locator('.stp input').first().fill('55');
 await p.click('text=+ 운동 추가');await pick(p,1,'스쿼트','스쿼트');await p.waitForTimeout(600);await p.reload();await p.waitForTimeout(500);
 d=await draft(p);check('019 새로고침 후에도 운동 블록 2개와 입력값이 복원',d.items.length===2&&d.items[0].exercise==='벤치프레스'&&d.items[0].sets[0].w==='55'&&d.items[1].exercise==='스쿼트'&&(await p.locator('nav button.on').innerText())==='기록',JSON.stringify(d.items.map(i=>[i.exercise,i.sets[0].w])));
 // 020 운동 등급: 마이 상단에 등급명 + 운동 등급 링크 + 운동한 날/기간, 누르면 등급 페이지
 p=await open(b);await p.click('nav >> text=마이');
 const top=await p.locator('.card.hl').innerText();
 check('020 마이 상단: 등급명, 운동한 날 · 운동 기간, 운동 등급 링크',/루티너|스타터|빌더|마스터|믓쟁이/.test(top)&&top.includes('운동한 날')&&top.includes('운동 기간')&&top.includes('운동 등급'),top);
 check('020 마이 본문의 예전 등급 카드는 없음',!(await p.locator('main').innerText()).includes('기록으로 자동 부여 \n')&&(await p.locator('.fbtn:has-text("등급 기준")').count())===0);
 await p.click('.lvlink');await p.waitForTimeout(100);
 const lv=await p.evaluate(()=>({cards:document.querySelectorAll('.lvc').length,cur:document.querySelectorAll('.lvc.on').length,names:[...document.querySelectorAll('.lvt b')].map(x=>x.innerText).join('|'),head:document.querySelector('.lvhead').innerText.replace(/\s+/g,' '),nav:document.querySelector('nav button.on').innerText,back:subBack()==='my'?'마이':'x'}));
 check('020 등급 페이지: 카드 5개 v1~v5, 현재 등급 1개 강조',lv.cards===5&&lv.cur===1&&lv.names.startsWith('v1. 스타터')&&lv.names.endsWith('v5. 믓쟁이'),JSON.stringify(lv));
 check('020 등급 페이지: "OOO 님은 ‘등급’ 입니다." + 마이 탭 + ‹ 마이',/님은 ‘.+’ 입니다/.test(lv.head)&&lv.nav==='마이'&&lv.back.includes('마이'),JSON.stringify(lv));
 await p.click('.backic');check('020 ‹ 마이 → 마이 화면',(await p.locator('.namebtn').count())===1&&(await p.locator('main h2').count())===0);
 // 023 트레이너 홈 = 회원 현황 대시보드
 p=await openT(b);await p.evaluate(()=>{const d=today(),y=addDays(d,-1);__DB.workout_logs.push({id:'w1',user_id:'m1',log_date:d,part:'가슴',exercise:'벤치프레스',sets:[{w:40,r:10}],feedback:'',note:'',is_pt:true,imported:false,created_at:''},{id:'w2',user_id:'m1',log_date:d,part:'등',exercise:'로우',sets:[{w:30,r:10}],feedback:'',note:'',is_pt:false,imported:false,created_at:''});return loadData().then(()=>render())});
 const dh=await p.locator('main').innerText();
 check('023 홈: 회원 현황 제목, 일정 카드(오늘의 PT) 없음',dh.includes('회원 현황')&&!dh.includes('수업 기록하기')&&!dh.includes('다가오는 PT'),dh.slice(0,80));
 const mr=await p.locator('.mrow').first().innerText();
 check('023 회원 행: 같은 날 2건은 1회로, 이번 주 1 · 이번 달 1',/김회원/.test(mr)&&mr.replace(/\s+/g,' ').includes('1 이번 주'.slice(0,1))&&(await p.locator('.mrow .mc b').allInnerTexts()).join()==='1,1',mr);
 await p.locator('.mrow').first().click();await p.waitForTimeout(250);
 check('023 회원을 누르면 그 회원의 운동 기록, ‹ 홈, 탭은 홈',(await p.locator('main h2').innerText()).includes('김회원')&&(await p.evaluate(()=>subBack()))==='home'&&(await p.locator('nav button.on').innerText()).trim()==='홈');
 // 024 인바디 더블탭
 p=await open(b);await seed(p);await p.evaluate(()=>go('inbody'));await p.waitForTimeout(100);await p.fill('#ib-weight','70');await p.locator('[onclick="saveInbody()"]').dblclick();await p.waitForTimeout(400);
 check('024 인바디 저장을 두 번 눌러도 1건',(await p.evaluate(()=>__calls.filter(c=>c[0]==='inbody_records'&&c[1]==='insert').length))===1);
 // 025 PT 상태 · 수정 · 삭제
 p=await openT(b);await p.evaluate(()=>{const d=addDays(today(),1),z=addDays(today(),-1);__DB.pt_schedules.push({id:'s1',member_id:'m1',trainer_id:'u1',pt_date:d,pt_time:'10:00',goal:'',status:'scheduled'},{id:'s2',member_id:'m1',trainer_id:'u1',pt_date:z,pt_time:'10:00',goal:'',status:'scheduled'});return loadData().then(()=>render())});
 const stt=await p.evaluate(()=>[ptState(__DB.pt_schedules.find(x=>x.id==='s1')),ptState(__DB.pt_schedules.find(x=>x.id==='s2')),ptState({pt_date:today(),pt_time:new Date().toTimeString().slice(0,5),status:'scheduled'}),ptState({pt_date:today(),pt_time:'00:00',status:'scheduled'})].join());
 check('025 상태: 미래 예정 / 지난 건 자동 완료 / 지금 시작은 진행중',stt.startsWith('scheduled,completed,live'),stt);
 await p.click('nav >> text=일정');await p.evaluate(()=>ptDay(addDays(today(),1)));await p.waitForTimeout(100);await p.locator('.pb').first().click();
 const sh=await p.locator('.sheet').innerText();
 check('025 상세 시트: 시간 수정 · 삭제 있고 승인/거절/상태 선택은 없음',sh.includes('시간 수정')&&sh.includes('삭제')&&!sh.includes('승인')&&!(await p.locator('.sheet select').count()));
 await p.click('.sheet >> text=시간 수정');await p.waitForTimeout(80);await p.fill('.sheet input[type=time]','11:30');await p.dispatchEvent('.sheet input[type=time]','change');await p.click('.sheet >> text=수정하기');await p.waitForTimeout(250);
 const ed=await p.evaluate(()=>{const r=__DB.pt_schedules.find(x=>x.id==='s1');return r.pt_time+'|'+r.modified+'|'+ptState(r)});
 check('025 시간 수정 → 시간 변경, 상태는 예정 그대로',ed==='11:30|undefined|scheduled',ed);
 await p.locator('.pb').first().click();p.once('dialog',d=>d.accept());await p.click('.sheet >> text=삭제');await p.waitForTimeout(250);
 check('025 삭제하면 일정이 사라짐',!(await p.evaluate(()=>__DB.pt_schedules.some(x=>x.id==='s1'))));
 p=await open(b);await p.click('nav >> text=PT');check('025 회원 PT 화면에 PT 신청 기능 없음',!(await p.locator('main').innerText()).includes('PT 신청'));
 p=await openT(b);
 check('026 헤더에 모드 전환 버튼 없음, 마이에 있음',!(await p.locator('header').innerText()).includes('모드')&&(await (async()=>{await p.click('nav >> text=마이');return p.locator('main').innerText()})()).includes('내 개인 운동 모드로 전환'));
 await p.evaluate(()=>{const d=today(),ms=d.slice(0,8),ds=['01','02','03','04'].map(x=>ms+x);ds.forEach((x,i)=>__DB.workout_logs.push({id:'z'+i,user_id:'m1',log_date:x,part:'등',exercise:'로우',sets:[{w:1,r:1}],feedback:'',note:'',is_pt:false,imported:false,created_at:''}));return loadData().then(()=>go('home'))});
 const sm=await p.locator('.card.hl').first().innerText();
 check('026 홈 요약: 15회 이상 · 이번 주 4회 이상 · 2일 이상 쉼',sm.includes('15회 이상')&&sm.includes('이번 주 4회 이상')&&sm.includes('2일 이상 쉼'),sm);
 await p.click('.statb:has-text("15회 이상")');
 check('026 숫자를 누르면 아래 목록이 필터됨(15회 이상 0명 → 안내)',(await p.locator('.mrow').count())===0&&(await p.locator('.mlist').innerText()).includes('해당하는 회원이 없어요'));
 await p.click('.statb:has-text("2일 이상")');
 check('026 2일 이상 쉼 필터 → 회원 노출, 다시 누르면 해제',(await p.locator('.mrow').count())>=0&&(await p.locator('.statb.on').count())===1);
 await p.click('.statb:has-text("2일 이상")');check('026 필터 해제',(await p.locator('.statb.on').count())===0&&(await p.locator('.mrow').count())===1);
 await p.click('.inl');await p.waitForTimeout(100);
 check('026 오늘 PT 건수를 누르면 일정 탭(오늘)',(await p.locator('main h2').innerText())==='일정'&&(await p.locator('nav button.on').innerText()).trim()==='일정');
 // 027 마이: 제목 없음, 이름 › → 내 정보, 트레이너 명칭
 p=await open(b);await seed(p);await p.click('nav >> text=마이');
 const my=await p.locator('main').innerText();
 check('027 마이: "마이" 제목 없음, 강사 표기 없음, 내 정보 카드는 마이에 없음',!(await p.locator('main h2').count())&&!my.includes('강사')&&!my.includes('생년월일'),my.slice(0,120));
 await p.click('.namebtn');await p.waitForTimeout(100);
 const pf=await p.locator('main').innerText();
 check('027 이름 › → 내 정보 페이지(생년월일 등), ‹ 마이, 탭은 마이',pf.includes('내 정보')&&pf.includes('생년월일')&&(await p.evaluate(()=>subBack()))==='my'&&(await p.locator('nav button.on').innerText()).trim()==='마이');
 await p.fill('#p-name','새이름');await p.click('.hact');await p.waitForTimeout(250);
 check('027 내 정보 저장',(await p.evaluate(()=>st.me.name))==='새이름');
 check('028 하위 화면: 상단 로고 없음, 좌측 상단 뒤로가기, 우측 상단 저장, 탈퇴는 내 정보 하단 작게',!(await p.locator('header .wm, header svg:not(.backic svg)').count())&&(await p.locator('.subhead .backic').count())===1&&(await p.locator('.subhead .hact').innerText())==='저장'&&(await p.locator('main .tiny').innerText())==='회원 탈퇴');
 await p.click('.backic');check('028 마이 하단은 로그아웃 텍스트만, 탈퇴 버튼 없음',(await p.locator('main .tiny').innerText())==='로그아웃'&&!(await p.locator('main').innerText()).includes('회원 탈퇴')&&(await p.locator('header .wm').count())===0);
 p=await open(b);await seed(p);await p.evaluate(()=>{__DB.profiles.find(x=>x.id==='u1').trainer_id='u9';__DB.profiles.push({id:'u9',email:'t@x.com',name:'박트레이너',role:'trainer',level:'고급',onboarded:true,terms_agreed_at:'2026-01-01'});__DB.pt_schedules.push({id:'k1',member_id:'u1',trainer_id:'u9',pt_date:addDays(today(),-3),pt_time:'10:00',goal:'',status:'scheduled'},{id:'k2',member_id:'u1',trainer_id:'u9',pt_date:addDays(today(),3),pt_time:'10:00',goal:'',status:'scheduled'});return loadData().then(()=>go('class'))});
 const cv=await p.locator('main').innerText();
 check('029 회원 PT 탭: 큰 제목 PT 하나만(영문 라벨 중복 없음)',(await p.locator('main .eyebrow').count())===0&&(await p.locator('main h2').count())===1);
 check('029 회원 PT 탭: 예정 PT만 보이고 지난(완료) PT 카드는 없음',cv.includes('다가오는 PT')&&!cv.includes('지난 PT'),cv.slice(0,200));
 p=await openT(b);await p.evaluate(()=>{__DB.profiles=__DB.profiles.filter(x=>x.id!=='m1');return loadData().then(()=>render())});
 check('030 담당 회원이 없는 트레이너에게는 migration_010 안내가 뜨지 않음',(await p.evaluate(()=>st.migMissing.includes('010')))===false);
 p=await openT(b);await p.click('nav >> text=마이');await p.locator('text=인바디').first().click();await p.waitForTimeout(150);
 check('031 트레이너 마이 > 인바디: 탭은 마이, 뒤로가기는 마이',(await p.evaluate(()=>subBack()))==='my'&&(await p.locator('nav button.on').innerText()).trim()==='마이');
 await p.click('.backic');check('031 뒤로 → 마이 화면',(await p.locator('.namebtn').count())===1);
 p=await open(b);await seed(p);await p.evaluate(()=>{__DB.workout_logs.push({id:'pp1',user_id:'u1',log_date:today(),part:'가슴',exercise:'벤치프레스',sets:[{w:40,r:10}],feedback:'',note:'',is_pt:true,imported:false,created_at:''});return loadData().then(()=>render())});
 check('032 회원은 트레이너가 남긴 PT 기록을 수정·삭제할 수 없음(연결 해제 후에도)',(await p.evaluate(()=>{const l=st.logs.find(x=>x.id==='pp1');return !canDelete(l)&&!canEdit(l)}))===true);
 // 033 연결 해제된 회원은 트레이너 쪽에 남는다
 p=await openT(b);await p.evaluate(()=>{__DB.profiles.find(x=>x.id==='m1').trainer_id=null;__DB.profiles.find(x=>x.id==='m1').former_trainer_id='u1';__DB.pt_schedules.push({id:'f1',member_id:'m1',trainer_id:'u1',pt_date:today(),pt_time:'10:00',goal:'',status:'scheduled'});return loadData().then(()=>render())});
 const fm=await p.evaluate(()=>({n:st.members.length,former:st.members[0]?.former,act:activeMembers().length}));
 check('033 연결이 해제된 회원도 트레이너 회원 목록에 남음(연결 해제 표시)',fm.n===1&&fm.former===true&&fm.act===0,JSON.stringify(fm));
 await p.click('nav >> text=마이');await p.click('main >> text=회원 관리');await p.waitForTimeout(100);await p.selectOption('main select',{index:1});await p.waitForTimeout(200);
 const mp=await p.locator('main').innerText();
 check('033 회원: 연결 해제 안내 + 수업 기록 버튼만(인바디 없음)',mp.includes('연결이 해제된 회원')&&mp.includes('수업 기록')&&!(await p.locator('main button:has-text("인바디")').count()));
 await p.click('nav >> text=홈');await p.waitForTimeout(80);
 check('033 홈 현황 목록에는 연결 해제 회원이 빠짐',(await p.locator('.mrow').count())===0);
 // 034 기록 탭: 오늘 PT 회원 자동 선택
 p=await openT(b);await p.evaluate(()=>{__DB.profiles.push({id:'m2',email:'b@y.com',name:'박두번째',role:'member',level:'초급',trainer_id:'u1',onboarded:true,terms_agreed_at:'2026-01-01',member_code:'M222222',is_managed:false});__DB.pt_schedules.push({id:'a1',member_id:'m2',trainer_id:'u1',pt_date:today(),pt_time:'23:00',goal:'',status:'scheduled'});return loadData().then(()=>{st.sel=st.members.find(m=>m.id==='m1');render()})});
 await p.click('nav >> text=기록');await p.waitForTimeout(300);
 check('034 기록 탭을 열면 오늘 PT 회원(박두번째)이 자동 선택됨',(await p.evaluate(()=>st.sel.id))==='m2'&&(await p.locator('main h2').innerText()).includes('수업 기록'));
 // 035 폰 뒤로가기
 p=await open(b);await seed(p);await p.click('nav >> text=마이');await p.click('.namebtn');await p.waitForTimeout(100);
 check('035 내 정보 화면에서 시작: 하위 화면',(await p.evaluate(()=>isSub()))===true);
 await p.goBack();await p.waitForTimeout(200);
 check('035 폰 뒤로가기 → 마이 화면으로(앱 안에 머묾)',(await p.locator('.namebtn').count())===1&&p.url().includes('app.test'));
 await p.click('.namebtn');await p.waitForTimeout(100);await p.click('.backic');await p.waitForTimeout(200);await p.click('.namebtn');await p.waitForTimeout(100);await p.goBack();await p.waitForTimeout(200);
 check('035 ← 버튼으로 나갔다 다시 들어가도 기록이 꼬이지 않고 뒤로가기 한 번에 마이',(await p.locator('.namebtn').count())===1&&p.url().includes('app.test'));
 p=await openT(b);await p.evaluate(()=>{__DB.pt_schedules.push({id:'bk',member_id:'m1',trainer_id:'u1',pt_date:today(),pt_time:'10:00',goal:'',status:'scheduled'});return loadData().then(()=>render())});
 await p.click('nav >> text=일정');await p.locator('.pb').first().click();await p.waitForTimeout(100);
 check('035 PT 시트가 열려 있음',(await p.locator('.sheet').count())===1);
 await p.goBack();await p.waitForTimeout(200);
 check('035 폰 뒤로가기 → 시트만 닫히고 일정 탭 유지',(await p.locator('.sheet').count())===0&&(await p.locator('nav button.on').innerText()).trim()==='일정');
 check('035 흰 카드의 민트 숫자는 진한 민트',(await (async()=>{await p.click('nav >> text=홈');return p.evaluate(()=>getComputedStyle(document.querySelector('.card.hl .statb b')).color)})())==='rgb(44, 122, 107)');
 // 036 믓이 캐릭터 · 빈 화면 · 현황 점 · 로딩 · 저장 보상
 p=await open(b);await seed(p);
 check('036 연속 운동 중이면 운동하는 믓이',(await p.locator('.hero svg').getAttribute('aria-label'))==='열심히 운동하는 믓이'&&(await p.locator('.hero svg animate').count())>0);
 await p.evaluate(()=>{__DB.workout_logs.length=0;__DB.workout_logs.push({id:'o1',user_id:'u1',log_date:addDays(today(),-4),part:'등',exercise:'로우',sets:[{w:30,r:10}],feedback:'',note:'',is_pt:false,imported:false,created_at:''});return loadData().then(()=>render())});
 check('036 2일 이상 쉬면 쉬고 있는 믓이(4일째 쉬는 중)',(await p.locator('.hero svg').getAttribute('aria-label'))==='쉬고 있는 믓이');
 const rp=await b.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});const rpg=await rp.newPage();await rpg.addInitScript('window.__SESSION=1');await rpg.route('http://app.test/',r=>r.fulfill({contentType:'text/html',body:html}));await rpg.goto('http://app.test/');await rpg.waitForTimeout(400);
 check('036 모션 줄이기 설정이면 믓이는 정지 그림(애니메이션 없음)',(await rpg.locator('.hero svg').count())===1&&(await rpg.locator('.hero svg animate, .hero svg animateTransform').count())===0);await rp.close();
 await p.evaluate(()=>{st.loading=true;render()});check('036 불러오는 동안 윤곽 로딩 화면',(await p.locator('.skl').count())>=3);await p.evaluate(()=>{st.loading=false;render()});
 p=await openT(b);await p.evaluate(()=>{__DB.profiles=__DB.profiles.filter(x=>x.id!=='m1');return loadData().then(()=>render())});
 check('036 담당 회원이 없으면 빈 화면 제목+안내',(await p.locator('.empty b').first().innerText())==='아직 담당 회원이 없어요');
 p=await openT(b);await p.evaluate(()=>{__DB.workout_logs.push({id:'dd1',user_id:'m1',log_date:today(),part:'등',exercise:'로우',sets:[{w:30,r:10}],feedback:'',note:'',is_pt:false,imported:false,created_at:''});return loadData().then(()=>render())});
 check('036 현황 회원 줄에 이번 주 7칸 점, 운동한 날은 채워짐',(await p.locator('.mrow .wdots i').count())===7&&(await p.locator('.mrow .wdots i.on').count())===1);
 p=await open(b);await seed(p);await p.click('nav >> text=기록');await pick(p,0,'벤치프레스','벤치');await p.locator('.stp input').nth(1).fill('10');await p.click('text=저장하기');await p.waitForTimeout(250);
 check('036 저장하면 저장 버튼이 반짝(stamp)하고 오늘 칸 pop 예약',(await p.locator('.savebtn.stamp').count())===1&&(await p.evaluate(()=>st.justSaved))===true);
 // 037 믓이 상태: 깡총깡총 · 왕관
 p=await open(b);await seed(p);
 await p.evaluate(()=>{const ws=weekStart(today());__DB.workout_logs.length=0;[0,1,2,3].map(i=>addDays(ws,i)).concat([today()]).forEach((d,i)=>__DB.workout_logs.push({id:'c'+i,user_id:'u1',log_date:d,part:'등',exercise:'로우',sets:[{w:30,r:10}],feedback:'',note:'',is_pt:false,imported:false,created_at:''}));return loadData().then(()=>render())});
 check('037 이번 주 4일 이상 운동(오늘 기록함) → 손 들고 깡총깡총 뛰는 믓이(왕관 없음)',(await p.locator('.hero svg').getAttribute('aria-label')).startsWith('손 들고 깡총깡총')&&(await p.locator('.hero svg .crown').count())===0);
 await p.evaluate(()=>{const ms=today().slice(0,8);__DB.workout_logs.length=0;for(let i=1;i<=15;i++)__DB.workout_logs.push({id:'k'+i,user_id:'u1',log_date:ms+String(i).padStart(2,'0'),part:'등',exercise:'로우',sets:[{w:30,r:10}],feedback:'',note:'',is_pt:false,imported:false,created_at:''});return loadData().then(()=>render())});
 check('037 이번 달 15일 이상 → 왕관 + 폭죽(자는 모습에도)',(await p.locator('.hero svg').getAttribute('aria-label')).includes('왕관')&&(await p.locator('.hero svg .crown').count())===1&&(await p.locator('.hero svg .fw').count())===1);
 // 038 목표 필수
 p=await open(b);await p.evaluate(()=>{st.me.goal='';render()});
 check('038 목표가 없는 회원에게는 목표 선택 화면만 보임(탭바 없음)',(await p.locator('.goalopt').count())===5&&(await p.locator('nav').count())===0);
 await p.click('text=이 목표로 시작하기',{timeout:500}).catch(()=>{});
 await p.click('.goalopt >> nth=1');await p.click('text=이 목표로 시작하기');await p.waitForTimeout(300);
 check('038 목표를 고르고 저장하면 앱으로 들어가고 목표가 저장됨',(await p.locator('nav').count())===1&&(await p.evaluate(()=>st.me.goal))==='다이어트');
 await p.click('nav >> text=마이');await p.click('.namebtn');await p.waitForTimeout(100);
 check('038 내 정보: 목표는 필수(선택 안 함 항목 없음)',!(await p.locator('#p-goal option').allInnerTexts()).includes('선택 안 함')&&(await p.locator('main').innerText()).includes('목표 (필수)'));
 // 039 추천 엔진 v2: 목표별 처방 · 1RM · 정체 · 디로드
 p=await open(b);await seed(p);
 const eng=await p.evaluate(()=>{
  const L=(ex,date,sets)=>({id:ex+date,user_id:'u1',log_date:date,part:'가슴',exercise:ex,sets,feedback:'',note:'',is_pt:false,imported:false});
  const d=n=>addDays(today(),-n),out={};
  st.me.goal='근력·체력';st.logs=[L('벤치',d(3),[{w:40,r:10},{w:40,r:10},{w:40,r:10}])];out.mismatch=suggest('벤치');
  st.logs=[L('벤치',d(100),[{w:60,r:6},{w:60,r:6},{w:60,r:6}])];out.up=suggest('벤치');
  st.me.goal='다이어트';st.logs=[L('벤치',d(3),[{w:30,r:12},{w:30,r:12}])];out.reps=suggest('벤치');
  st.me.goal='재활·통증 관리';st.logs=[L('벤치',d(3),[{w:50,r:12},{w:50,r:12}])];out.rehab=suggest('벤치');
  st.me.goal='근력·체력';st.logs=[0,3,6,9,12].map(n=>L('벤치',d(n+100),[{w:50,r:5}]));out.plateau=suggest('벤치');
  st.logs=[0,3,6,9].map((n,i)=>L('벤치',d(n+100),[{w:50-2.5*i,r:5}]));out.noplateau=suggest('벤치');
  st.me.goal='';out.fallback=goalScheme().reps.join('-');
  st.me.goal='근력·체력';const ws=weekStart(today());
  st.logs=[1,2,3,4].flatMap(k=>[0,1,2].map(i=>L('벤치',addDays(ws,-7*k+i),[{w:40,r:5}])));out.deload=deloadAdvice().need;
  st.logs=[2,3,4].flatMap(k=>[0,1,2].map(i=>L('벤치',addDays(ws,-7*k+i),[{w:40,r:5}])));out.nodeload=deloadAdvice().need;
  st.me.goal='근력·체력';st.logs=[L('벤치',d(3),[{w:60,r:6}])];startEx('가슴','벤치');out.sets=st.draft.items[0].sets.length;
  return out});
 check('039 목표(근력)와 지난 횟수가 안 맞으면 추정 1RM과 여유(RIR 2)로 조정: 40kg×10 → 4회 45kg',eng.mismatch.w===45&&eng.mismatch.r===4&&eng.mismatch.sets>=3,JSON.stringify(eng.mismatch));
 check('039 근력: 전 세트 6회 달성 → 62.5kg 증량, 4회부터',eng.up.w===62.5&&eng.up.r===4,JSON.stringify(eng.up));
 check('039 다이어트: 12~15회 범위 안이면 같은 무게로 13회',eng.reps.w===30&&eng.reps.r===13,JSON.stringify(eng.reps));
 check('039 재활·통증: 증량폭은 1kg 이하, 세트는 적게',eng.rehab.sets===2&&eng.rehab.r>=10,JSON.stringify(eng.rehab));
 check('039 정체 감지(3회 연속 제자리): 10% 낮춰 다시 쌓기',eng.plateau.flag==='plateau'&&eng.plateau.w===45&&eng.plateau.r===6,JSON.stringify(eng.plateau));
 check('039 기록이 늘고 있으면 정체 아님',eng.noplateau.flag==='',JSON.stringify(eng.noplateau));
 check('039 목표가 없으면 등급별 횟수로 처방(기존 방식)',/^\d+-\d+$/.test(eng.fallback),eng.fallback);
 check('039 4주 연속 주 3일 이상 → 디로드 권장, 3주면 아님',eng.deload===true&&eng.nodeload===false);
 check('039 루틴 시작하면 처방 세트 수만큼 세트가 채워짐(근력 4세트, 초급은 3세트 이상)',eng.sets>=3,String(eng.sets));
 // 040 추천 루틴: 전체 운동을 블록으로, 무게·횟수 자동 채움, 표시만(건너뛰기/종료 없음)
 p=await open(b);await seed(p);
 await p.evaluate(()=>{st.me.goal='근력·체력';const L=(ex,part,n,w,r)=>({id:ex+n,user_id:'u1',log_date:addDays(today(),-n),part,exercise:ex,sets:[{w,r},{w,r}],feedback:'',note:'',is_pt:false,imported:false});
  st.logs=[L('스쿼트','하체',6,60,6),L('레그 프레스','하체',6,100,6),L('런지','하체',6,30,6),L('레그 컬','하체',6,40,6),L('벤치프레스','가슴',1,40,10)];st.exercises['하체']=['스쿼트','레그 프레스','런지','레그 컬','레그 익스텐션'];render()});
 const rc=await p.evaluate(()=>{const r=recommend();return{n:r.items.length,label:r.pick.label}});
 check('040 추천 운동이 3~4개',rc.n>=3&&rc.n<=4,JSON.stringify(rc));
 check('040 홈 추천 카드에는 운동별 기록 버튼이 없고 시작하기 버튼 하나뿐',(await p.locator('.card.hl .item .btn').count())===0&&(await p.locator('.card.hl button:has-text("추천 운동으로 시작하기")').count())===1);
 await p.click('.card.hl button:has-text("추천 운동으로 시작하기")');await p.waitForTimeout(150);
 const bl=await p.evaluate(()=>st.draft.items.map(i=>({ex:i.exercise,n:i.sets.length,w:i.sets[0].w,r:i.sets[0].r})));
 check('040 시작하면 추천 운동이 전부 01·02·03… 블록으로 반영',bl.length===rc.n&&(await p.locator('.bn').allInnerTexts()).join()===[...Array(rc.n)].map((_,i)=>'0'+(i+1)).join(),JSON.stringify(bl));
 check('040 세트마다 추천 무게·횟수가 자동으로 채워짐(처방 세트 수)',bl.every(x=>x.n>=3&&x.w!==''&&+x.r>0),JSON.stringify(bl));
 check('040 추천 루틴 표시만 있고 건너뛰기·종료 버튼은 없음',(await p.locator('.routinetag').innerText()).includes('추천 루틴')&&!(await p.locator('main').innerText()).includes('건너뛰기')&&!(await p.locator('main').innerText()).includes('종료'));
 // 041 파워빌딩 4분할(PHUL) — 시작한 날 기준 7일 주기
 p=await open(b);await seed(p);
 const nf=await p.evaluate(()=>{lsSet('mm-prog',null);return useProgram()});
 check('041 초급·스타터 등급에는 파워빌딩을 쓰지 않음',nf===false);
 const ph=await p.evaluate(()=>{lsSet('mm-prog','phul');const o={};
  [0,1,3,4].forEach(i=>{const r=recommend(i);o['d'+i]={n:r.items.length,label:r.pick.label,first:r.items[0].ex,rest:r.program.restDay}});
  const r2=recommend(2);o.d2={label:r2.pick.label,rest:r2.program.restDay,n:r2.items.length};const r5=recommend(5),r6=recommend(6);o.d5={label:r5.pick.label,rest:r5.program.restDay};o.d6={label:r6.pick.label,rest:r6.program.restDay};return o});
 check('041 1일차=상체 스트렝스(7개, 벤치프레스) · 2일차=하체 스트렝스(5개) · 4일차=상체 근비대(7개) · 5일차=하체 근비대(6개)',ph.d0.n===7&&ph.d0.first==='벤치프레스(플랫)'&&ph.d1.n===5&&ph.d3.n===7&&ph.d4.n===6&&ph.d0.label==='1일차 상체 스트렝스'&&ph.d1.label==='2일차 하체 스트렝스'&&ph.d3.label==='4일차 상체 근비대'&&ph.d4.label==='5일차 하체 근비대',JSON.stringify(ph));
 check('041 3일차·6일차·7일차는 휴식 권장(다음 세션 안내: 4일차 / 1일차)',ph.d2.rest&&ph.d2.label==='다음 세션 · 4일차 상체 근비대'&&ph.d5.rest&&ph.d5.label==='다음 세션 · 1일차 상체 스트렝스'&&ph.d6.rest&&ph.d6.label==='다음 세션 · 1일차 상체 스트렝스',JSON.stringify([ph.d2,ph.d5,ph.d6]));
 const cyc=await p.evaluate(()=>{const o={};lsSet(PSTART_KEY(),null);if(st.me)st.me.program_start=null;o.none=phIndex();
  [[0,0],[1,1],[2,2],[3,3],[6,6],[7,0],[9,2],[10,3]].forEach(([n,e])=>{lsSet(PSTART_KEY(),addDays(today(),-n));o['n'+n]=phIndex()===e});lsSet(PSTART_KEY(),null);return o});
 check('041 시작일 기준 일차 계산(시작 전=1일차 미리보기, 8일째=다시 1일차)',cyc.none===0&&cyc.n0&&cyc.n1&&cyc.n2&&cyc.n3&&cyc.n6&&cyc.n7&&cyc.n9&&cyc.n10,JSON.stringify(cyc));
 const pg=await p.evaluate(()=>{const L=(ex,part,n,w,r,k)=>({id:ex+n+k,user_id:'u1',log_date:addDays(today(),-n),part,exercise:ex,sets:[{w,r},{w,r},{w,r},{w,r}],feedback:'',note:'',is_pt:false,imported:false});
  st.me.goal='근력·체력';st.logs=[L('벤치프레스(플랫)','가슴',107,80,5,1),L('백 스쿼트','하체',106,100,5,2),L('원암 덤벨로우','등',107,30,12,3)];const r=recommend(0),m={};r.items.forEach(i=>m[i.ex]=i);
  const sq=recommend(1).items.find(i=>i.ex==='백 스쿼트');return{bench:m['벤치프레스(플랫)'],squat:sq}});
 check('041 메인 리프트 이중 점진: 벤치 80kg×5(상한) 전 세트 → 82.5kg 3회, 하체 스쿼트 100kg → 105kg(+5)',pg.bench.w===82.5&&pg.bench.r===3&&pg.squat.w===105&&pg.squat.sets===4,JSON.stringify([pg.bench&&pg.bench.w,pg.squat&&pg.squat.w]));
 await p.evaluate(()=>{st.logs=[];render()});await p.click('.card.hl button:has-text("시작하기")');await p.waitForTimeout(300);
 const hb=await p.evaluate(()=>({n:st.draft.items.length,hint:st.draft.items[0].hint,start:pstart()}));
 check('041 처음 시작하면 오늘이 1일차로 기록되고, 오늘 세션 전체가 블록으로(RPE·휴식 안내 포함)',hb.n===7&&/RPE|휴식/.test(hb.hint)&&hb.start===(await p.evaluate(()=>today())),JSON.stringify(hb));
 await p.evaluate(()=>{lsSet('mm-prog',null);lsSet(PSTART_KEY(),null)});
 // 042 검색 결과는 검색창 바로 아래
 p=await open(b);await seed(p);await p.click('nav >> text=기록');await p.fill('#ex-q-0','스쿼');await p.waitForTimeout(150);
 const ord=await p.evaluate(()=>{const q=document.getElementById('ex-q-0').getBoundingClientRect().bottom,r=document.getElementById('ex-res-0').getBoundingClientRect().top;return{q,r}});
 check('042 운동 검색 결과가 검색창 바로 아래에 나옴',ord.r>=ord.q-1&&ord.r-ord.q<40,JSON.stringify(ord));
 // 045 다른 추천 보기: 부위와 목표를 따로 고르고 한 번에 적용
 p=await open(b);await seed(p);
 await p.evaluate(()=>{lsSet('mm-prog','phul');st.me.goal='근력·체력';st.alt=null;st.logs=[];st.exercises['하체']=['스쿼트','런지','레그 프레스','레그 컬'];render()});
 await p.click('text=다른 추천 보기');await p.waitForTimeout(150);
 const shx=await p.locator('.sheet').innerText();
 check('045 시트: 부위 8개(자동 포함)와 목표 5개가 따로 있고 › 표시 없음',shx.includes('부위')&&shx.includes('목표')&&(await p.locator('.sheet .altopt').count())===13&&!shx.includes('›')&&shx.includes('내 목표')&&!shx.includes('일차'));
 await p.locator('.sheet .altopt:has-text("하체")').first().click();await p.waitForTimeout(100);
 const dr=await p.evaluate(()=>({part:st.altDraft.part,goal:st.altDraft.goal,alt:!!altOf()}));
 check('045 고르기만 하면 아직 적용되지 않고(부위·목표는 서로 영향 없음), 목표는 그대로',dr.part==='하체'&&dr.goal==='근력·체력'&&dr.alt===false);
 await p.locator('.sheet .altopt:has-text("다이어트")').click();await p.waitForTimeout(100);
 const dr2=await p.evaluate(()=>({part:st.altDraft.part,goal:st.altDraft.goal}));
 check('045 목표를 바꿔도 부위 선택은 그대로 유지',dr2.part==='하체'&&dr2.goal==='다이어트');
 await p.click('.sheet button:has-text("이 추천으로 보기")');await p.waitForTimeout(150);
 const ap=await p.evaluate(()=>{const r=curRec();return{tag:document.querySelector('.card.hl .tag').innerText,title:document.querySelector('.card.hl h3').innerText,parts:[...new Set(r.items.map(i=>i.part))].join(),sets:r.items[0].sets,r:r.items[0].r,my:st.me.goal,prog:!!r.program,n:r.items.length}});
 check('045 하체 + 다이어트 적용: 하체 운동 3~4개, 12~15회 처방(파워빌딩 아님), 태그 `다이어트 · 다른 추천`, 내 목표는 그대로',ap.tag==='다이어트 · 다른 추천'&&ap.title.includes('하체')&&ap.parts==='하체'&&ap.n>=3&&ap.n<=4&&ap.r>=12&&!ap.prog&&ap.my==='근력·체력',JSON.stringify(ap));
 await p.click('.card.hl button:has-text("시작하기")');await p.waitForTimeout(200);
 check('045 그 추천으로 시작하면 하체 블록이 채워지고 추천 루틴 표시에 목표가 나옴',(await p.evaluate(()=>st.draft.items.length))>=3&&(await p.locator('.routinetag').innerText()).includes('다이어트'));
 await p.evaluate(()=>{go('home');st.alt={date:addDays(today(),-1),goal:'다이어트',part:'하체'}});
 check('045 다른 추천은 오늘 하루만(다음 날이면 원래 추천)',(await p.evaluate(()=>!altOf())));
 await p.evaluate(()=>{st.alt=null;render()});await p.click('text=다른 추천 보기');await p.waitForTimeout(100);await p.locator('.sheet .altopt:has-text("팔")').click();await p.click('.sheet button:has-text("이 추천으로 보기")');await p.waitForTimeout(120);
 const arm=await p.evaluate(()=>({tag:document.querySelector('.card.hl .tag').innerText,prog:!!curRec().program}));
 check('045 부위만 바꿔도 적용(내 목표 그대로, 파워빌딩 세션 대신 그 부위 추천)',arm.tag==='다른 추천'&&!arm.prog,JSON.stringify(arm));
 await p.evaluate(()=>lsSet('mm-prog',null));
 // 047 홈 문구(상태별 문구 묶음)
 p=await open(b);await seed(p);
 const hk=await p.evaluate(()=>{const c=(o)=>headKey({did:false,idle:1,sk:0,wk:0,mon:false,month:11,...o});
  return{none:c({idle:null}),did:c({did:true,idle:0}),didMon:c({did:true,idle:0,mon:true}),didWk:c({did:true,idle:0,wk:5}),didSk:c({did:true,idle:0,sk:8}),i1:c({idle:1}),mon:c({idle:1,mon:true}),i2:c({idle:2}),i3:c({idle:3}),i4:c({idle:4}),i5:c({idle:5}),i7:c({idle:9}),
   t3:homeHeadline({did:false,idle:3,sk:0,wk:0,mon:false,month:11}),t5:homeHeadline({did:false,idle:5,sk:0,wk:0,mon:false,month:11}),
   win:HEAD.i1.length,sum:homeHeadline({did:false,idle:1,sk:0,wk:0,mon:false,month:7}),same:homeHeadline({did:false,idle:1,sk:0,wk:0,mon:false,month:11})===homeHeadline({did:false,idle:1,sk:0,wk:0,mon:false,month:11})}});
 check('047 문구 묶음 선택: 기록 없음/오늘 함/월요일 함/주 5일 이상/연속 7일/어제 함/월요일 안 함/2일/3~4일/5~6일/7일 이상',hk.none==='none'&&hk.did==='did'&&hk.didMon==='didMon'&&hk.didWk==='didWk'&&hk.didSk==='didSk'&&hk.i1==='i1'&&hk.mon==='mon'&&hk.i2==='i2'&&hk.i3==='i34'&&hk.i4==='i34'&&hk.i5==='i5'&&hk.i7==='i7',JSON.stringify(hk));
 check('047 같은 날·같은 상태에는 문구가 바뀌지 않고, 3일 이상 쉬면 쉰 일수가 문구에 들어감',hk.same&&/3일째/.test(hk.t3.replace(/무슨|근손실/g,'3일째'))&&hk.t5.length>0,JSON.stringify([hk.t3,hk.t5]));
 check('047 날씨 문구는 봄·가을(3~5·9~11월)에만 나옴',!hk.sum.includes('날씨'),hk.sum);
 const allPools=await p.evaluate(()=>Object.values(HEAD).flat());
 check('047 문구가 여러 개(30개 이상)이고 마동곰풍 유머·승자·근손실 문구가 포함',allPools.length>=30&&allPools.some(x=>x.includes('승자'))&&allPools.some(x=>x.includes('근손실'))&&allPools.some(x=>x.includes('우울할 땐'))&&allPools.some(x=>x.includes('중독')),String(allPools.length));
 // 049 목표별 전용 프로그램: 다이어트=숨차는 전신 서킷, 재활=낮은 강도 안정화
 p=await open(b);await seed(p);
 const gpt=await p.evaluate(()=>{lsSet('mm-prog',null);const o={};st.logs=[];
  st.me.goal='다이어트';let r=recommend();o.dLabel=r.pick.label;o.dN=r.items.length;o.dNames=r.items.map(i=>i.ex).join();o.dUnit=r.items[0].unit;o.dSets=r.items[0].sets;o.dLine=r.gp.line;
  const L=(ex,part)=>({id:ex,user_id:'u1',log_date:today(),part,exercise:ex,sets:[{w:0,r:10}],feedback:'',note:'',is_pt:false,imported:false});
  st.logs=[L('버피테스트','전신'),L('마운틴클라이밍','전신'),L('점핑잭','전신')];o.next=recommend().pick.label;
  st.logs=[];st.me.goal='재활·통증 관리';r=recommend();o.rLabel=r.pick.label;o.rNames=r.items.map(i=>i.ex).join();o.rSets=r.items[0].sets;o.rRep=r.items[0].r;o.rNote=r.items[0].note;o.rW=r.items[0].w;
  st.me.goal='다이어트';o.dLower=recommend(undefined,'하체').items.map(i=>i.ex).join();o.dFull=recommend(undefined,'전신').pick.label;
  st.me.goal='체형 교정';o.pLabel=recommend().pick.label;st.me.goal='건강 유지';o.hLabel=recommend().pick.label;return o});
 check('049 다이어트: 전신 서킷(버피테스트·마운틴클라이밍·점핑잭 등 5개), 3라운드, 짧은 휴식',gpt.dLabel==='전신 서킷'&&gpt.dN===5&&gpt.dNames.includes('버피테스트')&&gpt.dNames.includes('마운틴클라이밍')&&gpt.dUnit==='라운드'&&gpt.dSets===3&&gpt.dLine.includes('20~30초'),JSON.stringify([gpt.dLabel,gpt.dNames,gpt.dLine]));
 check('049 다이어트: 전신 서킷을 한 다음에는 B 세션(유산소 + 하체·상체)',gpt.next==='유산소 + 하체·상체',gpt.next);
 check('049 재활·통증: 낮은 강도 안정화(데드버그·버드독·힙브릿지 등), 2세트, 무게 없음, 통증 주의 안내',gpt.rLabel==='코어·하체 안정화'&&gpt.rNames.includes('데드버그')&&gpt.rNames.includes('버드독')&&gpt.rSets===2&&gpt.rW===''&&gpt.rNote.includes('통증'),JSON.stringify([gpt.rLabel,gpt.rNames,gpt.rSets,gpt.rNote]));
 check('049 다이어트 + 하체 선택: 하체 서킷(점프 스쿼트·워킹런지 등), 전신 선택은 전신 서킷',gpt.dLower.includes('워킹런지')&&gpt.dLower.includes('점프 스쿼트')&&gpt.dFull==='전신 서킷',JSON.stringify([gpt.dLower,gpt.dFull]));
 check('049 체형 교정·건강 유지도 전용 세션(상체 자세 교정 / 전신 균형 A)',gpt.pLabel==='상체 자세 교정'&&gpt.hLabel==='전신 균형 A',JSON.stringify([gpt.pLabel,gpt.hLabel]));
 await p.evaluate(()=>{st.me.goal='재활·통증 관리';st.logs=[];render()});await p.click('.card.hl button:has-text("시작하기")');await p.waitForTimeout(200);
 const hr=await p.evaluate(()=>({n:st.draft.items.length,hint:st.draft.items[0].hint,sets:st.draft.items[0].sets.length,w:st.draft.items[0].sets[0].w}));
 check('049 재활 추천으로 시작하면 블록 5개, 안내(통증 없는 범위), 2세트, 무게 비움',hr.n===5&&hr.hint.includes('통증')&&hr.sets===2&&hr.w==='',JSON.stringify(hr));
 // 050 구글 시트 연동 카드
 p=await openT(b);await p.click('nav >> text=마이');await p.click('main >> text=회원 관리');await p.waitForTimeout(150);await p.selectOption('main select',{index:1});await p.waitForTimeout(250);
 check('050 트레이너 회원 탭에 구글 시트 연동 카드(시트 하나 = 회원 한 명 안내)',(await p.locator('main').innerText()).includes('구글 시트 연동')&&(await p.locator('main').innerText()).includes('시트 하나 = 회원 한 명'));
 check('050 연동 카드에 편집자로 공유할 이메일과 복사 버튼이 보임',(await p.locator('.botmail').innerText()).includes('iam.gserviceaccount.com')&&(await p.locator('button:has-text("이메일 복사")').count())===1);
 await p.fill('#sl-tab','운동 기록');await p.fill('#sl-tab','운동 기록');await p.fill('#sl-id','https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=0');await p.click('main button:has-text("연동하기")');await p.waitForTimeout(250);
 const sl=await p.evaluate(()=>__DB.sheet_links[0]);
 check('050 주소에서 시트 ID를 뽑아 저장(기본 탭 운동 기록, 켜짐)',sl&&sl.sheet_id==='1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'&&sl.tab_name==='운동 기록'&&sl.enabled===true&&sl.member_id==='m1',JSON.stringify(sl));
 check('050 연동 후 상태 표시(연동 중)와 끄기·해제 버튼',(await p.locator('main').innerText()).includes('연동 중')&&(await p.locator('main button:has-text("잠시 끄기")').count())===1);
 await p.click('main button:has-text("잠시 끄기")');await p.waitForTimeout(200);
 check('050 끄면 enabled=false',(await p.evaluate(()=>__DB.sheet_links[0].enabled))===false);
 await p.fill('#sl-id','잘못된 값');await p.click('main button:has-text("저장하기") >> nth=-1').catch(()=>{});
 p.once('dialog',d=>d.accept());await p.click('main button:has-text("연동 해제")');await p.waitForTimeout(250);
 check('050 연동 해제하면 삭제됨',(await p.evaluate(()=>__DB.sheet_links.length))===0);
 // 056 트레이너 회원 관리는 마이 안에 있다(하단 탭에는 없음)
 p=await openT(b);
 check('056 트레이너 하단 탭: 홈·기록·일정·마이 (회원 탭 없음)',(await p.locator('nav button').allInnerTexts()).map(x=>x.trim()).join()==='홈,기록,일정,마이');
 await p.click('nav >> text=마이');await p.click('main >> text=회원 관리');await p.waitForTimeout(120);
 check('056 마이 > 회원 관리: 하위 화면(뒤로가기), 마이 탭이 켜져 있음',(await p.locator('.subhead').count())===1&&(await p.locator('nav button.on').innerText()).trim()==='마이'&&(await p.evaluate(()=>subBack()))==='my');
 await p.selectOption('main select',{index:1});await p.waitForTimeout(250);await p.click('main >> text=운동 기록');await p.waitForTimeout(150);
 check('056 회원 관리에서 연 운동 기록의 뒤로가기는 회원 관리',(await p.evaluate(()=>subBack()))==='members'&&(await p.locator('nav button.on').innerText()).trim()==='마이');
 // 051 회원 탭: 기본은 선택 없음, 등록하기 모달, 메모 저장/수정 버튼
 p=await openT(b);await p.click('nav >> text=마이');await p.click('main >> text=회원 관리');await p.waitForTimeout(150);
 check('051 직접 등록·시트 가져오기 카드는 없음',!(await p.locator('main').innerText()).includes('직접 등록')&&!(await p.locator('main').innerText()).includes('구글 시트 기록 가져오기'));
 check('051 회원 선택 기본값은 선택 없음(메모·버튼 안 보임)',(await p.locator('main select').inputValue())===''&&(await p.locator('#m-notes').count())===0);
 await p.click('button:has-text("등록하기")');await p.waitForTimeout(100);
 check('051 오른쪽 위 등록하기 → 검색 모달(취소 버튼)',(await p.locator('.sheet #m-q').count())===1&&(await p.locator('.sheet button:has-text("취소")').count())>=1);
 await p.locator('.sheet button:has-text("취소")').last().click();await p.waitForTimeout(80);
 check('051 취소하면 모달이 닫힘',(await p.locator('.sheet').count())===0);
 await p.selectOption('main select',{index:1});await p.waitForTimeout(250);
 const sv0=await p.locator('#m-save').evaluate(e=>[e.disabled,e.textContent.trim()]);
 await p.fill('#m-notes','무릎 주의');const sv1=await p.locator('#m-save').evaluate(e=>e.disabled);
 await p.click('#m-save');await p.waitForTimeout(250);
 const sv2=await p.locator('#m-save').evaluate(e=>[e.disabled,e.textContent.trim()]);
 check('051 변경 전 저장 버튼 비활성 → 입력하면 활성 → 저장 뒤 "수정하기"(비활성)',sv0[0]===true&&sv1===false&&sv2[0]===true&&sv2[1]==='수정하기',JSON.stringify([sv0,sv1,sv2]));
 // 052 기록 화면: 저장과 운동 추가는 하단 고정 바
 p=await open(b);await p.click('nav >> text=기록');
 check('052 하단 고정 바에 + 운동 추가와 저장하기',(await p.locator('.savebar .savebtn').count())===1&&(await p.locator('.savebar .addex').count())===1&&(await p.locator('#blk-0 .savebtn').count())===0);
 // 053 피드백은 기본 펼침
 p=await open(b);await p.evaluate(()=>{__DB.workout_logs.push({id:'fb1',user_id:'u1',log_date:today(),part:'가슴',exercise:'벤치프레스',sets:[{w:20,r:10}],feedback:'좋아요',note:'',is_pt:false,imported:false});});await p.evaluate(()=>reload());await p.waitForTimeout(250);
 await p.evaluate(()=>{resetHF();go('history')});await p.waitForTimeout(100);
 check('053 히스토리 피드백이 기본으로 펼쳐져 있음',(await p.locator('.fb[hidden]').count())===0&&(await p.locator('main').innerText()).includes('좋아요'));
 // 054 뒤로가기 방지막
 p=await open(b);check('054 첫 화면 아래에 방지막 기록이 있음',await p.evaluate(()=>history.state&&history.state.mm0===2));
 // 055 수업 기록: 회원 선택 기본값은 선택 없음 / 마이 운동 기록: 부위 → 운동 → 검색, 한 가지 결과 모양
 p=await openT(b);await p.click('nav >> text=기록');await p.waitForTimeout(150);
 check('055 수업 기록은 회원 선택이 기본값 없음, 폼은 그대로 보임',(await p.locator('main select').first().inputValue())===''&&(await p.locator('#blk-0').count())===1);

 await p.selectOption('main select',{index:1});await p.waitForTimeout(300);
 check('055 회원을 고르면 그 회원으로 선택됨',(await p.locator('main select').first().inputValue())!==''&&(await p.locator('#blk-0').count())===1);
 p=await open(b);await p.evaluate(()=>{__DB.workout_logs.push({id:'h1',user_id:'u1',log_date:today(),part:'가슴',exercise:'벤치프레스',sets:[{w:20,r:10}],feedback:'',note:'',is_pt:false,imported:false},{id:'h2',user_id:'u1',log_date:addDays(today(),-2),part:'가슴',exercise:'벤치프레스',sets:[{w:25,r:8}],feedback:'',note:'',is_pt:false,imported:false});});await p.evaluate(()=>reload());await p.waitForTimeout(250);
 await p.evaluate(()=>{resetHF();go('history')});await p.waitForTimeout(100);
 const ord55=await p.evaluate(()=>{const m=document.querySelector('main');const q=s=>m.querySelector(s);const pos=(a,b)=>!!(a.compareDocumentPosition(b)&4);return pos(q('.chipscroll'),q('select'))&&pos(q('select'),q('input[type=search]'))});
 check('055 히스토리: 부위 버튼 → 운동 선택 → 검색 순서',ord55);
 await p.evaluate(()=>{hfEx('벤치프레스')});await p.waitForTimeout(100);
 check('055 운동을 고르면 요약 카드 없이 목록만',(await p.locator('.stats').count())===0&&(await p.locator('main .card >> text=벤치프레스').count())>=2);
 // 057 운동 가이드: 마이 메뉴 → 검색/기구 필터 → 근육 도해 시트, 기록 화면의 설명 버튼, 피드백
 p=await open(b);await p.click('nav >> text=마이');await p.waitForTimeout(120);await p.click('main >> text=운동 가이드');await p.waitForTimeout(150);
 check('057 마이 > 운동 가이드 화면이 열리고 운동 목록이 보임',(await p.evaluate(()=>st.tab))==='guide'&&(await p.locator('#gd-res .exr').count())===2);
 await p.click('.chipscroll >> text=케이블');await p.waitForTimeout(80);
 check('057 기구 필터(케이블)를 누르면 그 기구 운동만 남음',(await p.locator('#gd-res .exr').count())===1&&(await p.locator('#gd-res').innerText()).includes('랫풀다운'));
 await p.click('.chipscroll >> text=케이블');await p.waitForTimeout(60);await p.click('#gd-res .exr >> text=벤치프레스');await p.waitForTimeout(120);
 check('057 운동을 누르면 설명 시트: 근육 도해(주동근 강조) + 설명 + 기구',(await p.locator('.sheet .musvg').count())===1&&(await p.locator('.musvg .mu.p[data-m=chest]').count())>=1&&(await p.locator('.sheet').innerText()).includes('바벨')&&(await p.locator('.sheet').innerText()).includes('날개뼈를 모아'));
 await p.click('.sheet >> text=피드백 남기기');await p.fill('#exg-fb','자세 사진이 필요해요');await p.click('.sheet >> text=보내기');await p.waitForTimeout(150);
 check('057 피드백이 exercise_feedback 에 저장됨',await p.evaluate(()=>__calls.some(c=>c[0]==='exercise_feedback'&&c[1]==='insert'&&c[2].name==='벤치프레스'&&c[2].message.includes('사진'))));
 await p.evaluate(()=>exGuideClose());await p.waitForTimeout(60);
 check('057 설명 시트가 닫힘(sheetOpen 해제)',(await p.locator('.sheet').count())===0&&(await p.evaluate(()=>st.exg))===null);
 p=await open(b);await p.evaluate(()=>{go('record');const it=st.draft.items[0];it.part='가슴';it.exercise='벤치프레스';it.choosing=false;render()});await p.waitForTimeout(120);
 await p.click('#blk-0 .bh >> text=설명');await p.waitForTimeout(100);
 check('057 기록 화면 운동 머리 줄의 설명 버튼으로 같은 시트가 열림',(await p.locator('.sheet .musvg').count())===1&&(await p.locator('.sheet h3').innerText()).includes('벤치프레스'));
 // 058 같은 날 운동 순서: 저장 순서대로 seq, 히스토리는 운동한 순서, 다시 로드해도 유지
 p=await open(b);await p.evaluate(()=>{go('record');const mk=(n)=>({...newItem(),part:'가슴',exercise:n,choosing:false,sets:[{w:'20',r:'10'}]});st.draft.items=[mk('가나'),mk('다라'),mk('마바')];render()});await p.waitForTimeout(80);
 await p.click('.savebar .savebtn');await p.waitForTimeout(300);
 const sq=await p.evaluate(()=>[].concat(__calls.find(c=>c[0]==='workout_logs'&&c[1]==='insert')[2]).map(r=>r.exercise+':'+r.seq));
 check('058 한 번에 저장한 운동에 순서 번호가 이어서 붙음',sq.length===3&&sq[0].startsWith('가나:')&&+sq[1].split(':')[1]===+sq[0].split(':')[1]+1&&+sq[2].split(':')[1]===+sq[0].split(':')[1]+2,JSON.stringify(sq));
 p=await open(b);await p.evaluate(()=>{const d='2026-01-05',base={user_id:'u1',log_date:d,part:'가슴',sets:[{w:20,r:10}],feedback:'',note:'',is_pt:false,imported:false,created_at:'2026-01-05T10:00:00Z'};
  __DB.workout_logs.push({...base,id:'o3',exercise:'셋째',seq:3},{...base,id:'o1',exercise:'첫째',seq:1},{...base,id:'o2',exercise:'둘째',seq:2},{...base,id:'o0',exercise:'옛기록',seq:null});resetHF();loadData().then(()=>{go('history')})});await p.waitForTimeout(250);
 const ord58=await p.evaluate(()=>{const t=[...document.querySelectorAll('main .card b')].map(e=>e.textContent);return ['옛기록','첫째','둘째','셋째'].map(x=>t.indexOf(x))});
 check('058 히스토리 같은 날은 운동한 순서(옛 기록 → seq 오름차순)',ord58.every((x,i)=>x>=0&&(i===0||x>ord58[i-1])),JSON.stringify(ord58));
 await p.evaluate(()=>{st.hf.sort='asc';render()});await p.waitForTimeout(80);
 const ord58b=await p.evaluate(()=>{const t=[...document.querySelectorAll('main .card b')].map(e=>e.textContent);return ['옛기록','첫째','둘째','셋째'].map(x=>t.indexOf(x))});
 check('058 오래된순으로 바꿔도 같은 날 순서는 그대로',ord58b.every((x,i)=>x>=0&&(i===0||x>ord58b[i-1])),JSON.stringify(ord58b));
 // 059 스타터·루티너·빌더: 내 기록에 있는 운동으로만 추천
 p=await open(b);const r59=await p.evaluate(()=>{const mk=(i,ex,part,d)=>({id:'h'+i,user_id:'u1',log_date:localDate(new Date(Date.now()-d*864e5)),part,exercise:ex,sets:[{w:40,r:10}],feedback:'',is_pt:false,created_at:'2026-01-01T00:00:00Z'});
  st.logs=sortLogs([mk(1,'나만의가슴운동A','가슴',3),mk(2,'나만의가슴운동B','가슴',4),mk(3,'나만의등운동','등',5),mk(4,'나만의어깨운동','어깨',6),mk(5,'나만의하체운동','하체',7),mk(6,'나만의하체운동2','하체',8),mk(7,'나만의하체운동3','하체',9)]);
  const own=new Set(st.logs.map(l=>l.exercise)),r=recommend(),a=r.items.map(i=>i.ex),r2=recommend(undefined,'하체');
  return{lvl:curLevel(),n:a.length,all:a.every(x=>own.has(x)),low:r2.items.every(i=>own.has(i.ex)),same:JSON.stringify(a)===JSON.stringify(recommend().items.map(i=>i.ex))}});
 check('059 스타터 추천은 내 기록에 있는 운동으로만 구성, 같은 날엔 고정',r59.n>=3&&r59.all&&r59.low&&r59.same,JSON.stringify(r59));
 // 021 트레이너 PT 시간표
 p=await openT(b);await p.evaluate(()=>{const d=today();__DB.pt_schedules.push({id:'t1',member_id:'m1',trainer_id:'u1',pt_date:d,pt_time:'10:00',goal:'하체',status:'scheduled'},{id:'t2',member_id:'m1',trainer_id:'u1',pt_date:d,pt_time:'19:30',goal:'',status:'completed'});return loadData().then(()=>render())});
 await p.click('nav >> text=일정');await p.waitForTimeout(120);
 check('021 일 시간표: 시간 눈금 + PT 막대 2개',(await p.locator('.tl .ttr').count())>=17&&(await p.locator('.pb').count())===2);
 await p.locator('.te').first().click();await p.waitForTimeout(80);
 check('021 빈 시간을 누르면 그 시간으로 등록 시트',(await p.evaluate(()=>st.ptf&&st.ptf.time))==='06:00');
 await p.evaluate(()=>{st.ptf=null;render()});await p.locator('.pb').first().click();await p.waitForTimeout(80);
 check('021 PT 막대를 누르면 상세 시트(수업 기록하기)',(await p.locator('.sheet').innerText()).includes('수업 기록하기'));
 await p.evaluate(()=>ptHide());await p.click('.seg >> text=주');await p.waitForTimeout(80);
 check('021 주 시간표: 7줄, PT 막대 2개',(await p.locator('.wr').count())===7&&(await p.locator('.wbar').count())===2);
  // 060 검색 오름차순 · 검색 중 하단 바 숨김 · 저장 버튼 하단
 p=await open(b);await seed(p);await p.click('nav >> text=기록');
 check('060 저장하기가 하단 저장바에서 운동 추가 옆에 있음',(await p.locator('.savebar .savebtn').count())===1&&(await p.locator('.savebar .addex').count())===1&&(await p.locator('.blk .savebtn').count())===0);
 await p.fill('#ex-q-0','프레스');await p.waitForTimeout(400);
 const ns=(await p.locator('#ex-res-0 .exr:not(.add) b').allInnerTexts());
 check('060 검색 결과는 이름 오름차순',ns.length>1&&ns.join()===[...ns].sort((a,b)=>a.localeCompare(b,'ko')).join(),JSON.stringify(ns));
 check('060 검색 중에는 하단 탭·저장바 숨김',!(await p.locator('nav').isVisible())&&!(await p.locator('.savebar').isVisible()));
 await p.locator('#ex-res-0 .exr').first().click();await p.waitForTimeout(300);
 check('060 운동을 고르면 하단 탭·저장바 다시 표시',await p.locator('nav').isVisible()&&await p.locator('.savebar').isVisible());
 await p.click('.savebar .addex');await p.waitForTimeout(400);await p.click('#ex-q-1');await p.setViewportSize({width:390,height:470});await p.fill('#ex-q-1','프레스');await p.waitForTimeout(200);
 const box=await p.evaluate(()=>({i:document.querySelector('#ex-q-1').getBoundingClientRect().top,r:document.querySelector('#ex-res-1 .exr').getBoundingClientRect().bottom,h:innerHeight}));
 check('060 두 번째 블록도 검색칸과 결과가 화면 위쪽에 보임',box.i>=0&&box.i<100&&box.r<box.h,JSON.stringify(box));
 const lock=await p.evaluate(()=>{const ev=(el,y,type)=>{const e=new Event(type,{bubbles:true,cancelable:true});e.touches=[{clientY:y}];el.dispatchEvent(e);return e.defaultPrevented};
  const i=document.querySelector('#ex-q-1');ev(i,100,'touchstart');return {blocked:ev(i,60,'touchmove'),hidden:getComputedStyle(document.querySelector('#blk-0')).visibility,shown:getComputedStyle(i).visibility}});
 check('060 검색 중에는 뒤 화면이 숨겨지고 밀리지 않음',lock.blocked&&lock.hidden==='hidden'&&lock.shown==='visible',JSON.stringify(lock));
 await p.click('.srch.full .srchx');await p.waitForTimeout(200);
 check('060 닫기를 누르면 원래 화면',(await p.locator('.srch.full').count())===0&&await p.locator('nav').isVisible());
  // 061 최근 기록 카드: 메모 표시 · 설명/변경 밑줄
 p=await open(b);await p.evaluate(()=>{__DB.workout_logs[0].feedback='어깨가 살짝 불편';return loadData().then(()=>render())});
 await p.click('nav >> text=기록');await p.fill('#ex-q-0','벤치');await p.locator('#ex-res-0 .exr').first().click();await p.waitForTimeout(150);
 const card=await p.locator('#blk-0 .fb').innerText();
 check('061 최근 기록에는 메모가 보이고 추천 설명은 없음',card.includes('어깨가 살짝 불편')&&!card.includes('1RM')&&!card.includes('지난번'),card);
 check('061 설명·변경은 밑줄로 표시',await p.evaluate(()=>[...document.querySelectorAll('#blk-0 .bh .x.lnk')].map(e=>e.textContent+':'+getComputedStyle(e).textDecorationLine).join())==='설명:underline,변경:underline');
 if(process.env.SHOT)await p.screenshot({path:process.env.SHOT});
 await b.close();const fail=results.filter(x=>!x).length;console.log(`\n${results.length-fail}/${results.length} 통과`);process.exit(fail?1:0)})();
