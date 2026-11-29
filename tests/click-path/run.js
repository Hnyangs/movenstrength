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
const ins=p=>p.evaluate(()=>__calls.filter(c=>c[0]==='workout_logs'&&c[1]==='insert').length);
const draft=p=>p.evaluate(()=>JSON.parse(JSON.stringify(st.draft)));
(async()=>{const b=await chromium.launch();let p;
 // 001 저장 버튼 연타 → 한 번만 저장
 p=await open(b,'window.__DELAY=400;');await p.click('nav >> text=기록');await p.click('.chipscroll .chip >> nth=3');await p.selectOption('#ex-sel',{label:'벤치프레스'});await p.locator('.stp input').nth(1).fill('8');
 await p.click('text=저장');await p.click('.savebar .btn.primary',{force:true}).catch(()=>{});await p.waitForTimeout(1200);
 check('001 저장 버튼을 두 번 눌러도 1건만 저장',(await ins(p))===1,'inserts='+await ins(p));
 // 002 자동 날짜는 오늘, 직접 고른 날짜는 유지
 const mk=(date,auto)=>`localStorage.setItem('mm-login-at',Date.now());localStorage.setItem('mm-ui',JSON.stringify({uid:'u1',t:Date.now(),tab:'record',mode:'personal',sel:null,draft:{date:'${date}',${auto},part:'',exercise:'',custom:false,customName:'',sets:[{w:'',r:''}],feedback:'',note:''},routine:null,hf:{q:'',part:'',ex:'',date:'',limit:60,sort:'desc',edit:false},classPart:'',editFrom:null,y:0}));`;
 p=await open(b,mk('2026-01-01','auto:true'));check('002 어제(자동) 날짜로 저장된 빈 기록은 오늘로 복원',(await draft(p)).date===await p.evaluate(()=>today()),(await draft(p)).date);
 p=await open(b,mk('2026-01-01','auto:false'));check('002 직접 고른 날짜는 그대로 유지',(await draft(p)).date==='2026-01-01');
 // 003 직접 추가한 종목: 부위만 바뀌고 이름 유지
 p=await open(b);await p.evaluate(()=>loadExercises());await p.click('nav >> text=기록');await p.click('.chipscroll .chip >> nth=3');
 await p.fill('#ex-q','케이블 크로스오버');await p.locator('.exr.add').click();await p.click('.chipscroll .chip >> nth=2');await p.waitForTimeout(100);
 let d=await draft(p);check('003 부위를 바꿔도 직접 추가한 종목 이름 유지',d.custom===true&&d.customName==='케이블 크로스오버'&&d.part==='등',JSON.stringify(d));
 // 004 수정 중 부위 칩: 종목·세트 유지
 p=await open(b);await p.click('nav >> text=마이');await p.click('text=운동 기록 >> nth=0');await p.click('text=편집 모드');await p.locator('button:has-text("수정")').first().click();
 await p.locator('.stp input').first().fill('77');const d0=await draft(p);await p.click('.chipscroll .chip >> nth=1');await p.waitForTimeout(100);d=await draft(p);
 check('004 수정 중 부위를 바꿔도 종목·세트 유지',d.exercise===d0.exercise&&JSON.stringify(d.sets)===JSON.stringify(d0.sets)&&d.part==='하체',JSON.stringify(d));
 check('004 부위를 바꿔도 선택한 종목이 목록에 보임',(await p.locator('#ex-sel option:checked').innerText())===d0.exercise);
 // 005 작성 중 기록이 있으면 홈 추천 시작 전에 확인
 p=await open(b);await p.evaluate(()=>{__DB.exercises.push({id:9,body_part:'하체',name:'스쿼트'});return loadExercises().then(()=>render())});
 await p.click('nav >> text=기록');await p.click('.chipscroll .chip >> nth=3');await p.locator('textarea').first().fill('꼭 남길 메모');await p.click('nav >> text=홈');
 let asked=false;p.once('dialog',x=>{asked=true;x.dismiss()});await p.click('button:has-text("추천 운동으로 시작하기")');await p.waitForTimeout(150);
 check('005 작성 중이면 확인 창이 뜨고 취소하면 그대로',asked&&(await draft(p)).feedback==='꼭 남길 메모'&&(await p.locator('nav button.on').innerText())==='홈');
 p.once('dialog',x=>x.accept());await p.click('button:has-text("추천 운동으로 시작하기")');await p.waitForTimeout(150);
 check('005 확인하면 추천 운동으로 시작',(await draft(p)).part==='하체'&&(await draft(p)).feedback==='');
 p=await open(b);await p.evaluate(()=>{__DB.exercises.push({id:9,body_part:'하체',name:'스쿼트'});return loadExercises().then(()=>render())});
 let asked2=false;p.on('dialog',x=>{asked2=true;x.accept()});await p.click('button:has-text("추천 운동으로 시작하기")');await p.waitForTimeout(150);
 check('005 작성 중인 게 없으면 확인 없이 바로 시작',!asked2&&(await p.locator('nav button.on').innerText())==='기록');
 // 006 홈 달력에서 들어온 히스토리는 홈으로 돌아간다
 p=await open(b);await p.click('.wk button >> nth=1');await p.waitForTimeout(100);
 check('006 홈 달력→히스토리: 탭 표시와 뒤로가기가 홈',(await p.locator('nav button.on').innerText())==='홈'&&(await p.locator('.back').innerText()).includes('홈'));
 await p.click('.back');check('006 뒤로가기 → 홈 화면',(await p.locator('nav button.on').innerText())==='홈'&&await p.locator('.hero').count()===1);
 await p.click('nav >> text=마이');await p.click('text=운동 기록 >> nth=0');await p.waitForTimeout(100);
 check('006 마이→운동 기록은 그대로 마이',(await p.locator('nav button.on').innerText())==='마이'&&(await p.locator('.back').innerText()).includes('마이'));

 // 007 부위를 눌러도 종목을 미리 고르지 않는다 / 드롭다운은 부위를 안 골라도 쓸 수 있다
 p=await open(b);await p.click('nav >> text=기록');
 check('007 처음에는 부위·종목이 선택돼 있지 않음',(await p.locator('.chipscroll .chip.on').count())===0&&(await draft(p)).exercise==='');
 check('007 종목 드롭다운이 켜져 있고 부위별로 묶여 있음',!(await p.locator('#ex-sel').isDisabled())&&(await p.locator('#ex-sel optgroup').count())>=1);
 await p.click('.chipscroll .chip >> nth=3');d=await draft(p);check('007 부위를 눌러도 종목이 자동 선택되지 않음',d.part==='가슴'&&d.exercise==='',JSON.stringify(d));
 // 008 드롭다운에서 고르면 부위가 자동으로 정해진다
 p=await open(b);await p.click('nav >> text=기록');await p.selectOption('#ex-sel',{label:'벤치프레스'});await p.waitForTimeout(100);d=await draft(p);
 check('008 부위 없이 드롭다운에서 종목을 고르면 부위가 자동 선택',d.part==='가슴'&&d.exercise==='벤치프레스'&&(await p.locator('.chipscroll .chip.on').innerText())==='가슴',JSON.stringify(d));
 // 009 입력칸은 비어 있고 플레이스홀더는 흐린 kg / 0 (지난번 값을 미리 비추지 않는다)
 const vals=await p.evaluate(()=>[...document.querySelectorAll('.stp input')].map(i=>[i.value,i.placeholder]));
 check('009 종목을 골라도 무게·횟수 칸은 비어 있고 힌트는 kg / 0',JSON.stringify(vals)==='[["","kg"],["","0"]]',JSON.stringify(vals));
 // 010 세트 삭제: 고른 세트만 지운다
 await p.click('text=+ 세트 추가');await p.click('text=+ 세트 추가');
 await p.evaluate(()=>{st.draft.sets=[{w:'10',r:'1'},{w:'20',r:'2'},{w:'30',r:'3'}];render()});
 await p.click('button:has-text("세트 삭제")');const nDel=await p.locator('.sn.del').count();await p.locator('.sn.del').nth(1).click();
 d=await draft(p);check('010 세트 삭제 모드에서 가운데 세트만 삭제',nDel===3&&JSON.stringify(d.sets.map(x=>x.w))==='["10","30"]',JSON.stringify(d.sets));
 check('010 세트가 1개 남으면 삭제 모드가 자동 종료',await p.evaluate(()=>{st.draft.sets=[{w:'1',r:'1'},{w:'2',r:'2'}];st.draft.del=true;render();document.querySelector('.sn.del').click();return st.draft.del===false&&st.draft.sets.length===1}));
 // 011 접근성
 p=await open(b);await p.click('nav >> text=기록');
 const a11y=await p.evaluate(()=>({unlabeled:[...document.querySelectorAll('.stp input,.stp button,#ex-q,#ex-sel,#rec-date')].filter(e=>!e.getAttribute('aria-label')&&!(e.id&&document.querySelector(`label[for="${e.id}"]`))).length,pressed:[...document.querySelectorAll('.chipscroll .chip')].every(c=>c.hasAttribute('aria-pressed')),live:document.querySelector('#toast').getAttribute('aria-live'),zoomLocked:/maximum-scale|user-scalable=no/.test(document.querySelector('meta[name=viewport]').content),labelFor:[...document.querySelectorAll('label.lbl[for]')].every(l=>document.getElementById(l.htmlFor))}));
 check('011 입력칸·버튼에 이름(aria-label/label)이 있음',a11y.unlabeled===0,JSON.stringify(a11y));
 check('011 부위 칩에 선택 상태(aria-pressed)',a11y.pressed);check('011 토스트가 aria-live로 읽힘',a11y.live==='polite');check('011 확대를 막지 않음(maximum-scale 없음)',!a11y.zoomLocked);check('011 라벨이 입력칸과 연결됨',a11y.labelFor);
 // 012 오류는 문제 칸에 표시하고 포커스를 옮긴다
 p=await open(b);await p.click('nav >> text=기록');await p.click('text=저장하기');await p.waitForTimeout(100);
 check('012 부위 없이 저장하면 부위 줄에 오류 표시+포커스',(await p.locator('.chipscroll.err').count())===1&&(await p.evaluate(()=>document.activeElement.closest('.chipscroll')!==null)));
 await p.click('.chipscroll .chip >> nth=3');await p.selectOption('#ex-sel',{label:'벤치프레스'});await p.click('text=저장하기');await p.waitForTimeout(100);
 check('012 횟수 없이 저장하면 횟수 칸에 오류 표시+포커스',(await p.locator('[data-r="0"].err').count())===1&&(await p.evaluate(()=>document.activeElement.dataset.r==='0')));
 // 013 회원은 메모 1개, 트레이너는 피드백+비고, 제목은 수업 기록
 p=await open(b);await p.click('nav >> text=기록');check('013 회원: 메모 칸 1개',(await p.locator('textarea').count())===1&&(await p.locator('label[for=rec-fb]').innerText()).startsWith('메모'));
 p=await openT(b);await p.click('nav >> text=기록');await p.waitForTimeout(200);
 const tl=await p.locator('label[for=rec-fb],label[for=rec-note]').allInnerTexts();
 check('013 트레이너: 제목이 수업 기록',(await p.locator('main h2').innerText())==='수업 기록');
 check('013 트레이너: 피드백 + 비고 2개 (비고는 회원에게 안 보임 표시)',tl.length===2&&tl[0].startsWith('피드백')&&tl[1].startsWith('비고')&&tl[1].includes('보이지 않아요'),JSON.stringify(tl));
 // 014 비고는 workout_logs 가 아니라 트레이너 전용 테이블로 저장
 await p.click('.chipscroll .chip >> nth=3');await p.selectOption('#ex-sel',{label:'벤치프레스'});await p.locator('.stp input').nth(1).fill('8');
 await p.fill('#rec-fb','자세 좋아요');await p.fill('#rec-note','다음 수업: 어깨 가동성 체크');await p.click('text=저장하기');await p.waitForTimeout(300);
 const sv=await p.evaluate(()=>({log:__calls.find(c=>c[0]==='workout_logs'&&c[1]==='insert')?.[2],note:__calls.find(c=>c[0]==='log_trainer_notes'&&c[1]==='insert')?.[2]}));
 check('014 수업 기록 저장: 피드백은 기록에, 비고는 workout_logs 에 넣지 않음',sv.log&&sv.log.feedback==='자세 좋아요'&&!('note' in sv.log)&&sv.log.is_pt===true,JSON.stringify(sv.log));
 check('014 비고는 log_trainer_notes 에 저장',sv.note&&sv.note.note==='다음 수업: 어깨 가동성 체크',JSON.stringify(sv.note));
 // 015 트레이너 화면에서만 비고가 보인다 (회원 화면에는 note 가 없다)
 p=await openT(b);await p.evaluate(()=>{__DB.workout_logs.push({id:'q1',user_id:'m1',log_date:'2026-11-20',part:'가슴',exercise:'벤치프레스',sets:[{w:40,r:10}],feedback:'좋아요',note:'',is_pt:true,imported:false,created_at:''});__DB.log_trainer_notes.push({log_id:'q1',note:'비밀 비고'});return loadData().then(()=>render())});
 await p.click('nav >> text=회원');await p.click('button:has-text("운동 기록")');await p.click('text=편집 모드').catch(()=>{});await p.waitForTimeout(150);
 const hist=await p.evaluate(()=>noteOf(st.logs.find(l=>l.id==='q1'))+'|'+fbBody(st.logs.find(l=>l.id==='q1')));
 check('015 트레이너 화면: 수업 기록에 비고가 보임',hist.includes('비밀 비고')&&hist.includes('비고 ·'),hist);
 p=await open(b);await p.evaluate(()=>{__DB.workout_logs.push({id:'q2',user_id:'u1',log_date:'2026-11-20',part:'가슴',exercise:'벤치프레스',sets:[{w:40,r:10}],feedback:'좋아요',note:'',is_pt:true,imported:false,created_at:''});return loadData().then(()=>render())});
 const mem=await p.evaluate(()=>fbBody(st.logs.find(l=>l.id==='q2')));
 check('015 회원 화면: 수업 기록에 비고가 나오지 않음(피드백만)',mem==='좋아요',mem);
 await b.close();const fail=results.filter(x=>!x).length;console.log(`\n${results.length-fail}/${results.length} 통과`);process.exit(fail?1:0)})();
