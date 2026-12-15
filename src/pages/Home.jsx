import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { G, O, P, Y, R, B } from '../lib/constants'
import { Bd, DdayBd, dDayFrom, todayStr, groupByMonth, monthLabel, crd, Loading, EmptyState, Modal, field, label as lbl, btnPrimary, btnGhost, btnDanger } from '../components/ui'

// 홈: 왼쪽 = 인사 스케줄, 오른쪽 = 바로가기(flex·아마란스) / 승진시스템 업데이트 내역 / 인사발령사항

const CATEGORY_CFG = {
  평가: { c: P, bg: '#f3e8ff' }, 승진: { c: G, bg: '#dcfce7' }, 교육: { c: B, bg: '#e0f2fe' },
  급여: { c: '#b45309', bg: '#fef3c7' }, 채용: { c: O, bg: '#fff7ed' }, 행사: { c: '#be123c', bg: '#ffe4e6' },
  기타: { c: '#64748b', bg: '#f1f5f9' },
}
const CATEGORIES = Object.keys(CATEGORY_CFG)
// 입·퇴사 관리에서 자동으로 들어오는 일정 (여기서 직접 추가·수정하지 않음)
const AUTO_CFG = { 입사: { c: G, bg: '#dcfce7' }, 퇴사: { c: R, bg: '#fee2e2' } }
const orgText = (r) => [r.division, r.dept, r.team].filter(Boolean).join(' · ')

const TRANSFER_TYPE_CFG = {
  부서이동: { c: B, bg: '#e0f2fe' }, 보직발령: { c: '#be123c', bg: '#ffe4e6' }, 승진: { c: G, bg: '#dcfce7' }, 파견: { c: P, bg: '#f3e8ff' }, 직무변경: { c: O, bg: '#fff7ed' },
  휴직: { c: Y, bg: '#fef9c3' }, 직책변경: { c: '#0d9488', bg: '#ccfbf1' }, 겸직: { c: '#4f46e5', bg: '#e0e7ff' },
  겸직해제: { c: '#64748b', bg: '#f1f5f9' }, 근무지변경: { c: '#b45309', bg: '#fef3c7' },
}

const REPO = 'renarenap/wontech-hr'
// 업데이트 내역에서 빼는 커밋(문서·내부 규칙 등 화면과 무관한 것)
const HIDDEN_COMMIT = /README|CLAUDE\.md|stale comment|^Merge /i

const cardTitle = { fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }
const linkBtn = { background: 'none', border: 'none', color: '#64748b', fontSize: 12, cursor: 'pointer', padding: 0 }

// 테이블이 아직 없을 때(마이그레이션 전) 나오는 에러인지
const isMissingTable = (err) => !!err && (err.code === '42P01' || err.code === 'PGRST205' || /does not exist|schema cache/i.test(err.message || ''))

function MigrationNotice() {
  return (
    <div style={{ fontSize: 12, color: '#b45309', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '10px 12px', lineHeight: 1.6 }}>
      ⚠️ 이 기능을 쓰려면 Supabase SQL Editor에서 <b>2026-12-08_home_schedule_links.sql</b>을 한 번 실행해야 합니다.
    </div>
  )
}

