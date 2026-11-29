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
const ins=p=>p.evaluate(()=>__calls.filter(c=>c[0]==='workout_logs'&&c[1]==='insert').length);
const draft=p=>p.evaluate(()=>JSON.parse(JSON.stringify(st.draft)));
(async()=>{const b=await chromium.launch();let p;
 // 001 저장 버튼 연타 → 한 번만 저장
 p=await open(b,'window.__DELAY=400;');await p.click('nav >> text=기록');await p.click('.chips .chip >> nth=3');await p.locator('.stp input').nth(1).fill('8');
 await p.click('text=저장');await p.click('.savebar .btn.primary',{force:true}).catch(()=>{});await p.waitForTimeout(1200);
 check('001 저장 버튼을 두 번 눌러도 1건만 저장',(await ins(p))===1,'inserts='+await ins(p));
 // 002 자동 날짜는 오늘, 직접 고른 날짜는 유지
 const mk=(date,auto)=>`localStorage.setItem('mm-login-at',Date.now());localStorage.setItem('mm-ui',JSON.stringify({uid:'u1',t:Date.now(),tab:'record',mode:'personal',sel:null,draft:{date:'${date}',${auto},part:'',exercise:'',custom:false,customName:'',sets:[{w:'',r:''}],feedback:'',note:''},routine:null,hf:{q:'',part:'',ex:'',date:'',limit:60,sort:'desc',edit:false},classPart:'',editFrom:null,y:0}));`;
 p=await open(b,mk('2026-01-01','auto:true'));check('002 어제(자동) 날짜로 저장된 빈 기록은 오늘로 복원',(await draft(p)).date===await p.evaluate(()=>today()),(await draft(p)).date);
 p=await open(b,mk('2026-01-01','auto:false'));check('002 직접 고른 날짜는 그대로 유지',(await draft(p)).date==='2026-01-01');
 // 003 직접 추가한 종목: 부위만 바뀌고 이름 유지
 p=await open(b);await p.evaluate(()=>loadExercises());await p.click('nav >> text=기록');await p.click('.chips .chip >> nth=3');
 await p.fill('#ex-q','케이블 크로스오버');await p.locator('.exr.add').click();await p.click('.chips .chip >> nth=2');await p.waitForTimeout(100);
 let d=await draft(p);check('003 부위를 바꿔도 직접 추가한 종목 이름 유지',d.custom===true&&d.customName==='케이블 크로스오버'&&d.part==='등',JSON.stringify(d));
 // 004 수정 중 부위 칩: 종목·세트 유지
 p=await open(b);await p.click('nav >> text=마이');await p.click('text=운동 기록 >> nth=0');await p.click('text=편집 모드');await p.locator('button:has-text("수정")').first().click();
 await p.locator('.stp input').first().fill('77');const d0=await draft(p);await p.click('.chips .chip >> nth=1');await p.waitForTimeout(100);d=await draft(p);
 check('004 수정 중 부위를 바꿔도 종목·세트 유지',d.exercise===d0.exercise&&JSON.stringify(d.sets)===JSON.stringify(d0.sets)&&d.part==='하체',JSON.stringify(d));
 check('004 부위를 바꿔도 선택한 종목이 목록에 보임',(await p.locator('select.input').inputValue())===d0.exercise);
 // 005 작성 중 기록이 있으면 홈 추천 시작 전에 확인
 p=await open(b);await p.evaluate(()=>{__DB.exercises.push({id:9,body_part:'하체',name:'스쿼트'});return loadExercises().then(()=>render())});
 await p.click('nav >> text=기록');await p.click('.chips .chip >> nth=3');await p.locator('textarea').first().fill('꼭 남길 메모');await p.click('nav >> text=홈');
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
 await b.close();const fail=results.filter(x=>!x).length;console.log(`\n${results.length-fail}/${results.length} 통과`);process.exit(fail?1:0)})();
