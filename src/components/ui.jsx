import { useState } from 'react'
import { GRADE_COLOR, gradeDisplay, STATUS_LABEL, LOCATIONS, LOCATION_STYLE, ORG_HEAD_ROLES, G, P, Y, R, B, O } from '../lib/constants'

// ═══ 공통 스타일 ═══
export const thS = {
  textAlign: 'left', padding: '10px 12px', fontSize: 11, fontWeight: 600, color: 'var(--text-sub)',
  borderBottom: '2px solid var(--border)', position: 'sticky', top: 0, background: '#fff',
  whiteSpace: 'nowrap', zIndex: 1,
}
export const tdS = { padding: '10px 12px', borderBottom: '1px solid #f1f5f9', fontSize: 12, whiteSpace: 'nowrap' }
export const crd = {
  background: '#fff', borderRadius: 12, border: '1px solid var(--border)', padding: '20px 24px',
  marginBottom: 16, boxShadow: '0 1px 3px rgba(0,0,0,.04)',
}
export const inp = {
  background: '#fff', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 14px',
  color: 'var(--text)', fontSize: 12, outline: 'none',
}

// ═══ 공통 컴포넌트 ═══
export function Bd({ children, color, bg }) {
  return (
    <span style={{ display: 'inline-block', padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 600, color, background: bg, whiteSpace: 'nowrap' }}>
      {children}
    </span>
  )
}

// 비고 요약 배지 — +(긍정 특이사항)/−(근태 등 부정 특이사항)/o(특이사항 없음, 기본값)
const NOTE_FLAG_STYLE = {
  '+': { c: G, bg: '#dcfce7', label: '+' },
  '-': { c: R, bg: '#fee2e2', label: '−' },
  o: { c: '#94a3b8', bg: '#f1f5f9', label: 'o' },
}
export function NoteFlagBadge({ flag }) {
  const s = NOTE_FLAG_STYLE[flag] || NOTE_FLAG_STYLE.o
  return <Bd color={s.c} bg={s.bg}>{s.label}</Bd>
}

// 저장된 등급을 그대로 보여줌 — '23~'25 반기 기록은 S/A+/A/B+/B/C/D, '26년~ 기록은 EX/VG/GD/NI/US (예전 UN도 US로 표시)
// (연도별로 다른 체계를 썼던 걸 하나로 바꿔 보여주면 오히려 헷갈려서 변환 안 함)
// dim=true면 점선·반투명으로 — 지금 승진포인트 계산엔 반영 안 되는(현재 직급 반영범위 밖) 과거 평가라는 뜻
export function GB({ grade, dim }) {
  const g = grade || '0'
  const color = GRADE_COLOR[g] || '#cbd5e1'
  return (
    <span
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 30, height: 22, borderRadius: 5,
        fontSize: 10, fontWeight: 700, marginRight: 2,
        ...(dim
          ? { color, background: `${color}1a`, border: `1px dashed ${color}` }
          : { color: '#fff', background: color }),
      }}
    >
      {gradeDisplay(g)}
    </span>
  )
}

export function SB({ status }) {
  const c = STATUS_LABEL[status] || STATUS_LABEL.short
  return <Bd color={c.color} bg={c.bg}>{c.label}</Bd>
}

// 연차를 체류연한 기준으로 칸칸이 채워지는 막대(에너지바)로 보여줌. 기준을 넘긴 연차는 +N 뱃지로 눈에 띄게 표시.
export function TenureBar({ level, reqTenure }) {
  // 승진 기준이 없는 직급(부장·수석연구원 0/0, 임원 등)은 막대 없이 체류 연수만 숫자로 보여줌
  if (!reqTenure || reqTenure <= 0) return <span style={{ fontSize: 12, color: '#475569', fontWeight: 600 }}>{level ?? 0}년</span>
  const lvl = level || 0
  const met = lvl >= reqTenure
  const filled = Math.min(Math.max(lvl, 0), reqTenure)
  const overflow = Math.max(0, lvl - reqTenure)
  const color = met ? G : Y
  // 마이너스 연차는 정규 칸(reqTenure) 앞에 부족분만큼 희미한 점선 칸으로 따로 보여주고,
  // 정규 칸은 그 마이너스가 0을 넘어선 뒤부터(즉 lvl이 양수가 된 뒤부터) 채워지기 시작함
  const deficit = lvl < 0 ? Math.ceil(-lvl) : 0
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <div style={{ display: 'flex', gap: 2 }}>
        {deficit > 0 && Array.from({ length: deficit }).map((_, i) => (
          <div key={`d${i}`} style={{ width: 12, height: 10, borderRadius: 2, border: '1px dashed #cbd5e1' }} />
        ))}
        {Array.from({ length: reqTenure }).map((_, i) => (
          <div key={i} style={{ width: 12, height: 10, borderRadius: 2, background: i < filled ? color : '#e5e7eb' }} />
        ))}
      </div>
      {overflow > 0 && (
        <span style={{ fontSize: 10, fontWeight: 800, color: '#fff', background: O, borderRadius: 10, padding: '1px 6px', whiteSpace: 'nowrap' }}>
          +{overflow}
        </span>
      )}
      <span style={{ fontSize: 11, whiteSpace: 'nowrap' }}>
        <span style={{ color: overflow > 0 ? O : color, fontWeight: overflow > 0 ? 900 : 700 }}>{lvl}</span>
        <span style={{ color: '#94a3b8', fontWeight: 700 }}>/{reqTenure}년</span>
        {met && <span style={{ color: G, marginLeft: 3 }}>✓</span>}
      </span>
    </div>
  )
}

