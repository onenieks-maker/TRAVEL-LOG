/**
 * T-Log AI Travel Story — serverless proxy example (Vercel Edge / Node Function).
 *
 * The API key lives ONLY in the server environment variable `AI_API_KEY`.
 * Never put keys in the Vite frontend (VITE_* variables are public in the bundle).
 *
 * Deploy hints (Vercel):
 *   - Put this file at `api/ai-story.ts` in a separate small deployment.
 *   - Set env vars: AI_API_KEY, AI_MODEL (optional; default gpt-4o-mini style endpoint)
 *   - In T-Log: BACKUP & SETTINGS → "AI 서버리스 프롬프트 URL"에 https://<your-proxy>/api/ai-story 입력
 *
 * Request body: AIPayload from src/lib/story.ts (no photo blobs, no GPS coordinates).
 * Response: { title: string, body: string }
 */

export const config = { runtime: 'edge' };

const ALLOWED_TYPES = ['summary', 'daily', 'family', 'essay', 'sns'];

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });

  // Optional: restrict to your GitHub Pages origin
  // const origin = req.headers.get('origin') || '';
  // if (!origin.endsWith('onenieks-maker.github.io')) return new Response('Forbidden', { status: 403 });

  const apiKey = process.env.AI_API_KEY;
  if (!apiKey) return new Response(JSON.stringify({ error: 'AI_API_KEY is not configured' }), { status: 500 });

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON' }), { status: 400 });
  }
  const type = String(payload.type || 'summary');
  if (!ALLOWED_TYPES.includes(type)) return new Response(JSON.stringify({ error: 'Unsupported story type' }), { status: 400 });

  const style: Record<string, string> = {
    summary: '여행 전체를 한 편의 매거진 기사처럼 요약한다.',
    daily: '날짜별로 하루하루의 기록을 정리한다.',
    family: '함께한 가족을 따뜻한 일기처럼 쓴다.',
    essay: '감성적인 문학 에세이처럼 쓴다.',
    sns: '인스타그램에 바로 올릴 짧은 후기와 해시태그로 쓴다.',
  };

  const system = [
    'You are the editorial writer of T-Log, a premium travel magazine.',
    style[type],
    '한국어로 쓴다. 제공된 데이터에 없는 장소·사건·인물의 행동을 꾸며내지 않는다. 데이터에 없는 내용은 단정하지 않는다.',
    'JSON으로만 답한다: {"title": "...", "body": "..."}', 
  ].join('\n');

  const upstream = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: process.env.AI_MODEL || 'gpt-4o-mini',
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: JSON.stringify(payload) },
      ],
      temperature: 0.8,
    }),
  });

  if (!upstream.ok) {
    return new Response(JSON.stringify({ error: `Upstream AI error (${upstream.status})` }), { status: 502 });
  }
  const data = (await upstream.json()) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content || '{}';
  try {
    const parsed = JSON.parse(content) as { title?: string; body?: string };
    return new Response(JSON.stringify({ title: parsed.title || 'AI 여행 스토리', body: parsed.body || content }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch {
    return new Response(JSON.stringify({ title: 'AI 여행 스토리', body: content }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
}