const fmtRange = (s) => {
  const md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`
  return s.end_date && s.end_date !== s.start_date ? `${md(s.start_date)} ~ ${md(s.end_date)}` : md(s.start_date)
}

// 연간 HR 흐름(매년 반복되는 월별 일정)은 hr_schedule에 category='연간'으로 저장 — 연도 무관이라 start_date는 2000-MM-01 고정
const FLOW_CATEGORY = '연간'
const FLOW_YEAR = '2000'

// 인사 스케줄 + 미니 달력이 같이 쓰는 데이터 (수동 일정 + 입·퇴사 자동 일정)
function useScheduleData() {
  const [rows, setRows] = useState(null)
  const [autoItems, setAutoItems] = useState([])
  const [error, setError] = useState(null)
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    supabase.from('hr_schedule').select('*').order('start_date').order('created_at').then(({ data, error: err }) => {
      if (err) setError(err)
      else { setError(null); setRows(data || []) }
    })
  }, [refresh])

  // 입사(hires.join_date)·퇴사(resignations.last_day) 일정 — 입·퇴사 관리 화면 데이터에서 자동으로 가져옴
  useEffect(() => {
    Promise.all([
      supabase.from('hires').select('id, name, rank, division, dept, team, join_date, status'),
      supabase.from('resignations').select('id, name, rank, division, dept, team, last_day'),
    ]).then(([h, r]) => {
      const hires = (h.data || []).filter((x) => x.join_date).map((x) => ({
        id: `hire-${x.id}`, auto: true, category: '입사', start_date: x.join_date, name: x.name,
        title: `${x.name}${x.rank ? ` ${x.rank}` : ''} 입사${x.status && x.status !== '입사확정' ? ` (${x.status})` : ''}`,
        memo: orgText(x),
      }))
      const resigns = (r.data || []).filter((x) => x.last_day).map((x) => ({
        id: `resign-${x.id}`, auto: true, category: '퇴사', start_date: x.last_day, name: x.name,
        title: `${x.name}${x.rank ? ` ${x.rank}` : ''} 퇴사 (최종근무일)`,
        memo: orgText(x),
      }))
      setAutoItems([...hires, ...resigns])
    })
  }, [])

  const list = useMemo(() => (rows ? rows.filter((s) => s.category !== FLOW_CATEGORY) : null), [rows])
  const flow = useMemo(() => (rows ? rows.filter((s) => s.category === FLOW_CATEGORY) : null), [rows])
  return { list, flow, autoItems, error, reload: () => setRefresh((k) => k + 1) }
}

// ═══ 왼쪽 ①: 인사 스케줄 ═══
function ScheduleCard({ list, autoItems, error, reload }) {
  const navigate = useNavigate()
  const [showPast, setShowPast] = useState(false)
  const [editing, setEditing] = useState(null) // null | {} (새 일정) | row

  const today = todayStr()
  const { upcoming, past } = useMemo(() => {
    const all = [...(list || []), ...autoItems].sort((a, b) => a.start_date.localeCompare(b.start_date))
    const isPast = (s) => (s.end_date || s.start_date) < today
    return { upcoming: all.filter((s) => !isPast(s)), past: all.filter(isPast).reverse() }
  }, [list, autoItems, today])

  const shown = showPast ? past : upcoming

  return (
    <div style={crd}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div style={cardTitle}>🗓️ 인사 스케줄</div>
        {!error && (
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <button style={linkBtn} onClick={() => setShowPast((v) => !v)}>
              {showPast ? '← 다가오는 일정' : `지난 일정 ${past.length}건`}
            </button>
            <button style={{ ...btnPrimary, padding: '6px 12px' }} onClick={() => setEditing({})}>+ 일정 추가</button>
          </div>
        )}
      </div>

      {isMissingTable(error) ? <MigrationNotice />
        : error ? <div style={{ fontSize: 12, color: R }}>불러오지 못했습니다: {error.message}</div>
        : !list ? <Loading />
        : shown.length === 0 ? <EmptyState label={showPast ? '지난 일정이 없습니다' : '등록된 일정이 없습니다 — "+ 일정 추가"로 넣어 주세요'} />
        : groupByMonth(showPast ? [...shown].reverse() : shown, 'start_date').map(([key, items]) => (
          <div key={key} style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#64748b', marginBottom: 6 }}>{monthLabel(key)}</div>
            {items.map((s) => {
              const cat = AUTO_CFG[s.category] || CATEGORY_CFG[s.category] || CATEGORY_CFG.기타
              const ongoing = s.start_date <= today && (s.end_date || s.start_date) >= today
              return (
                <div
                  key={s.id} onClick={() => (s.auto ? navigate('/hire-resign') : setEditing(s))}
                  title={s.auto ? '입·퇴사 관리에서 자동으로 표시되는 일정입니다 (누르면 입·퇴사 관리로 이동)' : undefined}
                  style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 8, cursor: 'pointer', border: '1px solid #f1f5f9', marginBottom: 6, background: ongoing ? '#fff7ed' : '#fff' }}
                >
                  <div style={{ width: 86, fontSize: 12, fontWeight: 600, color: '#334155', flexShrink: 0 }}>{fmtRange(s)}</div>
                  <Bd color={cat.c} bg={cat.bg}>{s.category || '기타'}</Bd>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{s.title}</div>
                    {s.memo && <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2, whiteSpace: 'pre-wrap' }}>{s.memo}</div>}
                  </div>
                  {ongoing ? <Bd color={O} bg="#ffedd5">진행중</Bd> : !showPast && <DdayBd d={dDayFrom(s.start_date)} />}
                </div>
              )
            })}
          </div>
        ))}

      {editing && <ScheduleModal row={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload() }} />}
    </div>
  )
}

function ScheduleModal({ row, onClose, onSaved }) {
  const isNew = !row.id
  const [form, setForm] = useState({
    title: row.title || '', category: row.category || '기타',
    start_date: row.start_date || todayStr(), end_date: row.end_date || '', memo: row.memo || '',
  })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const save = async () => {
    if (!form.title.trim()) return setErr('일정 이름을 입력해 주세요')
    if (!form.start_date) return setErr('시작일을 입력해 주세요')
    if (form.end_date && form.end_date < form.start_date) return setErr('종료일이 시작일보다 빠릅니다')
    setBusy(true); setErr(null)
    const payload = { title: form.title.trim(), category: form.category, start_date: form.start_date, end_date: form.end_date || null, memo: form.memo.trim() || null }
    const { error } = isNew
      ? await supabase.from('hr_schedule').insert(payload)
      : await supabase.from('hr_schedule').update(payload).eq('id', row.id)
    setBusy(false)
    if (error) setErr(error.message); else onSaved()
  }
  const remove = async () => {
    if (!window.confirm(`"${row.title}" 일정을 삭제할까요?`)) return
    setBusy(true)
    const { error } = await supabase.from('hr_schedule').delete().eq('id', row.id)
    setBusy(false)
    if (error) setErr(error.message); else onSaved()
  }

  return (
    <Modal title={isNew ? '일정 추가' : '일정 수정'} onClose={onClose} width={420}>
      <label style={lbl}>일정 이름 *</label>
      <input style={field} value={form.title} onChange={set('title')} placeholder="예: 2026 정기평가 1차 평가" autoFocus />
      <label style={lbl}>구분</label>
      <select style={field} value={form.category} onChange={set('category')}>
        {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
      </select>
      <div style={{ display: 'flex', gap: 8 }}>
        <div style={{ flex: 1 }}><label style={lbl}>시작일 *</label><input style={field} type="date" value={form.start_date} onChange={set('start_date')} /></div>
        <div style={{ flex: 1 }}><label style={lbl}>종료일 (하루면 비움)</label><input style={field} type="date" value={form.end_date} onChange={set('end_date')} /></div>
      </div>
      <label style={lbl}>메모</label>
      <textarea style={{ ...field, minHeight: 60, resize: 'vertical', fontFamily: 'inherit' }} value={form.memo} onChange={set('memo')} />
      {err && <div style={{ fontSize: 12, color: R, marginBottom: 10 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
        {!isNew ? <button style={btnDanger} onClick={remove} disabled={busy}>삭제</button> : <span />}
        <div style={{ display: 'flex', gap: 8 }}>
          <button style={btnGhost} onClick={onClose}>취소</button>
          <button style={btnPrimary} onClick={save} disabled={busy}>{busy ? '저장 중…' : '저장'}</button>
        </div>
      </div>
    </Modal>
  )
}

// ═══ 왼쪽 ②: 연간 HR 흐름도 (월별 반복 일정 — 예: 1월 시무식) ═══
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1)
const flowMonth = (s) => Number(s.start_date.slice(5, 7))

function FlowCard({ flow, error, reload }) {
  const [editMonth, setEditMonth] = useState(null)
  const curMonth = new Date().getMonth() + 1
  const byMonth = useMemo(() => {
    const m = {}
    ;(flow || []).forEach((s) => { (m[flowMonth(s)] = m[flowMonth(s)] || []).push(s) })
    return m
  }, [flow])

  return (
    <div style={crd}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <div style={cardTitle}>🔁 연간 HR 흐름</div>
        <span style={{ fontSize: 11, color: '#94a3b8' }}>월을 눌러 일정을 추가·수정</span>
      </div>
      {isMissingTable(error) ? <MigrationNotice />
        : error ? <div style={{ fontSize: 12, color: R }}>불러오지 못했습니다: {error.message}</div>
        : !flow ? <Loading />
        : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', rowGap: 10 }}>
            {MONTHS.map((m) => {
              const items = byMonth[m] || []
              const isCur = m === curMonth
              return (
                <div key={m} style={{ display: 'flex', alignItems: 'stretch' }}>
                  <div
                    onClick={() => setEditMonth(m)} title={`${m}월 일정 편집`}
                    style={{
                      flex: 1, minWidth: 0, cursor: 'pointer', borderRadius: 8, padding: '8px 8px 10px', minHeight: 64,
                      border: `1px solid ${isCur ? O : '#e2e8f0'}`, background: isCur ? '#fff7ed' : items.length ? '#fff' : '#f8fafc',
                    }}
                  >
                    <div style={{ fontSize: 12, fontWeight: 800, color: isCur ? O : '#334155', marginBottom: 4 }}>{m}월</div>
                    {items.length === 0
                      ? <div style={{ fontSize: 11, color: '#cbd5e1' }}>+ 추가</div>
                      : items.map((s) => (
                        <div key={s.id} title={s.memo || s.title} style={{ fontSize: 11, color: '#475569', lineHeight: 1.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>· {s.title}</div>
                      ))}
                  </div>
                  <div style={{ width: 14, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: m % 6 === 0 ? 'transparent' : '#cbd5e1', fontSize: 12, fontWeight: 700 }}>›</div>
                </div>
              )
            })}
          </div>
        )}
      {editMonth && <FlowModal month={editMonth} items={byMonth[editMonth] || []} onClose={() => setEditMonth(null)} onChanged={reload} />}
    </div>
  )
}

function FlowModal({ month, items, onClose, onChanged }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [editId, setEditId] = useState(null)
  const [editText, setEditText] = useState('')

  const startEdit = (s) => { setEditId(s.id); setEditText(s.title); setErr(null) }
  const cancelEdit = () => { setEditId(null); setEditText('') }
  const save = async (s) => {
    const title = editText.trim()
    if (!title) return
    if (title === s.title) return cancelEdit()
    setBusy(true); setErr(null)
    const { error } = await supabase.from('hr_schedule').update({ title }).eq('id', s.id)
    setBusy(false)
    if (error) setErr(error.message); else { cancelEdit(); onChanged() }
  }

  const add = async () => {
    const title = text.trim()
    if (!title) return
    setBusy(true); setErr(null)
    const { error } = await supabase.from('hr_schedule').insert({ title, category: FLOW_CATEGORY, start_date: `${FLOW_YEAR}-${String(month).padStart(2, '0')}-01` })
    setBusy(false)
    if (error) setErr(error.message); else { setText(''); onChanged() }
  }
  const remove = async (s) => {
    if (!window.confirm(`${month}월 "${s.title}"을(를) 삭제할까요?`)) return
    setBusy(true)
    const { error } = await supabase.from('hr_schedule').delete().eq('id', s.id)
    setBusy(false)
    if (error) setErr(error.message); else onChanged()
  }

  return (
    <Modal title={`${month}월 연간 일정`} onClose={onClose} width={400}>
      {items.length === 0 ? <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 12 }}>아직 등록된 일정이 없습니다.</div> : (
        <div style={{ marginBottom: 12 }}>
          {items.map((s) => (
            <div key={s.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '7px 10px', border: '1px solid #f1f5f9', borderRadius: 8, marginBottom: 6, fontSize: 13 }}>
              {editId === s.id ? (
                <>
                  <input
                    style={{ ...field, marginBottom: 0, flex: 1, minWidth: 0, padding: '5px 8px' }} value={editText} autoFocus
                    onChange={(e) => setEditText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return
                      if (e.key === 'Enter') save(s)
                      else if (e.key === 'Escape') { e.stopPropagation(); cancelEdit() }
                    }}
                  />
                  <span style={{ display: 'flex', gap: 10, flexShrink: 0 }}>
                    <button style={linkBtn} onClick={() => save(s)} disabled={busy || !editText.trim()}>저장</button>
                    <button style={{ ...linkBtn, color: '#64748b' }} onClick={cancelEdit} disabled={busy}>취소</button>
                  </span>
                </>
              ) : (
                <>
                  <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.title}</span>
                  <span style={{ display: 'flex', gap: 10, flexShrink: 0 }}>
                    <button style={linkBtn} onClick={() => startEdit(s)} disabled={busy}>수정</button>
                    <button style={{ ...linkBtn, color: '#dc2626' }} onClick={() => remove(s)} disabled={busy}>삭제</button>
                  </span>
                </>
              )}
            </div>
          ))}
        </div>
      )}
      <label style={lbl}>일정 추가</label>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          style={{ ...field, marginBottom: 0 }} value={text} onChange={(e) => setText(e.target.value)} autoFocus={!editId}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) add() }}
          placeholder={month === 1 ? '예: 시무식' : '예: 정기평가'}
        />
        <button style={{ ...btnPrimary, flexShrink: 0 }} onClick={add} disabled={busy || !text.trim()}>추가</button>
      </div>
      {err && <div style={{ fontSize: 12, color: R, marginTop: 10 }}>{err}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
        <button style={btnGhost} onClick={onClose}>닫기</button>
      </div>
    </Modal>
  )
}

// ═══ 왼쪽 ③: 미니 달력 (입사·퇴사·행사만) ═══
const CAL_CATS = ['입사', '퇴사', '행사']
const CAL_CFG = { 입사: AUTO_CFG.입사, 퇴사: AUTO_CFG.퇴사, 행사: CATEGORY_CFG.행사 }
const pad2 = (v) => String(v).padStart(2, '0')

function MiniCalendar({ list, autoItems }) {
  const navigate = useNavigate()
  const now = new Date()
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() })
  const [picked, setPicked] = useState(null)
  const today = todayStr()

  // 날짜별 이벤트 (행사는 기간 일정이면 기간 내 모든 날에 표시)
  const byDay = useMemo(() => {
    const map = {}
    const push = (d, e) => { (map[d] = map[d] || []).push(e) }
    ;[...autoItems, ...(list || []).filter((s) => s.category === '행사')].forEach((s) => {
      if (!s.end_date || s.end_date <= s.start_date) return push(s.start_date, s)
      const d = new Date(`${s.start_date}T00:00:00`)
      const end = new Date(`${s.end_date}T00:00:00`)
      for (let i = 0; d <= end && i < 62; i += 1, d.setDate(d.getDate() + 1)) {
        push(`${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`, s)
      }
    })
    return map
  }, [list, autoItems])

  const first = new Date(ym.y, ym.m, 1)
  const daysInMonth = new Date(ym.y, ym.m + 1, 0).getDate()
  const cells = [...Array(first.getDay()).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)]
  while (cells.length % 7) cells.push(null)
  const move = (delta) => { setPicked(null); setYm(({ y, m }) => { const d = new Date(y, m + delta, 1); return { y: d.getFullYear(), m: d.getMonth() } }) }
  const keyOf = (day) => `${ym.y}-${pad2(ym.m + 1)}-${pad2(day)}`
  const pickedItems = picked ? byDay[picked] || [] : []

  const navBtn = { ...linkBtn, fontSize: 14, padding: '0 6px', color: '#475569' }
  return (
    <div style={crd}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div style={cardTitle}>📅 입·퇴사 / 행사 달력</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button style={navBtn} onClick={() => move(-1)}>‹</button>
          <span style={{ fontSize: 13, fontWeight: 700, minWidth: 84, textAlign: 'center' }}>{ym.y}년 {ym.m + 1}월</span>
          <button style={navBtn} onClick={() => move(1)}>›</button>
          <button style={{ ...linkBtn, marginLeft: 6, fontSize: 11 }} onClick={() => { setPicked(null); setYm({ y: now.getFullYear(), m: now.getMonth() }) }}>오늘</button>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 10, marginBottom: 8 }}>
        {CAL_CATS.map((c) => (
          <span key={c} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: '#64748b' }}>
            <span style={{ width: 8, height: 8, borderRadius: 4, background: CAL_CFG[c].c }} />{c}
          </span>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 2 }}>
        {['일', '월', '화', '수', '목', '금', '토'].map((d, i) => (
          <div key={d} style={{ textAlign: 'center', fontSize: 11, fontWeight: 600, color: i === 0 ? R : i === 6 ? B : '#94a3b8', padding: '2px 0 4px' }}>{d}</div>
        ))}
        {cells.map((day, i) => {
          if (!day) return <div key={`e${i}`} />
          const key = keyOf(day)
          const evs = byDay[key] || []
          const isToday = key === today
          const isPicked = key === picked
          const dow = i % 7
          return (
            <div
              key={key} onClick={() => evs.length && setPicked(isPicked ? null : key)}
              title={evs.map((e) => e.title).join('\n') || undefined}
              style={{
                minHeight: 52, padding: '3px 4px', borderRadius: 6, cursor: evs.length ? 'pointer' : 'default', overflow: 'hidden',
                background: isPicked ? '#fff7ed' : evs.length ? '#f8fafc' : '#fff', border: `1px solid ${isPicked ? O : isToday ? '#fdba74' : 'transparent'}`,
              }}
            >
              <div style={{ fontSize: 11, fontWeight: isToday ? 800 : 500, color: isToday ? O : dow === 0 ? R : dow === 6 ? B : '#334155' }}>{day}</div>
              {evs.slice(0, 2).map((e) => {
                const c = CAL_CFG[e.category]
                return (
                  <div key={e.id} style={{ fontSize: 10, lineHeight: '14px', marginTop: 1, padding: '0 3px', borderRadius: 3, color: c.c, background: c.bg, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {e.auto ? e.name : e.title}
                  </div>
                )
              })}
              {evs.length > 2 && <div style={{ fontSize: 10, color: '#94a3b8' }}>+{evs.length - 2}</div>}
            </div>
          )
        })}
      </div>
      {picked && (
        <div style={{ marginTop: 10, borderTop: '1px solid #f1f5f9', paddingTop: 10 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#64748b', marginBottom: 6 }}>{Number(picked.slice(5, 7))}/{Number(picked.slice(8, 10))}</div>
          {pickedItems.map((e) => {
            const c = CAL_CFG[e.category]
            return (
              <div key={e.id} onClick={() => e.auto && navigate('/hire-resign')} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', fontSize: 12, cursor: e.auto ? 'pointer' : 'default' }}>
                <Bd color={c.c} bg={c.bg}>{e.category}</Bd>
                <span style={{ fontWeight: 600 }}>{e.title}</span>
                {e.memo && <span style={{ color: '#94a3b8', fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.memo}</span>}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ═══ 오른쪽 ①: 바로가기 (flex · 아마란스) ═══
function LinksCard() {
  const [links, setLinks] = useState(null)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(null)
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    supabase.from('portal_links').select('*').order('sort_order').then(({ data, error: err }) => {
      if (err) setError(err)
      else { setError(null); setLinks(data || []) }
    })
  }, [refresh])

  return (
    <div style={crd}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div style={cardTitle}>🔗 바로가기</div>
        {!error && <button style={linkBtn} onClick={() => setEditing({})}>+ 추가</button>}
      </div>
      {isMissingTable(error) ? <MigrationNotice />
        : error ? <div style={{ fontSize: 12, color: R }}>불러오지 못했습니다: {error.message}</div>
        : !links ? <Loading />
        : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10 }}>
            {links.map((l) => (
              <div key={l.id} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '12px 14px', position: 'relative' }}>
                <button style={{ ...linkBtn, position: 'absolute', top: 8, right: 10, fontSize: 11 }} onClick={() => setEditing(l)} title="주소 수정">✎</button>
                {l.url ? (
                  <a href={l.url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 15, fontWeight: 800, color: O, textDecoration: 'none' }}>{l.label} ↗</a>
                ) : (
                  <span style={{ fontSize: 15, fontWeight: 800, color: '#94a3b8' }}>{l.label}</span>
                )}
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>
                  {l.url ? (l.description || l.url) : <button style={{ ...linkBtn, color: B, fontSize: 11 }} onClick={() => setEditing(l)}>주소를 입력해 주세요</button>}
                </div>
              </div>
            ))}
          </div>
        )}
      {editing && <LinkModal row={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setRefresh((k) => k + 1) }} />}
    </div>
  )
}

function LinkModal({ row, onClose, onSaved }) {
  const isNew = !row.id
  const [form, setForm] = useState({ label: row.label || '', url: row.url || '', description: row.description || '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const save = async () => {
    if (!form.label.trim()) return setErr('이름을 입력해 주세요')
    let url = form.url.trim()
    if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`
    setBusy(true); setErr(null)
    const payload = { label: form.label.trim(), url: url || null, description: form.description.trim() || null }
    const { error } = isNew
      ? await supabase.from('portal_links').insert({ ...payload, sort_order: 99 })
      : await supabase.from('portal_links').update(payload).eq('id', row.id)
    setBusy(false)
    if (error) setErr(error.message); else onSaved()
  }
  const remove = async () => {
    if (!window.confirm(`"${row.label}" 바로가기를 삭제할까요?`)) return
    const { error } = await supabase.from('portal_links').delete().eq('id', row.id)
    if (error) setErr(error.message); else onSaved()
  }

  return (
    <Modal title={isNew ? '바로가기 추가' : '바로가기 수정'} onClose={onClose}>
      <label style={lbl}>이름 *</label>
      <input style={field} value={form.label} onChange={set('label')} placeholder="예: 아마란스" />
      <label style={lbl}>주소 (URL)</label>
      <input style={field} value={form.url} onChange={set('url')} placeholder="예: https://gw.회사도메인.co.kr" />
      <label style={lbl}>설명</label>
      <input style={field} value={form.description} onChange={set('description')} placeholder="예: 그룹웨어 (전자결재·메일)" />
      {err && <div style={{ fontSize: 12, color: R, marginBottom: 10 }}>{err}</div>}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
        {!isNew ? <button style={btnDanger} onClick={remove} disabled={busy}>삭제</button> : <span />}
        <div style={{ display: 'flex', gap: 8 }}>
          <button style={btnGhost} onClick={onClose}>취소</button>
          <button style={btnPrimary} onClick={save} disabled={busy}>{busy ? '저장 중…' : '저장'}</button>
        </div>
      </div>
    </Modal>
  )
}

