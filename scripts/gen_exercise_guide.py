#!/usr/bin/env python3
"""운동 가이드 데이터(기구/주동근/보조근/설명) 생성기.
supabase/exercises.sql 의 운동 이름을 규칙(첫 번째로 맞는 규칙)에 따라 분류해
supabase/migration_015_exercise_guide.sql 을 만든다.   사용: python3 scripts/gen_exercise_guide.py
근육 id: chest front_delt side_delt rear_delt biceps triceps forearm abs obliques serratus
         traps lats mid_back lower_back glutes quads hamstrings adductors calves
"""
import re, sys, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
MUSCLES = "chest front_delt side_delt rear_delt biceps triceps forearm abs obliques serratus traps lats mid_back lower_back glutes quads hamstrings adductors calves".split()

# (정규식, 주동근, 보조근, 설명[, 기구 강제])  — 위에서부터 먼저 맞는 규칙을 쓴다
R = []
def r(pat, prim, sec, cue, eq=None, part=None): R.append((re.compile(pat), prim.split(), sec.split(), cue, eq, re.compile(part) if part else None))

# ---- 먼저 확인할 특수 규칙 ----
r(r'킥백', 'triceps', 'rear_delt', '상체를 숙이고 윗팔을 몸통에 고정한 채 팔꿈치만 뒤로 펴요', None, '^삼두$')
r(r'^넥컬$', 'abs', 'traps', '턱을 가슴 쪽으로 살짝 당기며 목 앞쪽 힘으로 머리를 들어요')
r(r'^Y레이즈$|^Y밸런스$', 'traps', 'rear_delt mid_back', '엄지를 위로 하고 팔을 Y자로 들어 올려, 승모근 아랫부분으로 날개뼈를 끌어내려요')
r(r'^덩키킥$', 'glutes', 'hamstrings abs', '네발 자세에서 무릎을 굽힌 채 발바닥이 천장을 향하게 엉덩이로 차올려요')
r(r'^Beast Lift$', 'abs front_delt', 'quads glutes', '네발 자세에서 무릎을 살짝 띄운 채 한 손과 반대 발씩 들어 균형을 잡아요', '맨몸')
r(r'^Beast Travelling$', 'abs front_delt', 'quads glutes triceps', '무릎을 띄운 채 손과 발을 교차하며 앞뒤·옆으로 이동해요', '맨몸')
r(r'^Loaded Beast$', 'abs front_delt', 'quads glutes triceps', '무릎을 띄운 자세에서 체중을 손으로 옮기며 몸통을 낮게 고정해요', '맨몸')
r(r'^Beast Reach$', 'abs front_delt', 'obliques glutes', '무릎을 띄운 채 한 팔을 멀리 뻗어, 골반이 돌아가지 않게 버텨요', '맨몸')
r(r'^Beast Unload', 'abs glutes', 'front_delt quads', '엉덩이를 뒤로 접어 체중을 덜어내고, 파도치듯 몸통을 앞으로 되돌려요', '맨몸')
r(r'Beast Scorpion', 'abs obliques', 'front_delt glutes', '한 다리를 반대쪽으로 넘기며 몸통을 비틀고 시선은 손을 따라가요', '맨몸')
r(r'^Crocodile', 'abs front_delt', 'chest triceps quads', '몸을 낮게 붙이고 팔꿈치와 무릎을 교차해 악어처럼 기어가요', '맨몸')
r(r'^Crab', 'glutes triceps', 'abs rear_delt', '엉덩이를 띄운 채 한 팔을 머리 위로 뻗어 가슴을 활짝 열어요', '맨몸')
r(r'헤머 컬', 'biceps forearm', '', '손바닥이 마주 보게 쥐고 팔꿈치를 옆구리에 붙인 채 올려요', None, '^이두$')
r(r'리버스 ?컬', 'forearm biceps', '', '손등이 위로 가게 잡고 손목을 꺾지 않고 올려요', None, '^이두$')
r(r'컬$|바벨컬', 'biceps', 'forearm', '팔꿈치를 몸 옆에 고정하고 반동 없이 올렸다가 천천히 내려요', None, '^이두$')
r(r'^체스트 프레스\(오버그립\)|^체스트 프레스\(뉴트럴그립\)', 'chest', 'front_delt triceps', '등받이에 날개뼈를 붙이고 손잡이를 가슴 높이에서 앞으로 밀어요', '머신')
r(r'풀 ?오버', 'chest lats', 'triceps', '팔꿈치를 살짝 굽힌 채 큰 호를 그리며 머리 뒤로 내렸다 가슴 위로 끌어와요', None, '^가슴$')
r(r'^케이블 플라이$', 'rear_delt side_delt', 'mid_back traps', '케이블 높이를 어깨에 맞추고 팔을 옆·뒤로 벌려요', '케이블')
r(r'리버스펙덱플라이', 'rear_delt', 'mid_back traps', '가슴을 패드에 붙이고 팔을 뒤로 벌려 날개뼈를 모아요', '머신')
r(r'업라이트 로우', 'side_delt traps', 'front_delt biceps', '바를 몸에 붙여 팔꿈치가 손보다 높게 가슴 높이까지만 끌어올려요')
r(r'^리버스컬$', 'forearm biceps', '', '손등이 위로 가게 잡고 손목을 꺾지 않고 올려요', '바벨')
r(r'^포트데브라|^체어 스완|바렐 - 풀 스완|바렐 - 프론 스완|리포머 - 스완', 'lower_back mid_back', 'glutes rear_delt', '배를 길게 늘려 가슴을 열고 등 전체로 몸을 들어 올려요')
r(r'바렐 - 라운드백|바렐 - 홀스백', 'abs', 'lower_back quads', '척추를 한 마디씩 말듯이 내려가며 배를 길게 눌러 컨트롤해요')