export function Prog({ current, max, showLabel = true }) {
  // 진급 기준이 없으면(0P) 막대·"28/0" 대신 쌓인 포인트만 숫자로
  if (!(max > 0)) return <span style={{ fontSize: 12, color: '#475569', fontWeight: 700 }}>{current}P</span>
  const pct = max > 0 ? (current / max) * 100 : 0
  const color = pct >= 100 ? G : pct >= 70 ? P : pct >= 40 ? Y : R
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 120 }}>
      <div style={{ flex: 1, height: 7, borderRadius: 4, background: '#f1f5f9' }}>
        <div style={{ height: 7, borderRadius: 4, background: color, width: `${Math.min(100, pct)}%`, transition: 'width .4s' }} />
      </div>
      {showLabel && <span style={{ fontSize: 11, color, fontWeight: 700, minWidth: 50, textAlign: 'right' }}>{current}/{max}</span>}
    </div>
  )
}

// onClick이 있는 카드는 클릭 가능하게(커서·호버 테두리) — 대시보드 KPI에서 "필터링된 목록으로 이동" 용도로 씀
export function KpiRow({ items }) {
  return (
    <div style={{ display: 'flex', gap: 14, marginBottom: 24, flexWrap: 'wrap' }}>
      {items.map(({ v, l, c, onClick }) => (
        <div
          key={l}
          onClick={onClick}
          style={{
            flex: '1 1 130px', background: '#fff', borderRadius: 12, border: '1px solid var(--border)', padding: '18px 22px',
            boxShadow: '0 1px 3px rgba(0,0,0,.04)', cursor: onClick ? 'pointer' : 'default', transition: 'border-color .15s',
          }}
          onMouseEnter={onClick ? (ev) => { ev.currentTarget.style.borderColor = c } : undefined}
          onMouseLeave={onClick ? (ev) => { ev.currentTarget.style.borderColor = 'var(--border)' } : undefined}
        >
          <div style={{ fontSize: 28, fontWeight: 800, color: c, lineHeight: 1 }}>{v}</div>
          <div style={{ fontSize: 11, color: 'var(--text-sub)', marginTop: 5, fontWeight: 500 }}>{l}</div>
        </div>
      ))}
    </div>
  )
}

export function Check({ done, label, onToggle }) {
  return (
    <div
      onClick={onToggle}
      style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 4px', borderBottom: '1px solid #f1f5f9', cursor: onToggle ? 'pointer' : 'default' }}
    >
      <div style={{ width: 20, height: 20, borderRadius: 6, border: `2px solid ${done ? G : '#d1d5db'}`, background: done ? '#dcfce7' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, color: G, flexShrink: 0 }}>
        {done ? '✓' : ''}
      </div>
      <span style={{ fontSize: 12, color: done ? '#94a3b8' : 'var(--text)', textDecoration: done ? 'line-through' : 'none' }}>{label}</span>
    </div>
  )
}

// d>0: D-day 남음(D-3), d===0: 당일(D-DAY), d<0: 이미 지남(D+3) — 예전엔 d<0일 때도 "D-3"로 나와서
// "3일 남음"이랑 "3일 지남"이 똑같이 보이는 버그가 있었음
export function DdayBd({ d }) {
  const label = d === 0 ? 'D-DAY' : d > 0 ? `D-${d}` : `D+${-d}`
  return (
    <Bd color={d <= 0 ? R : d <= 7 ? Y : d <= 30 ? B : 'var(--text-sub)'} bg={d <= 0 ? '#fee2e2' : d <= 7 ? '#fef9c3' : d <= 30 ? '#e0f2fe' : '#f1f5f9'}>
      {label}
    </Bd>
  )
}

export function dDayFrom(dateStr) {
  const d = new Date(dateStr)
  const n = new Date()
  n.setHours(0, 0, 0, 0)
  d.setHours(0, 0, 0, 0)
  return Math.ceil((d - n) / 864e5)
}

