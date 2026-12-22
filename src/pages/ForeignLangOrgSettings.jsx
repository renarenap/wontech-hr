// 기준값 설정 → "외국어필수 직군 대상 조직" 카드
// 키워드(본부·팀 이름의 일부)를 추가/삭제해 저장하면 직군 자동 제안·기준표에 반영되고,
// 지금 직원들 중 직군이 목록과 어긋나는 사람을 골라 한 번에 바꿀 수 있음
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabaseClient'
import { B, G, TRACK_LABEL, suggestTrackForDept, getForeignLangOrgs, EXEC_RANKS, baseRank } from '../lib/constants'
import { crd, thS, tdS, inp, btnPrimary, btnGhost } from '../components/ui'
import { loadForeignLangOrgs, saveForeignLangOrgs } from '../lib/trackSettings'

const chip = { display: 'inline-flex', alignItems: 'center', gap: 6, background: '#e0f2fe', color: B, borderRadius: 999, padding: '4px 10px', fontSize: 12, fontWeight: 600 }

export default function ForeignLangOrgSettings() {
  const [orgs, setOrgs] = useState(getForeignLangOrgs())
  const [savedOrgs, setSavedOrgs] = useState(getForeignLangOrgs())
  const [stored, setStored] = useState(true)
  const [newOrg, setNewOrg] = useState('')
  const [emps, setEmps] = useState(null)
  const [checked, setChecked] = useState({})
  const [busy, setBusy] = useState(null) // 'save' | 'apply'
  const [msg, setMsg] = useState(null) // { ok, text }

  const loadEmps = async () => {
    const { data, error } = await supabase.from('employees').select('id, name, division, dept, team, rank, track').in('track', ['사무', '사무외국어필수'])
    if (error) { setMsg({ ok: false, text: `직원 목록을 못 불러왔어요: ${error.message}` }); return }
    setEmps((data || []).filter((e) => !EXEC_RANKS.includes(baseRank(e.rank))))
  }

  useEffect(() => {
    loadForeignLangOrgs().then((r) => { setOrgs(r.orgs); setSavedOrgs(r.orgs); setStored(r.stored) }).catch(() => {})
    loadEmps()
  }, [])

  const dirty = orgs.join('|') !== savedOrgs.join('|')

  // 저장된 목록 기준으로, 지금 직군이 다른 사람
  const mismatches = useMemo(() => (emps || [])
    .map((e) => ({ ...e, suggested: suggestTrackForDept(e.dept, false, e.team, savedOrgs, e.division) }))
    .filter((e) => e.suggested !== e.track)
    .sort((a, b) => `${a.dept}${a.team}${a.name}`.localeCompare(`${b.dept}${b.team}${b.name}`, 'ko')), [emps, savedOrgs])

  useEffect(() => { setChecked(Object.fromEntries(mismatches.map((e) => [e.id, true]))) }, [mismatches])

  const addOrg = () => {
    const v = newOrg.trim()
    if (v && !orgs.includes(v)) setOrgs([...orgs, v])
    setNewOrg('')
  }

  const save = async () => {
    setBusy('save'); setMsg(null)
    try {
      const clean = await saveForeignLangOrgs(orgs)
      setOrgs(clean); setSavedOrgs(clean); setStored(true)
      setMsg({ ok: true, text: '외국어필수 대상 조직을 저장했어요. 아래에서 지금 직원들 직군도 맞춰주세요.' })
    } catch (e) {
      setMsg({ ok: false, text: /foreign_lang_orgs/.test(e.message || '')
        ? 'DB에 이 설정을 저장할 칸이 아직 없어요. Supabase SQL Editor에서 2026-12-16_foreign_lang_orgs_setting.sql을 한 번 실행해주세요.'
        : `저장 실패: ${e.message}` })
    }
    setBusy(null)
  }

  const selected = mismatches.filter((e) => checked[e.id])
  const apply = async () => {
    setBusy('apply'); setMsg(null)
    const fail = []
    for (const e of selected) {
      const { error } = await supabase.from('employees').update({ track: e.suggested }).eq('id', e.id)
      if (error) fail.push(`${e.name}(${error.message})`)
    }
    await loadEmps()
    setBusy(null)
    setMsg(fail.length
      ? { ok: false, text: `${selected.length - fail.length}명 변경, ${fail.length}명 실패: ${fail.join(', ')}` }
      : { ok: true, text: `${selected.length}명의 직군을 바꿨어요.` })
  }

  return (
    <div style={crd}>
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>외국어필수 직군 대상 조직</div>
      <div style={{ fontSize: 12, color: '#64748b', marginBottom: 12, lineHeight: 1.6 }}>
        부문·본부·팀 이름에 아래 단어가 들어가면 <b style={{ color: B }}>사무직(외국어필수)</b>, 아니면 <b>사무직(일반)</b>으로 봐요.
        입사자 등록·채용 화면의 직군 자동 제안과 기준표 ④에 쓰입니다. (연구직·임원은 해당 없음)
      </div>
      {!stored && (
        <div style={{ fontSize: 12, color: '#b45309', marginBottom: 10 }}>
          ⚠️ 아직 DB에 저장 칸이 없어서 기본값을 보여주고 있어요. 목록을 바꿔 저장하려면 Supabase SQL Editor에서
          <code> 2026-12-16_foreign_lang_orgs_setting.sql</code>을 한 번 실행해주세요. (아래 "직원 직군 맞추기"는 지금도 돼요)
        </div>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
        {orgs.map((o) => (
          <span key={o} style={chip}>
            {o}
            <button type="button" title="빼기" onClick={() => setOrgs(orgs.filter((x) => x !== o))}
              style={{ border: 'none', background: 'none', color: B, cursor: 'pointer', fontSize: 13, padding: 0, lineHeight: 1 }}>×</button>
          </span>
        ))}
        {!orgs.length && <span style={{ fontSize: 12, color: '#94a3b8' }}>대상 조직 없음 (모두 사무직 일반)</span>}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input style={{ ...inp, width: 200 }} placeholder="예: 해외영업, 해외CS팀" value={newOrg}
          onChange={(e) => setNewOrg(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addOrg() } }} />
        <button type="button" style={{ ...btnGhost, padding: '6px 14px' }} onClick={addOrg}>추가</button>
        <button type="button" style={{ ...btnPrimary, background: !dirty || busy ? '#94a3b8' : G, padding: '6px 14px', marginLeft: 'auto' }}
          disabled={!dirty || !!busy} onClick={save}>{busy === 'save' ? '저장 중…' : '저장'}</button>
      </div>

      {msg && <div style={{ fontSize: 12, marginTop: 10, color: msg.ok ? '#166534' : '#dc2626' }}>{msg.text}</div>}

      <div style={{ borderTop: '1px solid #f1f5f9', marginTop: 16, paddingTop: 14 }}>
        <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>직원 직군 맞추기</div>
        {!emps ? <div style={{ fontSize: 12, color: '#94a3b8' }}>불러오는 중…</div>
          : !mismatches.length ? <div style={{ fontSize: 12, color: '#64748b' }}>✓ 지금 직원들 직군이 위 목록과 모두 맞아요.</div>
          : (
            <>
              <div style={{ fontSize: 12, color: '#64748b', marginBottom: 8 }}>
                저장된 목록 기준으로 직군이 다른 직원이 <b>{mismatches.length}명</b> 있어요. 개별로 예외 처리한 사람은 체크를 풀고 바꿔주세요.
              </div>
              <div style={{ maxHeight: 320, overflow: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr>
                    <th style={thS}><input type="checkbox" checked={selected.length === mismatches.length}
                      onChange={(ev) => setChecked(Object.fromEntries(mismatches.map((e) => [e.id, ev.target.checked])))} /></th>
                    {['이름', '부문', '본부', '팀', '직급', '지금 직군', '바뀔 직군'].map((h) => <th key={h} style={thS}>{h}</th>)}
                  </tr></thead>
                  <tbody>
                    {mismatches.map((e) => (
                      <tr key={e.id}>
                        <td style={tdS}><input type="checkbox" checked={!!checked[e.id]} onChange={(ev) => setChecked({ ...checked, [e.id]: ev.target.checked })} /></td>
                        <td style={{ ...tdS, fontWeight: 600 }}>{e.name}</td>
                        <td style={tdS}>{e.division || '-'}</td>
                        <td style={tdS}>{e.dept || '-'}</td>
                        <td style={tdS}>{e.team || '-'}</td>
                        <td style={tdS}>{e.rank}</td>
                        <td style={tdS}>{TRACK_LABEL[e.track] || e.track}</td>
                        <td style={{ ...tdS, fontWeight: 600, color: e.suggested === '사무외국어필수' ? B : '#475569' }}>→ {TRACK_LABEL[e.suggested]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button type="button" style={{ ...btnPrimary, background: !selected.length || busy ? '#94a3b8' : G, padding: '6px 14px', marginTop: 10 }}
                disabled={!selected.length || !!busy} onClick={apply}>
                {busy === 'apply' ? '바꾸는 중…' : `선택한 ${selected.length}명 직군 바꾸기`}
              </button>
            </>
          )}
      </div>
    </div>
  )
}
