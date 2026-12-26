// 공개 사이트의 "문의하기" 창에서 보낸 문의를 받습니다. 로그인 없이 누구나 부를 수 있는 유일한 저장 창구입니다.
const crypto = require('crypto');
const { SITE_URL } = require('./_lib');
const { storeReady, saveInquiry, allow } = require('./_inquiries');

// 문의를 보낼 수 있는 사이트 주소. 도메인을 연결하면 여기에 있는 주소로 바로 동작합니다.
const SITES = [
  SITE_URL.replace(/\/+$/, ''),
  'https://yeorumdesign.vercel.app',
  'https://www.yeorumdesign.co.kr',
  'https://yeorumdesign.co.kr',
].filter(Boolean);
const isLocal = origin => process.env.VERCEL_ENV !== 'production' && /^http:\/\/localhost(:\d+)?$/.test(origin);

const LIMITS = { name: 50, contact: 100, message: 2000, projectId: 100, projectTitle: 100 };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isPhone = v => /^[\d\s()+-]+$/.test(v) && v.replace(/\D/g, '').length >= 8;

module.exports = async (req, res) => {
  const origin = req.headers.origin || '';
  const allowed = SITES.includes(origin) || isLocal(origin);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'Origin');
  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'POST');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }

  if (req.method === 'OPTIONS') return res.status(allowed ? 204 : 403).end();
  if (req.method !== 'POST') return res.status(405).json({ error: '지원하지 않는 요청이에요.' });
  if (!allowed) return res.status(403).json({ error: '사이트에서 다시 시도해 주세요.' });

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const text = key => (typeof body[key] === 'string' ? body[key].trim() : '');

  // 사람에게는 안 보이는 칸입니다. 채워져 있으면 자동 프로그램이므로, 받은 척하고 버립니다.
  if (text('website')) return res.status(200).json({ ok: true });

  const name = text('name');
  const contact = text('contact');
  const message = text('message');
  if (!name) return res.status(400).json({ error: '이름을 입력해 주세요.', field: 'name' });
  if (!EMAIL.test(contact) && !isPhone(contact)) {
    return res.status(400).json({ error: '전화번호나 이메일을 확인해 주세요.', field: 'contact' });
  }
  if (!message) return res.status(400).json({ error: '문의 내용을 입력해 주세요.', field: 'message' });
  if (Object.entries(LIMITS).some(([key, max]) => text(key).length > max)) {
    return res.status(400).json({ error: '글이 너무 길어요. 조금 줄여 주세요.' });
  }

  if (!storeReady()) {
    console.error('문의 보관함이 연결되지 않았습니다. KV_REST_API_URL, KV_REST_API_TOKEN 을 확인하세요.');
    return res.status(503).json({ error: '지금은 문의를 받을 수 없어요. 전화나 이메일로 연락해 주세요.' });
  }

  try {
    // 접속 주소(IP)는 그대로 남기지 않고, 연달아 보내는지 세는 데만 10분 동안 씁니다.
    const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const who = crypto.createHash('sha256').update(`${process.env.GITHUB_TOKEN || ''}|${ip}`).digest('hex').slice(0, 24);
    if (!await allow(who, 5, 600) || !await allow('all', 200, 86400)) {
      return res.status(429).json({ error: '문의가 너무 많이 들어왔어요. 잠시 뒤 다시 시도해 주세요.' });
    }

    await saveInquiry({
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      projectId: text('projectId'),
      projectTitle: text('projectTitle'),
      name,
      contact,
      message,
      lang: body.lang === 'en' ? 'en' : 'ko', // 답장 메일의 안내 문구를 이 언어로 씁니다
      done: false,
    });
    res.status(200).json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '문의를 보내지 못했어요. 잠시 뒤 다시 시도해 주세요.' });
  }
};