// ═══ 오른쪽 ②: 승진시스템 업데이트 내역 (GitHub main 브랜치 커밋에서 자동으로 가져옴) ═══
function UpdatesCard() {
  const [items, setItems] = useState(null)
  const [error, setError] = useState(null)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    fetch(`https://api.github.com/repos/${REPO}/commits?sha=main&per_page=40`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`GitHub 응답 ${r.status}`))))
      .then((data) => {
        setItems(data
          .map((c) => ({ sha: c.sha, date: (c.commit.committer?.date || c.commit.author?.date || '').slice(0, 10), msg: c.commit.message.split('\n')[0] }))
          .filter((c) => !HIDDEN_COMMIT.test(c.msg))
          .map((c) => ({ ...c, msg: c.msg.replace(/\s*\(#\d+\)\s*$/, '') })))
      })
      .catch(setError)
  }, [])

  const shown = items ? (expanded ? items : items.slice(0, 6)) : []
  return (
    <div style={crd}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div style={cardTitle}>🛠️ 승진시스템 업데이트 내역</div>
        {items && items.length > 6 && <button style={linkBtn} onClick={() => setExpanded((v) => !v)}>{expanded ? '접기' : `더보기 (${items.length})`}</button>}
      </div>
      {error ? <div style={{ fontSize: 12, color: '#94a3b8' }}>업데이트 내역을 불러오지 못했습니다 ({error.message}). 잠시 후 새로고침해 주세요.</div>
        : !items ? <Loading />
        : (
          <div style={{ maxHeight: expanded ? 360 : 'none', overflowY: expanded ? 'auto' : 'visible' }}>
            {shown.map((c) => (
              <div key={c.sha} style={{ display: 'flex', gap: 10, padding: '7px 0', borderBottom: '1px solid #f1f5f9', fontSize: 12 }}>
                <span style={{ color: '#94a3b8', width: 72, flexShrink: 0 }}>{c.date}</span>
                <span style={{ color: '#334155' }}>{c.msg}</span>
              </div>
            ))}
          </div>
        )}
    </div>
  )
}

// ═══ 오른쪽 ③: 인사발령사항 (발령 탭의 최근 발령) ═══
function TransfersCard() {
  const navigate = useNavigate()
  const [list, setList] = useState(null)
  const [error, setError] = useState(null)

  const [draftCount, setDraftCount] = useState(0)
  useEffect(() => {
    // 캡처에서 읽어 둔 임시 발령(입력 대기) 건수 — 테이블이 없으면(마이그레이션 전) 조용히 0
    supabase.from('hr_order_drafts').select('id', { count: 'exact', head: true }).eq('status', '임시')
      .then(({ count, error: err }) => setDraftCount(err ? 0 : count || 0))
  }, [])

  useEffect(() => {
    supabase.from('transfers').select('id, name, type, from_value, to_value, rank, effective_date, status')
      .neq('status', '반려').order('effective_date', { ascending: false }).limit(8)
      .then(({ data, error: err }) => (err ? setError(err) : setList(data || [])))
  }, [])

  const today = todayStr()
  return (
    <div style={crd}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div style={cardTitle}>📌 인사발령사항</div>
        <button style={linkBtn} onClick={() => navigate('/transfer')}>전체 보기 →</button>
      </div>
      {draftCount > 0 && (
        <div onClick={() => navigate('/transfer')} style={{ cursor: 'pointer', fontSize: 12, fontWeight: 600, color: O, background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 8, padding: '8px 12px', marginBottom: 8 }}>
          📝 입력 대기 중인 임시 발령 {draftCount}건 — 눌러서 입력하기 →
        </div>
      )}
      {error ? <div style={{ fontSize: 12, color: R }}>불러오지 못했습니다: {error.message}</div>
        : !list ? <Loading />
        : list.length === 0 ? <EmptyState label="최근 발령이 없습니다" />
        : list.map((t) => {
          const tp = TRANSFER_TYPE_CFG[t.type] || TRANSFER_TYPE_CFG.부서이동
          return (
            <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid #f1f5f9', fontSize: 12 }}>
              <span style={{ color: t.effective_date > today ? B : '#94a3b8', width: 72, flexShrink: 0 }}>{t.effective_date}</span>
              <Bd color={tp.c} bg={tp.bg}>{t.type}</Bd>
              <span style={{ fontWeight: 600, flexShrink: 0 }}>{t.name}{t.rank && <span style={{ color: '#94a3b8', fontWeight: 400 }}> {t.rank}</span>}</span>
              <span style={{ color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }} title={`${t.from_value} → ${t.to_value}`}>
                {t.from_value} → <b style={{ color: '#334155' }}>{t.to_value}</b>
              </span>
              {t.status === '승인대기' && <Bd color={Y} bg="#fef9c3">승인대기</Bd>}
            </div>
          )
        })}
    </div>
  )
}

export default function Home() {
  const sched = useScheduleData()
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.1fr) minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
      <div>
        <ScheduleCard list={sched.list} autoItems={sched.autoItems} error={sched.error} reload={sched.reload} />
        <FlowCard flow={sched.flow} error={sched.error} reload={sched.reload} />
        <MiniCalendar list={sched.list} autoItems={sched.autoItems} />
      </div>
      <div>
        <LinksCard />
        <UpdatesCard />
        <TransfersCard />
      </div>
    </div>
  )
}
