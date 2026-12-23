import { useEffect, useState } from 'react'
import { GB, crd, thS, tdS, Loading, ErrorBox } from '../components/ui'
import { O, B, P, G, getForeignLangOrgs } from '../lib/constants'
import { loadForeignLangOrgs } from '../lib/trackSettings'
import { fetchRankCriteria, fetchLeaveRate, LEAVE_POINTS_ENABLED } from '../lib/promotion'

// 참고: 등급 환산표는 회사 규정에 맞춰 수정하세요. 아래는 원안 구조를 유지한 예시 값입니다.
const NEW_GRADES = [
  { n: 'EX', np: 10, p: '10%' }, { n: 'VG', np: 8, p: '30%' }, { n: 'GD', np: 6, p: '50%' },
  { n: 'NI', np: 4, p: '5%' }, { n: 'US', np: 2, p: '5%' },
]

// 영어등급 포인트 (①표 부속) — 1등급(AL)~5등급(Im1)
const ENG_GRADES = [
  { n: '1등급 (AL)', p: 4 }, { n: '2등급 (IH)', p: 3 }, { n: '3등급 (Im3)', p: 2 },
  { n: '4등급 (Im2)', p: 1 }, { n: '5등급 (Im1)', p: 0.5 },
]

// 체류연한/진급포인트는 "기준값 설정"(rank_criteria)에서 실시간으로 가져옵니다.
// Fast Track 체류연한·기본P는 계산에는 안 쓰이는 참고용 수치라 여기서만 관리합니다.
// rows 각 항목: [직급, Fast Track 연한, 기본P, (선택) 일반 승진 조건, (선택) Fast-track 조건]
function RankTable({ id, title, subtitle, color, rows, criteriaMap, note }) {
  const hasConds = rows.some((r) => r.length > 3)
  const heads = ['직급', '체류연한', 'Fast Track', '기본P', '진급P', '인정포인트 기준(연차당)', ...(hasConds ? ['일반 승진 조건', 'Fast-track 조건'] : [])]
  return (
    <div id={id} style={{ ...crd, scrollMarginTop: 16 }}>
      <div style={{ fontSize: 15, fontWeight: 700, color }}>{title}</div>
      {subtitle && <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 3, marginBottom: 10 }}>{subtitle}</div>}
      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: subtitle ? 0 : 14 }}>
        <thead>
          <tr>{heads.map((h) => <th key={h} style={thS}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map(([rank, fast, basePts, normalCond, fastCond]) => {
            const rc = criteriaMap[rank]
            const hasCriteria = !!rc && (rc.req_tenure > 0 || rc.threshold > 0)
            return (
              <tr key={rank}>
                <td style={{ ...tdS, fontWeight: 600 }}>{rank}</td>
                {hasCriteria ? (
                  <>
                    <td style={tdS}>{rc.req_tenure}년</td>
                    <td style={tdS}>{fast}년</td>
                    <td style={tdS}>{basePts}P</td>
                    <td style={{ ...tdS, color: O, fontWeight: 700 }}>{rc.threshold}P</td>
                    <td style={tdS}>{rc.backfill_rate || 0}P/연차</td>
                  </>
                ) : (
                  <td style={{ ...tdS, color: '#94a3b8' }} colSpan={5}>해당없음 — 별도 승진 기준을 두지 않는 직급</td>
                )}
                {hasConds && (
                  <>
                    <td style={tdS}>{normalCond || '—'}</td>
                    <td style={tdS}>{fastCond || '—'}</td>
                  </>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
      {note && <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 10, lineHeight: 1.5 }}>{note}</div>}
    </div>
  )
}

// 2026.12 개정 직급 체계(경력 년수 기준 표준 승진 경로) — 각 칸: [직급, 차지하는 경력 년수 칸 수, 표시]
// 마지막 직급(부장·수석연구원)은 연한 없이 "리더"
const LADDER_YEARS = 24
const LADDER = [
  { track: '일반직', color: '#475569', cells: [['사원', 4, '사원(4년)'], ['대리', 4, '대리(4년)'], ['과장', 5, '과장(5년)'], ['차장', 5, '차장(5년)'], ['부장', 6, '부장(리더)']] },
  { track: '연구직', color: P, cells: [['연구원', 4, '연구원(4년)'], ['전임연구원', 5, '전임연구원(5년)'], ['선임연구원', 5, '선임연구원(5년)'], ['책임연구원', 6, '책임연구원(6년)'], ['수석연구원', 4, '수석연구원(리더)']] },
]

function LadderTable() {
  const cell = { border: '1px solid var(--border)', padding: '6px 4px', textAlign: 'center', fontSize: 12 }
  return (
    <div id="sec-0" style={{ ...crd, scrollMarginTop: 16 }}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>직급 체계 (2026.12 개정)</div>
      <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 12 }}>경력 년수 기준 표준 승진 경로예요. 체류연한 값은 아래 표(기준값 설정)와 같이 맞춰서 관리해요.</div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 760 }}>
          <thead>
            <tr>
              <th style={{ ...cell, background: '#f1f5f9', fontWeight: 700, width: 70 }}>경력 년수</th>
              {Array.from({ length: LADDER_YEARS }, (_, i) => (
                <th key={i} style={{ ...cell, background: '#f1f5f9', fontWeight: 600, color: '#475569' }}>{i + 1}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {LADDER.map((row) => (
              <tr key={row.track}>
                <td style={{ ...cell, fontWeight: 700, color: row.color }}>{row.track}</td>
                {row.cells.map(([rank, span, text]) => (
                  <td key={rank} colSpan={span} style={{ ...cell, fontWeight: 600 }}>{text}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 12, color: '#475569', marginTop: 12, lineHeight: 1.8 }}>
        ※ 차장(책임) 승진대상자부터 인사위원회 진행 — 과장·선임연구원이 기준을 채우면 "승진 가능"과 함께 <b>"인사위원회 대상"</b>으로 표시돼요.<br />
        ※ 부장(수석) 승진의 경우 리더(팀장) 직책 필수 — 차장·책임연구원은 포인트·체류연한을 채워도 직책이 팀장(또는 팀장대행 등 조직장)이 아니면 <b>"리더 직책 필요"</b>로 표시돼요.
      </div>
    </div>
  )
}


// 어학 등급별 배점표 — 영어/중국어/일본어 각각 별도 점수로 입력받고(상세화면 "어학" 카드),
// 이 표는 등급→점수 환산 기준을 보여주는 참고용일 뿐 계산 로직과는 연결돼 있지 않음
const LANG_GRADE_ROWS = [
  { p: '4P', grade: 'AL', eng: '9~10급 · 고급', cn: '9~10급 · 고급', jp: '9~10급' },
  { p: '3P', grade: 'IH', eng: '7~8급 · 중급', cn: '7~8급 · 중급', jp: '7~8급' },
  { p: '2P', grade: 'IM3', eng: '5~6급 · 초급', cn: '5~6급 · 초급', jp: '5~6급' },
  { p: '1P', grade: 'IM2', eng: '4급', cn: '4급', jp: '4급' },
  { p: '0.5P', grade: 'IM1', eng: '3급', cn: '3급', jp: '3급' },
]

export default function Criteria() {
  const [criteriaMap, setCriteriaMap] = useState(null)
  const [leaveRate, setLeaveRate] = useState(6)
  const [langOrgs, setLangOrgs] = useState(getForeignLangOrgs())
  const [error, setError] = useState(null)

  useEffect(() => {
    Promise.all([fetchRankCriteria(), fetchLeaveRate()])
      .then(([cm, lr]) => { setCriteriaMap(cm); setLeaveRate(lr) })
      .catch(setError)
    loadForeignLangOrgs().then((r) => setLangOrgs(r.orgs)).catch(() => {})
  }, [])

  if (error) return <ErrorBox error={error} />
  if (!criteriaMap) return <Loading />

  const NAV = [
    { id: 'sec-0', label: '직급 체계' },
    { id: 'sec-1', label: '① 평가등급 포인트' },
    { id: 'sec-2', label: '② 인정포인트 산출방식' },
    { id: 'sec-3', label: '③ 사무직(일반)' },
    { id: 'sec-4', label: '④ 사무직(외국어필수)' },
    { id: 'sec-5', label: '⑤ 연구직' },
    { id: 'sec-6', label: '⑥ 가점' },
    { id: 'sec-7', label: '⑦ 어학' },
    { id: 'sec-8', label: '⑧ 승진대상자 명단 기준' },
  ]

  return (
    <div>
      <div
        style={{
          display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 16, padding: '10px 12px',
          background: '#fff', border: '1px solid var(--border)', borderRadius: 10, position: 'sticky', top: 0, zIndex: 5,
        }}
      >
        {NAV.map((n) => (
          <button
            key={n.id} type="button"
            onClick={() => document.getElementById(n.id)?.scrollIntoView({ behavior: 'smooth' })}
            style={{
              fontSize: 11, fontWeight: 600, color: '#64748b', textDecoration: 'none', border: 'none', cursor: 'pointer',
              padding: '5px 10px', borderRadius: 20, background: '#f1f5f9', whiteSpace: 'nowrap',
            }}
          >
            {n.label}
          </button>
        ))}
      </div>

      <LadderTable />

      <div id="sec-1" style={{ ...crd, scrollMarginTop: 16 }}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14, color: O }}>① 평가등급별 포인트</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 0.8fr', gap: 24 }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#94a3b8', marginBottom: 8 }}>'23~'25 반기</div>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={thS}>등급</th><th style={thS}>반기</th><th style={thS}>연간</th></tr></thead>
              <tbody>
                {[{ o: 'S', op: 5 }, { o: 'A+', op: 4.5 }, { o: 'A', op: 4 }, { o: 'B+', op: 3.5 }, { o: 'B', op: 3 }, { o: 'C', op: 2 }, { o: 'D', op: 1 }].map((r) => (
                  <tr key={r.o}><td style={tdS}><GB grade={r.o} /></td><td style={tdS}>{r.op}</td><td style={tdS}>{r.op * 2}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#94a3b8', marginBottom: 8 }}>2026년~ 연간</div>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={thS}>등급</th><th style={thS}>포인트</th><th style={thS}>배분율</th></tr></thead>
              <tbody>
                {NEW_GRADES.map((r) => (
                  <tr key={r.n}><td style={{ ...tdS, fontWeight: 700, color: P }}>{r.n}</td><td style={tdS}>{r.np}P</td><td style={tdS}>{r.p}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: '#94a3b8', marginBottom: 8 }}>영어 등급 포인트</div>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={thS}>등급</th><th style={thS}>포인트</th></tr></thead>
              <tbody>
                {ENG_GRADES.map((r) => (
                  <tr key={r.n}><td style={{ ...tdS, fontWeight: 700, color: '#0284c7' }}>{r.n}</td><td style={tdS}>{r.p}P</td></tr>
                ))}
              </tbody>
            </table>
            <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 8, lineHeight: 1.5 }}>
              * AL·IH 등급은 한 번 취득 시 평생 인정. 승진포인트 합산에 포함되고, 동시에 사무직(외국어필수) 과장·차장 승진의 별도 필수요건(영어·중국어·일본어 중 하나)으로도 쓰입니다.
            </div>
          </div>
        </div>
      </div>

      <div id="sec-2" style={{ ...crd, scrollMarginTop: 16 }}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 10, color: '#0284c7' }}>② 실제 평가 없이 포인트가 채워지는 3가지 경우</div>
        <div style={{ fontSize: 12, color: '#475569', lineHeight: 1.8 }}>
          목록·상세 화면의 <b>"경력인정P"</b> 하나로 묶여서 보이지만, 실제로는 서로 다른 조건에서 계산되는 별개 항목이에요 — 헷갈리기 쉬워서 여기 정리해둡니다. 세 항목은 서로 중복 없이 각자 조건에서만 계산됩니다.
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 10 }}>
          <thead><tr>{['이름', '대상', '계산식'].map((h) => <th key={h} style={thS}>{h}</th>)}</tr></thead>
          <tbody>
            <tr>
              <td style={{ ...tdS, fontWeight: 700, color: P }}>경력직 인정포인트</td>
              <td style={tdS}>경력직 입사 등 이 회사에서 평가받은 이력이 아예 없는 사람 (CSV "경력직인정포인트 적용" = TRUE)</td>
              <td style={tdS}>연차 × 직급별 기준점수 (아래 ③~⑤표 "인정포인트 기준")</td>
            </tr>
            <tr>
              <td style={{ ...tdS, fontWeight: 700, color: '#0284c7' }}>평가 인정포인트</td>
              <td style={tdS}>재직 중인데 평가 이력에 일부 공백이 있는 사람 (위 TRUE가 아닌 나머지 전원)</td>
              <td style={tdS}>(예상평가건수 − 실제평가건수) × 기준점수 ÷ 2</td>
            </tr>
            <tr>
              <td style={{ ...tdS, fontWeight: 700, color: G }}>휴직 포인트</td>
              <td style={tdS}>휴직 기간이 있는 사람 (직급·기준점수와 무관)</td>
              <td style={tdS}>{LEAVE_POINTS_ENABLED
                ? <>휴직 개월수 × {(leaveRate / 12).toFixed(2)}P (1년 기준 {leaveRate}P) — 체류연한에도 그대로 합산됨</>
                : <>현재 미반영 — 휴직기간은 포인트·체류연한에 넣지 않고, 복직 후 따로 재정산 (2026.12.08 결정)</>}</td>
            </tr>
          </tbody>
        </table>
        <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 12, lineHeight: 1.6 }}>
          * "평가 인정포인트"의 예상평가건수·실제평가건수는 반기 평가 1건 = 1건, 2026년~ 연간(통합) 평가 1건 = 2건으로 자동 환산해서 계산해요.
          그래서 내년부터 평가가 반기제 → 연 1회 통합으로 바뀌어도 계산 방식은 그대로 적용되고, 별도로 손볼 부분이 없습니다.
        </div>
      </div>

      {/* 아래 3개 표 색은 목록/상세 화면의 직군 뱃지 색과 맞춤(사무=회색, 외국어필수=파랑, 연구=보라) — 색만 보고도 어느 표인지 바로 알아보게 */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <RankTable
          id="sec-3"
          title="③ 사무직 (일반)" color="#475569" criteriaMap={criteriaMap}
          rows={[['사원', 3, 24], ['대리', 3, 24], ['과장', 4, 30], ['차장', 4, 30], ['부장', 4, 30]]}
        />
        <RankTable
          id="sec-4"
          title="④ 사무직 (외국어필수)"
          subtitle={langOrgs.join(' · ')}
          color={B} criteriaMap={criteriaMap}
          rows={[['사원', 3, 24], ['대리', 3, 24], ['과장', 4, 33], ['차장', 4, 33], ['부장', 4, 33]]}
          note="* 과장·차장 승진 시 포인트·체류연한을 채워도 영어 또는 제2외국어 필수등급(3등급 · Im3) 이상이 아니면 '외국어 미충족'으로 표시됩니다."
        />
      </div>

      <RankTable
        id="sec-5"
        title="⑤ 연구직" color={P} criteriaMap={criteriaMap}
        rows={[
          ['연구원', 3, 24, 'GD(B) 4회', 'VG(A) 3회'],
          ['전임연구원', 4, 30, 'GD(B) 5회', 'VG(A) 3회'],
          ['선임연구원', 4, 30, 'VG(A) 1회+가점 or VG(A) 2회+가점', 'VG(A) 4회+가점'],
          ['책임연구원', 5, 36, 'VG(A) 2회+가점 or VG(A) 3회', 'VG(A) 5회+가점'],
          ['수석연구원', 3, 24, '—', '—'],
        ]}
        note="* 승진 조건의 평가 횟수는 연 1회 평가 기준이고, 나머지 연차는 GD(B)를 받는다고 보고 계산한 것입니다 (VG(A) 8P · GD(B) 6P). 모자란 만큼은 가점으로 채워야 해요."
      />

      <div id="sec-6" style={{ ...crd, scrollMarginTop: 16 }}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14, color: '#14b8a6' }}>⑥ 가점 (자격증 · 기술성과 · 포상)</div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['구분', '세부항목', '건당', '최대', '예시 · 비고'].map((h) => <th key={h} style={thS}>{h}</th>)}</tr></thead>
          <tbody>
            {[
              ['전문 자격', '국가전문자격·국가전문면허·국가기술자격(기술사·기능장·기사)', '3P', '6P',
                '세무사·관세사·감정평가사·공인중개사, 전기·기계·산업안전전기 등 기술사, 기능장, 전기·기계·정보처리·품질경영·산업안전 등 기사, 의사·간호사·물리치료사·임상병리사 등 의료인·의료기사 면허 — 동일분야 상위 1개만 인정'],
              ['기술 성과', '해외특허/논문 2P · 국내특허/논문 1.5P · 실용신안 1P · 디자인 0.5P', '—', '4P',
                '해외 특허 등록(PCT 출원 포함), 국제 학술지(SCI(E)급 등) 게재 논문, 국내 특허 등록·논문 게재, 실용신안·디자인 등록 — 제1발명자·저자 100%, 공동 발명자·저자 50%. 승진 차수 내 등록/게재된 경우에 인정되며 승진 후 초기화(재인정 불가)'],
              ['직무 자격', '산업기사, 국가공인 민간자격, 말하기 외 어학시험', '1P', '3P',
                '전기산업기사·위험물산업기사 등 산업기사급, 국가공인 민간자격(무역영어·유통관리사 등, 직무와 연관성 있는 경우에 한함), 말하기 외 유효한 어학시험(TOEIC·JLPT·Cambridge 등)'],
              ['포상', '대외 포상 (정부/공공기관, 민간/언론사)', '2P', '4P', '정부·지자체 표창(산업포장, 특허청장 표창 등), 협회·학회 수상'],
              ['포상', '사내 포상', '1P', '2P', '우수사원상, 창의혁신상, 최우수팀상 등 사내 시상제도 수상 — 기술성과 중복 인정 불가'],
            ].map(([a, b, c, d, note], i) => (
              <tr key={i}>
                <td style={{ ...tdS, fontWeight: 600 }}>{a}</td>
                <td style={tdS}>{b}</td>
                <td style={{ ...tdS, color: '#14b8a6', fontWeight: 600 }}>{c}</td><td style={tdS}>{d}</td>
                <td style={{ ...tdS, fontSize: 11, color: '#64748b', lineHeight: 1.5 }}>{note}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 12, lineHeight: 1.6 }}>
          * 동일 자격증의 상위자격 취득 시 상위 1개만 인정, 직무 유관성은 조직장 및 인사팀 승인 필요<br />
          * 유효기간이 있는 자격은 진급 후에도 인정 가능하나, 승진 심사 시점(연말~익년도 초)에 유효한 자격만 해당 — 앱에서도 심사 기준일에 만료된 자격은 자동으로 빠져요<br />
          * 유효기간이 없는 자격은 한번 취득 시 평생 인정<br />
          * 평생 인정 어학 점수와 평생 인정 자격증을 제외한 가점(기술성과·포상 등)은 승진 후 리셋되며, 이미 인정된 건은 다시 인정하지 않음 — 리셋은 담당자가 승진 처리 때 직접 비워요<br />
          * 기술성과는 입사 후 재직 중 취득한 직무 관련 실적(회사 명의 등록 건) 중 현 승진 차수 안에 등록/게재된 것만 인정 — 담당자가 확인 후 입력<br />
          * 포상: 대외 최대 4P, 사내 최대 2P까지 자동으로 잘라서 반영 (상세화면에서 대외·사내를 나눠 입력)<br />
          <b style={{ color: '#475569' }}>* 자격 가점은 담당 직무와 직접 연관된 자격증에 한해 인정 (컴퓨터활용능력·MOS·ITQ·워드프로세서 등 특정 직무와 무관한 범용 사무자격증은 가점 대상에서 제외)</b>
        </div>
      </div>

      <div id="sec-7" style={{ ...crd, scrollMarginTop: 16 }}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4, color: '#0284c7' }}>⑦ 어학 (가점 풀에 포함 + 별도 필수요건 겸용)</div>
        <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 14 }}>
          영어·중국어·일본어 각각 별도 점수로 관리돼요(상세화면 "어학" 카드에서 등록·수정). 아래는 등급→점수 환산 참고표이고,
          이 표 자체가 계산에 자동으로 연결되진 않으니 등급을 보고 해당 점수를 직접 입력해주세요.
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={thS}>배점</th>
              <th style={thS}>영어<br /><span style={{ fontWeight: 400, color: '#94a3b8' }}>OPIc · TOEIC Speaking</span></th>
              <th style={thS}>중국어<br /><span style={{ fontWeight: 400, color: '#94a3b8' }}>TSC · OPIc Chinese · HSKK</span></th>
              <th style={thS}>일본어<br /><span style={{ fontWeight: 400, color: '#94a3b8' }}>SJPT · OPIc Japanese</span></th>
            </tr>
          </thead>
          <tbody>
            {LANG_GRADE_ROWS.map((r) => (
              <tr key={r.grade}>
                <td style={{ ...tdS, fontWeight: 700, color: '#0284c7' }}>{r.p}</td>
                <td style={tdS}>{r.grade} · {r.eng}</td>
                <td style={tdS}>{r.grade} · {r.cn}</td>
                <td style={tdS}>{r.grade} · {r.jp}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 12, lineHeight: 1.6 }}>
          * 세 언어 점수 모두 승진포인트 합계에 그대로 더해지고, 동시에 사무직(외국어필수) 과장·차장 승진 시 필수요건(셋 중 하나라도 IM3 이상) 충족 여부도 판단합니다.<br />
          * AL 등급은 취득 언어와 무관하게 평생 인정됩니다.<br />
          * 여기 없는 기타 외국어 시험(말하기 외 시험 등)은 "자격증" 카드에 직무자격(건당 1P, 최대 3P)으로 등록해주세요.
        </div>
      </div>

      <div id="sec-8" style={{ ...crd, scrollMarginTop: 16 }}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4, color: O }}>⑧ 승진대상자 명단 작성 기준</div>
        <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 12 }}>2026.12.08 확정 · 대시보드·상세 분석(올해 평가 반영 승진 예상)에도 같은 기준이 적용돼요.</div>
        <div style={{ fontSize: 13, lineHeight: 1.8 }}>
          * 현재 연차가 요구연차에 못 미치면 승진 대상에서 제외합니다. 올해 평가를 반영해도 연차는 채워지지 않기 때문입니다. (예: 대리 3년차는 내년에야 4년차)<br />
          * 올해 하반기 입사자(7월 2일 이후 입사)는 승진 대상에서 제외하고, 특이사항에만 "올해 하반기 입사자('26.MM.DD 입사) → 대상 제외"로 표시합니다.<br />
          * 외국어 요건은 포인트·연차 판정과 따로 봅니다. 포인트·연차를 채웠으면 구분은 '충족'으로 두고, 외국어 미충족은 '외국어' 열과 비고에 따로 표시합니다. (외국어 요건은 현재 직급이 과장·차장일 때만 적용)
        </div>
      </div>
    </div>
  )
}