// 오늘 날짜(YYYY-MM-DD), 로컬 타임존 기준 — 화면에 "기준일"로 그대로 보여줄 때 씀
export function todayStr() {
  const n = new Date()
  const pad = (v) => String(v).padStart(2, '0')
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`
}

// 입사자/퇴사자처럼 날짜 하나(YYYY-MM-DD)를 기준으로 달별로 묶어서 보여줄 때 씀.
// 날짜가 없는 항목은 맨 뒤 "날짜 미정" 그룹으로 몰아둠. 그룹은 날짜 오름차순.
export function groupByMonth(list, dateKey) {
  const groups = {}
  list.forEach((item) => {
    const raw = item[dateKey]
    const key = raw && /^\d{4}-\d{2}/.test(raw) ? raw.slice(0, 7) : '__none__'
    if (!groups[key]) groups[key] = []
    groups[key].push(item)
  })
  return Object.entries(groups).sort(([a], [b]) => {
    if (a === '__none__') return 1
    if (b === '__none__') return -1
    return a.localeCompare(b)
  })
}

export function monthLabel(key) {
  if (key === '__none__') return '날짜 미정'
  const [y, m] = key.split('-')
  return `${y}년 ${Number(m)}월`
}

// 세부항목에 마우스를 올리거나 클릭하면 예시/부연설명을 보여주는 툴팁 (클릭하면 고정 표시 — 다시 클릭해서 닫음)
export function Tip({ children, content, width = 260 }) {
  const [hover, setHover] = useState(false)
  const [pinned, setPinned] = useState(false)
  if (!content) return children
  const show = hover || pinned
  return (
    <span
      style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'help' }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onClick={(e) => { e.stopPropagation(); setPinned((p) => !p) }}
    >
      <span style={{ borderBottom: '1px dashed #cbd5e1' }}>{children}</span>
      <span style={{ fontSize: 10, color: '#94a3b8', fontWeight: 700 }}>ⓘ</span>
      {show && (
        <span
          style={{
            position: 'absolute', bottom: 'calc(100% + 8px)', left: 0, zIndex: 30, width,
            background: '#1e293b', color: '#e2e8f0', fontSize: 11, lineHeight: 1.6,
            padding: '10px 12px', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,.22)',
            whiteSpace: 'normal', fontWeight: 400, cursor: 'auto',
          }}
        >
          {content}
        </span>
      )}
    </span>
  )
}

export function Loading() {
  return <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-sub)', fontSize: 13 }}>불러오는 중…</div>
}

export function ErrorBox({ error }) {
  if (!error) return null
  return (
    <div style={{ ...crd, borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c', fontSize: 12 }}>
      오류가 발생했습니다: {error.message || String(error)}
    </div>
  )
}

export function EmptyState({ label = '데이터가 없습니다' }) {
  return <div style={{ padding: 30, textAlign: 'center', color: '#94a3b8', fontSize: 12 }}>{label}</div>
}

// ═══ 로그인/가입/비밀번호 재설정 등 인증 화면 공통 요소 ═══
export const authInput = { width: '100%', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px', fontSize: 13, outline: 'none', boxSizing: 'border-box' }
export const authLabel = { display: 'block', fontSize: 11, color: '#64748b', marginBottom: 6, fontWeight: 600 }
export const authBtn = { width: '100%', background: O, color: '#fff', border: 'none', borderRadius: 8, padding: '11px 0', fontSize: 13, fontWeight: 700, cursor: 'pointer' }

export function AuthShell({ children }) {
  return (
    <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--surface)' }}>
      <div style={{ width: 340, background: '#fff', border: '1px solid var(--border)', borderRadius: 16, padding: '36px 32px', boxShadow: '0 4px 24px rgba(0,0,0,.06)' }}>
        <div style={{ textAlign: 'center', marginBottom: 28 }}>
          <div style={{ fontSize: 20, fontWeight: 800, color: O, letterSpacing: 1 }}>WONTECH</div>
          <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 4 }}>HR 관리 시스템</div>
        </div>
        {children}
      </div>
    </div>
  )
}

// ═══ 폼 / 모달 공통 요소 ═══
export const field = { width: '100%', border: '1px solid var(--border)', borderRadius: 8, padding: '9px 12px', fontSize: 13, outline: 'none', marginBottom: 10, boxSizing: 'border-box' }
export const label = { display: 'block', fontSize: 11, color: '#64748b', marginBottom: 5, fontWeight: 600 }
export const btnPrimary = { background: O, color: '#fff', border: 'none', borderRadius: 8, padding: '9px 16px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }
export const btnGhost = { background: '#fff', border: '1px solid var(--border)', borderRadius: 8, padding: '9px 16px', fontSize: 12, color: '#64748b', cursor: 'pointer' }
export const btnDanger = { ...btnGhost, color: '#dc2626', borderColor: '#fecaca' }

// 배경(어두운 바깥 영역) 클릭으로는 안 닫힘 — 입력 중이던 폼이 실수로 날아가는 걸 막기 위해
// 명시적으로 취소/닫기 버튼을 누르거나 우측 상단 ✕를 눌러야만 닫힘
export function Modal({ title, onClose, children, width = 380 }) {
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50 }}>
      <div style={{ width, maxWidth: '92vw', maxHeight: '86vh', overflow: 'auto', background: '#fff', borderRadius: 14, padding: 24, boxShadow: '0 12px 40px rgba(0,0,0,.18)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>{title}</div>
          <button
            type="button" onClick={onClose} title="닫기"
            style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 18, lineHeight: 1, padding: 0, marginLeft: 12 }}
          >✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function AddButton({ children = '+ 추가', onClick }) {
  return <button style={btnPrimary} onClick={onClick}>{children}</button>
}

// ═══ 지역(위치) 뱃지 / 다중선택 피커 — 대전·판교·해외법인, 파견 등으로 복수 선택 가능 ═══
export function LocationBadges({ locations }) {
  const arr = Array.isArray(locations) ? locations.filter(Boolean) : []
  if (arr.length === 0) return <span style={{ fontSize: 11, color: '#cbd5e1' }}>미지정</span>
  return (
    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
      {arr.map((loc) => {
        const st = LOCATION_STYLE[loc] || { c: '#64748b', bg: '#f1f5f9' }
        return <Bd key={loc} color={st.c} bg={st.bg}>{loc}</Bd>
      })}
    </div>
  )
}

export function LocationPicker({ value, onChange }) {
  const arr = Array.isArray(value) ? value : []
  const toggle = (loc) => onChange(arr.includes(loc) ? arr.filter((v) => v !== loc) : [...arr, loc])
  return (
    <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
      {LOCATIONS.map((loc) => {
        const on = arr.includes(loc)
        const st = LOCATION_STYLE[loc] || { c: '#64748b', bg: '#f1f5f9' }
        return (
          <label
            key={loc}
            style={{
              display: 'flex', alignItems: 'center', gap: 5, padding: '6px 12px', borderRadius: 20,
              fontSize: 12, fontWeight: 600, cursor: 'pointer',
              color: on ? st.c : '#94a3b8', background: on ? st.bg : '#f1f5f9',
              border: `1px solid ${on ? st.c : 'transparent'}`,
            }}
          >
            <input type="checkbox" checked={on} onChange={() => toggle(loc)} style={{ accentColor: st.c }} />
            {loc}
          </label>
        )
      })}
    </div>
  )
}

// 부문·본부·팀처럼 "기존 값 드롭다운 + 새 값 직접 입력"이 필요한 칸 — value가 '__custom__'이면 아래 입력칸이 열림
// 직책 드롭다운 — 팀원/부문장/부문장대행/본부장… 중에서 고르고, 목록에 없는 직책은 "직접 입력"
// emptyLabel을 주면 맨 위에 빈 값('') 옵션을 둠(겸직 직책처럼 비워도 되는 칸), 없으면 빈 값은 '팀원'으로 보여줌
export function RoleSelect({ value, onChange, emptyLabel, style }) {
  const opts = ['팀원', ...ORG_HEAD_ROLES]
  const [custom, setCustom] = useState(() => !!value && !opts.includes(value))
  const sel = custom ? '__custom__' : (value || (emptyLabel ? '' : '팀원'))
  return (
    <div style={{ flex: 1, minWidth: 0, ...style }}>
      <select
        style={field} value={sel}
        onChange={(e) => {
          const v = e.target.value
          if (v === '__custom__') { setCustom(true); onChange('') } else { setCustom(false); onChange(v) }
        }}
      >
        {emptyLabel && <option value="">{emptyLabel}</option>}
        {opts.map((r) => <option key={r} value={r}>{r}</option>)}
        <option value="__custom__">+ 직접 입력</option>
      </select>
      {custom && <input style={field} value={value} onChange={(e) => onChange(e.target.value)} placeholder="직책명 (예: 연구소장대행)" />}
    </div>
  )
}

export function CascadeSelect({ label: text, value, onChange, customValue, onCustomChange, options, required }) {
  const isCustom = value === '__custom__'
  return (
    <>
      <label style={label}>{text}</label>
      <select style={field} required={required} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" disabled={required}>{required ? '선택하세요' : '(없음)'}</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
        <option value="__custom__">+ 새 {text} 직접 입력</option>
      </select>
      {isCustom && (
        <input style={field} required={required} placeholder={`새 ${text}명`} value={customValue} onChange={(e) => onCustomChange(e.target.value)} />
      )}
    </>
  )
}
