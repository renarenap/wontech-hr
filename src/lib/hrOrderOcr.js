// 인사명령 캡처를 브라우저에서 무료로 판독(OCR, tesseract.js)하고,
// 읽어낸 글자에서 호수·날짜·사람별 발령 항목을 최대한 뽑아냄. 결과는 사용자가 표에서 고쳐서 저장.

export const DRAFT_TYPES = ['입사', '퇴사', '승진', '부서이동', '보직발령', '직책변경', '겸직', '겸직해제', '휴직', '복직', '파견', '직무변경', '근무지변경', '기타']

// 문서 표현 → 유형 (앞에 있을수록 우선)
const TYPE_WORDS = [
  ['겸직해제', '겸직해제'], ['겸직 해제', '겸직해제'], ['겸무해제', '겸직해제'],
  ['겸직', '겸직'], ['겸무', '겸직'],
  ['신규채용', '입사'], ['신규 채용', '입사'], ['채용', '입사'], ['입사', '입사'], ['임용', '입사'],
  ['의원면직', '퇴사'], ['면직', '퇴사'], ['퇴직', '퇴사'], ['사직', '퇴사'], ['퇴사', '퇴사'],
  ['승진', '승진'], ['승격', '승진'],
  ['보직발령', '보직발령'], ['보직해임', '보직발령'], ['보직해제', '보직발령'], ['보직', '보직발령'], ['임명', '보직발령'], ['해임', '보직발령'],
  ['직책변경', '직책변경'], ['직책', '직책변경'],
  ['복직', '복직'], ['휴직', '휴직'], ['파견', '파견'],
  ['직무변경', '직무변경'], ['직무', '직무변경'],
  ['근무지변경', '근무지변경'], ['근무지', '근무지변경'],
  ['전보', '부서이동'], ['전배', '부서이동'], ['부서이동', '부서이동'], ['이동', '부서이동'], ['전입', '부서이동'],
]

// 직급(긴 것 먼저)
const RANKS = [
  '수석연구원', '책임연구원', '선임연구원', '주임연구원', '전임연구원', '연구원',
  '수석', '책임', '선임', '주임', '사원', '대리', '과장', '차장', '부장', '실장', '이사', '상무', '전무', '부사장', '사장', '대표이사', '고문', '촉탁', '인턴',
]
const ORG_SUFFIX = /(부문|본부|사업부|센터|연구소|실|팀|파트|그룹|지사|공장|사무소)$/
const STOP = new Set([
  '인사명령', '인사발령', '발령', '명령', '성명', '이름', '소속', '직급', '직위', '직책', '현소속', '발령사항', '발령내용', '비고', '일자', '시행일',
  '내용', '구분', '사번', '번호', '주식회사', '대표이사', '위와', '같이', '한다', '합니다', '부서', '변경', '전', '후', '기존', '신규', '현직', '발령일',
  ...TYPE_WORDS.map(([w]) => w), ...RANKS,
])

