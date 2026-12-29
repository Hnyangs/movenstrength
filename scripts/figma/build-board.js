/* export-screens.js 결과로 Figma 보드 SVG 하나를 만든다 (섹션별 행, 화면 + 라벨 + 설명, 마지막에 화면정의·정책).
   실행: node scripts/figma/build-board.js <출력 폴더>   → <출력>/meut-board.svg */
const fs=require('fs');const path=require('path');
const out=path.resolve(process.argv[2]||'figma-out');
const meta=JSON.parse(fs.readFileSync(path.join(out,'screens.json'),'utf8'));
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const C={canvas:'#D9D7D2',panel:'#FFFFFF',ink:'#171717',sub:'#6B675F',accent:'#2C7A6B',line:'#E4E2DD',soft:'#F4F3F0'};
const F='Pretendard',M='IBM Plex Mono';

const DESC={
 'C01':['로고 → 카카오·네이버·Google → "또는 이메일로"(접힘).','마지막 로그인 방식에 "최근 로그인" 배지. 30일 동안 로그인 유지.'],
 'C01-2':['이메일 펼침: 로그인/회원가입 전환.','가입 = 이름·역할 + 필수 동의 3개(약관·개인정보·만 14세 이상).'],
 'C02':['간편 로그인 첫 가입. 이름·역할·동의 후 시작하기.','등급은 묻지 않음(기록으로 자동 계산).'],
 'C03':['동의 기록이 없는 기존 사용자에게 한 번만.','동의하고 계속하기 / 로그아웃.'],
 'C04':['회원만. 목표 5개 중 하나를 골라야 앱으로 들어감.','추천 루틴의 횟수·세트·휴식이 목표에 따라 바뀜.'],
 'M01':['헤드라인(매일 바뀌는 한 줄) → 연속 일수 + 마스코트 → 주간 스트립 → 오늘의 추천.','운동한 날 = 초록 칸, 오늘 = 틸 테두리. 날짜를 누르면 그날 기록.'],
 'M01-2':['기록이 없을 때. 마스코트는 자는 모습.','추천은 기록이 없어도 목표 기준으로 나옴.'],
 'M02':['운동 날짜 → 운동 블록(검색·부위 칩) → + 운동 추가.','저장하기는 01 블록 머리, + 운동 추가는 하단 고정 바.'],
 'M02-2':['검색어를 치면 바로 아래 결과(전체 운동). 부위 칩과 함께 걸러짐.','없는 이름은 "+ 직접 추가"(부위를 묻고 추가).'],
 'M02-3':['추천 루틴 시작 = 추천 운동 전부가 블록 01·02·03…','세트·무게·횟수가 미리 채워짐. 블록마다 최근 기록 카드.'],
 'M03':['예정·진행중 PT만 목록. 아래로 PT 수업 기록(트레이너 피드백).','회원은 PT를 만들거나 고칠 수 없음.'],
 'M04':['이름 줄 › 내 정보, 등급 줄 › 운동 등급.','메뉴: 운동 기록 · 인바디 · 운동 가이드, 트레이너 코드 연결, 로그아웃.'],
 'M05':['날짜별 기록(같은 날은 운동 순서대로). 검색·부위·운동 필터.','편집 모드를 켜야 수정/삭제 버튼이 보임.'],
 'M05-2':['운동 하나를 고르면 요약(횟수·최고 세트·마지막 날짜)','+ 세트별 최소/최대 무게 표 + 날짜별 kg×회 표.'],
 'M06':['체중·골격근량·체지방량·내장지방 입력, 체지방률·BMI는 자동 계산.','기록 목록과 변화.'],
 'M07':['현재 등급 헤드라인 + 5단계 카드(조건·한 줄 소개), 현재 단계 강조.','스타터 → 루티너 → 빌더 → 마스터 → 믓쟁이.'],
 'M08':['내 정보 수정. 저장은 오른쪽 위.','맨 아래 작은 글씨 회원 탈퇴.'],
 'M09':['운동 검색 + 부위·기구 칩. 누르면 운동 설명 시트(S02).',''],
 'S01':['다른 추천 보기: 부위와 목표를 따로 고름.','오늘 하루만 적용(프로필 목표는 그대로).'],
 'S02':['태그 → 근육 도해(진한 색 = 주로 쓰는 곳) → 이렇게 해요 → 피드백.',''],
 'S03':['되돌릴 수 없음을 알리고 확인 후 계정·기록 삭제.',''],
 'S08':['저장 후 토스트 "오늘도 한 건 했다." 약 2.6초 후 사라짐.','오류도 같은 자리에 원인 한 줄.'],
 'T01':['회원 현황: 이번 달 15회 이상 · 이번 주 4회 이상 · 2일 이상 쉰 회원.','숫자 = 필터 버튼. 회원 행 → 회원 운동 기록(T06).'],
 'T02':['수업 기록: 회원 선택 + 회원과 같은 운동 고르기.','피드백(회원에게 보임) + 비고(트레이너만).'],
 'T03':['일 보기: 06–22시 시간표, PT 막대 색 = 상태(예정·진행중·완료).','빈 시간 + → 그 시간으로 등록(S04), 막대 → 상세(S05).'],
 'T03-2':['주 보기: 요일 7줄 × 시간 축. 줄을 누르면 그날 일 보기.',''],
 'T04':['트레이너 코드(4자리, 회원이 입력해 연결) · 회원 관리 · 모드 전환.','코칭 모드 ↔ 개인 운동 모드.'],
 'T05':['회원 선택 드롭다운 → 운동 기록/인바디, 특징·운동방향 메모(트레이너만).','구글 시트 연동 카드. 오른쪽 위 등록하기(S06).'],
 'T06':['선택한 회원의 운동 기록(M05와 같은 구성). PT·시트 기록 수정 가능.',''],
 'T07':['선택한 회원의 인바디(M06과 같은 구성).',''],
 'T08':['트레이너 프로필: 센터·경력·전문 분야·소개(회원에게 보임).',''],
 'S04':['회원·날짜·시간·목표. 빈 시간에서 열면 시간이 채워짐.','시간 수정도 같은 시트.'],
 'S05':['PT 상세: 수업 기록하기 / 시간 수정 / 삭제.','상태는 시간으로 자동(예정 → 진행중 → 완료 60분).'],
 'S06':['이름·회원코드·이메일로 검색(이메일 일부 가림) → 등록.',''],
};
const SECTIONS=[
 ['01','진입','로그인부터 앱에 들어오기까지',['C01','C01-2','C02','C03','C04']],
 ['02','회원 · 홈과 기록','하단 탭 홈 · 기록',['M01','M01-2','M02','M02-2','M02-3']],
 ['03','회원 · PT와 마이','하단 탭 PT · 마이와 하위 화면',['M03','M04','M05','M05-2','M06','M07','M08','M09']],
 ['04','트레이너 (코칭 모드)','하단 탭 홈 · 기록 · 일정 · 마이와 하위 화면',['T01','T02','T03','T03-2','T04','T05','T06','T07','T08']],
 ['05','시트 · 모달 · 안내','화면 위에 뜨는 것들',['S01','S02','S03','S04','S05','S06','S08']],
];
const POLICY=[
 ['역할과 모드',['회원 탭: 홈 · 기록 · PT · 마이. 트레이너(코칭) 탭: 홈 · 기록 · 일정 · 마이.','트레이너 개인 운동 모드 = 회원 화면 그대로(PT 탭만 없음). 전환은 마이에서.','하위 화면은 상단 왼쪽 뒤로 화살표, 휴대폰 뒤로가기는 시트 → 하위 화면 순으로 닫음.']],
 ['기록',['한 번 저장 = 블록마다 기록 1건, 같은 날 순서 번호를 이어 받음. 빈 블록은 건너뜀.','날짜는 고르지 않으면 항상 오늘. 저장 버튼 연타해도 1건.','회원은 트레이너가 만든 PT 기록을 고치거나 지울 수 없음.','작성 중에 추천을 시작하면 "작성 중인 내용을 버릴까요?" 확인창.']],
 ['추천',['스타터·루티너·빌더 = 내 기록에 있는 운동으로만 구성(날마다 순서 조금 바뀜).','마스터·믓쟁이: 근력·체력 목표면 PHUL 4분할, 그 밖의 목표는 목표별 프로그램.','무게·횟수 = 목표별 횟수 범위 + 지난 기록. 정체 3회면 −10%, 4주 연속 고강도면 디로드.']],
 ['등급',['스타터 → 루티너(90일·36일) → 빌더(1년·150일) → 마스터(3년·500일) → 믓쟁이(5년·900일).','(기간 = 첫 기록부터, 일 = 기록한 날 수) 가입 때 묻지 않음.']],
 ['PT',['PT 일정은 트레이너만 만들고 고침. 상태: 예정 → 진행중(시작 시각) → 완료(60분 후).','트레이너 비고·회원 메모는 회원에게 보이지 않음.']],
 ['연결과 시트',['회원이 트레이너 4자리 코드를 입력해 연결. 해제하면 트레이너는 지난 PT 기록만 계속 봄.','구글 시트 = 회원 한 명당 시트 하나, 5분마다 동기화. 시트의 Note 열은 시트에 쓰지 않음.']],
 ['카피 톤',['저장 → "오늘도 한 건 했다."  최고 무게 → "오, 이건 좀 믓지다."','UI 용어: 운동(종목 X), 트레이너(강사 X). 이모지 대신 2px 라인 아이콘.']],
];

