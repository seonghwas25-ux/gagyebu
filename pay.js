// 결제 알림·문자 한 통을 가계부 항목으로 해석. 실패하면 { error }를 돌려줌.
const PAY_RULES = [
  ['카페', /스타벅스|투썸|이디야|메가엠지씨|메가커피|메가MGC|컴포즈|빽다방|할리스|폴바셋|커피|카페|coffee|cafe|공차|베이커리|파리바게|뚜레쥬르|던킨|배스킨/i],
  ['통신', /SKT|SK텔레콤|KT통신|케이티|LG유플러스|LGU|알뜰폰|통신요금/i],
  ['교통', /택시|카카오\s?T|버스|지하철|철도|코레일|KTX|SRT|티머니|캐시비|주유|충전소|주차|하이패스|톨게이트|오일/i],
  ['의료', /병원|의원|약국|치과|한의원|안과|피부과|내과|정형외과/],
  ['식비', /배달의민족|배민|우아한형제|요기요|쿠팡이츠|맥도날드|버거|롯데리아|맘스터치|치킨|피자|김밥|식당|분식|국밥|반점|서브웨이|GS25|지에스25|CU|씨유|세븐일레븐|이마트24|편의점|식자재|푸드/i],
  ['쇼핑', /쿠팡|네이버페이|11번가|G마켓|지마켓|옥션|무신사|올리브영|알리|테무|SSG|백화점|아울렛|교보문고|예스24|알라딘/i],
  ['생활', /이마트|홈플러스|롯데마트|코스트코|다이소|마트|세탁|미용|헤어|관리비|전기요금|도시가스|수도요금|독서실|스터디/],
];

function parsePay(raw, now = new Date()) {
  const text = String(raw || '').replace(/\r/g, '').trim();
  if (!text) return { error: '알림 내용이 비어 있어요' };
  if (/\(광고\)|\[광고\]/.test(text)) return { error: '광고 알림이라 건너뛰었어요' };
  if (/거절|실패|한도\s?초과|잔액\s?부족|미승인/.test(text)) return { error: '승인되지 않은 결제라 건너뛰었어요' };
  if (/결제\s?예정|결제\s?대금|청구|명세서|인증번호/.test(text)) return { error: '실제 결제 알림이 아니라 건너뛰었어요' };
  if (!/승인|결제|출금|사용|이용|입금|송금|이체|취소|환불|보냈|받았|[₩￦]/.test(text)) return { error: '결제 알림이 아니라 건너뛰었어요' };

  // 누적·잔액·한도·적립 금액은 결제 금액이 아니므로 먼저 지움
  const MONEY = '(?:[₩￦]\\s*[\\d,]*\\d|\\d[\\d,]*\\s*원)';
  let rest = text.replace(new RegExp(`(?:누적|잔액|잔고|한도|적립|할인|포인트|캐시백)[^\\d\\n₩￦]{0,8}${MONEY}`, 'g'), ' ');
  const hit = rest.match(new RegExp(MONEY));
  const amount = hit ? Number(hit[0].replace(/\D/g, '')) : 0;
  if (!amount) return { error: '원화 금액을 찾지 못했어요' };

  const refund = /취소|환불/.test(text);
  const type = refund || /입금|받았/.test(text) ? 'in' : 'out';

  // 날짜는 "12/23 14:20"처럼 시각이 붙은 것만 믿고, 없으면 오늘
  let d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const WHEN = /(\d{1,2})(?:\/|월\s*)(\d{1,2})일?\s*(?:\([가-힣]\)\s*)?\d{1,2}:\d{2}(?::\d{2})?/;
  const m = text.match(WHEN);
  if (m && m[1] >= 1 && m[1] <= 12 && m[2] >= 1 && m[2] <= 31) {
    const x = new Date(now.getFullYear(), m[1] - 1, m[2]);
    if (x - d > 864e5) x.setFullYear(x.getFullYear() - 1); // 1월에 온 12월 결제
    d = x;
  }
  const date = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');

  // 아는 표현을 지우고 남는 것이 가맹점
  const memo = rest
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(new RegExp(MONEY, 'g'), ' ')
    .replace(new RegExp(WHEN, 'g'), ' ').replace(/\d{1,2}:\d{2}(:\d{2})?/g, ' ')
    .replace(/[가-힣]\*+[가-힣]*님?/g, ' ')
    .replace(/(?:KB국민|국민|신한|삼성|현대|롯데|우리|하나|NH농협|농협|비씨|BC|IBK|카카오뱅크|토스뱅크|케이뱅크)(?:체크|신용)?(?:카드)?\s*(?:\([\d*]+\)|[\d*]{3,})/g, ' ')
    .replace(/\S*(?:체크|신용|국민|신한|삼성|현대|롯데|우리|하나|농협|비씨|BC)카드\S*/g, ' ')
    .replace(/\(?(?:일시불|할부|\d+개월)\)?/g, ' ')
    .replace(/(?:승인|결제|출금|입금|송금|이체|사용|이용|취소|환불)(?:이|가|을|를)?\s?(?:완료|되었습니다|됐어요|되었어요|했어요|하셨습니다|내역|알림|금액)*/g, ' ')
    .replace(/보냈어요|받았어요/g, ' ')
    .replace(/에서(?=\s|$)/g, ' ')
    .replace(/[|()\n:：·]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);

  const cat = refund ? '환급'
    : type === 'in' ? '기타'
    : (PAY_RULES.find(([, re]) => re.test(memo)) || ['기타'])[0];
  return { type, amount, cat, memo, date };
}

if (typeof module !== 'undefined') module.exports = { parsePay };
