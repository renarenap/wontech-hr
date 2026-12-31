import { useEffect, useMemo, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useAuth } from '../lib/auth'
import { GRADE_COLOR, GRADE_HEIGHT, SIM_GRADE_POINTS, TRACK_LABEL, TRACKS, ORG_LEVEL_LABEL, DEPT_OPTIONS, orgPath, concurrentPostsOf, postLabel, editTransfers, O, P, G, Y, R, B } from '../lib/constants'
import { deriveEmployee, fetchRankCriteria, fetchLeaveRate, LEAVE_POINTS_ENABLED } from '../lib/promotion'
import { fetchPendingPointLog, resolvePendingBackfill } from '../lib/pendingPoints'
import { syncHireFromEmployee } from '../lib/hireSync'
import { fetchEvalComments, addEvalComment, deleteEvalComment } from '../lib/evalComments'
import { fetchNoteEntries, addNoteEntry, deleteNoteEntry } from '../lib/noteEntries'
import {
  withLiveCertPts, fetchCertEntries, addCertEntry, deleteCertEntry, isCertValid, certReviewDate, awardPts, hasAwardSplit, AWARD_EXT_CAP, AWARD_INT_CAP, CERT_CATEGORY_CAP, CERT_CATEGORY_DEFAULT_PTS, CERT_CATEGORIES,
  fetchTechEntries, addTechEntry, deleteTechEntry, TECH_CATEGORY_DEFAULT_PTS, TECH_CATEGORIES, TECH_TOTAL_CAP,
} from '../lib/certTech'
import { SB, Bd, NoteFlagBadge, LocationBadges, LocationPicker, CascadeSelect, RoleSelect, Prog, TenureBar, Tip, crd, Loading, ErrorBox, Modal, field, label as lbl, btnPrimary, btnGhost } from '../components/ui'