/* 레이아웃 */
const G=40,SW=390,GAP=56,PAD=40,LABEL_H=150;
let y=G,parts=[],maxW=0;
const T=(x,y,s,size,w,fill,fam=F,extra='')=>`<text x="${x}" y="${y}" font-family="${fam}" font-size="${size}" font-weight="${w}" fill="${fill}"${extra}>${esc(s)}</text>`;
const wrap=(s,n)=>{const out=[];let cur='';for(const w of s.split(' ')){if((cur+' '+w).trim().length>n){out.push(cur.trim());cur=w}else cur+=' '+w}if(cur.trim())out.push(cur.trim());return out};
parts.push(T(G,y+34,'믓 · MOVE & STRENGTH — 화면 기획 보드',32,800,C.ink));
parts.push(T(G,y+66,`실제 앱(390px)에서 뽑은 화면 ${meta.length}개 · 글자·상자·아이콘이 모두 레이어라 바로 고칠 수 있음 · 화면 ID는 기획서와 같음`,16,500,C.sub));
y+=110;
for(const [no,title,sub,ids] of SECTIONS){
  const list=ids.map(id=>meta.find(m=>m.id===id)).filter(Boolean);
  const maxH=Math.max(...list.map(m=>m.h));
  const pw=PAD*2+list.length*SW+(list.length-1)*GAP, ph=PAD+LABEL_H+maxH+PAD;
  parts.push(`<g id="${esc(no+' '+title)}">`);
  parts.push(T(G,y+22,`${no} ${title}`,22,800,C.ink)+T(G+ (`${no} ${title}`.length*21)+16,y+22,sub,15,500,C.sub));
  const py=y+40;
  parts.push(`<rect id="panel" x="${G}" y="${py}" width="${pw}" height="${ph}" rx="6" fill="${C.panel}"/>`);
  list.forEach((m,i)=>{const x=G+PAD+i*(SW+GAP),ly=py+PAD;
    const [d1,d2]=DESC[m.id]||['',''];
    let lab=T(x,ly+14,m.id,13,700,C.accent,M)+T(x+ (m.id.length*8.2)+10,ly+14,'— '+m.state,13,600,C.accent)
      +T(x,ly+42,m.name,20,800,C.ink);
    const lines=[...wrap(d1,30),...wrap(d2||'',30)].slice(0,4);
    lines.forEach((l,j)=>lab+=T(x,ly+68+j*19,l,13,500,C.sub));
    const svg=fs.readFileSync(path.join(out,'screens',m.id+'.svg'),'utf8')
      .replace(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="(\d+)" height="(\d+)" viewBox="([^"]+)">/,(a,w,h,vb)=>`<svg id="${esc(m.id+' '+m.name+' · '+m.state)}" x="${x}" y="${ly+LABEL_H}" width="${w}" height="${h}" viewBox="${vb}">`)
      .replace(/ id="([^"]+)"/g,(a,v)=>a.startsWith(' id="'+m.id)?a:` id="${v}"`);
    parts.push(`<g id="${esc(m.id+' 라벨')}">${lab}</g>`+svg);
  });
  parts.push('</g>');
  maxW=Math.max(maxW,pw);y=py+ph+64;
}
/* 화면정의 · 정책 */
{const pw=1400,colW=640;let ly=y+40+PAD,col=0,cy=[ly+60,ly+60];
 let body=T(G+PAD,ly+24,'화면정의 · 정책',24,800,C.ink)+T(G+PAD,ly+50,'기획서(Claude 문서)의 규칙 요약. 화면을 고칠 때 이 규칙을 지킨다.',14,500,C.sub);
 for(const [h,items] of POLICY){col=cy[0]<=cy[1]?0:1;const x=G+PAD+col*(colW+40);let yy=cy[col]+20;
  body+=T(x,yy,h,15,800,C.accent);yy+=12;
  body+=`<line x1="${x}" y1="${yy}" x2="${x+colW}" y2="${yy}" stroke="${C.line}" stroke-width="1"/>`;yy+=26;
  for(const it of items)for(const [k,l] of wrap(it,46).entries()){body+=T(x+(k?14:0),yy,(k?'':'· ')+l,14,500,C.ink);yy+=23}
  cy[col]=yy+16}
 const ph=Math.max(...cy)-y-40+PAD;
 parts.push(`<g id="06 화면정의 · 정책">`+T(G,y+22,'06 화면정의 · 정책',22,800,C.ink)+`<rect id="panel" x="${G}" y="${y+40}" width="${pw}" height="${ph}" rx="6" fill="${C.panel}"/>`+body+'</g>');
 y+=40+ph+G;maxW=Math.max(maxW,pw)}
const W=maxW+G*2,H=y;
fs.writeFileSync(path.join(out,'meut-board.svg'),`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect id="canvas" width="${W}" height="${H}" fill="${C.canvas}"/>${parts.join('')}</svg>`);
console.log('board',W,'x',H);
