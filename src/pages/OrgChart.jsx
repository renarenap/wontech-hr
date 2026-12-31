import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useAuth } from '../lib/auth'
import { P, G, B, Y, O, ORG_LEVEL_LABEL, OFFICE_RANKS, RESEARCH_RANKS, EXEC_RANKS, EXEC_CANDIDATE_RANKS, baseRank, headLevelOf, concurrentPostsOf } from '../lib/constants'
import { isOnLeaveNow } from '../lib/promotion'
import { Bd, KpiRow, LocationBadges, crd, thS, tdS, inp, Loading, ErrorBox, EmptyState, Modal, field, label as lbl, btnPrimary, btnGhost } from '../components/ui'

// ═══ 조직도 — 부문 → 본부 → 팀 ═══
// 조직도를 따로 저장하는 테이블은 없고, employees의 division/dept/team 값을 모아서 트리를 만듦.
// 그래서 "조직 편집"도 결국 해당 조직 소속 직원들의 division/dept/team을 한꺼번에 고치는 것 —
// 직원이 0명인 조직은 트리에 안 나옴(그 조직 소속 직원이 생기면 자동으로 나타남)
const LEVELS = ['division', 'dept', 'team']
const EMPTY_LABEL = { division: '(부문 미지정)', dept: '(본부 없음)', team: '(팀 없음)' }
const LEVEL_COLOR = { division: P, dept: B, team: G }

const norm = (v) => (typeof v === 'string' ? v.trim() : v) || null
const keyOf = (path) => JSON.stringify(path)
const nameOf = (level, v) => v ?? EMPTY_LABEL[level]
// 부문 없이 바로 있는 본부는 경로가 [null, 본부]라서 앞의 빈 부문 칸은 빼고 보여줌
const pathStr = (path) => LEVELS.slice(0, path.length).map((l, i) => nameOf(l, path[i])).filter((_, i) => !(i === 0 && path[0] === null && path.length > 1)).join(' › ')

// 직급 높은 순 — 임원 → 부장…사원 / 수석…연구원
const RANK_ORDER = [...[...EXEC_RANKS].reverse(), ...[...OFFICE_RANKS].reverse(), ...[...RESEARCH_RANKS].reverse()]
const rankIdx = (r) => { const i = RANK_ORDER.indexOf(baseRank(r)); return i < 0 ? 999 : i }
const byKo = (a, b) => (a.name === null) - (b.name === null) || (a.name || '').localeCompare(b.name || '', 'ko')

// 조직장 — 직책(role)에 부문장/본부장/팀장 등이 지정된 사람이 한 명이라도 있으면 그 지정만 사용.
// 아직 아무도 지정 안 됐으면 자동 추정: 부문/본부에만 소속되고 하위(본부/팀)는 비어 있는 임원·부장·수석연구원을
// 그 조직의 장으로 봄. 단 그 조직에 장 말고 다른 사람이 있을 때만 — "임원"·"감사실"처럼 직속 인원만 있으면 그냥 소속 직원
const HEAD_RANKS = [...EXEC_RANKS, ...EXEC_CANDIDATE_RANKS]
const headLabel = (level) => `${ORG_LEVEL_LABEL[level]}장`
const headTitle = (h, level) => (h.role && h.role !== '팀원' ? h.role : headLabel(level))

// 직원 배열 → 트리 노드 { level, name, path, members, heads, children }
function buildTree(emps) {
  // 겸직으로 맡은 조직장(예: 본 소속은 본부장, 겸직으로 다른 부문의 부문장대행)도 그 조직의 장으로 표시.
  // 겸직 소속·직책을 덮어쓴 사본이라 그 조직 명단(members)에는 안 들어가고 장 표시에만 쓰임
  const postHeads = emps.flatMap((e) => concurrentPostsOf(e)
    .map((p) => ({ ...e, division: norm(p.division), dept: norm(p.dept), team: norm(p.team), role: p.role, viaPost: true }))
    .filter((h) => headLevelOf(h)))
  const explicit = postHeads.length > 0 || emps.some((e) => headLevelOf(e))
  const build = (list, depth, prefix) => {
    const level = LEVELS[depth]
    const groups = new Map()
    list.forEach((e) => {
      const v = e[level]
      if (!groups.has(v)) groups.set(v, [])
      groups.get(v).push(e)
    })
    return [...groups.entries()].map(([name, members]) => {
      const path = [...prefix, name]
      const lower = LEVELS.slice(depth + 1)
      let heads = []
      if (explicit) {
        if (name !== null) {
          const viaPost = postHeads.filter((h) => headLevelOf(h) === level && path.every((v, i) => h[LEVELS[i]] === v))
          heads = [...members.filter((m) => headLevelOf(m) === level), ...viaPost].sort((a, b) => rankIdx(a.rank) - rankIdx(b.rank))
        }
      } else if (name !== null && lower.length) {
        const cand = members.filter((m) => lower.every((l) => m[l] === null) && HEAD_RANKS.includes(baseRank(m.rank)))
        if (cand.length && cand.length < members.length) heads = cand.sort((a, b) => rankIdx(a.rank) - rankIdx(b.rank))
      }
      // 장은 하위 "(본부 없음)/(팀 없음)" 칸으로 내려보내지 않음.
      // 하위 단계(본부·팀)가 전부 비어 있는 사람(주로 임원)도 "(팀 없음)" 칸을 만들지 않고 이 조직 직속(direct)으로 둠
      const rest = members.filter((m) => !heads.includes(m))
      const direct = lower.length ? rest.filter((m) => lower.every((l) => m[l] === null)) : []
      const below = rest.filter((m) => !direct.includes(m))
      const node = { level, name, path, members, heads, direct: below.length ? direct.sort((a, b) => rankIdx(a.rank) - rankIdx(b.rank)) : [], children: [] }
      if (lower.length && below.length) node.children = build(below, depth + 1, path)
      return node
    }).sort(byKo)
  }
  // 부문 없이 바로 본부에 속한 사람(예: 고객만족본부)은 "(부문 미지정)"으로 묶지 않고 본부를 맨 위 단계에 바로 둠.
  // 부문도 본부도 없는 사람만 "(부문 미지정)"에 남음
  const standalone = emps.filter((e) => e.division === null && e.dept !== null)
  const rest = emps.filter((e) => !standalone.includes(e))
  const top = build(rest, 0, [])
  return [...top.filter((n) => n.name !== null), ...(standalone.length ? build(standalone, 1, [null]) : []), ...top.filter((n) => n.name === null)]
}