# ---- 전신 / 복합 ----
r(r'클린&프레스|클린&스쿼트|바벨 클린|케틀벨 클린$|샌드백 클린$', 'glutes quads front_delt', 'hamstrings traps triceps abs', '엉덩이와 다리의 힘으로 한 번에 끌어올린 뒤, 몸통을 곧게 세운 채 받아요')
r(r'스쿼트&프레스|런지&프레스|렌드마인 런지&프레스|랜드마인 스쿼트&프레스', 'quads glutes front_delt', 'triceps abs side_delt', '앉았다 일어서는 힘을 그대로 이어 머리 위로 밀어 올려요')
r(r'스내치', 'glutes hamstrings traps', 'front_delt quads abs', '엉덩이를 힘차게 펴면서 한 번에 머리 위로 올려 팔을 곧게 고정해요')
r(r'윈드밀', 'obliques', 'hamstrings glutes side_delt', '엉덩이를 뒤로 빼며 옆으로 숙이고, 위로 든 팔은 계속 바라봐요')
r(r'점핑잭|하이니|사이드 점프|사이드 스텝|제자리 점프|서전트|스파이더점프|스키어|HIIT|PHA|스텝박스 -', 'quads calves', 'glutes hamstrings abs', '가볍게 튀듯이 뛰고, 착지는 무릎을 살짝 굽혀 소리 없이 받아요')
r(r'^유산소$', 'quads calves', 'glutes hamstrings abs', '대화할 수 있을 정도의 숨찬 강도를 20분 이상 이어가요')
r(r'버피테스트', 'quads chest', 'triceps abs front_delt glutes', '엎드렸다가 몸을 튕겨 일어나 점프까지 리듬을 끊지 않고 이어가요')
r(r'암워킹', 'front_delt abs', 'chest triceps hamstrings', '손으로 걸어 나가 플랭크 자세를 만들고, 허리가 꺾이지 않게 버텨요')
r(r'마운틴클라이밍', 'abs quads', 'front_delt obliques', '어깨 아래에 손을 두고 무릎을 가슴 쪽으로 번갈아 빠르게 당겨요')
r(r'플랭크 케틀벨 로우|플랭크 패쓰쓰루|플랭크 숄더탭|플랭크 니킥|플랭크 트위스트|플랭크 버드독', 'abs obliques', 'front_delt glutes lats', '플랭크 자세에서 몸통이 흔들리지 않게 한 쪽씩만 움직여요')
r(r'플랭크 푸시업', 'abs chest triceps', 'front_delt glutes', '플랭크에서 팔꿈치를 펴고 몸이 일직선인 채로 밀어 올려요')
r(r'플랭크 돌핀', 'front_delt abs', 'triceps serratus', '팔꿈치로 버틴 채 엉덩이를 높이 들어 어깨가 몸쪽으로 눌리게 해요')
r(r'^플랭크$', 'abs', 'obliques front_delt glutes', '귀–어깨–엉덩이–발목이 일직선이 되게 배에 힘을 주고 버텨요', '맨몸')
r(r'레니게이드 로우', 'lats abs', 'obliques mid_back triceps', '플랭크를 유지한 채 한 쪽씩 당기고, 골반이 돌아가지 않게 해요')
r(r'데빌 프레스', 'glutes front_delt chest', 'triceps quads', '바닥에서 덤벨을 끌어올리고 일어서며 머리 위로 한 번에 밀어요')
r(r'^런지$|^스텝업$', 'quads glutes', 'hamstrings calves', '앞발에 체중을 싣고 천천히 내려갔다가 발바닥 전체로 밀고 올라와요', '맨몸')
r(r'점프 런지', 'quads glutes', 'hamstrings calves', '뛰어올라 공중에서 다리를 바꾸고 무릎을 굽혀 부드럽게 착지해요', '맨몸')
r(r'파머스 캐리', 'forearm traps', 'abs obliques glutes', '어깨를 내리고 가슴을 펴서, 무거운 것을 들고 바른 자세로 걸어요')
r(r'슬레드', 'quads glutes', 'hamstrings calves', '몸을 앞으로 기울이고 바닥을 밀어내듯 일정한 속도로 밀어요', '슬레드')
r(r'^로잉$', 'lats mid_back', 'quads biceps hamstrings', '다리 → 상체 → 팔 순서로 힘을 쓰고, 돌아올 때는 반대 순서로 가요', '머신')
r(r'배틀로프', 'front_delt abs', 'side_delt forearm lats', '무릎을 살짝 굽히고 팔보다는 몸통 전체의 힘으로 파도를 만들어요', '배틀로프')
r(r'하이풀', 'rear_delt traps', 'mid_back biceps', '로프를 얼굴 쪽으로 당기며 팔꿈치를 어깨보다 높게 벌려요', '케이블')
r(r'불가리안 백 스윙', 'glutes hamstrings', 'abs lower_back forearm', '엉덩이를 뒤로 빼 힘을 모은 뒤 힙을 펴며 백을 어깨 높이까지 휘둘러요', '불가리안백')
# ---- 하체 ----
r(r'케틀벨 스윙|원레그 케틀벨 스윙|밴디드 스윙', 'glutes hamstrings', 'lower_back abs forearm', '엉덩이를 뒤로 접었다 힘차게 펴며 휘둘러요. 팔로 들지 않고 힙으로 던져요')
r(r'노르딕컬|리버스 노르딕', 'hamstrings', 'glutes calves', '무릎 아래를 고정하고 몸을 일직선으로 유지하며 천천히 앞으로 내려가요')
r(r'레그컬|라잉 레그컬', 'hamstrings', 'calves glutes', '엉덩이가 뜨지 않게 고정하고 발꿈치를 엉덩이 쪽으로 당겨요')
r(r'레그익스텐션|라잉 레그익스텐션', 'quads', '', '무릎이 완전히 펴지는 끝에서 1초 멈추고 천천히 내려요')
r(r'레그프레스|시티드 레그프레스|힙프레스', 'quads glutes', 'hamstrings adductors', '허리를 등받이에 붙이고, 무릎이 완전히 잠기기 직전까지만 밀어요')
r(r'핵 스쿼트', 'quads', 'glutes hamstrings', '등을 패드에 붙이고 무릎이 발끝 방향으로 가게 깊이 앉아요')
r(r'피스톨 스쿼트|원레그 스쿼트', 'quads glutes', 'hamstrings abs calves', '한 발로 균형을 잡고 천천히 앉고, 반동 없이 일어나요')
r(r'불가리안 스플릿 스쿼트|스플릿 스쿼트|스패니쉬 스쿼트', 'quads glutes', 'hamstrings adductors', '뒷발을 올리고 상체를 세운 채 앞무릎이 발끝 방향으로 가게 내려가요')
r(r'사이드런지', 'quads glutes adductors', 'hamstrings', '한쪽으로 엉덩이를 뒤로 빼며 앉고, 반대 다리는 곧게 펴요')
r(r'컬시 런지|3D 런지|리버스 런지|워킹런지|포워드 런지|스쿼트&런지|런지', 'quads glutes', 'hamstrings adductors calves', '상체를 세우고 앞 발에 체중을 실어 천천히 내려갔다 밀고 올라와요')
r(r'점프 스쿼트|점프 불가리안|뎁스 점프', 'quads glutes calves', 'hamstrings abs', '앉았다가 폭발적으로 뛰고, 착지는 무릎을 굽혀 부드럽게 받아요')
r(r'와이드스쿼트|프로그 스쿼트|스모 컨벤셔널|풀 스쿼트|V 스쿼트', 'quads glutes adductors', 'hamstrings abs', '발끝과 무릎 방향을 맞추고 가슴을 펴서 깊이 앉아요')
r(r'백 스쿼트|프론트 스쿼트|오버헤드스쿼트|트랩바 스쿼트|맨몸 스쿼트|월 스쿼트|4point 스쿼트|닐링스쿼트|짐볼 스쿼트|스쿼트$', 'quads glutes', 'hamstrings abs lower_back', '엉덩이를 뒤로 빼며 앉고, 발바닥 전체로 바닥을 밀며 일어나요')
r(r'루마니안 데드리프트|스티프데드리프트|S\.S RDL|원레그 데드리프트|케이블 데드리프트', 'hamstrings glutes', 'lower_back forearm traps', '무릎은 살짝만 굽히고 엉덩이를 뒤로 보내며, 등을 편 채 내려갔다 올라와요')
r(r'컨벤셔널 데드리프트|트랩바 데드리프트|스모 컨벤셔널', 'glutes hamstrings lower_back', 'quads traps forearm lats', '바를 몸에 붙인 채 바닥을 밀어내듯 일어서며, 끝에서 엉덩이를 완전히 펴요')
r(r'힙쓰러스트|힙브릿지|트라페즈 - 힙브릿지|힙에어플레인|리포머 - 힙브릿지|짐볼 힙브릿지', 'glutes', 'hamstrings abs', '턱을 당기고 갈비뼈를 내린 채 엉덩이를 위로 밀어 꼭대기에서 꽉 조여요')
r(r'아웃타이|힙하이크|몬스터 워크|크랩 워크|사이드킥|크램쉘|리버스 크램쉘', 'glutes', 'adductors obliques', '골반이 돌아가지 않게 고정하고 다리만 바깥쪽으로 열어요')
r(r'이너타이', 'adductors', 'glutes', '허벅지 안쪽 힘으로 천천히 모았다가 천천히 벌려요')
r(r'케이블 킥백|힙익스텐션|리버스 하이퍼', 'glutes', 'hamstrings lower_back', '허리를 꺾지 않고 엉덩이 힘으로 다리를 뒤로 뻗어요')
r(r'카프레이즈', 'calves', '', '발뒤꿈치를 최대한 높이 들어 1초 멈추고, 끝까지 천천히 내려요')
r(r'원레그 스텐딩', 'glutes', 'abs adductors', '한 발로 서서 골반이 기울지 않게 균형을 잡아요')
r(r'4point 펠빅로테이션|펠빅 무브먼트', 'abs obliques', 'glutes', '네발 자세에서 골반만 작게 굴려 허리 움직임을 익혀요')
r(r'^W-U ', '', '', '운동 전 몸을 푸는 동작이에요. 반동 없이 호흡에 맞춰 천천히 늘려요')
# ---- 가슴 ----
r(r'펙덱플라이|케이블플라이|덤벨 플라이|리포머 - 체스트 플라이', 'chest', 'front_delt', '팔꿈치를 살짝 굽힌 채 큰 원을 그리듯 벌렸다가 가슴으로 모아요')
r(r'딥스', 'chest triceps', 'front_delt', '몸을 앞으로 살짝 기울여 어깨가 으쓱하지 않게 내려갔다 올라와요')
r(r'벤치 딥스', 'triceps', 'chest front_delt', '엉덩이를 벤치 가까이 붙이고 팔꿈치를 뒤로 향해 굽혔다 펴요')
r(r'웨이브 푸시업|푸쉬업$', 'chest', 'triceps front_delt abs', '몸을 일직선으로 유지하고 가슴이 바닥에 닿을 만큼 내렸다가 밀어요', '맨몸')
r(r'인클라인', 'chest front_delt', 'triceps', '벤치를 30~45도로 세우고 가슴 윗부분으로 밀어 올려요', None, '^가슴$')
r(r'벤치프레스|체스트 프레스|롤바 - 체스트 프레스|리포머 - 원암 체스트 프레스|캐딜락 - 핸드스트랩', 'chest', 'front_delt triceps', '날개뼈를 모아 가슴을 열고, 바가 가슴 아래쪽에 닿게 내렸다 밀어요')
# ---- 등 ----
r(r'풀업|페이크 풀업|캐딜락 - 풀업|체어 - 풀업', 'lats', 'biceps mid_back forearm', '어깨를 내려 날개뼈를 모은 채 턱이 바 위로 올라오게 당겨요')
r(r'매달리기', 'forearm lats', 'abs traps', '어깨를 으쓱하지 않고 바에 매달려 악력과 어깨 안정성을 길러요', '맨몸')
r(r'암풀다운', 'lats', 'triceps abs', '팔을 거의 편 채로 팔꿈치가 아닌 등 힘으로 허벅지까지 끌어내려요')
r(r'랫풀다운|로터리 렛풀다운', 'lats', 'biceps mid_back rear_delt', '가슴을 열고 팔꿈치를 옆구리로 끌어내리듯 당겨요')
r(r'로우|롱풀|하이로우', 'lats mid_back', 'rear_delt biceps lower_back', '허리를 편 채 팔꿈치를 뒤로 당기며 날개뼈를 모아요')
r(r'풀오버|풀 오버', 'lats', 'chest triceps', '팔꿈치를 살짝 굽힌 채 큰 호를 그리며 머리 뒤로 내렸다 가슴 위로 끌어와요')
# ---- 어깨 ----
r(r'비하인드 넥 프레스', 'side_delt front_delt', 'triceps traps', '목 뒤에서 가볍게 시작하고, 어깨가 불편하면 앞쪽 프레스로 바꿔요')
r(r'오버헤드프레스|숄더프레스|아놀드 프레스|원암 .*숄더프레스|시티드 OARK', 'front_delt side_delt', 'triceps traps', '갈비뼈를 내리고 배에 힘을 줘서 허리가 꺾이지 않게 머리 위로 밀어요')
r(r'벤레레|리버스펙덱플라이|케이블 리버스 플라이|페이스풀|T레이즈|W레이즈|Y레이즈', 'rear_delt', 'mid_back traps', '팔꿈치를 살짝 굽혀 몸통 뒤쪽으로 팔을 벌리며 날개뼈를 모아요')
r(r'사레레|사이드라잉 사레레', 'side_delt', 'traps', '팔꿈치를 살짝 굽히고 어깨 높이까지만 옆으로 들어 올려요')
r(r'스캡션', 'front_delt side_delt', 'traps', '엄지를 위로 한 채 몸 앞쪽 대각선(Y자)으로 어깨 높이까지 들어요')
r(r'프론트 레이즈', 'front_delt', 'chest traps', '어깨 높이까지만 반동 없이 들어 올리고 천천히 내려요')
r(r'슈러그|업라이트 로우|오버헤드슈러그', 'traps', 'side_delt forearm', '어깨를 귀 쪽으로 으쓱 올리고 꼭대기에서 잠깐 멈춰요')
r(r'K\.B HALO', 'front_delt side_delt', 'traps triceps abs', '케틀벨을 머리 둘레로 돌리며 몸통은 고정해요')
r(r'스키점프|팬듈럼', 'side_delt', 'front_delt', '어깨 힘을 빼고 팔을 부드럽게 흔들어 관절을 풀어줘요')
r(r'^케이블 플라이$', 'rear_delt chest', 'mid_back', '케이블 높이와 방향을 맞추고 팔을 넓게 벌렸다 모아요')
# ---- 이두 / 삼두 ----
r(r'헤머 컬', 'biceps forearm', '', '손바닥이 마주 보게 쥐고 팔꿈치를 옆구리에 붙인 채 올려요')
r(r'리버스 ?컬|케이블 리버스 컬', 'forearm biceps', '', '손등이 위로 가게 잡고 손목을 꺾지 않고 올려요')
r(r'컬$|바벨컬|인클라인 덤벨 컬', 'biceps', 'forearm', '팔꿈치를 몸 옆에 고정하고 반동 없이 올렸다가 천천히 내려요')
r(r'푸쉬다운', 'triceps', 'forearm', '팔꿈치를 옆구리에 고정하고 아래로 끝까지 펴서 꽉 조여요')
r(r'킥백', 'triceps', 'rear_delt', '상체를 숙이고 윗팔을 몸통에 고정한 채 팔꿈치만 뒤로 펴요')
r(r'트라이셉스 익스텐션', 'triceps', 'forearm', '팔꿈치를 모은 채 머리 뒤로 내렸다가 위로 완전히 펴요')
# ---- 복근 ----
r(r'AB슬라이드|스태빌리티 볼 롤 아웃|팔로프 프레스', 'abs', 'lats front_delt obliques', '골반이 꺾이지 않게 배를 말아 유지하며 천천히 뻗었다가 돌아와요')
r(r'행잉 레그레이즈|레그레이즈|하프레그레이즈', 'abs', 'quads forearm', '허리가 뜨지 않게 하복부 힘으로 다리를 들어 올리고 천천히 내려요')
r(r'v-up|티저|스태빌리티 볼 익스체인지', 'abs', 'quads', '상체와 다리를 동시에 들어 V자를 만들고, 반동 없이 천천히 내려와요')
r(r'트위스트 크런치|토터치|크리스 크로스|오블리크', 'obliques abs', '', '팔꿈치가 아니라 갈비뼈를 반대쪽 골반으로 가져오듯 몸통을 비틀어요')
r(r'사이드 플랭크|스타피쉬|코펜하겐|사이드플랭크', 'obliques', 'abs adductors side_delt', '발부터 머리까지 일직선으로, 골반이 처지지 않게 옆으로 버텨요')
r(r'슈퍼맨', 'lower_back', 'glutes rear_delt', '턱을 살짝 당기고 팔다리를 동시에 들어 허리가 아닌 엉덩이·등 전체로 버텨요')
r(r'4point 로테이션|하프닐링 로테이션|하프닐링 로테이션|롱토르소', 'obliques', 'abs mid_back', '골반은 고정하고 가슴을 열며 몸통만 부드럽게 돌려요')
r(r'크런치|컬업|넥컬|롤업&롤다운|롤바 - 롤업|리포머 - 크런치', 'abs', 'obliques', '턱과 가슴 사이를 주먹 하나 띄우고, 배를 말듯이 상체를 말아 올려요')
r(r'원레그스트레치|더블레그스트레치|시저|헌드레드', 'abs', 'quads', '허리가 바닥에서 뜨지 않게 하복부를 눌러 다리와 호흡을 맞춰요')
# ---- BASIC / 필라테스 / 애니멀플로우 ----
r(r'호흡체크', 'abs', '', '갈비뼈가 옆·뒤로 벌어지도록 코로 마시고 입으로 길게 내쉬어요')
r(r'테이블탑|데드버그|버드독|벤치 힙힌지|4point 힙힌지|스텐딩 힙힌지|닐링 힙힌지|시티드 힙힌지|하프닐링 힙힌지|머메이드 힙힌지|캐딜락 - 스텐딩 힙힌지|리포머 - 풋 스트랩 버드독|힌지백|리포머 - 투 .* 힙힌지|체어 - 힙힌지|롤바 - 닐링힙힌지|롤바 - 원암', 'glutes hamstrings', 'lower_back abs', '척추 중립을 지키며 엉덩이를 뒤로 접는 힙힌지를 연습해요')
r(r'스카풀라|전거근|푸쉬업플러스|하프닐링 월 푸시', 'serratus', 'front_delt chest', '어깨가 으쓱하지 않게 날개뼈만 앞뒤로 움직여요')
r(r'밴디드 백 펄스|밴디드 프론트 펄스|Y밸런스|코브라|바렐 - 풀 스완|바렐 - 프론 스완|리포머 - 스완|체어 스완|포트데브라', 'lower_back mid_back', 'glutes rear_delt', '배를 길게 늘려 가슴을 열고 등 전체로 몸을 들어 올려요')
r(r'폼롤러|회전근개', 'rear_delt', 'traps', '아픈 부위는 피하고 천천히 롤링하며 긴장을 풀어요')
r(r'^힐업$|리포머 - 스쿼트|리포머 - 스플릿|리포머 - 투 풋바|리포머 - 투 스트랩|리포머 - 러닝|체어 - 러닝|캐딜락 - 스쿼트|체어 - 포워드|체어 - 시티드 페달|체어 - 롤다운|시티드 페달', 'quads glutes', 'hamstrings calves', '기구의 스프링 저항을 천천히 컨트롤하며 무릎과 발끝 방향을 맞춰요')
r(r'리포머 - 원암오버헤드프레스', 'front_delt triceps', 'abs', '몸통을 흔들지 않고 한 팔로 천천히 머리 위로 밀어요')
r(r'리포머 - 플랭크|리포머 - 사이드플랭크|리포머 - 덩키킥|덩키킥', 'abs glutes', 'front_delt obliques', '몸통을 단단히 고정한 채 다리만 정확한 방향으로 움직여요')
r(r'트라페즈 - 원레그', 'glutes', 'hamstrings abs', '골반 높이를 수평으로 유지하고 한 다리로 천천히 올려요')
r(r'트라페즈 - 힙브릿지\+컬', 'glutes hamstrings', 'abs', '엉덩이를 든 상태에서 발꿈치를 끌어당겨 햄스트링까지 써요')
r(r'바렐 - 라운드백', 'abs', 'lower_back', '척추를 한 마디씩 말듯이 내려가며 배를 길게 눌러요')
r(r'바렐 - 오블리크', 'obliques', 'abs', '갈비뼈를 아래로 내리고 옆구리로 몸통을 말아요')
r(r'바렐 - 홀스백', 'abs', 'quads', '허리를 바닥에 붙이고 하복부로 다리를 컨트롤해요')
r(r'롤바 - 원암 원레그 데드리프트', 'hamstrings glutes', 'lower_back abs', '한 발로 균형을 잡고 엉덩이를 접으며 팔과 다리를 반대로 뻗어요')
r(r'^Beast|^Crocodile|^Crab', 'abs front_delt', 'quads glutes triceps', '무릎을 바닥에서 살짝 띄운 채 손과 발로 기어가듯 몸통을 낮게 유지해요', '맨몸')
r(r'Loaded Beast', 'abs front_delt', 'quads glutes triceps', '무릎을 바닥에서 살짝 띄운 채 천천히 이동하며 몸통을 낮게 유지해요', '맨몸')
r(r'Beast Scorpion', 'abs obliques', 'front_delt glutes', '한 다리를 반대쪽으로 넘기며 몸통을 비틀고 시선은 손을 따라가요', '맨몸')

