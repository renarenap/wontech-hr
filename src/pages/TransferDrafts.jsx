import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { O, R, B, G } from '../lib/constants'
import { DRAFT_TYPES, readOrderImages } from '../lib/hrOrderOcr'
import { Bd, crd, thS, tdS, Modal, field, btnPrimary, btnGhost } from '../components/ui'

// 인사명령 캡처 → (브라우저에서 무료 OCR로 판독, src/lib/hrOrderOcr.js) → 임시 발령(hr_order_drafts)
// 임시 발령의 "입력하기"를 누르면 발령/입사/퇴사 입력창이 내용이 채워진 채로 열림

const TYPE_COLOR = { 입사: [G, '#dcfce7'], 퇴사: [R, '#fee2e2'] }
const isMissingTable = (err) => !!err && (err.code === '42P01' || err.code === 'PGRST205' || /does not exist|schema cache/i.test(err.message || ''))
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)

// 이미 발령 처리된(기 발령) 건 → 직원 데이터는 건드리지 않고 발령 이력(transfers)에만 승인완료로 남김
export async function saveAsHistory(items) {
  const missing = items.find((d) => !isDate(d.effective_date))
  if (missing) return { error: { message: `${missing.name}: 발령일이 있어야 이력으로 남길 수 있어요.` } }
  const names = [...new Set(items.map((d) => d.name.trim()))]
  const { data: emps } = await supabase.from('employees').select('id,name').in('name', names)
  const idOf = (n) => { const m = (emps || []).filter((e) => e.name === n); return m.length === 1 ? m[0].id : null }
  return supabase.from('transfers').insert(items.map((d) => ({
    name: d.name.trim(), type: d.type || '기타', rank: d.rank || null,
    from_value: d.from_value || '—', to_value: d.to_value || '—', effective_date: d.effective_date,
    status: '승인완료', employee_id: idOf(d.name.trim()), ...(d.order_no ? { order_no: d.order_no } : {}),
  })))
}

function MigrationNotice() {
  return (
    <div style={{ fontSize: 12, color: '#b45309', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '10px 12px', lineHeight: 1.6 }}>
      ⚠️ 임시 발령을 쓰려면 Supabase SQL Editor에서 <b>2026-12-10_hr_order_drafts.sql</b>을 한 번 실행해야 합니다.
    </div>
  )
}