function flatten(nodes, out = []) {
  nodes.forEach((n) => { out.push(n); flatten(n.children, out) })
  return out
}

export default function OrgChart() {
  const { isAdmin } = useAuth()
  const [allEmps, setEmps] = useState(null) // 휴직자 포함 전체 — 조직 편집(소속 일괄 변경)은 항상 이걸 기준으로
  const [showLeave, setShowLeave] = useState(false)
  const [error, setError] = useState(null)
  const [open, setOpen] = useState(() => new Set())
  const [selKey, setSelKey] = useState(null)
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState(null)
  const [showDiagram, setShowDiagram] = useState(true)
  const detailRef = useRef(null)
  // 조직도 기록(아카이브) — snapshots: 목록(null=로딩, false=테이블 없음), viewSnap: 지금 보고 있는 기록(null=현재 조직도)
  const [snapshots, setSnapshots] = useState(null)
  const [viewSnap, setViewSnap] = useState(null)
  const [snapModal, setSnapModal] = useState(false)

  const load = async () => {
    const { data, error } = await supabase.from('employees').select('*')
    if (error) { setError(error); return }
    setEmps((data || []).map((e) => ({ ...e, division: norm(e.division), dept: norm(e.dept), team: norm(e.team) })))
  }
  const loadSnapshots = async () => {
    const { data, error: err } = await supabase.from('org_snapshots').select('id, snapshot_date, title, memo, created_at').order('snapshot_date', { ascending: false }).order('created_at', { ascending: false })
    setSnapshots(err ? false : data || [])
  }
  useEffect(() => { load(); loadSnapshots() }, [])

  const openSnapshot = async (id) => {
    if (!id) { setViewSnap(null); setSelKey(null); return }
    const { data, error: err } = await supabase.from('org_snapshots').select('*').eq('id', id).single()
    if (err) { window.alert(`기록을 불러오지 못했어요: ${err.message}`); return }
    setViewSnap({ ...data, employees: (data.employees || []).map((e) => ({ ...e, division: norm(e.division), dept: norm(e.dept), team: norm(e.team) })) })
    setSelKey(null)
  }
  const deleteSnapshot = async () => {
    if (!viewSnap || !window.confirm(`"${viewSnap.title}" 기록을 지울까요? 지운 기록은 되돌릴 수 없어요.`)) return
    const { error: err } = await supabase.from('org_snapshots').delete().eq('id', viewSnap.id)
    if (err) { window.alert(`지우지 못했어요: ${err.message}`); return }
    setViewSnap(null)
    await loadSnapshots()
  }

  // 휴직자는 기본으로 숨기고 '휴직자 보기'를 켤 때만 조직도에 포함 (휴직이 끝나면 자동으로 다시 보임)
  // 기록을 보고 있을 땐 그 기록의 직원 명단으로 트리를 만듦 (휴직 여부도 기록할 때 상태 그대로)
  const baseEmps = viewSnap ? viewSnap.employees : allEmps
  const onLeave = viewSnap ? (e) => !!e.on_leave : isOnLeaveNow
  const leaveCount = useMemo(() => (baseEmps ? baseEmps.filter(onLeave).length : 0), [baseEmps]) // eslint-disable-line react-hooks/exhaustive-deps
  const emps = useMemo(() => (baseEmps && !showLeave ? baseEmps.filter((e) => !onLeave(e)) : baseEmps), [baseEmps, showLeave]) // eslint-disable-line react-hooks/exhaustive-deps
  const canEdit = isAdmin && !viewSnap
  const tree = useMemo(() => (emps ? buildTree(emps) : []), [emps])
  const allNodes = useMemo(() => flatten(tree), [tree])
  const nodeByKey = useMemo(() => new Map(allNodes.map((n) => [keyOf(n.path), n])), [allNodes])
  const selected = selKey ? nodeByKey.get(selKey) : null

  // 검색: 조직 이름이나 직원 이름이 맞는 노드 + 그 조상만 남김
  const query = q.trim().toLowerCase()
  const visibleKeys = useMemo(() => {
    if (!query) return null
    const keys = new Set()
    allNodes.forEach((n) => {
      const hit = (n.name || '').toLowerCase().includes(query)
        || ((n.children.length === 0 ? n.members : n.direct).some((m) => (m.name || '').toLowerCase().includes(query)))
      if (hit) for (let i = 1; i <= n.path.length; i++) keys.add(keyOf(n.path.slice(0, i)))
    })
    return keys
  }, [allNodes, query])

  if (error) return <ErrorBox error={error} />
  if (!emps) return <Loading />

  const count = (level) => new Set(emps.filter((e) => e[level] !== null).map((e) => keyOf(LEVELS.slice(0, LEVELS.indexOf(level) + 1).map((l) => e[l])))).size
  const unassigned = emps.filter((e) => e.division === null && e.dept === null).length

  // 다이어그램에서 고르면 트리에서도 그 조직이 보이게 상위를 펼치고, 아래 명단 카드로 스크롤
  const selectFromDiagram = (path) => {
    setSelKey(keyOf(path))
    setOpen((s) => { const n = new Set(s); for (let i = 1; i < path.length; i++) n.add(keyOf(path.slice(0, i))); return n })
    setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 0)
  }

  // 조직장 지정/해제 — 직책(role)을 부문장/본부장/팀장 ↔ 팀원으로 바꿈
  const setHead = async (m, level, on) => {
    const role = on ? headLabel(level) : '팀원'
    const msg = on ? `${m.name}님을 ${role}으로 지정할까요?` : `${m.name}님의 ${m.role || '조직장'} 지정을 해제할까요? (직책이 '팀원'으로 바뀝니다)`
    if (!window.confirm(msg)) return
    const { error: err } = await supabase.from('employees').update({ role }).eq('id', m.id)
    if (err) { window.alert(`저장하지 못했어요: ${err.message}`); return }
    await load()
  }

  const toggle = (k) => setOpen((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n })
  const setAll = (on) => setOpen(on ? new Set(allNodes.filter((n) => n.children.length).map((n) => keyOf(n.path))) : new Set())

  const renderNode = (n, depth) => {
    const k = keyOf(n.path)
    if (visibleKeys && !visibleKeys.has(k)) return null
    const isOpen = !!visibleKeys || open.has(k)
    const isSel = selKey === k
    return (
      <div key={k}>
        <div
          onClick={() => setSelKey(k)}
          style={{
            display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', paddingLeft: 10 + depth * 22, borderRadius: 8,
            cursor: 'pointer', background: isSel ? '#fff7ed' : 'transparent', marginBottom: 2,
          }}
        >
          <span
            onClick={(ev) => { ev.stopPropagation(); if (n.children.length) toggle(k) }}
            style={{ width: 14, color: '#94a3b8', fontSize: 10, textAlign: 'center', flexShrink: 0 }}
          >{n.children.length ? (isOpen ? '▼' : '▶') : '·'}</span>
          <span style={{ fontSize: 10, fontWeight: 700, color: LEVEL_COLOR[n.level], flexShrink: 0 }}>{ORG_LEVEL_LABEL[n.level]}</span>
          <span style={{ fontSize: 13, fontWeight: isSel ? 700 : 600, color: n.name === null ? '#94a3b8' : isSel ? O : 'var(--text)' }}>{nameOf(n.level, n.name)}</span>
          {n.heads.length > 0 && <HeadText heads={n.heads} level={n.level} />}
          <span style={{ marginLeft: 'auto', fontSize: 11, color: '#94a3b8', flexShrink: 0 }}>{n.members.length}명</span>
        </div>
        {isOpen && n.children.map((c) => renderNode(c, depth + 1))}
        {isOpen && n.direct.length > 0 && (
          <div
            onClick={() => setSelKey(k)}
            style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 10px', paddingLeft: 10 + (depth + 1) * 22, cursor: 'pointer', marginBottom: 2 }}
          >
            <span style={{ width: 14, flexShrink: 0, color: '#cbd5e1', fontSize: 10, textAlign: 'center' }}>·</span>
            <span style={{ fontSize: 10, fontWeight: 700, color: '#94a3b8', flexShrink: 0 }}>직속</span>
            <span style={{ fontSize: 12, color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{n.direct.map((m) => `${m.name} ${m.rank || ''}`.trim()).join(', ')}</span>
            <span style={{ marginLeft: 'auto', fontSize: 11, color: '#94a3b8', flexShrink: 0 }}>{n.direct.length}명</span>
          </div>
        )}
      </div>
    )
  }

  return (
    <div>
      <SnapshotBar
        snapshots={snapshots}
        viewSnap={viewSnap}
        isAdmin={isAdmin}
        onOpen={openSnapshot}
        onNew={() => setSnapModal(true)}
        onDelete={deleteSnapshot}
      />
      {viewSnap && allEmps && <SnapshotDiff snap={viewSnap} current={allEmps} />}
      <KpiRow items={[
        { v: emps.length, l: showLeave ? '전체 인원 (휴직 포함)' : '재직 인원 (휴직 제외)', c: P },
        { v: count('division'), l: ORG_LEVEL_LABEL.division, c: P },
        { v: count('dept'), l: ORG_LEVEL_LABEL.dept, c: B },
        { v: count('team'), l: ORG_LEVEL_LABEL.team, c: G },
        { v: unassigned, l: `${ORG_LEVEL_LABEL.division} 미지정 인원`, c: Y, onClick: unassigned ? () => selectFromDiagram([null]) : undefined },
      ]} />
      {tree.length > 0 && (
        <div style={crd}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: showDiagram ? 18 : 0 }}>
            <div style={{ fontSize: 15, fontWeight: 700 }}>조직 다이어그램</div>
            {showDiagram && <div style={{ fontSize: 11, color: '#94a3b8' }}>박스를 누르면 아래에 소속 직원이 보여요</div>}
            <button style={{ ...btnGhost, padding: '6px 12px', marginLeft: 'auto' }} onClick={() => setShowDiagram((v) => !v)}>{showDiagram ? '접기' : '펼치기'}</button>
          </div>
          {showDiagram && <OrgDiagram tree={tree} total={emps.length} selKey={selKey} onSelect={selectFromDiagram} />}
        </div>
      )}
      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ ...crd, flex: '1 1 380px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 15, fontWeight: 700, marginRight: 'auto' }}>조직도</div>
            {leaveCount > 0 && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: '#64748b', cursor: 'pointer' }}>
                <input type="checkbox" checked={showLeave} onChange={(e) => setShowLeave(e.target.checked)} />
                🌿 휴직자 {leaveCount}명 보기
              </label>
            )}
            <input style={{ ...inp, width: 170 }} placeholder="조직·직원 이름 검색" value={q} onChange={(e) => setQ(e.target.value)} />
            <button style={{ ...btnGhost, padding: '7px 12px' }} onClick={() => setAll(true)}>모두 펼치기</button>
            <button style={{ ...btnGhost, padding: '7px 12px' }} onClick={() => setAll(false)}>접기</button>
          </div>
          {tree.length === 0 ? <EmptyState /> : (
            visibleKeys && visibleKeys.size === 0 ? <EmptyState label="검색 결과가 없습니다" /> : tree.map((n) => renderNode(n, 0))
          )}
        </div>
        <div ref={detailRef} style={{ ...crd, flex: '1 1 420px', minWidth: 0 }}>
          {!selected ? (
            <div style={{ color: '#94a3b8', fontSize: 12, padding: '40px 0', textAlign: 'center' }}>왼쪽에서 조직을 누르면 소속 직원이 보여요.</div>
          ) : (
            <NodeDetail node={selected} isAdmin={canEdit} onEdit={(mode) => setEditing({ mode, node: selected })} onSetHead={setHead} />
          )}
        </div>
      </div>
      {snapModal && (
        <SnapshotModal
          allEmps={allEmps}
          onClose={() => setSnapModal(false)}
          onDone={async (id) => { setSnapModal(false); await loadSnapshots(); await openSnapshot(id) }}
        />
      )}
      {editing && (
        <EditModal
          {...editing}
          allNodes={allNodes}
          allEmps={allEmps}
          onClose={() => setEditing(null)}
          onDone={async (newPath) => {
            setEditing(null)
            await load()
            // 편집한 조직을 계속 선택한 상태로 + 상위 조직들 펼쳐두기
            setSelKey(keyOf(newPath))
            setOpen((s) => { const n = new Set(s); for (let i = 1; i < newPath.length; i++) n.add(keyOf(newPath.slice(0, i))); return n })
          }}
        />
      )}
    </div>
  )
}