const pad = (n) => String(n).padStart(2, '0')
const DATE_RE = /(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*일?/g
const toDate = (y, m, d) => {
  const mm = +m, dd = +d
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return ''
  return `${y}-${pad(mm)}-${pad(dd)}`
}
const datesIn = (s) => [...s.matchAll(DATE_RE)].map((m) => toDate(m[1], m[2], m[3])).filter(Boolean)

// OCR이 한글 사이에 넣는 공백 정리 ("홍 길 동" → "홍길동")
const tidy = (s) => s.replace(/[|｜¦]/g, ' ').replace(/(?<=[가-힣]) (?=[가-힣](?:\s|$))/g, '').replace(/\s+/g, ' ').trim()

export function parseOrderText(raw) {
  const text = raw || ''
  const flat = text.replace(/\s+/g, ' ')
  const noM = flat.match(/제?\s*(20\d{2})\s*[-–—_.]\s*(\d{1,4})\s*호/) || flat.match(/제\s*(\d{1,4})\s*호/)
  const order_no = noM ? (noM[2] ? `${noM[1]}-${noM[2].padStart(3, '0')}호` : `${noM[1]}호`) : ''
  const allDates = datesIn(text)
  const order_date = allDates[0] || ''
  // "시행일 2026.12.15" / "발령일자: ..."처럼 효력일이 따로 적혀 있으면 그 날짜를 기본 발령일로
  const effM = text.match(/(?:시행|발령\s*일|효력)[^\n\d]{0,8}(20\d{2}\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*\d{1,2})/)
  const doc_effective = (effM && datesIn(effM[1])[0]) || order_date

  const items = []
  for (const line0 of text.split(/\r?\n/)) {
    const line = tidy(line0)
    if (line.length < 3) continue
    if (/인사\s*명령|인사\s*발령/.test(line) && !RANKS.some((r) => line.includes(r))) continue

    const typeHit = TYPE_WORDS.find(([w]) => line.includes(w))
    const rank = RANKS.find((r) => line.includes(r)) || ''
    const tokens = line.split(/[\s,·:()\[\]<>]+/).map((t) => t.replace(/[^가-힣]/g, '')).filter(Boolean)
    const name = tokens.find((t) => t.length >= 2 && t.length <= 4 && !STOP.has(t) && !ORG_SUFFIX.test(t)
      && !RANKS.some((r) => t.endsWith(r)) && !TYPE_WORDS.some(([w]) => t.includes(w)))
    if (!name || (!typeHit && !rank)) continue

    // 이름·직급·유형 단어를 뺀 나머지 → 변경 전/후
    let rest = line
    for (const w of [name, rank, typeHit?.[0]].filter(Boolean)) rest = rest.replace(w, ' ')
    rest = rest.replace(DATE_RE, ' ').replace(/^\s*\d+[.)]?\s*/, '').replace(/\s+/g, ' ').trim()
    let from_value = '', to_value = ''
    // 표를 | 로 읽어냈으면 칸 단위로: 이름·직급·유형·날짜 칸을 빼고 남은 두 칸 = 변경 전/후
    const cells = line0.split(/[|｜¦]/).map(tidy).filter(Boolean)
      .filter((c) => c !== name && c !== rank && c !== typeHit?.[0] && !datesIn(c).length && !/^\d+[.)]?$/.test(c))
    const arrow = rest.split(/\s*(?:→|->|⇒|=>|➝|▶|>)\s*/)
    if (cells.length === 2 && line0.split(/[|｜¦]/).length >= 4) { [from_value, to_value] = cells }
    else if (arrow.length >= 2) { from_value = arrow[0]; to_value = arrow.slice(1).join(' ') }
    else {
      const m = rest.match(/(.+?)에서\s*(.+?)(?:으로|로)?$/)
      if (m) { from_value = m[1]; to_value = m[2] } else if (typeHit?.[1] === '퇴사') from_value = rest
      else to_value = rest
    }
    const lineDate = datesIn(line0)[0] || ''
    items.push({
      name, rank, type: typeHit ? typeHit[1] : '기타',
      from_value: from_value.trim(), to_value: to_value.trim(),
      effective_date: lineDate || doc_effective, note: '',
    })
  }
  return { order_no, order_date, items }
}

let workerPromise = null
async function getWorker(onProgress) {
  if (!workerPromise) {
    workerPromise = import('tesseract.js').then(({ createWorker }) =>
      createWorker(['kor', 'eng'], 1, { logger: (m) => onProgress?.(m) }))
    workerPromise.catch(() => { workerPromise = null })
  }
  return workerPromise
}

// images: [{ blob }] → { text, order_no, order_date, items }
export async function readOrderImages(images, onProgress) {
  const worker = await getWorker((m) => {
    if (m.status === 'recognizing text') return
    onProgress?.(m.progress < 1 ? '판독 준비 중… (처음 한 번은 한글 글꼴 데이터를 받느라 조금 걸려요)' : '판독 중…')
  })
  const texts = []
  for (let i = 0; i < images.length; i++) {
    onProgress?.(`판독 중… (${i + 1}/${images.length})`)
    const { data } = await worker.recognize(images[i].blob)
    texts.push(data.text)
  }
  const text = texts.join('\n')
  return { text, ...parseOrderText(text) }
}
