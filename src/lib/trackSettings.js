// 외국어필수 직군 대상 조직 목록 — point_settings(싱글턴).foreign_lang_orgs 에 저장
import { supabase } from '../supabaseClient'
import { DEFAULT_FOREIGN_LANG_ORGS, setForeignLangOrgs, getForeignLangOrgs } from './constants'

// DB에서 읽어서 앱 전체(suggestTrackForDept 등)에 반영. 컬럼이 아직 없거나 실패하면 기본값 유지.
// 반환: { orgs, stored } — stored=false면 DB에 컬럼이 없어 저장 불가(마이그레이션 필요)
export async function loadForeignLangOrgs() {
  const { data, error } = await supabase.from('point_settings').select('*').eq('id', 1).maybeSingle()
  if (error || !data || !('foreign_lang_orgs' in data)) {
    return { orgs: getForeignLangOrgs(), stored: false }
  }
  setForeignLangOrgs(Array.isArray(data.foreign_lang_orgs) ? data.foreign_lang_orgs : DEFAULT_FOREIGN_LANG_ORGS)
  return { orgs: getForeignLangOrgs(), stored: true }
}

export async function saveForeignLangOrgs(list) {
  const clean = [...new Set(list.map((x) => String(x).trim()).filter(Boolean))]
  const { error } = await supabase.from('point_settings').update({ foreign_lang_orgs: clean }).eq('id', 1)
  if (error) throw error
  setForeignLangOrgs(clean)
  return clean
}