// ═══ 다이어그램 — 회사 → 부문(가로로 나열) → 본부 카드(세로로 쌓음) → 팀 칩 ═══
// 팀까지 가로로 펼치면 너무 넓어져서, 부문만 가로 트리로 잇고 본부·팀은 부문 밑에 카드로 쌓음
const LINE = '#cbd5e1'

function OrgDiagram({ tree, total, selKey, onSelect }) {
  const last = tree.length - 1
  return (
    <div style={{ overflowX: 'auto', paddingBottom: 6 }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 'max-content' }}>
        <div style={{ background: O, color: '#fff', borderRadius: 10, padding: '10px 22px', fontWeight: 800, fontSize: 14, textAlign: 'center' }}>
          WONTECH <span style={{ fontWeight: 500, fontSize: 12, opacity: 0.85, marginLeft: 4 }}>{total}명</span>
        </div>
        <div style={{ width: 2, height: 18, background: LINE }} />
        <div style={{ display: 'flex', alignItems: 'flex-start' }}>
          {tree.map((div, i) => (
            <div key={keyOf(div.path)} style={{ position: 'relative', padding: '18px 8px 0', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              {/* 부문들을 잇는 가로선 — 첫/마지막 칸은 가운데까지만 */}
              {tree.length > 1 && (
                <div style={{ position: 'absolute', top: 0, height: 2, background: LINE, left: i === 0 ? '50%' : 0, right: i === last ? '50%' : 0 }} />
              )}
              <div style={{ position: 'absolute', top: 0, left: 'calc(50% - 1px)', width: 2, height: 18, background: LINE }} />
              <DiagramBox node={div} selKey={selKey} onSelect={onSelect} />
              {div.children.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10, width: '100%', minWidth: 170, borderTop: `2px solid ${LINE}`, paddingTop: 10 }}>
                  {div.children.map((d) => <DeptCard key={keyOf(d.path)} node={d} selKey={selKey} onSelect={onSelect} />)}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function DiagramBox({ node, selKey, onSelect }) {
  const sel = selKey === keyOf(node.path)
  const empty = node.name === null
  // 부문 없이 바로 있는 본부는 파란색 박스 + "본부" 표시로 부문과 구분
  const isDept = node.level === 'dept'
  const [fg, bg, bd] = isDept ? [B, '#e0f2fe', '#bae6fd'] : [P, '#f3e8ff', '#e9d5ff']
  return (
    <div
      onClick={() => onSelect(node.path)}
      style={{
        cursor: 'pointer', borderRadius: 10, padding: '9px 16px', textAlign: 'center', minWidth: 140, boxSizing: 'border-box',
        background: empty ? '#f8fafc' : bg, color: empty ? '#94a3b8' : fg,
        border: `2px ${empty ? 'dashed' : 'solid'} ${sel ? O : empty ? '#e2e8f0' : bd}`,
      }}
    >
      {isDept && <div style={{ fontSize: 10, fontWeight: 700, opacity: 0.8 }}>{ORG_LEVEL_LABEL.dept}</div>}
      <div style={{ fontSize: 13, fontWeight: 800, whiteSpace: 'nowrap' }}>{nameOf(node.level, node.name)}</div>
      <div style={{ fontSize: 11, fontWeight: 500, opacity: 0.8 }}>{node.members.length}명</div>
      {node.heads.length > 0 && (
        <div style={{ marginTop: 5, paddingTop: 5, borderTop: `1px solid ${bd}`, fontSize: 11, color: 'var(--text)' }}>
          {node.heads.map((h) => (
            <div key={h.id} style={{ whiteSpace: 'nowrap' }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: fg, marginRight: 4 }}>{headTitle(h, node.level)}</span>
              <b>{h.name}</b> <span style={{ color: '#64748b' }}>{h.rank}</span>
            </div>
          ))}
        </div>
      )}
      <DirectList members={node.direct} color={fg} line={bd} />
    </div>
  )
}

// 하위 본부·팀 없이 이 조직에 바로 속한 사람(주로 임원) — 많으면 몇 명만 보이고 "외 n명"
function DirectList({ members, color, line }) {
  if (!members.length) return null
  const MAX = 4
  return (
    <div style={{ marginTop: 5, paddingTop: 5, borderTop: `1px solid ${line}`, fontSize: 11, color: 'var(--text)' }}>
      {members.slice(0, MAX).map((m) => (
        <div key={m.id} style={{ whiteSpace: 'nowrap' }}>
          <span style={{ fontSize: 10, fontWeight: 700, color, marginRight: 4 }}>직속</span>
          <b>{m.name}</b> <span style={{ color: '#64748b' }}>{m.rank}</span>
        </div>
      ))}
      {members.length > MAX && <div style={{ fontSize: 10, color: '#94a3b8' }}>외 {members.length - MAX}명</div>}
    </div>
  )
}

function DeptCard({ node, selKey, onSelect }) {
  const sel = selKey === keyOf(node.path)
  const empty = node.name === null
  return (
    <div
      onClick={() => onSelect(node.path)}
      style={{
        cursor: 'pointer', borderRadius: 8, padding: '8px 10px', background: '#fff',
        border: `1.5px ${empty ? 'dashed' : 'solid'} ${sel ? O : '#e2e8f0'}`, borderLeft: `4px solid ${sel ? O : empty ? '#cbd5e1' : node.level === 'team' ? G : B}`,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: empty ? '#94a3b8' : 'var(--text)', whiteSpace: 'nowrap' }}>{empty ? '본부 없이 바로' : node.name}</span>
        <span style={{ fontSize: 10, color: '#94a3b8', marginLeft: 'auto' }}>{node.members.length}명</span>
      </div>
      {node.heads.length > 0 && (
        <div style={{ fontSize: 11, marginTop: 3 }}>
          {node.heads.map((h) => (
            <span key={h.id} style={{ whiteSpace: 'nowrap', marginRight: 8 }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: B, marginRight: 3 }}>{headTitle(h, node.level)}</span>
              <b>{h.name}</b> <span style={{ color: '#64748b' }}>{h.rank}</span>
            </span>
          ))}
        </div>
      )}
      {node.direct.length > 0 && (
        <div style={{ fontSize: 11, marginTop: 3 }}>
          {node.direct.map((m) => (
            <span key={m.id} style={{ whiteSpace: 'nowrap', marginRight: 8 }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: '#94a3b8', marginRight: 3 }}>직속</span>
              <b>{m.name}</b> <span style={{ color: '#64748b' }}>{m.rank}</span>
            </span>
          ))}
        </div>
      )}
      {node.children.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6, maxWidth: 220 }}>
          {node.children.map((t) => {
            const tSel = selKey === keyOf(t.path)
            return (
              <span
                key={keyOf(t.path)}
                onClick={(ev) => { ev.stopPropagation(); onSelect(t.path) }}
                style={{
                  fontSize: 10.5, padding: '2px 8px', borderRadius: 12, whiteSpace: 'nowrap', cursor: 'pointer',
                  background: tSel ? O : t.name === null ? '#f1f5f9' : '#dcfce7', color: tSel ? '#fff' : t.name === null ? '#94a3b8' : '#166534',
                }}
              >{nameOf(t.level, t.name)} {t.members.length}{t.heads.length > 0 && <span style={{ opacity: 0.8 }}> · {t.heads.map((h) => h.name).join(', ')}</span>}</span>
            )
          })}
        </div>
      )}
    </div>
  )
}