// ═══ 임시 발령 목록 (발령 화면 상단) ═══
export function OrderDrafts({ onOpen, onHistory }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)

  const load = () => supabase.from('hr_order_drafts').select('*').eq('status', '임시').order('created_at')
    .then(({ data, error: err }) => (err ? setError(err) : setRows(data || [])))
  useEffect(() => { load() }, [])

  if (isMissingTable(error)) return <div style={{ marginBottom: 16 }}><MigrationNotice /></div>
  if (error || !rows || rows.length === 0) return null

  const remove = async (d) => {
    if (!window.confirm(`${d.name} 임시 발령을 지울까요?`)) return
    await supabase.from('hr_order_drafts').delete().eq('id', d.id)
    load()
  }
  const toHistory = async (d) => {
    const { error: err } = await saveAsHistory([d])
    if (err) return window.alert(err.message)
    await supabase.from('hr_order_drafts').update({ status: '반영완료' }).eq('id', d.id)
    load(); onHistory?.()
  }
  const groups = new Map()
  rows.forEach((d) => { const k = d.order_no || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(d) })

  return (
    <div style={{ ...crd, border: `1px solid ${O}`, background: '#fffaf5' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 12 }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>📝 입력 대기 중인 임시 발령</div>
        <span style={{ fontSize: 12, color: O, fontWeight: 700 }}>{rows.length}건</span>
        <span style={{ fontSize: 11, color: '#94a3b8' }}>“입력하기”는 내용이 채워진 입력창을 열고, 이미 처리된 건은 “이력만 저장”으로 발령 이력에만 남겨요.</span>
      </div>
      {[...groups.entries()].map(([no, items]) => (
        <div key={no || '__none__'} style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#64748b', marginBottom: 4 }}>
            {no ? `인사명령 ${no}` : '호수 미확인'}{items[0].order_date ? ` · ${items[0].order_date}` : ''}
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff', borderRadius: 8 }}>
            <tbody>
              {items.map((d) => {
                const [c, bg] = TYPE_COLOR[d.type] || [B, '#e0f2fe']
                return (
                  <tr key={d.id}>
                    <td style={{ ...tdS, fontWeight: 600, width: 110 }}>{d.name}{d.rank && <span style={{ color: '#94a3b8', fontWeight: 400 }}> {d.rank}</span>}</td>
                    <td style={{ ...tdS, width: 80 }}><Bd color={c} bg={bg}>{d.type}</Bd></td>
                    <td style={{ ...tdS, color: '#64748b', whiteSpace: 'normal' }}>
                      {d.from_value || d.to_value ? <>{d.from_value || '—'} → <b style={{ color: '#334155' }}>{d.to_value || '—'}</b></> : (d.note || '')}
                    </td>
                    <td style={{ ...tdS, width: 90 }}>{d.effective_date || <span style={{ color: R }}>날짜 없음</span>}</td>
                    <td style={{ ...tdS, width: 210, textAlign: 'right' }}>
                      <button style={{ ...btnPrimary, padding: '5px 10px', fontSize: 11 }} onClick={() => onOpen(d)}>입력하기</button>
                      <button style={{ ...btnGhost, padding: '5px 8px', fontSize: 11, marginLeft: 4 }} title="이미 발령 처리된 건 — 직원 정보는 그대로 두고 발령 이력에만 남김" onClick={() => toHistory(d)}>이력만 저장</button>
                      <button style={{ ...btnGhost, padding: '5px 8px', fontSize: 11, marginLeft: 4 }} onClick={() => remove(d)}>삭제</button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  )
}

// 글자가 작은 캡처는 키우고(판독 정확도↑) 너무 큰 건 줄임. 흰 배경 PNG로 판독.
function fileToPayload(file) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      const long = Math.max(img.width, img.height)
      const scale = long < 1600 ? Math.min(3, 1600 / long) : Math.min(1, 3000 / long)
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(img.width * scale)
      canvas.height = Math.round(img.height * scale)
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)
      canvas.toBlob((blob) => resolve({ preview: canvas.toDataURL('image/jpeg', 0.6), blob }), 'image/png')
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`${file.name || '이미지'}를 읽지 못했습니다`)) }
    img.src = url
  })
}

const emptyRow = (o = {}) => ({ include: true, order_no: o.order_no || '', order_date: o.order_date || '', name: '', rank: '', type: '기타', from_value: '', to_value: '', effective_date: o.order_date || '', note: '' })

