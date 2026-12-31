import { supabase } from '../supabaseClient'
import { todayStr } from '../components/ui'

// 직원 정보(직원관리 > 정보 수정)에서 입사일을 고치면 입·퇴사 관리의 입사자 목록(hires)도 같이 맞춤.
// 입·퇴사 관리는 hires 테이블만 읽어서, 직원 정보만 고치면 화면에 반영이 안 되던 문제 대응.
// - 같은 이름의 입사자 행이 하나면 그 행의 입사일을 새 날짜로 (동명이인 직원이 있으면 예전 입사일까지 같을 때만)
// - 입사자 행이 없고 입사일이 오늘 이후면 입사 예정자로 새로 추가 (직원 명단에만 먼저 넣어둔 경우)
// 날짜가 그대로여도 저장할 때마다 확인하므로, 이미 직원 정보만 고쳐둔 사람도 [저장] 한 번이면 맞춰짐
export async function syncHireFromEmployee(before, after) {
  const joinDate = after.join_date
  if (!joinDate) return
  const names = [...new Set([before.name, after.name].filter(Boolean))]
  const [{ data: hires, error: e1 }, { data: sameEmps, error: e2 }] = await Promise.all([
    supabase.from('hires').select('id, name, join_date').in('name', names),
    supabase.from('employees').select('id').eq('name', after.name),
  ])
  if (e1) throw e1
  if (e2) throw e2

  const homonym = (sameEmps || []).length > 1
  let target = null
  if (hires.length === 1 && (!homonym || hires[0].join_date === before.join_date || hires[0].join_date === joinDate)) target = hires[0]
  else if (hires.length > 1) target = hires.find((h) => h.join_date === before.join_date) || null

  const orgFields = { name: after.name, division: after.division, dept: after.dept, team: after.team, rank: after.rank, locations: after.locations || [] }
  if (target) {
    // 입사일·이름뿐 아니라 소속(부문·본부·팀)·직급·근무지가 바뀌어도 입사자 행에 반영
    const { data: cur, error: e4 } = await supabase.from('hires').select('division, dept, team, rank, locations').eq('id', target.id).single()
    if (e4) throw e4
    const changed = target.join_date !== joinDate || target.name !== after.name
      || ['division', 'dept', 'team', 'rank'].some((k) => (cur[k] || null) !== (orgFields[k] || null))
      || JSON.stringify(cur.locations || []) !== JSON.stringify(orgFields.locations)
    if (changed) {
      const { error } = await supabase.from('hires').update({ ...orgFields, join_date: joinDate }).eq('id', target.id)
      if (error) throw error
    }
  } else if (hires.length === 0 && joinDate >= todayStr()) {
    const { error } = await supabase.from('hires').insert({ ...orgFields, join_date: joinDate, status: '입사확정' })
    if (error) throw error
  }

  // 온보딩 입사일도 맞춤 (있을 때만)
  const { error: e3 } = await supabase.from('onboarding').update({ join_date: joinDate }).eq('employee_id', after.id)
  if (e3) throw e3
}