function HeadText({ heads, level }) {
  return (
    <span style={{ fontSize: 11, color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
      · {heads.map((h) => `${headTitle(h, level)} ${h.name} ${h.rank || ''}`.trim()).join(', ')}
    </span>
  )
}

function NodeDetail({ node, isAdmin, onEdit, onSetHead }) {
  const isHead = (m) => node.heads.includes(m)
  const isExplicitHead = (m) => headLevelOf(m) === node.level
  const canSetHead = isAdmin && node.name !== null
  const autoHeads = node.heads.filter((h) => !isExplicitHead(h))
  const members = [...node.members].sort((a, b) => isHead(b) - isHead(a) || rankIdx(a.rank) - rankIdx(b.rank) || (a.name || '').localeCompare(b.name || '', 'ko'))
  const depth = LEVELS.indexOf(node.level)
  return (
    <div>
      <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>{pathStr(node.path)}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 15, fontWeight: 700, marginRight: 'auto' }}>
          {nameOf(node.level, node.name)} <span style={{ fontSize: 12, color: '#94a3b8', fontWeight: 500 }}>{members.length}명</span>
        </div>
        {isAdmin && (
          <>
            <button style={{ ...btnGhost, padding: '6px 12px' }} onClick={() => onEdit('rename')}>{node.name === null ? '이름 지정' : '이름 변경'}</button>
            {depth > 0 && <button style={{ ...btnGhost, padding: '6px 12px' }} onClick={() => onEdit('move')}>상위 조직 이동</button>}
            <button style={{ ...btnGhost, padding: '6px 12px' }} onClick={() => onEdit('merge')}>다른 조직으로 합치기</button>
          </>
        )}
      </div>
      {autoHeads.length > 0 && (
        <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 10 }}>
          {headLabel(node.level)}은 직급·소속으로 자동 추정한 거예요. 직원 정보의 직책에 부문장·본부장·팀장 등을 한 명이라도 지정하면 그때부터는 지정한 사람만 표시돼요.
        </div>
      )}
      <div style={{ maxHeight: 560, overflow: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={thS}>이름</th>
              <th style={thS}>직급</th>
              {LEVELS.slice(depth + 1).map((l) => <th key={l} style={thS}>{ORG_LEVEL_LABEL[l]}</th>)}
              <th style={thS}>지역</th>
              {canSetHead && <th style={thS}>{headLabel(node.level)}</th>}
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id}>
                <td style={{ ...tdS, fontWeight: 600 }}><Link to={`/employees/${m.id}`} style={{ color: 'var(--text)', textDecoration: 'none' }}>{m.name}</Link>{isHead(m) && <span style={{ marginLeft: 6 }}><Bd color={O} bg="#fff7ed">{headTitle(m, node.level)}</Bd></span>}</td>
                <td style={tdS}>{m.rank || '—'}</td>
                {LEVELS.slice(depth + 1).map((l) => <td key={l} style={{ ...tdS, color: m[l] ? 'var(--text)' : '#cbd5e1' }}>{m[l] || '—'}</td>)}
                <td style={tdS}><LocationBadges locations={m.locations} /></td>
                {canSetHead && (
                  <td style={tdS}>
                    {isExplicitHead(m)
                      ? <button style={{ ...btnGhost, padding: '3px 9px', fontSize: 11 }} onClick={() => onSetHead(m, node.level, false)}>해제</button>
                      : <button style={{ ...btnGhost, padding: '3px 9px', fontSize: 11 }} onClick={() => onSetHead(m, node.level, true)}>지정</button>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

const MODE_TITLE = { rename: '이름 변경', move: '상위 조직 이동', merge: '다른 조직으로 합치기' }

// 세 가지 편집 모두 "이 조직의 경로(path)를 새 경로로 바꾸기" — 소속 직원들의 해당 단계까지 값을 새 경로로 덮어씀
//  - 이름 변경: 마지막 칸만 새 이름
//  - 상위 조직 이동: 마지막 칸(자기 이름)은 그대로, 앞쪽(상위 조직)만 다른 기존 조직으로
//  - 합치기: 같은 단계의 다른 기존 조직 경로로 통째로
function EditModal({ mode, node, allNodes, allEmps, onClose, onDone }) {
  // 화면에 숨겨진 휴직자도 같은 조직이면 함께 옮겨야 해서, 화면 노드(node.members)가 아니라 전체 직원에서 경로로 다시 찾음
  const targets = (allEmps || node.members).filter((e) => node.path.every((v, i) => norm(e[LEVELS[i]]) === v))
  const depth = LEVELS.indexOf(node.level)
  const [name, setName] = useState(node.name || '')
  const [targetKey, setTargetKey] = useState('')
  const [newParentName, setNewParentName] = useState('')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  const selfKey = keyOf(node.path)
  const parentKey = keyOf(node.path.slice(0, -1))
  // 이동 대상: 한 단계 위 조직들 (현재 상위는 제외). 본부를 옮길 때는 새 부문 직접 입력도 허용,
  // 팀을 옮길 때는 본부 없이 부문 바로 밑으로 붙이는 것도 허용
  const parentPaths = [
    ...allNodes.filter((n) => n.path.length === depth).map((n) => n.path),
    ...(depth === 2 ? allNodes.filter((n) => n.level === 'division').map((n) => [n.name, null]) : []),
  ]
  const parentOptions = [...new Map(parentPaths.map((p) => [keyOf(p), p])).values()].filter((p) => keyOf(p) !== parentKey)
  // 합치기 대상: 같은 단계의 다른 조직 (이름 없는 자리 표시 노드는 제외)
  const mergeOptions = allNodes.filter((n) => n.level === node.level && n.name !== null && keyOf(n.path) !== selfKey)

  let newPath = null
  if (mode === 'rename') {
    const v = name.trim()
    if (v && v !== node.name) newPath = [...node.path.slice(0, -1), v]
  } else if (mode === 'move') {
    if (targetKey === '__custom__') { const v = newParentName.trim(); if (v && depth === 1) newPath = [v, node.name] }
    else if (targetKey) newPath = [...JSON.parse(targetKey), node.name]
  } else if (targetKey) {
    newPath = JSON.parse(targetKey)
  }

  // 같은 경로에 이미 다른 조직이 있으면(이름 변경·이동 결과가 기존 조직과 겹치면) 자동으로 합쳐진다는 안내
  const collides = newPath && mode !== 'merge' && allNodes.some((n) => keyOf(n.path) === keyOf(newPath))

  const submit = async (e) => {
    e.preventDefault()
    if (!newPath) return
    const patch = Object.fromEntries(LEVELS.slice(0, depth + 1).map((l, i) => [l, newPath[i]]))
    if (!window.confirm(`${targets.length}명의 소속이 바뀝니다.\n\n${pathStr(node.path)}\n→ ${pathStr(newPath)}\n\n진행할까요?`)) return
    setSaving(true)
    setErr('')
    const ids = targets.map((m) => m.id)
    // URL 길이 제한 때문에 나눠서 업데이트
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await supabase.from('employees').update(patch).in('id', ids.slice(i, i + 100))
      if (error) {
        setSaving(false)
        setErr(i > 0 ? `${i}명까지만 반영되고 실패했어요: ${error.message}` : error.message)
        return
      }
    }
    setSaving(false)
    onDone(newPath)
  }

  return (
    <Modal title={`${MODE_TITLE[mode]} — ${nameOf(node.level, node.name)}`} onClose={onClose} width={440}>
      <form onSubmit={submit}>
        <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 12 }}>현재: {pathStr(node.path)} · {targets.length}명</div>
        {mode === 'rename' && (
          <>
            <label style={lbl}>새 {ORG_LEVEL_LABEL[node.level]} 이름</label>
            <input style={field} autoFocus required value={name} onChange={(e) => setName(e.target.value)} />
          </>
        )}
        {mode === 'move' && (
          <>
            <label style={lbl}>옮겨갈 상위 조직</label>
            <select style={field} required value={targetKey} onChange={(e) => setTargetKey(e.target.value)}>
              <option value="" disabled>선택하세요</option>
              {parentOptions.map((p) => <option key={keyOf(p)} value={keyOf(p)}>{pathStr(p)}</option>)}
              {depth === 1 && <option value="__custom__">+ 새 {ORG_LEVEL_LABEL.division} 직접 입력</option>}
            </select>
            {targetKey === '__custom__' && (
              <input style={field} required placeholder={`새 ${ORG_LEVEL_LABEL.division}명`} value={newParentName} onChange={(e) => setNewParentName(e.target.value)} />
            )}
          </>
        )}
        {mode === 'merge' && (
          <>
            <label style={lbl}>합칠 대상 {ORG_LEVEL_LABEL[node.level]}</label>
            <select style={field} required value={targetKey} onChange={(e) => setTargetKey(e.target.value)}>
              <option value="" disabled>선택하세요</option>
              {mergeOptions.map((n) => <option key={keyOf(n.path)} value={keyOf(n.path)}>{pathStr(n.path)} ({n.members.length}명)</option>)}
            </select>
            {node.children.length > 0 && (
              <div style={{ fontSize: 11, color: '#64748b', marginBottom: 10 }}>하위 조직은 이름 그대로 대상 조직 밑으로 옮겨집니다.</div>
            )}
          </>
        )}
        {newPath && (
          <div style={{ background: '#f8fafc', borderRadius: 8, padding: '10px 12px', fontSize: 12, marginBottom: 12, lineHeight: 1.6 }}>
            <div><b>{targets.length}명</b>의 소속이 이렇게 바뀝니다</div>
            <div style={{ color: '#94a3b8' }}>{pathStr(node.path)}</div>
            <div style={{ color: O, fontWeight: 600 }}>→ {pathStr(newPath)}</div>
            {collides && <div style={{ color: '#b45309', marginTop: 4 }}>같은 이름의 조직이 이미 있어서 그 조직과 합쳐집니다.</div>}
          </div>
        )}
        <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 12 }}>
          외국어필수 직군 자동 추천은 조직 이름 기준이라, 해당 본부·팀 이름이 바뀌면 관리자 → 기준값 설정의 "외국어필수 직군 대상 조직"도 함께 바꿔주세요.
        </div>
        {err && <div style={{ color: '#dc2626', fontSize: 12, marginBottom: 10 }}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" style={btnGhost} onClick={onClose}>취소</button>
          <button type="submit" style={{ ...btnPrimary, opacity: newPath && !saving ? 1 : 0.5 }} disabled={!newPath || saving}>{saving ? '적용 중…' : '적용'}</button>
        </div>
      </form>
    </Modal>
  )
}