// ═══ 캡처 올리기 → 판독 결과 확인 → 임시 발령으로 저장 ═══
export function CaptureModal({ onClose, onSaved }) {
  const [images, setImages] = useState([])
  const [rows, setRows] = useState(null) // 판독 결과 (편집 가능)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [rawText, setRawText] = useState('')
  const [err, setErr] = useState('')

  const addFiles = async (files) => {
    const list = [...files].filter((f) => f.type.startsWith('image/'))
    if (!list.length) return
    try {
      const payloads = await Promise.all(list.map(fileToPayload))
      setImages((prev) => [...prev, ...payloads].slice(0, 10))
      setRows(null)
    } catch (e) { setErr(e.message) }
  }

  // 캡처 후 Ctrl+V로 바로 붙여넣기
  useEffect(() => {
    const onPaste = (e) => { if (e.clipboardData?.files?.length) addFiles(e.clipboardData.files) }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  const analyze = async () => {
    setBusy(true); setErr(''); setProgress('판독 준비 중…')
    try {
      const r = await readOrderImages(images, setProgress)
      setRawText(r.text)
      const head = { order_no: r.order_no, order_date: r.order_date }
      const flat = r.items.map((it) => ({ ...emptyRow(head), ...it, type: DRAFT_TYPES.includes(it.type) ? it.type : '기타' }))
      // 사람별 줄을 못 찾아도 문서에서 읽은 호수·유형·발령일은 채워 둠
      setRows(flat.length ? flat : [{ ...emptyRow(head), type: DRAFT_TYPES.includes(r.doc_type) ? r.doc_type : '기타', effective_date: r.doc_effective || r.order_date || '' }])
      if (!flat.length) setErr('발령 대상자(이름) 줄을 캡처에서 읽지 못해 호수·유형·발령일만 채웠어요. 이름 등은 아래 "읽어낸 글자"를 보고 직접 넣어 주세요.')
    } catch (e) {
      setErr(`판독하지 못했습니다: ${e.message || e}. 인터넷 연결을 확인하고 다시 시도해 주세요.`)
    }
    setBusy(false); setProgress('')
  }

  const setRow = (i, k, v) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)))

  const save = async () => {
    const picked = rows.filter((r) => r.include && r.name.trim())
    if (!picked.length) return setErr('저장할 항목을 하나 이상 선택해 주세요.')
    setBusy(true); setErr('')
    const done = picked.filter((r) => r.history)
    if (done.length) {
      const { error: hErr } = await saveAsHistory(done)
      if (hErr) { setBusy(false); return setErr(`기 발령 이력 저장 실패: ${hErr.message}`) }
    }
    const { error } = await supabase.from('hr_order_drafts').insert(picked.map(({ include, history, ...r }) => ({
      ...r, name: r.name.trim(), status: history ? '반영완료' : '임시',
      order_no: r.order_no || null, order_date: r.order_date || null, rank: r.rank || null,
      from_value: r.from_value || null, to_value: r.to_value || null, effective_date: r.effective_date || null, note: r.note || null,
    })))
    setBusy(false)
    if (error) setErr(isMissingTable(error) ? 'hr_order_drafts 테이블이 없습니다 — 2026-12-10_hr_order_drafts.sql을 먼저 실행해 주세요.' : error.message)
    else onSaved()
  }

  const cell = { ...field, marginBottom: 0, padding: '5px 7px', fontSize: 12 }
  return (
    <Modal title="📷 인사명령 캡처 분석" onClose={onClose} width={rows ? 1100 : 560}>
      {!rows ? (
        <>
          <label
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files) }}
            style={{ display: 'block', border: '2px dashed #cbd5e1', borderRadius: 10, padding: '28px 16px', textAlign: 'center', cursor: 'pointer', color: '#64748b', fontSize: 13, marginBottom: 12 }}
          >
            캡처 이미지를 끌어다 놓거나 <b style={{ color: O }}>눌러서 선택</b>하세요<br />
            <span style={{ fontSize: 11, color: '#94a3b8' }}>캡처 후 이 창에서 Ctrl+V로 붙여넣어도 됩니다 · 여러 장 가능(최대 10장)</span>
            <input type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
          </label>
          {images.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              {images.map((img, i) => (
                <div key={i} style={{ position: 'relative' }}>
                  <img src={img.preview} alt="" style={{ height: 90, borderRadius: 6, border: '1px solid var(--border)' }} />
                  <button onClick={() => setImages((p) => p.filter((_, j) => j !== i))} style={{ position: 'absolute', top: 2, right: 2, background: 'rgba(15,23,42,.6)', color: '#fff', border: 'none', borderRadius: 10, width: 20, height: 20, cursor: 'pointer', fontSize: 11 }}>✕</button>
                </div>
              ))}
            </div>
          )}
          {err && <div style={{ fontSize: 12, color: R, marginBottom: 10, whiteSpace: 'pre-wrap' }}>{err}</div>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button style={btnGhost} onClick={onClose}>취소</button>
            <button style={btnPrimary} onClick={analyze} disabled={busy || !images.length}>{busy ? (progress || '판독 중…') : '판독하기'}</button>
          </div>
        </>
      ) : (
        <>
          <div style={{ fontSize: 12, color: '#64748b', marginBottom: 10 }}>자동 판독은 틀릴 수 있어요. 아래 <b>읽어낸 글자</b>와 비교해 틀린 칸은 고치고, 빠진 사람은 <b>+ 줄 추가</b>로 넣어 주세요. 체크한 항목만 <b>임시 발령</b>으로 저장되고, <b>기 발령</b>에 체크한 건 입력 대기 없이 <b>발령 이력</b>에만 남습니다.</div>
          <div style={{ overflowX: 'auto', marginBottom: 12 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>{['', '기 발령', '호수', '이름', '직급', '유형', '변경 전', '변경 후', '발령일', '메모'].map((h) => <th key={h} style={thS}>{h}</th>)}</tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} style={{ opacity: r.include ? 1 : 0.4 }}>
                    <td style={tdS}><input type="checkbox" checked={r.include} onChange={(e) => setRow(i, 'include', e.target.checked)} /></td>
                    <td style={{ ...tdS, textAlign: 'center' }} title="이미 발령 처리된 건 — 입력 대기 없이 발령 이력에만 남김"><input type="checkbox" checked={!!r.history} onChange={(e) => setRow(i, 'history', e.target.checked)} /></td>
                    <td style={tdS}><input style={{ ...cell, width: 90 }} value={r.order_no} onChange={(e) => setRow(i, 'order_no', e.target.value)} /></td>
                    <td style={tdS}><input style={{ ...cell, width: 70 }} value={r.name} onChange={(e) => setRow(i, 'name', e.target.value)} /></td>
                    <td style={tdS}><input style={{ ...cell, width: 80 }} value={r.rank} onChange={(e) => setRow(i, 'rank', e.target.value)} /></td>
                    <td style={tdS}>
                      <select style={{ ...cell, width: 90 }} value={r.type} onChange={(e) => setRow(i, 'type', e.target.value)}>
                        {DRAFT_TYPES.map((t) => <option key={t}>{t}</option>)}
                      </select>
                    </td>
                    <td style={tdS}><input style={{ ...cell, width: 170 }} value={r.from_value} onChange={(e) => setRow(i, 'from_value', e.target.value)} /></td>
                    <td style={tdS}><input style={{ ...cell, width: 170 }} value={r.to_value} onChange={(e) => setRow(i, 'to_value', e.target.value)} /></td>
                    <td style={tdS}><input style={{ ...cell, width: 130 }} type="date" value={r.effective_date} onChange={(e) => setRow(i, 'effective_date', e.target.value)} /></td>
                    <td style={tdS}><input style={{ ...cell, width: 140 }} value={r.note} onChange={(e) => setRow(i, 'note', e.target.value)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button style={{ ...btnGhost, padding: '5px 10px', fontSize: 12, marginBottom: 12 }} onClick={() => setRows((rs) => [...rs, emptyRow(rs[0])])}>+ 줄 추가</button>
          {rawText && (
            <details open={rows.every((r) => !r.name)} style={{ marginBottom: 12 }}>
              <summary style={{ fontSize: 12, color: '#64748b', cursor: 'pointer' }}>읽어낸 글자 보기 (복사 가능)</summary>
              <textarea readOnly value={rawText} style={{ ...field, width: '100%', height: 180, fontSize: 12, fontFamily: 'inherit', marginTop: 6 }} />
            </details>
          )}
          {err && <div style={{ fontSize: 12, color: R, marginBottom: 10 }}>{err}</div>}
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <button style={btnGhost} onClick={() => setRows(null)}>← 캡처 다시 고르기</button>
            <div style={{ display: 'flex', gap: 8 }}>
              <button style={btnGhost} onClick={onClose}>취소</button>
              <button style={btnPrimary} onClick={save} disabled={busy}>{busy ? '저장 중…' : (() => { const p = rows.filter((r) => r.include); const h = p.filter((r) => r.history).length; return h ? `임시 ${p.length - h}건 · 이력 ${h}건 저장` : `임시 발령 ${p.length}건 저장` })()}</button>
            </div>
          </div>
        </>
      )}
    </Modal>
  )
}