export default function EmployeeDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [raw, setRaw] = useState(null) // { employee, evals, rankCriteria, leaveRate } — 원본 데이터, 휴직 반영 토글 시 다시 계산하는 데 씀
  const [error, setError] = useState(null)
  const [sim, setSim] = useState('GD')
  const [showEdit, setShowEdit] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [includeLeave, setIncludeLeave] = useState(true) // false면 휴직기간 포인트·연차를 빼고 실제 근무 기록만으로 계산
  const [comments, setComments] = useState(null) // 정성평가 코멘트 이력(시계열) — employees 테이블과 별개로 따로 로드·갱신
  const [commentsError, setCommentsError] = useState(null)
  const [noteEntries, setNoteEntries] = useState(null) // 비고(근태 등 특이사항) 이력(시계열) — 마찬가지로 따로 로드·갱신
  const [noteEntriesError, setNoteEntriesError] = useState(null)
  const [certEntries, setCertEntries] = useState(null) // 자격가점 건별 이력 — 카테고리 상한 적용해 employees.cert_pts로 캐시됨
  const [certEntriesError, setCertEntriesError] = useState(null)
  const [techEntries, setTechEntries] = useState(null) // 기술성과 건별 이력 — 상한 적용해 employees.tech_pts로 캐시됨
  const [techEntriesError, setTechEntriesError] = useState(null)
  const [pendingLog, setPendingLog] = useState(null) // 보류 포인트 처리 이력 — has_pending_backfill인 사람만 의미 있음
  const [pendingLogError, setPendingLogError] = useState(null)
  const { user } = useAuth()

  useEffect(() => {
    let cancelled = false
    async function load() {
      setError(null)
      setRaw(null)
      const [{ data: e, error: e1 }, { data: evals, error: e2 }, rankCriteria, leaveRate] = await Promise.all([
        supabase.from('employees').select('*').eq('id', id).single(),
        supabase.from('evaluations').select('*').eq('employee_id', id),
        fetchRankCriteria(),
        fetchLeaveRate(),
      ])
      if (cancelled) return
      if (e1 || e2) { setError(e1 || e2); return }
      const [live] = await withLiveCertPts([e])
      if (cancelled) return
      setRaw({ employee: live, evals: evals || [], rankCriteria, leaveRate })
    }
    load().catch((err) => { if (!cancelled) setError(err) })
    return () => { cancelled = true }
  }, [id, refreshKey])

  const reloadComments = () => {
    fetchEvalComments(id).then(setComments).catch((err) => setCommentsError(err))
  }
  useEffect(() => { reloadComments() }, [id])

  const reloadNoteEntries = () => {
    fetchNoteEntries(id).then(setNoteEntries).catch((err) => setNoteEntriesError(err))
  }
  useEffect(() => { reloadNoteEntries() }, [id])

  // 자격가점/기술성과는 항목이 바뀔 때 employees.cert_pts·tech_pts(캐시값)도 같이 바뀌므로,
  // 이력 목록 새로고침과 함께 refreshKey로 상단 포인트 구성도 다시 불러옴
  const reloadCertEntries = () => {
    fetchCertEntries(id).then(setCertEntries).catch((err) => setCertEntriesError(err))
    setRefreshKey((k) => k + 1)
  }
  useEffect(() => { fetchCertEntries(id).then(setCertEntries).catch((err) => setCertEntriesError(err)) }, [id])

  const reloadTechEntries = () => {
    fetchTechEntries(id).then(setTechEntries).catch((err) => setTechEntriesError(err))
    setRefreshKey((k) => k + 1)
  }
  useEffect(() => { fetchTechEntries(id).then(setTechEntries).catch((err) => setTechEntriesError(err)) }, [id])

  const reloadPendingLog = () => {
    fetchPendingPointLog(id).then(setPendingLog).catch((err) => setPendingLogError(err))
    setRefreshKey((k) => k + 1)
  }
  useEffect(() => { reloadPendingLog() }, [id])

  const saveResolution = async (resolved, releasePoints) => {
    await resolvePendingBackfill(id, resolved, releasePoints, user?.email || null)
    reloadPendingLog()
  }

  // note_flag(+/-/o 요약)는 employees 테이블 필드라 여기서 바로 업데이트하고, 전체 새로고침(refreshKey)으로 반영
  const updateNoteFlag = async (flag) => {
    const { error: err } = await supabase.from('employees').update({ note_flag: flag }).eq('id', id)
    if (err) throw new Error(err.message)
    setRefreshKey((k) => k + 1)
  }

  // 어학 점수도 employees 테이블 필드라 마찬가지로 바로 업데이트 후 새로고침
  const updateLanguage = async (patch) => {
    const { error: err } = await supabase.from('employees').update(patch).eq('id', id)
    if (err) throw new Error(err.message)
    setRefreshKey((k) => k + 1)
  }

  // emp: 실제 저장된 값 그대로(휴직 포인트·연차 포함) — 수정 모달 초기값 등엔 항상 이걸 씀
  const emp = useMemo(() => raw && deriveEmployee(raw.employee, raw.evals, raw.rankCriteria, raw.leaveRate), [raw])
  // view: 화면에 실제로 보여줄 값 — "휴직기간 반영" 토글을 끄면 휴직연차를 0으로 놓고 다시 계산해서
  // 실제 근무 경력연차·실제 평가결과만 딱 나오게 함(휴직중 여부 자체는 시작·종료일 기준이라 토글과 무관하게 그대로 유지됨)
  const view = useMemo(() => {
    if (!raw) return null
    if (includeLeave) return emp
    return deriveEmployee({ ...raw.employee, leave_years: 0 }, raw.evals, raw.rankCriteria, raw.leaveRate)
  }, [raw, emp, includeLeave])

  if (error) return <ErrorBox error={error} />
  if (!view) return <Loading />

  const sp = SIM_GRADE_POINTS
  const proj = view.currentPts + (sp[sim] || 6)
  const pg = Math.max(0, view.threshold - proj)
  const fl = { fontSize: 11, color: '#64748b', marginBottom: 4 }
  const fv = { fontSize: 14, fontWeight: 600 }

  const breakdown = [
    {
      l: '평가 포인트', v: view.evalPts, c: O,
      note: `현재 직급 기준 최근 ${Math.max(0, ((view.level || 0) - 1) * 2)}건(반기 환산)만 반영 — 이전 직급 때 평가나 그 이전 기록은 승진 시 이미 반영된 것으로 보고 제외됩니다.`,
    },
    { l: '경력인정 포인트', v: view.backfillPts || 0, c: P },
    ...((view.level || 0) < 0 ? [{
      l: '마이너스연차 조정', v: view.minusYearAdj || 0, c: R,
      note: '연차가 마이너스인 동안엔 승진요건 자체를 아직 못 채운 상태라 평가·경력인정 포인트를 상쇄해요. 연차가 0 이상이 되면 이 조정은 멈추고, "보류 포인트 처리"로 넘어갑니다.',
    }] : []),
    { l: '휴직 포인트', v: view.leavePts || 0, c: B },
    { l: '전문/직무 자격 가점', v: view.cert_pts || 0, c: '#6366f1' },
    { l: '기술성과 가점', v: view.tech_pts || 0, c: '#8b5cf6' },
    { l: '포상 가점', v: awardPts(view), c: '#ca8a04' },
    { l: '어학 가점 (영어+중국어+일본어)', v: (view.eng_pts || 0) + (view.cn_pts || 0) + (view.jp_pts || 0), c: '#0284c7' },
  ]

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <button
          onClick={() => navigate(-1)}
          style={{ background: '#fff', border: '1px solid var(--border)', borderRadius: 8, padding: '7px 16px', color: '#64748b', fontSize: 12, cursor: 'pointer' }}
        >
          ← 목록으로
        </button>
        <button style={btnGhost} onClick={() => setShowEdit(true)}>✏️ 수정</button>
      </div>

      <div style={{ ...crd, marginTop: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 18 }}>
          <div>
            <div style={{ fontSize: 22, fontWeight: 800 }}>{view.name}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
              <LocationBadges locations={view.locations} />
              <div style={{ fontSize: 12, color: '#64748b' }}>
                {orgPath(view)}{view.role ? ` · ${view.role}` : ''}{view.join_date ? ` · 입사 ${view.join_date}` : ''}
              </div>
            </div>
            {concurrentPostsOf(view).length > 0 && (
              <div style={{ fontSize: 11, color: '#64748b', marginTop: 4, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Bd color={B} bg="#e0f2fe">겸직</Bd>
                {concurrentPostsOf(view).map(postLabel).join(' / ')}
              </div>
            )}
            {view.leave_start_date && (
              <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <span>🌿 휴직 {view.leave_start_date} ~ {view.leave_end_date || '(진행중)'}</span>
                {!LEAVE_POINTS_ENABLED && <span>휴직기간은 포인트·연차에 반영하지 않음 (복직 후 재정산)</span>}
                {emp.leaveYears > 0 && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer', color: '#64748b' }}>
                    <input type="checkbox" checked={includeLeave} onChange={(ev) => setIncludeLeave(ev.target.checked)} />
                    휴직기간 포인트·연차 반영
                  </label>
                )}
              </div>
            )}
            {(noteEntries?.[0] || view.note_flag !== 'o') && (
              <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                <NoteFlagBadge flag={view.note_flag} /> {noteEntries?.[0]?.text}
              </div>
            )}
          </div>
          <SB status={view.status} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 16 }}>
          <div>
            <div style={fl}>직급</div>
            <div style={fv}>{view.rank} {view.effectiveLevel}{view.role && <span style={{ color: '#94a3b8', fontWeight: 600 }}> · {view.role}</span>}</div>
          </div>
          <div><div style={fl}>직군</div><div style={fv}>{TRACK_LABEL[view.track] || view.track}</div></div>
          {view.hasCriteria ? (
            <>
              <div>
                <div style={fl}>체류연한{view.leaveYears > 0 ? ` (근무 ${view.level || 0}년 + 휴직 ${view.leaveYears}년)` : ''}</div>
                <div style={fv}><TenureBar level={view.effectiveLevel} reqTenure={view.req_tenure} /></div>
              </div>
              <div><div style={fl}>진급 기준</div><div style={fv}>{view.threshold}P</div></div>
            </>
          ) : (
            <>
              <div><div style={fl}>체류연한</div><div style={fv}>{view.effectiveLevel ?? 0}년</div></div>
              <div><div style={fl}>진급 기준</div><div style={{ ...fv, color: '#94a3b8' }}>해당없음 (승진 기준을 두지 않는 직급)</div></div>
            </>
          )}
        </div>
        {(view.engGated || view.eng_pts > 0 || view.cn_pts > 0 || view.jp_pts > 0) && (
          <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid #f1f5f9' }}>
            <div style={fl}>어학 (포인트 합계에 포함 + 사무직 외국어필수 과장·차장 필수요건 겸용)</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 4, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, color: '#64748b' }}>
                영어 {view.eng_pts || 0}P{view.eng_lifetime ? ' · 평생인정' : ''}
              </span>
              {view.cn_pts > 0 && (
                <span style={{ fontSize: 12, color: '#64748b' }}>
                  중국어 {view.cn_pts}P{view.cn_lifetime ? ' · 평생인정' : ''}
                </span>
              )}
              {view.jp_pts > 0 && (
                <span style={{ fontSize: 12, color: '#64748b' }}>
                  일본어 {view.jp_pts}P{view.jp_lifetime ? ' · 평생인정' : ''}
                </span>
              )}
              {view.engGated && (
                <>
                  <span style={{ fontSize: 12, color: '#94a3b8' }}>승진요건(Im3 이상):</span>
                  <Bd color={view.engOk ? G : '#c026d3'} bg={view.engOk ? '#dcfce7' : '#fae8ff'}>
                    {view.engOk ? '✅ 충족' : '❌ 미충족'}
                  </Bd>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {!includeLeave && (
        <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 10, padding: '10px 14px', fontSize: 12, color: '#1e40af', marginBottom: 16, lineHeight: 1.6 }}>
          ℹ️ 지금은 휴직기간에 쌓인 포인트·연차를 빼고, <b>실제 근무 경력({view.level || 0}년)</b>과 <b>실제 평가 결과</b>만으로 계산한 값을 보고 있어요.
        </div>
      )}

      {view.leavePts > 0 && (
        <div style={{ background: '#fef9c3', border: '1px solid #fde047', borderRadius: 10, padding: '10px 14px', fontSize: 12, color: '#854d0e', marginBottom: 16, lineHeight: 1.6 }}>
          ⚠️ 이 총점(<b>{view.currentPts}P</b>)에는 <b>휴직 포인트 {view.leavePts}P</b>가 포함돼 있어요 — 휴직자 포인트 정책은 아직 확정되지 않았으니, 승진 여부를 최종 판단하실 땐 이 부분 감안해주세요.
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
        <div style={crd}>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 16 }}>📊 평가 이력</div>
          {view.evalWindow.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center', color: '#94a3b8', fontSize: 12 }}>평가 이력이 없습니다</div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', height: 120, padding: '0 8px', marginBottom: 10 }}>
                {view.evalWindow.map((h) => {
                  const height = (GRADE_HEIGHT[h.grade] || 0) * 10
                  const color = GRADE_COLOR[h.grade] || '#e2e8f0'
                  return (
                    <div key={h.id} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, flex: 1 }}>
                      <span style={{ fontSize: 10, fontWeight: 700, color: h.counted ? color : '#94a3b8' }}>{h.grade}</span>
                      <div
                        style={{
                          width: 32, height, borderRadius: 5,
                          ...(h.counted
                            ? { background: color }
                            : { background: `${color}1a`, border: `1px dashed ${color}` }),
                        }}
                      />
                      <span style={{ fontSize: 9, color: '#94a3b8' }}>{h.period}</span>
                    </div>
                  )
                })}
              </div>
              {view.evalWindow.some((h) => !h.counted) && (
                <div style={{ fontSize: 10, color: '#94a3b8', marginBottom: 10 }}>
                  점선 = 이전 직급 때 평가 등, 지금 승진포인트 계산에는 반영되지 않음
                </div>
              )}
            </>
          )}
          <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: 10, display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: '#64748b', fontSize: 12 }}>평가 포인트 합계</span>
            <span style={{ color: O, fontWeight: 700, fontSize: 14 }}>{view.evalPts}P</span>
          </div>
        </div>

        <div style={crd}>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 16 }}>🏅 포인트 구성</div>
          {breakdown.map(({ l, v, c, note }) => (
            <div key={l} style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 0', borderBottom: '1px solid #f1f5f9' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ width: 8, height: 8, borderRadius: 4, background: c }} />
                <span style={{ fontSize: 12, color: '#64748b' }}><Tip content={note}>{l}</Tip></span>
              </div>
              <span style={{ fontSize: 13, fontWeight: 700, color: v > 0 ? c : '#d1d5db' }}>{v}P</span>
            </div>
          ))}
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0 0' }}>
            <span style={{ fontSize: 14, fontWeight: 700 }}>총 승진포인트</span>
            <span style={{ fontSize: 20, fontWeight: 800, color: O }}>{view.currentPts}P</span>
          </div>
          {view.hasCriteria ? (
            <div style={{ marginTop: 8 }}><Prog current={view.currentPts} max={view.threshold} /></div>
          ) : (
            <div style={{ marginTop: 8, fontSize: 11, color: '#94a3b8' }}>승진 기준이 없는 직급이라 쌓인 포인트만 보여드려요.</div>
          )}
        </div>
      </div>

      {view.hasCriteria && (
      <div style={crd}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14 }}>🔮 2026 시뮬레이션</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 18 }}>
          <span style={{ fontSize: 12, color: '#64748b' }}>26년 예상 등급 :</span>
          {['EX', 'VG', 'GD', 'NI'].map((g) => (
            <button
              key={g} onClick={() => setSim(g)}
              style={{ padding: '6px 16px', borderRadius: 6, border: 'none', fontSize: 12, fontWeight: 600, cursor: 'pointer', color: sim === g ? '#fff' : '#64748b', background: sim === g ? P : '#f1f5f9' }}
            >
              {g}
            </button>
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16 }}>
          {[
            { l: '추가', v: `+${sp[sim]}P`, c: P },
            { l: '예상 총', v: `${proj}P`, c: proj >= view.threshold ? G : Y },
            { l: '잔여', v: pg > 0 ? `-${pg}P` : '✅ 충족', c: pg > 0 ? R : G },
          ].map(({ l, v, c }) => (
            <div key={l} style={{ background: '#f8fafc', borderRadius: 10, padding: 16, textAlign: 'center' }}>
              <div style={{ fontSize: 11, color: '#64748b', marginBottom: 4 }}>{l}</div>
              <div style={{ fontSize: 26, fontWeight: 800, color: c }}>{v}</div>
            </div>
          ))}
        </div>
      </div>
      )}

      {view.has_pending_backfill && (
        <PendingBackfillCard
          pendingPoints={view.pending_points} resolved={view.pending_resolved} releasePoints={view.pending_release_points}
          log={pendingLog} logError={pendingLogError} onSave={saveResolution}
        />
      )}

      <LanguageSection
        eng_pts={view.eng_pts} eng_lifetime={view.eng_lifetime}
        cn_pts={view.cn_pts} cn_lifetime={view.cn_lifetime}
        jp_pts={view.jp_pts} jp_lifetime={view.jp_lifetime}
        onSave={updateLanguage}
      />

      <CertSection
        employeeId={id}
        entries={certEntries}
        entriesError={certEntriesError}
        onChanged={reloadCertEntries}
      />

      <TechSection
        employeeId={id}
        entries={techEntries}
        entriesError={techEntriesError}
        onChanged={reloadTechEntries}
      />

      <QualitativeReviewSection
        employeeId={id}
        noteFlag={view.note_flag}
        onFlagChanged={updateNoteFlag}
        noteEntries={noteEntries}
        noteEntriesError={noteEntriesError}
        onNoteEntriesChanged={reloadNoteEntries}
        comments={comments}
        commentsError={commentsError}
        onCommentsChanged={reloadComments}
      />

      {showEdit && (
        <EditEmployeeModal
          employee={emp}
          onClose={() => setShowEdit(false)}
          onSaved={() => { setShowEdit(false); setRefreshKey((k) => k + 1) }}
          onDeleted={() => { setShowEdit(false); navigate(-1) }}
        />
      )}
    </div>
  )
}