// ═══ 조직도 기록(아카이브) ═══
// 조직도는 직원 소속에서 그때그때 만들어지기 때문에, 조직개편 전에 "지금 모습"을 org_snapshots에 통째로 저장해 둠
const SNAP_FIELDS = ['id', 'name', 'rank', 'division', 'dept', 'team', 'role', 'concurrent_posts', 'locations']
const todayStr = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function SnapshotBar({ snapshots, viewSnap, isAdmin, onOpen, onNew, onDelete }) {
  if (snapshots === null) return null
  if (snapshots === false) {
    return (
      <div style={{ ...crd, fontSize: 12, color: '#64748b' }}>
        📁 조직도 기록 기능을 쓰려면 Supabase에서 <b>2026-12-31_org_snapshots.sql</b>을 한 번 실행해 주세요.
      </div>
    )
  }
  return (
    <div style={{ ...crd, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', ...(viewSnap ? { background: '#fffbeb', border: '1px solid #fde68a' } : {}) }}>
      <div style={{ fontSize: 14, fontWeight: 700 }}>📁 조직도 기록</div>
      <select style={{ ...inp, width: 'auto', minWidth: 240 }} value={viewSnap?.id || ''} onChange={(e) => onOpen(e.target.value)}>
        <option value="">지금 조직도 (실시간)</option>
        {snapshots.map((s) => <option key={s.id} value={s.id}>{s.snapshot_date} · {s.title}</option>)}
      </select>
      {viewSnap ? (
        <div style={{ fontSize: 12, color: '#92400e' }}>
          <b>{viewSnap.snapshot_date}</b> 기준 기록을 보는 중이에요 (보기 전용){viewSnap.memo ? ` · ${viewSnap.memo}` : ''}
        </div>
      ) : (
        <div style={{ fontSize: 11, color: '#94a3b8' }}>{snapshots.length ? `기록 ${snapshots.length}개 · 골라서 그때 조직도와 지금과의 차이를 볼 수 있어요` : '조직개편 전에 지금 조직도를 기록해 두면 나중에 그대로 다시 볼 수 있어요'}</div>
      )}
      <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
        {viewSnap && <button style={{ ...btnGhost, padding: '6px 12px' }} onClick={() => onOpen('')}>지금 조직도로</button>}
        {viewSnap && isAdmin && <button style={{ ...btnGhost, padding: '6px 12px', color: '#dc2626' }} onClick={onDelete}>기록 삭제</button>}
        {!viewSnap && isAdmin && <button style={{ ...btnPrimary, padding: '7px 14px' }} onClick={onNew}>지금 조직도 기록하기</button>}
      </div>
    </div>
  )
}

function SnapshotModal({ allEmps, onClose, onDone }) {
  const [date, setDate] = useState(todayStr())
  const [title, setTitle] = useState('')
  const [memo, setMemo] = useState('')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const submit = async (e) => {
    e.preventDefault()
    if (!allEmps || !title.trim()) return
    setSaving(true)
    setErr('')
    const employees = allEmps.map((x) => ({ ...Object.fromEntries(SNAP_FIELDS.map((f) => [f, x[f] ?? null])), on_leave: isOnLeaveNow(x) }))
    const { data, error } = await supabase.from('org_snapshots').insert({ snapshot_date: date, title: title.trim(), memo: memo.trim() || null, employees }).select('id').single()
    setSaving(false)
    if (error) { setErr(`저장하지 못했어요: ${error.message}`); return }
    onDone(data.id)
  }
  return (
    <Modal title="지금 조직도 기록하기" onClose={onClose} width={420}>
      <form onSubmit={submit}>
        <div style={{ fontSize: 12, color: '#64748b', marginBottom: 12, lineHeight: 1.6 }}>
          지금 직원 {allEmps?.length || 0}명의 부문·본부·팀, 직급, 직책(조직장), 겸직을 그대로 저장해요. 나중에 소속을 바꿔도 이 기록은 그대로 남아요.
        </div>
        <label style={lbl}>기준일 (이 조직도가 유효했던 날)</label>
        <input type="date" style={field} required value={date} onChange={(e) => setDate(e.target.value)} />
        <label style={lbl}>이름</label>
        <input style={field} required autoFocus placeholder="예: 제27-002호 조직개편 전" value={title} onChange={(e) => setTitle(e.target.value)} />
        <label style={lbl}>메모 (선택)</label>
        <textarea style={{ ...field, minHeight: 60, resize: 'vertical', fontFamily: 'inherit' }} placeholder="예: 2027.01.01 조직개편 직전 조직도" value={memo} onChange={(e) => setMemo(e.target.value)} />
        {err && <div style={{ color: '#dc2626', fontSize: 12, marginBottom: 10 }}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" style={btnGhost} onClick={onClose}>취소</button>
          <button type="submit" style={{ ...btnPrimary, opacity: title.trim() && !saving ? 1 : 0.5 }} disabled={!title.trim() || saving}>{saving ? '저장 중…' : '기록하기'}</button>
        </div>
      </form>
    </Modal>
  )
}

// 기록 ↔ 지금 비교: 새로 생긴/없어진 조직, 소속·직책이 바뀐 사람, 기록 이후 들어오거나 나간 사람
const orgKeysOf = (list) => {
  const s = new Set()
  list.forEach((e) => {
    const path = LEVELS.map((l) => norm(e[l]))
    for (let i = 1; i <= 3; i++) if (path[i - 1] !== null) s.add(pathStr(path.slice(0, i)))
  })
  return s
}
const personPath = (e) => pathStr(LEVELS.map((l) => norm(e[l])))
const roleOf = (e) => (e.role && e.role !== '팀원' ? e.role : '')

function SnapshotDiff({ snap, current }) {
  const [open, setOpen] = useState(false)
  const d = useMemo(() => {
    const oldOrgs = orgKeysOf(snap.employees)
    const newOrgs = orgKeysOf(current)
    const curById = new Map(current.map((e) => [e.id, e]))
    const oldIds = new Set(snap.employees.map((e) => e.id))
    const moved = []
    const left = []
    snap.employees.forEach((o) => {
      const c = curById.get(o.id)
      if (!c) { left.push(o); return }
      const from = personPath(o), to = personPath(c)
      if (from !== to || roleOf(o) !== roleOf(c)) moved.push({ name: c.name, rank: c.rank, from: `${from}${roleOf(o) ? ` (${roleOf(o)})` : ''}`, to: `${to}${roleOf(c) ? ` (${roleOf(c)})` : ''}` })
    })
    return {
      addedOrgs: [...newOrgs].filter((k) => !oldOrgs.has(k)).sort(),
      removedOrgs: [...oldOrgs].filter((k) => !newOrgs.has(k)).sort(),
      moved: moved.sort((a, b) => a.from.localeCompare(b.from, 'ko')),
      joined: current.filter((e) => !oldIds.has(e.id)),
      left,
    }
  }, [snap, current])
  const total = d.addedOrgs.length + d.removedOrgs.length + d.moved.length + d.joined.length + d.left.length
  const chip = (t, c) => <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, background: '#f1f5f9', color: c, whiteSpace: 'nowrap' }}>{t}</span>
  return (
    <div style={crd}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 14, fontWeight: 700 }}>기록 이후 바뀐 점</div>
        {total === 0 ? <span style={{ fontSize: 12, color: '#94a3b8' }}>지금 조직도와 똑같아요</span> : (
          <>
            {chip(`새 조직 ${d.addedOrgs.length}`, G)}
            {chip(`없어진 조직 ${d.removedOrgs.length}`, '#dc2626')}
            {chip(`소속·직책 변경 ${d.moved.length}명`, B)}
            {chip(`이후 입사·추가 ${d.joined.length}명`, P)}
            {chip(`이후 퇴사 ${d.left.length}명`, '#64748b')}
            <button style={{ ...btnGhost, padding: '5px 12px', marginLeft: 'auto' }} onClick={() => setOpen((v) => !v)}>{open ? '접기' : '자세히'}</button>
          </>
        )}
      </div>
      {open && total > 0 && (
        <div style={{ marginTop: 12, fontSize: 12, lineHeight: 1.7 }}>
          {d.addedOrgs.length > 0 && <div><b style={{ color: G }}>새 조직</b> · {d.addedOrgs.join(', ')}</div>}
          {d.removedOrgs.length > 0 && <div><b style={{ color: '#dc2626' }}>없어진 조직</b> · {d.removedOrgs.join(', ')}</div>}
          {d.moved.length > 0 && (
            <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8 }}>
              <thead><tr><th style={thS}>이름</th><th style={thS}>기록 당시</th><th style={thS}>지금</th></tr></thead>
              <tbody>
                {d.moved.map((m, i) => (
                  <tr key={i}>
                    <td style={{ ...tdS, fontWeight: 600 }}>{m.name} <span style={{ color: '#94a3b8', fontWeight: 400 }}>{m.rank}</span></td>
                    <td style={{ ...tdS, color: '#64748b' }}>{m.from}</td>
                    <td style={{ ...tdS, color: O, fontWeight: 600 }}>{m.to}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {d.joined.length > 0 && <div style={{ marginTop: 8 }}><b style={{ color: P }}>이후 입사·추가</b> · {d.joined.map((e) => e.name).join(', ')}</div>}
          {d.left.length > 0 && <div><b style={{ color: '#64748b' }}>이후 퇴사</b> · {d.left.map((e) => e.name).join(', ')}</div>}
        </div>
      )}
    </div>
  )
}