r(r'프레첼|프로그 스퀴즈|포포지션|스트레칭|스완 스트레칭|머메이드 스트레치|바렐 - 스트레치|바렐 - 벤트니|체어 - 벤트니|캣카우|모빌리티|무브먼트|친인|라운드백|홀스백|엘리펀트|바렐 - 사이드밴드|체어 - 사이드 밴드', '', '', '숨을 내쉬며 천천히 늘리고, 통증 없이 당겨지는 느낌까지만 가요')

# ---- 기구 감지 ----
EQ_RULES = [
 (r'\(머신\)', '머신'), (r'^업라이트 로우', '바벨'), (r'^리버스컬$', '바벨'),
 (r'^리포머', '리포머'), (r'^캐딜락', '캐딜락'), (r'^체어 ', '체어'), (r'^바렐', '바렐'), (r'^롤바', '롤바'), (r'^트라페즈', '트라페즈'),
 (r'^(체어 스완|친인|넥컬|컬업|헌드레드|힌지백|포트데브라|롤업&롤다운|머메이드 스트레치|티저)', '매트'),
 (r'짐볼|스태빌리티 볼', '짐볼'), (r'스미스', '스미스'), (r'케이블|풀다운|시티드 로우|롱풀|하이로우|페이스풀', '케이블'),
 (r'머신|펙덱|레그프레스|핵 스쿼트|레그컬$|시티드 레그컬|레그익스텐션|로터리|^힙쓰러스트\(머신\)|^원레그 힙쓰러스트|리버스 하이퍼|^힙프레스|^아웃타이|^이너타이|힙익스텐션|^로잉$|어시스트', '머신'),
 (r'덤벨|^아놀드|^벤레레', '덤벨'), (r'케틀벨|K\.B', '케틀벨'), (r'샌드백', '샌드백'), (r'트랩바', '트랩바'),
 (r'랜드마인|렌드마인', '랜드마인'), (r'밴드|밴디드', '밴드'), (r'스텝박스', '스텝박스'),
 (r'바벨|^백 스쿼트|^프론트 스쿼트$|^컨벤셔널 데드리프트|^루마니안 데드리프트|^오버헤드프레스$|^벤치프레스|^오버헤드스쿼트|^풀 스쿼트|^스모 컨벤셔널|^비하인드 넥 프레스$|^원레그 데드리프트$|^힙쓰러스트$', '바벨'),
 (r'폼롤러', '폼롤러'),
]
def equip(name, part, forced):
    if forced: return forced
    for pat, e in EQ_RULES:
        if re.search(pat, name): return e
    if part == '필라테스': return '매트'
    return '맨몸'

