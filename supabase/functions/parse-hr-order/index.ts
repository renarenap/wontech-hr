// Edge Function: parse-hr-order
// 인사명령(발령) 캡처 이미지를 Claude로 판독해 발령 항목 목록(JSON)으로 돌려줍니다.
// 로그인한 사용자만 호출 가능. Anthropic API 키는 이 함수 안에서만 쓰이고 브라우저에는 노출되지 않습니다.
//
// 배포 전에 시크릿 설정:  npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
// 배포:                  npx supabase functions deploy parse-hr-order
//
// 요청 형식: POST { images: [{ data: base64(접두어 없이), media_type: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' }] }
// 응답: { orders: [{ order_no, order_date, items: [{ name, rank, type, from_value, to_value, effective_date, note }] }] }

import { createClient } from 'npm:@supabase/supabase-js@2'
import Anthropic from 'npm:@anthropic-ai/sdk'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } })

const TYPES = ['입사', '퇴사', '승진', '부서이동', '보직발령', '직책변경', '겸직', '겸직해제', '휴직', '복직', '파견', '직무변경', '근무지변경', '기타']
const str = { type: ['string', 'null'] }
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['orders'],
  properties: {
    orders: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['order_no', 'order_date', 'items'],
        properties: {
          order_no: str,
          order_date: str,
          items: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['name', 'rank', 'type', 'from_value', 'to_value', 'effective_date', 'note'],
              properties: {
                name: { type: 'string' },
                rank: str,
                type: { type: 'string', enum: TYPES },
                from_value: str,
                to_value: str,
                effective_date: str,
                note: str,
              },
            },
          },
        },
      },
    },
  },
}

const PROMPT = `첨부한 이미지는 한국 회사의 인사명령(인사발령) 문서 캡처입니다. 문서에 적힌 발령을 빠짐없이 한 명·한 건씩 뽑아 주세요.

- order_no: 인사명령 호수 (예: "제2026-045호"면 "2026-045호"). 문서에 없으면 null.
- order_date: 인사명령(시행) 일자 YYYY-MM-DD. 없으면 null.
- items[].type: ${TYPES.join('/')} 중 하나. 신규 채용·입사는 "입사", 퇴직·면직·사직은 "퇴사", 팀장 등 보직 임명/해임은 "보직발령", 소속만 바뀌면 "부서이동".
- from_value / to_value: 변경 전·후 소속이나 직급·직책을 문서 표기 그대로 (소속은 "부문 · 본부 · 팀" 순서, 가운뎃점으로 연결). 없으면 null.
- rank: 그 사람의 직급(발령 후 기준, 예: 선임연구원, 과장). 없으면 null.
- effective_date: 발령 효력일 YYYY-MM-DD. 문서 전체에 한 날짜만 있으면 그 날짜. 없으면 null.
- note: 그 밖의 특이사항(겸직 직책, 휴직 기간 등). 없으면 null.
읽을 수 없는 글자는 추측하지 말고 null로 두세요. 이미지가 여러 장이면 같은 호수는 하나로 합쳐 주세요.`

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS })
  if (req.method !== 'POST') return json({ error: 'POST만 지원합니다.' }, 405)

  try {
    const authHeader = req.headers.get('Authorization') ?? ''
    const caller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: who, error: whoErr } = await caller.auth.getUser()
    if (whoErr || !who?.user) return json({ error: '로그인한 계정만 이용할 수 있습니다.' }, 401)

    if (!Deno.env.get('ANTHROPIC_API_KEY')) {
      return json({ error: 'ANTHROPIC_API_KEY 시크릿이 설정되지 않았습니다. (npx supabase secrets set ANTHROPIC_API_KEY=...)' }, 500)
    }

    const body = await req.json().catch(() => ({}))
    const images = Array.isArray(body.images) ? body.images.slice(0, 10) : []
    if (!images.length) return json({ error: '이미지를 1장 이상 보내 주세요.' }, 400)

    const client = new Anthropic()
    const response = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{
        role: 'user',
        content: [
          ...images.map((img: { data: string; media_type: string }) => ({
            type: 'image', source: { type: 'base64', media_type: img.media_type, data: img.data },
          })),
          { type: 'text', text: PROMPT },
        ],
      }],
    } as any)

    if (response.stop_reason === 'refusal') return json({ error: '이미지를 판독하지 못했습니다(요청 거절). 다른 캡처로 다시 시도해 주세요.' }, 422)
    if (response.stop_reason === 'max_tokens') return json({ error: '발령 건수가 너무 많아 잘렸습니다. 캡처를 나눠서 올려 주세요.' }, 422)
    const text = response.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('')
    return json(JSON.parse(text), 200)
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return json({ error: 'Anthropic API 키가 올바르지 않습니다.' }, 500)
    if (e instanceof Anthropic.RateLimitError) return json({ error: '요청이 많습니다. 잠시 후 다시 시도해 주세요.' }, 429)
    if (e instanceof Anthropic.APIError) return json({ error: `판독 실패 (${e.status}): ${e.message}` }, 502)
    return json({ error: (e as Error).message || String(e) }, 500)
  }
})