// ═══ 직원 정보 수정 — CSV 없이 이 화면에서 바로 고칠 수 있게 ═══
function EditEmployeeModal({ employee, onClose, onSaved, onDeleted }) {
  const e = employee
  const [form, setForm] = useState({
    name: e.name || '',
    join_date: e.join_date || '',
    locations: e.locations || [],
    division: e.division || '',
    dept: e.dept || '',
    team: e.team || '',
    rank: e.rank || '',
    role: e.role || '',
    track: e.track || '사무',
    level: e.level ?? 0,
    leave_start_date: e.leave_start_date || '',
    leave_end_date: e.leave_end_date || '',
    leave_years: e.leave_years ?? 0,
    backfill_full_tenure: !!e.backfill_full_tenure,
    award_pts: e.award_pts ?? 0,
    award_ext_pts: e.award_ext_pts ?? '',
    award_int_pts: e.award_int_pts ?? '',
  })
  // 겸직 — 각 줄마다 부문/본부/팀('' | '__custom__' | 값)과 직책, 직접 입력값은 custom에
  const [posts, setPosts] = useState(() => concurrentPostsOf(e).map((p) => ({
    division: p.division || '', dept: p.dept || '', team: p.team || '', role: p.role || '',
    custom: { division: '', dept: '', team: '' },
  })))
  // 소속·직급·직책·겸직 등이 바뀌면 발령 탭에도 기록(기본 켜짐, 발령일은 오늘)
  const [logTransfer, setLogTransfer] = useState(true)
  const [transferDate, setTransferDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (k) => (ev) => setForm({ ...form, [k]: ev.target.value })
  const setChecked = (k) => (ev) => setForm({ ...form, [k]: ev.target.checked })

  // 부문·본부·팀은 입사자 등록처럼 현재 있는 값들을 드롭다운으로 — 목록에 없는 새 이름은 '직접 입력'으로
  const [orgRows, setOrgRows] = useState([])
  const [custom, setCustom] = useState({ division: '', dept: '', team: '' })
  useEffect(() => {
    supabase.from('employees').select('division, dept, team').then(({ data }) => setOrgRows(data || []))
  }, [])
  const orgVal = (k) => (form[k] === '__custom__' ? custom[k].trim() : form[k].trim())
  const orgOptions = useMemo(() => {
    const uniq = (list) => [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'))
    // 상위를 골라뒀고 그 밑에 실제 값이 있으면 그것만, 아니면 전체 — 지금 값은 목록에 없어도 항상 포함
    const narrow = (k, parentKey) => {
      const parent = parentKey && orgVal(parentKey)
      const under = parent ? orgRows.filter((r) => r[parentKey] === parent).map((r) => r[k]) : []
      const base = under.some(Boolean) ? under : orgRows.map((r) => r[k]).concat(k === 'dept' ? DEPT_OPTIONS : [])
      return uniq([...base, form[k] === '__custom__' ? '' : form[k]])
    }
    return { division: narrow('division'), dept: narrow('dept', 'division'), team: narrow('team', 'dept') }
  }, [orgRows, form.division, form.dept, form.team, custom])

  // 겸직 줄의 드롭다운 — 위와 같은 규칙(상위를 고르면 그 밑에 있는 것만)
  const postVal = (p, k) => (p[k] === '__custom__' ? p.custom[k].trim() : p[k].trim())
  const postOptions = (p, k) => {
    const parentKey = k === 'dept' ? 'division' : k === 'team' ? 'dept' : null
    const parent = parentKey && postVal(p, parentKey)
    const under = parent ? orgRows.filter((r) => r[parentKey] === parent).map((r) => r[k]) : []
    const base = under.some(Boolean) ? under : orgRows.map((r) => r[k]).concat(k === 'dept' ? DEPT_OPTIONS : [])
    return [...new Set([...base, p[k] === '__custom__' ? '' : p[k]].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'))
  }
  const updatePost = (i, patch) => setPosts(posts.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  const cleanPosts = () => posts
    .map((p) => ({ division: postVal(p, 'division') || null, dept: postVal(p, 'dept') || null, team: postVal(p, 'team') || null, role: p.role.trim() || null }))
    .filter((p) => p.division || p.dept || p.team)

  // 저장 전에 미리 보여주는 "발령 탭에 남을 변경 사항"
  const pendingTransfers = editTransfers(e, {
    division: orgVal('division') || null, dept: orgVal('dept') || null, team: orgVal('team') || null,
    locations: form.locations, rank: form.rank.trim(), track: form.track, role: form.role.trim() || null,
    concurrent_posts: cleanPosts(),
  }, (t) => TRACK_LABEL[t] || t)

  const submit = async (ev) => {
    ev.preventDefault()
    setError('')
    if (!form.name.trim()) { setError('이름이 비어있어요'); return }
    const division = orgVal('division'), dept = orgVal('dept'), team = orgVal('team')
    if (!division && !dept && !team) { setError(`${ORG_LEVEL_LABEL.division}/${ORG_LEVEL_LABEL.dept}/${ORG_LEVEL_LABEL.team} 중 최소 하나는 있어야 해요`); return }
    if (!form.rank.trim()) { setError('직급이 비어있어요'); return }
    if (posts.some((p) => !postVal(p, 'division') && !postVal(p, 'dept') && !postVal(p, 'team'))) {
      setError('겸직 줄에 소속이 비어 있어요 — 고르거나 ✕로 지워주세요'); return
    }
    setSaving(true)
    // 휴직시작·종료일이 둘 다 있으면 그걸로 휴직연차를 자동 계산(우선), 없으면 휴직연차 칸을 그대로 씀
    const autoLeaveYears = monthsBetween(form.leave_start_date, form.leave_end_date)
    const patch = {
      name: form.name.trim(),
      join_date: form.join_date || null,
      locations: form.locations,
      division: division || null,
      dept: dept || null,
      team: team || null,
      rank: form.rank.trim(),
      role: form.role.trim() || null,
      track: form.track,
      level: Number(form.level) || 0,
      leave_start_date: form.leave_start_date || null,
      leave_end_date: form.leave_end_date || null,
      leave_years: autoLeaveYears !== null ? autoLeaveYears / 12 : Number(form.leave_years) || 0,
      backfill_full_tenure: form.backfill_full_tenure,
    }
    // 포상: 대외/사내 중 하나라도 입력하면 나눠서 저장(한도 적용) + 합계 칸(award_pts)도 같은 값으로 맞춤.
    // 둘 다 비워두면 예전 합계 칸만 그대로 씀(대외/사내 구분 전 데이터)
    const splitEntered = form.award_ext_pts !== '' || form.award_int_pts !== ''
    if (splitEntered) {
      const split = { award_ext_pts: Number(form.award_ext_pts) || 0, award_int_pts: Number(form.award_int_pts) || 0 }
      Object.assign(patch, split, { award_pts: awardPts(split) })
    } else {
      patch.award_pts = Number(form.award_pts) || 0
    }
    // 겸직은 바뀌었을 때만 보냄 — 마이그레이션 전 DB(컬럼 없음)에서도 나머지 수정은 되게
    const nextPosts = cleanPosts()
    if (JSON.stringify(nextPosts) !== JSON.stringify(concurrentPostsOf(e))) patch.concurrent_posts = nextPosts
    const { error: err } = await supabase.from('employees').update(patch).eq('id', e.id)
    if (err) {
      setSaving(false)
      setError(/concurrent_posts/.test(err.message)
        ? '겸직 칸이 아직 DB에 없어요 — supabase/migrations/2026-10-20_concurrent_posts.sql 을 먼저 실행해주세요.'
        : /award_(ext|int)_pts/.test(err.message)
          ? '대외/사내 포상 칸이 아직 DB에 없어요 — supabase/migrations/2026-12-23_award_split.sql 을 먼저 실행해주세요. (그 전엔 대외·사내 칸을 비우고 저장하면 예전처럼 합계로 저장돼요)'
          : err.message)
      return
    }
    // 입·퇴사 관리(입사자 목록)도 같은 입사일로 맞춤
    try {
      await syncHireFromEmployee(e, { ...patch, id: e.id })
    } catch (syncErr) {
      setSaving(false); setError(`정보는 저장됐지만 입·퇴사 관리 입사일 반영에 실패했어요: ${syncErr.message}`); return
    }
    if (logTransfer && pendingTransfers.length) {
      const { error: tErr } = await supabase.from('transfers').insert(pendingTransfers.map((t) => ({
        ...t, employee_id: e.id, name: patch.name, rank: patch.rank, effective_date: transferDate || new Date().toISOString().slice(0, 10), status: '승인완료',
      })))
      if (tErr) { setSaving(false); setError(`정보는 저장됐지만 발령 기록에 실패했어요: ${tErr.message}`); return }
    }
    setSaving(false)
    onSaved()
  }

  // 잘못 등록한 직원 데이터를 통째로 지움 — 실제 퇴사자는 '입·퇴사 관리'의 퇴사 처리(보관·복구 가능)를 써야 함
  const [deleting, setDeleting] = useState(false)
  const remove = async () => {
    if (!window.confirm(
      `${e.name} 직원 데이터를 완전히 삭제할까요?\n\n` +
      '평가 이력·어학/자격증/기술성과·비고·정성평가 코멘트·발령 기록까지 함께 지워지고 되돌릴 수 없어요.\n' +
      '실제 퇴사자라면 취소하고 "입·퇴사 관리"에서 퇴사 처리해주세요(보관·복구 가능).'
    )) return
    if (window.prompt(`확인을 위해 이름(${e.name})을 입력해주세요`)?.trim() !== e.name) {
      setError('이름이 일치하지 않아 삭제하지 않았어요'); return
    }
    setError(''); setDeleting(true)
    // on delete cascade가 없는 테이블들 — 발령 기록은 같이 지우고, 퇴사 기록은 연결만 끊음
    const { error: tErr } = await supabase.from('transfers').delete().eq('employee_id', e.id)
    const { error: rErr } = tErr ? {} : await supabase.from('resignations').update({ employee_id: null }).eq('employee_id', e.id)
    const { error: dErr } = tErr || rErr ? {} : await supabase.from('employees').delete().eq('id', e.id)
    const err = tErr || rErr || dErr
    setDeleting(false)
    if (err) { setError(`삭제 실패: ${err.message}`); return }
    onDeleted()
  }

  return (
    <Modal title={`${e.name} 정보 수정`} onClose={onClose} width={520}>
      <form onSubmit={submit}>
        <label style={lbl}>이름</label>
        <input style={field} required value={form.name} onChange={set('name')} />

        <label style={lbl}>입사일</label>
        <input style={field} type="date" value={form.join_date} onChange={set('join_date')} />

        <label style={lbl}>위치</label>
        <LocationPicker value={form.locations} onChange={(v) => setForm({ ...form, locations: v })} />

        <div style={{ display: 'flex', gap: 8 }}>
          {['division', 'dept', 'team'].map((k) => (
            <div key={k} style={{ flex: 1, minWidth: 0 }}>
              <CascadeSelect
                label={ORG_LEVEL_LABEL[k]} value={form[k]} options={orgOptions[k]}
                onChange={(v) => { setForm({ ...form, [k]: v }); setCustom({ ...custom, [k]: '' }) }}
                customValue={custom[k]} onCustomChange={(v) => setCustom({ ...custom, [k]: v })}
              />
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <div style={{ flex: 1 }}><label style={lbl}>직급</label><input style={field} required value={form.rank} onChange={set('rank')} /></div>
          <div style={{ flex: 1 }}>
            <label style={lbl}>직군</label>
            <select style={field} value={form.track} onChange={set('track')}>
              {TRACKS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>
          <div style={{ flex: 1 }}><label style={lbl}>연차</label><input style={field} type="number" value={form.level} onChange={set('level')} /></div>
        </div>

        <label style={lbl}>직책 (부문장·본부장·팀장 등 조직장이면 지정 — 조직도에 장으로 표시돼요. 아니면 팀원)</label>
        <RoleSelect value={form.role} onChange={(v) => setForm((f) => ({ ...f, role: v }))} />

        <label style={lbl}>겸직 (본 소속 외에 추가로 맡는 소속·직책 — 예: 본부장이면서 다른 부문의 부문장대행이면 그 부문 + 부문장대행)</label>
        {posts.map((p, i) => (
          <div key={i} style={{ background: '#f8fafc', borderRadius: 8, padding: '8px 10px 2px', marginBottom: 8 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              {['division', 'dept', 'team'].map((k) => (
                <div key={k} style={{ flex: 1, minWidth: 0 }}>
                  <CascadeSelect
                    label={ORG_LEVEL_LABEL[k]} value={p[k]} options={postOptions(p, k)}
                    onChange={(v) => {
                      // 상위 단계를 바꾸면 하위 선택은 비움
                      const lower = k === 'division' ? { dept: '', team: '' } : k === 'dept' ? { team: '' } : {}
                      updatePost(i, { [k]: v, ...lower, custom: { ...p.custom, [k]: '' } })
                    }}
                    customValue={p.custom[k]} onCustomChange={(v) => updatePost(i, { custom: { ...p.custom, [k]: v } })}
                  />
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <RoleSelect value={p.role} emptyLabel="겸직 직책 선택" onChange={(v) => updatePost(i, { role: v })} />
              <button
                type="button" title="이 겸직 삭제" onClick={() => setPosts(posts.filter((_, j) => j !== i))}
                style={{ ...btnGhost, padding: '6px 10px', marginBottom: 10 }}
              >✕</button>
            </div>
          </div>
        ))}
        <button
          type="button" style={{ ...btnGhost, padding: '5px 12px', fontSize: 12, marginBottom: 12 }}
          onClick={() => setPosts([...posts, { division: '', dept: '', team: '', role: '', custom: { division: '', dept: '', team: '' } }])}
        >+ 겸직 추가</button>

        <label style={{ ...lbl, display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={form.backfill_full_tenure} onChange={setChecked('backfill_full_tenure')} />
          경력직 인정포인트 적용 (7월 2일 이후 입사자=당해년도 평가 미대상자 일 경우체크)
        </label>

        <div style={{ display: 'flex', gap: 8 }}>
          <div style={{ flex: 1 }}><label style={lbl}>휴직시작일</label><input style={field} type="date" value={form.leave_start_date} onChange={set('leave_start_date')} /></div>
          <div style={{ flex: 1 }}><label style={lbl}>휴직종료일</label><input style={field} type="date" value={form.leave_end_date} onChange={set('leave_end_date')} /></div>
        </div>
        {monthsBetween(form.leave_start_date, form.leave_end_date) === null && (
          <div>
            <label style={lbl}>휴직 연차 (시작·종료일 없을 때만 직접 입력, 예: 1.25 = 1년 3개월)</label>
            <input style={field} type="number" step="0.01" value={form.leave_years} onChange={set('leave_years')} />
          </div>
        )}

        <label style={lbl}>포상가점 — 대외 건당 2P(최대 {AWARD_EXT_CAP}P) · 사내 건당 1P(최대 {AWARD_INT_CAP}P)</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input style={field} type="number" step="0.5" min="0" placeholder="대외 포상 P" value={form.award_ext_pts} onChange={set('award_ext_pts')} />
          <input style={field} type="number" step="0.5" min="0" placeholder="사내 포상 P" value={form.award_int_pts} onChange={set('award_int_pts')} />
        </div>
        {!hasAwardSplit(e) && (form.award_ext_pts === '' && form.award_int_pts === '') && (
          <div style={{ fontSize: 11, color: '#b45309', marginTop: 4 }}>
            예전 방식(합계) {Number(e.award_pts || 0)}P로 들어가 있어요. 대외·사내로 나눠 입력하면 그때부터 한도가 적용돼요.
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
              <span>합계 그대로 둘 때:</span>
              <input style={{ ...field, width: 90, marginBottom: 0 }} type="number" step="0.5" value={form.award_pts} onChange={set('award_pts')} />
            </div>
          </div>
        )}

        <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 10 }}>
          어학·자격가점·기술성과는 상세화면의 "어학"·"자격증"·"기술성과" 카드에서, 비고(+/−/o)와 정성평가 코멘트
          이력은 "승진리스트 검토 참고사항"에서 각각 직접 등록·수정해주세요.
        </div>

        {pendingTransfers.length > 0 && (
          <div style={{ background: '#f8fafc', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px', marginBottom: 10 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              <input type="checkbox" checked={logTransfer} onChange={(ev) => setLogTransfer(ev.target.checked)} />
              발령 탭에도 기록
            </label>
            {logTransfer && (
              <>
                <div style={{ fontSize: 12, color: '#475569', margin: '8px 0', lineHeight: 1.7 }}>
                  {pendingTransfers.map((t, i) => (
                    <div key={i}><b>{t.type}</b> {t.from_value} → <span style={{ color: P, fontWeight: 600 }}>{t.to_value}</span></div>
                  ))}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                  발령일
                  <input type="date" style={{ ...field, marginBottom: 0, width: 160 }} value={transferDate} onChange={(ev) => setTransferDate(ev.target.value)} />
                </div>
              </>
            )}
          </div>
        )}

        {error && <div style={{ color: '#dc2626', fontSize: 12, marginBottom: 10 }}>{error}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
          <button
            type="button" onClick={remove} disabled={saving || deleting}
            style={{ ...btnGhost, color: '#dc2626', borderColor: '#fecaca', marginRight: 'auto' }}
          >{deleting ? '삭제 중…' : '직원 삭제'}</button>
          <button type="button" style={btnGhost} onClick={onClose}>취소</button>
          <button type="submit" style={btnPrimary} disabled={saving || deleting}>{saving ? '저장 중…' : '저장'}</button>
        </div>
      </form>
    </Modal>
  )
}

// 날짜+텍스트가 계속 쌓이는 시계열 로그 UI — 비고(근태 등 특이사항)와 정성평가 코멘트 둘 다 이 모양이라 공용화함
function TimelineLog({ entries, entriesError, dateKey, onAdd, onDelete, placeholder, emptyLabel }) {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  const submit = async (ev) => {
    ev.preventDefault()
    if (!text.trim()) return
    setSaving(true); setErr('')
    try {
      await onAdd(date, text.trim())
      setText('')
    } catch (e) {
      setErr(e.message)
    } finally {
      setSaving(false)
    }
  }

  const remove = async (id) => {
    if (!window.confirm('이 항목을 삭제할까요?')) return
    try {
      await onDelete(id)
    } catch (e) {
      setErr(e.message)
    }
  }

  return (
    <div>
      {entries === null ? (
        <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 12 }}>불러오는 중…</div>
      ) : entries.length === 0 ? (
        <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 12 }}>{emptyLabel}</div>
      ) : (
        <div style={{ marginBottom: 12 }}>
          {entries.map((row) => (
            <div key={row.id} style={{ display: 'flex', gap: 10, padding: '8px 0', borderBottom: '1px solid #f8fafc' }}>
              <div style={{ fontSize: 11, color: '#94a3b8', minWidth: 78, paddingTop: 2 }}>{row[dateKey]}</div>
              <div style={{ flex: 1, fontSize: 13, color: '#334155', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{row.text}</div>
              <button
                type="button" onClick={() => remove(row.id)} title="삭제"
                style={{ background: 'none', border: 'none', color: '#cbd5e1', cursor: 'pointer', fontSize: 13, padding: 0 }}
              >✕</button>
            </div>
          ))}
        </div>
      )}
      <form onSubmit={submit} style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <input
          type="date" value={date} onChange={(ev) => setDate(ev.target.value)}
          style={{ ...field, marginBottom: 0, width: 140, flexShrink: 0 }}
        />
        <textarea
          value={text} onChange={(ev) => setText(ev.target.value)}
          placeholder={placeholder}
          style={{ ...field, marginBottom: 0, flex: 1, minHeight: 38, resize: 'vertical', fontFamily: 'inherit' }}
        />
        <button type="submit" style={{ ...btnPrimary, flexShrink: 0 }} disabled={saving || !text.trim()}>
          {saving ? '추가 중…' : '추가'}
        </button>
      </form>
      {(err || entriesError) && <div style={{ color: '#dc2626', fontSize: 12, marginTop: 8 }}>{err || entriesError?.message}</div>}
    </div>
  )
}

// 어학 카드에서 다루는 3개 언어 — 각각 점수(0.5~4P, 기준표 참고)와 평생인정 여부를 따로 관리
const LANGUAGES = [
  { key: 'eng', label: '영어' },
  { key: 'cn', label: '중국어' },
  { key: 'jp', label: '일본어' },
]

// ═══ 보류 포인트 처리 — "연차 일괄 +1"로 연차가 마이너스→플러스로 넘어간 순간 얼려둔 평가+경력인정
// 포인트를 담당자가 수동으로 반영여부·반영포인트를 정해서 승인하는 카드. 얼린 원본값(pendingPoints)은
// 불변이고, 반영여부/반영포인트만 바꿀 수 있음 — 바꿔서 저장할 때마다 이력에 남음(감사용). ═══
function PendingBackfillCard({ pendingPoints, resolved, releasePoints, log, logError, onSave }) {
  const initial = { resolved: !!resolved, releasePoints: releasePoints || 0 }
  const [form, setForm] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => { setForm(initial) }, [resolved, releasePoints]) // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = form.resolved !== initial.resolved || Number(form.releasePoints) !== Number(initial.releasePoints)

  const save = async () => {
    setSaving(true); setErr(''); setSaved(false)
    try {
      await onSave(form.resolved, Number(form.releasePoints) || 0)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (e) {
      setErr(e.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{ ...crd, border: `1px solid ${form.resolved ? '#bbf7d0' : '#fde68a'}`, background: form.resolved ? '#f0fdf4' : '#fffbeb' }}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>⏸ 보류 포인트 처리</div>
      <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 16 }}>
        연차가 마이너스에서 플러스로 넘어간 시점의 평가+경력인정 포인트예요. 자동으로 총점에 안 들어가고,
        아래에서 반영 여부·반영 포인트를 직접 정해야 총점에 가산돼요.
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 24, marginBottom: 16, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 11, color: '#64748b' }}>보류 포인트 (원본, 고정값)</div>
          <div style={{ fontSize: 20, fontWeight: 800 }}>{pendingPoints ?? 0}P</div>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13 }}>
          <input type="checkbox" checked={form.resolved} onChange={(ev) => setForm({ ...form, resolved: ev.target.checked })} />
          반영 여부
        </label>
        <div>
          <label style={{ ...lbl, marginTop: 0 }}>반영 포인트</label>
          <input
            style={{ ...field, marginBottom: 0, width: 100 }} type="number" step="0.5"
            value={form.releasePoints} onChange={(ev) => setForm({ ...form, releasePoints: ev.target.value })}
          />
        </div>
        <button
          type="button" onClick={save} disabled={!dirty || saving}
          style={{
            padding: '7px 16px', borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: dirty ? 'pointer' : 'default',
            border: 'none', background: dirty ? P : '#e2e8f0', color: dirty ? '#fff' : '#94a3b8',
          }}
        >
          {saving ? '저장 중…' : '저장'}
        </button>
        {saved && <span style={{ color: G, fontSize: 11, fontWeight: 600 }}>✓ 저장됨</span>}
        {err && <span style={{ color: '#dc2626', fontSize: 11 }}>{err}</span>}
      </div>

      <div style={{ fontSize: 12, color: '#64748b', fontWeight: 600, marginBottom: 8 }}>처리 이력</div>
      {log === null ? (
        <div style={{ fontSize: 12, color: '#94a3b8' }}>불러오는 중…</div>
      ) : log.length === 0 ? (
        <div style={{ fontSize: 12, color: '#94a3b8' }}>이력이 없습니다</div>
      ) : (
        <div>
          {log.map((row) => (
            <div key={row.id} style={{ display: 'flex', gap: 10, padding: '8px 0', borderBottom: '1px solid #f8fafc' }}>
              <div style={{ fontSize: 11, color: '#94a3b8', minWidth: 130, paddingTop: 2 }}>
                {new Date(row.created_at).toISOString().slice(0, 16).replace('T', ' ')}
              </div>
              <div style={{ flex: 1, fontSize: 13, color: '#334155' }}>
                {row.event_type === 'frozen'
                  ? `보류 포인트 ${row.held_points}P 얼림`
                  : `반영 여부 ${row.resolved ? 'O' : 'X'} · 반영 포인트 ${row.release_points}P로 저장`}
                {row.changed_by && <span style={{ color: '#94a3b8' }}> (처리: {row.changed_by})</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      {logError && <div style={{ color: '#dc2626', fontSize: 12, marginTop: 8 }}>{logError.message}</div>}
    </div>
  )
}

// ═══ 어학 — 영어/중국어/일본어 점수·평생인정 여부. 값을 바꾸면 선택만 되고, "저장"을 눌러야 실제 반영됨.
// 배점 기준(AL/IH/IM3/IM2/IM1 → 4/3/2/1/0.5P)은 기준표 화면에 참고용으로만 실어두고, 여기선 그냥 결과 점수만 입력받음.
// (말하기 시험 외 기타 외국어 시험은 직무자격과 같은 배점이라 "자격증" 카드에 직무자격으로 등록해주세요.) ═══
function LanguageSection({ eng_pts, eng_lifetime, cn_pts, cn_lifetime, jp_pts, jp_lifetime, onSave }) {
  const initial = {
    eng_pts: eng_pts || 0, eng_lifetime: !!eng_lifetime,
    cn_pts: cn_pts || 0, cn_lifetime: !!cn_lifetime,
    jp_pts: jp_pts || 0, jp_lifetime: !!jp_lifetime,
  }
  const [form, setForm] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => { setForm(initial) }, [eng_pts, eng_lifetime, cn_pts, cn_lifetime, jp_pts, jp_lifetime]) // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = JSON.stringify(form) !== JSON.stringify(initial)

  const save = async () => {
    setSaving(true); setErr(''); setSaved(false)
    try {
      await onSave({
        eng_pts: Number(form.eng_pts) || 0, eng_lifetime: form.eng_lifetime,
        cn_pts: Number(form.cn_pts) || 0, cn_lifetime: form.cn_lifetime,
        jp_pts: Number(form.jp_pts) || 0, jp_lifetime: form.jp_lifetime,
      })
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (e) {
      setErr(e.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={crd}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>🌐 어학</div>
      <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 16 }}>
        승진포인트 합산 + 사무직(외국어필수) 과장·차장 필수요건(Im3=2점 이상 또는 평생인정) 판정에 같이 쓰여요.
        배점 기준(등급별 점수)은 기준표 화면을 참고해주세요.
      </div>
      <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
        {LANGUAGES.map(({ key, label }) => (
          <div key={key} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            <div>
              <label style={{ ...lbl, marginTop: 0 }}>{label}점수</label>
              <input
                style={{ ...field, marginBottom: 0, width: 90 }} type="number" step="0.5"
                value={form[`${key}_pts`]} onChange={(ev) => setForm({ ...form, [`${key}_pts`]: ev.target.value })}
              />
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 12, paddingBottom: 10 }}>
              <input
                type="checkbox" checked={form[`${key}_lifetime`]}
                onChange={(ev) => setForm({ ...form, [`${key}_lifetime`]: ev.target.checked })}
              /> AL/IH 평생인정
            </label>
          </div>
        ))}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingBottom: 10 }}>
          <button
            type="button" onClick={save} disabled={!dirty || saving}
            style={{
              padding: '7px 16px', borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: dirty ? 'pointer' : 'default',
              border: 'none', background: dirty ? P : '#e2e8f0', color: dirty ? '#fff' : '#94a3b8',
            }}
          >
            {saving ? '저장 중…' : '저장'}
          </button>
          {saved && <span style={{ color: G, fontSize: 11, fontWeight: 600 }}>✓ 저장됨</span>}
          {err && <span style={{ color: '#dc2626', fontSize: 11 }}>{err}</span>}
        </div>
      </div>
    </div>
  )
}

// ═══ 자격 가점 — 전문자격(건당3P·최대6P)/직무자격(건당1P·최대3P)을 건별로 입력받아 카테고리 상한 자동 적용 ═══
function CertSection({ employeeId, entries, entriesError, onChanged }) {
  const [category, setCategory] = useState(CERT_CATEGORIES[0])
  const [name, setName] = useState('')
  const [validUntil, setValidUntil] = useState('')
  const [points, setPoints] = useState(CERT_CATEGORY_DEFAULT_PTS[CERT_CATEGORIES[0]])
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  const changeCategory = (cat) => { setCategory(cat); setPoints(CERT_CATEGORY_DEFAULT_PTS[cat]) }

  const submit = async (ev) => {
    ev.preventDefault()
    if (!name.trim()) return
    setSaving(true); setErr('')
    try {
      await addCertEntry(employeeId, { category, name: name.trim(), valid_until: validUntil, points: Number(points) || 0 })
      setName(''); setValidUntil('')
      onChanged()
    } catch (e) {
      setErr(e.message)
    } finally {
      setSaving(false)
    }
  }

  const remove = async (entryId) => {
    if (!window.confirm('이 항목을 삭제할까요?')) return
    try {
      await deleteCertEntry(entryId, employeeId)
      onChanged()
    } catch (e) {
      setErr(e.message)
    }
  }

  const reviewDate = certReviewDate()
  const byCat = {}
  ;(entries || []).filter((e) => isCertValid(e, reviewDate)).forEach((e) => { byCat[e.category] = (byCat[e.category] || 0) + Number(e.points || 0) })

  return (
    <div style={crd}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>🎓 자격증</div>
      <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 16 }}>
        전문자격(국가전문자격·기술사·기능장·기사): 건당 3P(최대 6P) · 직무자격(산업기사·국가공인 민간자격·말하기 외 어학시험): 건당 1P(최대 3P) — 카테고리 상한을 넘을 경우는 반영되지 않습니다.
        유효기간이 있는 자격은 승진 심사 기준일({reviewDate})에 유효한 것만 반영되고, 유효기간이 없으면 평생 인정이에요.
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
        {CERT_CATEGORIES.map((cat) => (
          <div key={cat}>
            <div style={{ fontSize: 11, color: '#64748b', marginBottom: 4 }}>{cat}</div>
            <Prog current={Math.min(byCat[cat] || 0, CERT_CATEGORY_CAP[cat])} max={CERT_CATEGORY_CAP[cat]} />
          </div>
        ))}
      </div>

      {entries === null ? (
        <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 12 }}>불러오는 중…</div>
      ) : entries.length === 0 ? (
        <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 12 }}>등록된 자격증이 없습니다</div>
      ) : (
        <div style={{ marginBottom: 12 }}>
          {entries.map((row) => (
            <div key={row.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid #f8fafc' }}>
              <Bd color="#6366f1" bg="#eef2ff">{row.category}</Bd>
              <div style={{ flex: 1, fontSize: 13, color: '#334155' }}>{row.name}</div>
              <div style={{ fontSize: 11, color: isCertValid(row, reviewDate) ? '#94a3b8' : R, minWidth: 90 }}>
                {row.valid_until ? `~${row.valid_until}` : '평생인정'}{!isCertValid(row, reviewDate) && ' · 만료(미반영)'}
              </div>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#6366f1', minWidth: 32, textAlign: 'right' }}>{row.points}P</div>
              <button
                type="button" onClick={() => remove(row.id)} title="삭제"
                style={{ background: 'none', border: 'none', color: '#cbd5e1', cursor: 'pointer', fontSize: 13, padding: 0 }}
              >✕</button>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={submit} style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <div>
          <label style={{ ...lbl, marginTop: 0 }}>구분</label>
          <select style={{ ...field, marginBottom: 0, width: 100 }} value={category} onChange={(ev) => changeCategory(ev.target.value)}>
            {CERT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div style={{ flex: 1, minWidth: 140 }}>
          <label style={{ ...lbl, marginTop: 0 }}>자격증명</label>
          <input style={{ ...field, marginBottom: 0 }} value={name} onChange={(ev) => setName(ev.target.value)} placeholder="예: 정보처리기사" />
        </div>
        <div>
          <label style={{ ...lbl, marginTop: 0 }}>유효기간(비우면 평생인정)</label>
          <input style={{ ...field, marginBottom: 0, width: 150 }} type="date" value={validUntil} onChange={(ev) => setValidUntil(ev.target.value)} />
        </div>
        <div>
          <label style={{ ...lbl, marginTop: 0 }}>점수</label>
          <input style={{ ...field, marginBottom: 0, width: 70 }} type="number" step="0.5" value={points} onChange={(ev) => setPoints(ev.target.value)} />
        </div>
        <button type="submit" style={{ ...btnPrimary, flexShrink: 0 }} disabled={saving || !name.trim()}>
          {saving ? '추가 중…' : '추가'}
        </button>
      </form>
      {(err || entriesError) && <div style={{ color: '#dc2626', fontSize: 12, marginTop: 8 }}>{err || entriesError?.message}</div>}
    </div>
  )
}

// ═══ 기술성과 — 특허/논문/실용신안/디자인을 건별로 입력받아 전체 상한(최대4P) 자동 적용 ═══
function TechSection({ employeeId, entries, entriesError, onChanged }) {
  const [category, setCategory] = useState(TECH_CATEGORIES[0])
  const [name, setName] = useState('')
  const [achievedDate, setAchievedDate] = useState('')
  const [points, setPoints] = useState(TECH_CATEGORY_DEFAULT_PTS[TECH_CATEGORIES[0]])
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  const changeCategory = (cat) => { setCategory(cat); setPoints(TECH_CATEGORY_DEFAULT_PTS[cat]) }

  const submit = async (ev) => {
    ev.preventDefault()
    if (!name.trim()) return
    setSaving(true); setErr('')
    try {
      await addTechEntry(employeeId, { category, name: name.trim(), achieved_date: achievedDate, points: Number(points) || 0 })
      setName(''); setAchievedDate('')
      onChanged()
    } catch (e) {
      setErr(e.message)
    } finally {
      setSaving(false)
    }
  }

  const remove = async (entryId) => {
    if (!window.confirm('이 항목을 삭제할까요?')) return
    try {
      await deleteTechEntry(entryId, employeeId)
      onChanged()
    } catch (e) {
      setErr(e.message)
    }
  }

  const total = (entries || []).reduce((s, e) => s + Number(e.points || 0), 0)

  return (
    <div style={crd}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>🔬 기술성과 (특허·논문)</div>
      <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 16 }}>
        해외특허·국제논문 건당 2P · 국내특허·국내논문 건당 1.5P · 실용신안 건당 1P · 디자인 건당 0.5P (합계 최대 4P) — 상한을 넘을 경우는 반영되지 않습니다.<br />
        현 직급으로 승진한 뒤(현 승진 차수 안)에 등록·게재된 실적만 확인해서 입력해주세요. 공동 발명자·저자는 50%로 입력.
      </div>

      <div style={{ marginBottom: 16 }}>
        <Prog current={Math.min(total, TECH_TOTAL_CAP)} max={TECH_TOTAL_CAP} />
      </div>

      {entries === null ? (
        <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 12 }}>불러오는 중…</div>
      ) : entries.length === 0 ? (
        <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 12 }}>등록된 기술성과가 없습니다</div>
      ) : (
        <div style={{ marginBottom: 12 }}>
          {entries.map((row) => (
            <div key={row.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid #f8fafc' }}>
              <Bd color="#8b5cf6" bg="#f5f3ff">{row.category}</Bd>
              <div style={{ flex: 1, fontSize: 13, color: '#334155' }}>{row.name}</div>
              <div style={{ fontSize: 11, color: '#94a3b8', minWidth: 90 }}>{row.achieved_date || ''}</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#8b5cf6', minWidth: 32, textAlign: 'right' }}>{row.points}P</div>
              <button
                type="button" onClick={() => remove(row.id)} title="삭제"
                style={{ background: 'none', border: 'none', color: '#cbd5e1', cursor: 'pointer', fontSize: 13, padding: 0 }}
              >✕</button>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={submit} style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <div>
          <label style={{ ...lbl, marginTop: 0 }}>구분</label>
          <select style={{ ...field, marginBottom: 0, width: 110 }} value={category} onChange={(ev) => changeCategory(ev.target.value)}>
            {TECH_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div style={{ flex: 1, minWidth: 140 }}>
          <label style={{ ...lbl, marginTop: 0 }}>특허/논문명</label>
          <input style={{ ...field, marginBottom: 0 }} value={name} onChange={(ev) => setName(ev.target.value)} placeholder="예: OOO 장치" />
        </div>
        <div>
          <label style={{ ...lbl, marginTop: 0 }}>등록/게재일</label>
          <input style={{ ...field, marginBottom: 0, width: 150 }} type="date" value={achievedDate} onChange={(ev) => setAchievedDate(ev.target.value)} />
        </div>
        <div>
          <label style={{ ...lbl, marginTop: 0 }}>점수</label>
          <input style={{ ...field, marginBottom: 0, width: 70 }} type="number" step="0.5" value={points} onChange={(ev) => setPoints(ev.target.value)} />
        </div>
        <button type="submit" style={{ ...btnPrimary, flexShrink: 0 }} disabled={saving || !name.trim()}>
          {saving ? '추가 중…' : '추가'}
        </button>
      </form>
      {(err || entriesError) && <div style={{ color: '#dc2626', fontSize: 12, marginTop: 8 }}>{err || entriesError?.message}</div>}
    </div>
  )
}

// 비고 +/−/o 요약 선택기 — 버튼 클릭은 "선택"만 하고, 실수로 바로 저장되지 않게 별도 "저장" 버튼을 눌러야 실제 반영됨
function NoteFlagEditor({ noteFlag, onSave }) {
  const [selected, setSelected] = useState(noteFlag)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => { setSelected(noteFlag) }, [noteFlag]) // 서버에서 새로 불러온 값(저장 성공 후 등)으로 동기화

  const dirty = selected !== noteFlag

  const save = async () => {
    setSaving(true); setErr(''); setSaved(false)
    try {
      await onSave(selected)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (e) {
      setErr(e.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div style={{ display: 'flex', gap: 4 }}>
        {['+', 'o', '-'].map((f) => (
          <button
            key={f} type="button" onClick={() => setSelected(f)} title={f === '+' ? '긍정' : f === '-' ? '부정(근태 등 문제)' : '특이사항 없음'}
            style={{
              width: 26, height: 26, borderRadius: 6, cursor: 'pointer', fontSize: 12, fontWeight: 700,
              border: f === selected ? '2px solid #334155' : '1px solid var(--border)',
              background: f === selected ? '#f1f5f9' : '#fff', color: '#475569',
            }}
          >
            {f === '-' ? '−' : f}
          </button>
        ))}
      </div>
      <button
        type="button" onClick={save} disabled={!dirty || saving}
        style={{
          padding: '4px 12px', borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: dirty ? 'pointer' : 'default',
          border: 'none', background: dirty ? P : '#e2e8f0', color: dirty ? '#fff' : '#94a3b8',
        }}
      >
        {saving ? '저장 중…' : '저장'}
      </button>
      {saved && <span style={{ color: G, fontSize: 11, fontWeight: 600 }}>✓ 저장됨</span>}
      {err && <span style={{ color: '#dc2626', fontSize: 11 }}>{err}</span>}
    </>
  )
}

// ═══ 승진리스트 검토 참고사항 — 포인트 계산엔 안 들어가지만 승진후보 뽑을 때 같이 봐야 할 정성적 정보 ═══
// - 비고: 근태 등 특이사항. 목록에 뜨는 +/−/o 요약은 여기서 바로 바꾸고, 상세 내용은 정성평가처럼 계속 이어지는 로그
// - 정성평가 코멘트 이력: 문제 생길 때마다 날짜 찍어 바로 이 화면에서 추가 → 계속 이어지는 시계열 로그
function QualitativeReviewSection({
  employeeId, noteFlag, onFlagChanged,
  noteEntries, noteEntriesError, onNoteEntriesChanged,
  comments, commentsError, onCommentsChanged,
}) {
  return (
    <div style={crd}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>📌 승진리스트 검토 참고사항</div>
      <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 16 }}>
        승진포인트 계산엔 반영되지 않는 정성적 판단 근거예요 — 승진후보를 뽑을 때 같이 참고해주세요.
      </div>

      <div style={{ paddingBottom: 16, marginBottom: 16, borderBottom: '1px solid #f1f5f9' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
          <span style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>비고 (근태 등 특이사항) — 목록 요약</span>
          <NoteFlagEditor noteFlag={noteFlag} onSave={onFlagChanged} />
        </div>
        <TimelineLog
          entries={noteEntries} entriesError={noteEntriesError} dateKey="entry_date"
          onAdd={async (date, text) => { await addNoteEntry(employeeId, date, text); onNoteEntriesChanged() }}
          onDelete={async (id) => { await deleteNoteEntry(id); onNoteEntriesChanged() }}
          placeholder="지각·징계 등 특이사항을 남기면 계속 이어서 쌓여요"
          emptyLabel="등록된 특이사항이 없습니다"
        />
      </div>

      <div>
        <div style={{ fontSize: 12, color: '#64748b', fontWeight: 600, marginBottom: 8 }}>정성평가 코멘트 이력</div>
        <TimelineLog
          entries={comments} entriesError={commentsError} dateKey="comment_date"
          onAdd={async (date, text) => { await addEvalComment(employeeId, date, text); onCommentsChanged() }}
          onDelete={async (id) => { await deleteEvalComment(id); onCommentsChanged() }}
          placeholder="문제 상황이나 특이사항을 코멘트로 남기면 계속 이어서 쌓여요"
          emptyLabel="등록된 코멘트가 없습니다"
        />
      </div>
    </div>
  )
}

// 휴직시작일·종료일이 둘 다 있으면 개월수 계산(EmployeeList.jsx의 동일 함수와 같은 규칙), 아니면 null
function monthsBetween(startStr, endStr) {
  const s = startStr && startStr.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const en = endStr && endStr.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!s || !en) return null
  const sy = Number(s[1]), sm = Number(s[2]), sd = Number(s[3])
  const ey = Number(en[1]), em = Number(en[2]), ed = Number(en[3])
  let months = (ey - sy) * 12 + (em - sm)
  if (ed < sd) months -= 1
  return Math.max(0, months)
}