def main():
    sql_path = ROOT / 'supabase' / 'exercises.sql'
    names = re.findall(r"^  \('([^']+)', '((?:[^']|'')+)'\)", sql_path.read_text(encoding='utf-8'), re.M)
    out, miss = [], []
    for part, nm in names:
        nm = nm.replace("''", "'")
        hit = next((x for x in R if x[0].search(nm) and (x[5] is None or x[5].search(part))), None)
        if not hit: miss.append((part, nm)); continue
        _, prim, sec, cue, eq, _p = hit
        for m in prim + sec: assert m in MUSCLES, (nm, m)
        out.append((part, nm, equip(nm, part, eq), prim, sec, cue))
    if miss:
        print('규칙에 없는 운동:', file=sys.stderr)
        for p, n in miss: print(f'  {p}\t{n}', file=sys.stderr)
        sys.exit(1)
    q = lambda s: "'" + s.replace("'", "''") + "'"
    rows = ',\n'.join(f"  ({q(p)}, {q(n)}, {q(e)}, {q(','.join(pm))}, {q(','.join(sm))}, {q(c)})" for p, n, e, pm, sm, c in out)
    sql = f"""-- 운동 가이드: exercises 에 기구·주동근·보조근·설명 컬럼을 추가하고 기존 운동에 값을 채운다. (여러 번 실행해도 안전)
-- 생성: python3 scripts/gen_exercise_guide.py   (직접 고친 값은 cue 가 이미 있으면 덮어쓰지 않는다)
-- 근육 id: chest front_delt side_delt rear_delt biceps triceps forearm abs obliques serratus traps lats mid_back lower_back glutes quads hamstrings adductors calves

alter table public.exercises add column if not exists equipment text;
alter table public.exercises add column if not exists primary_muscles text[] not null default '{{}}';
alter table public.exercises add column if not exists secondary_muscles text[] not null default '{{}}';
alter table public.exercises add column if not exists cue text;

update public.exercises e
   set equipment = v.eq,
       primary_muscles = case when v.pm = '' then '{{}}'::text[] else string_to_array(v.pm, ',') end,
       secondary_muscles = case when v.sm = '' then '{{}}'::text[] else string_to_array(v.sm, ',') end,
       cue = v.cue
  from (values
{rows}
  ) as v(body_part, name, eq, pm, sm, cue)
 where e.body_part = v.body_part and e.name = v.name and e.cue is null;

-- 운동 설명 피드백: 로그인한 사용자가 남기고, 본인이 남긴 것만 볼 수 있다 (운영자는 대시보드에서 확인)
create table if not exists public.exercise_feedback (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body_part text,
  name text not null check (char_length(name) between 1 and 60),
  message text not null check (char_length(message) between 1 and 500),
  created_at timestamptz not null default now()
);
alter table public.exercise_feedback enable row level security;
drop policy if exists exfb_insert on public.exercise_feedback;
drop policy if exists exfb_select on public.exercise_feedback;
create policy exfb_insert on public.exercise_feedback for insert to authenticated with check (user_id = auth.uid());
create policy exfb_select on public.exercise_feedback for select to authenticated using (user_id = auth.uid());
"""
    (ROOT / 'supabase' / 'migration_015_exercise_guide.sql').write_text(sql, encoding='utf-8')
    print(f'{len(out)}개 운동 → supabase/migration_015_exercise_guide.sql')

if __name__ == '__main__': main()
