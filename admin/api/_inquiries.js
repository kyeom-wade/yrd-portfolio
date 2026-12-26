// 문의를 보관하는 곳(Redis)과 주고받는 도구입니다.
// 문의에는 이름과 연락처가 들어 있습니다. 저장소(GitHub)는 공개라서 거기에는 절대 저장하지 않습니다.
//
// 필요한 환경변수 (Vercel 프로젝트에 Upstash for Redis를 연결하면 자동으로 들어옵니다)
//   KV_REST_API_URL, KV_REST_API_TOKEN
//   또는 UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';

const KEY = 'yrd:inquiries';           // 문의 번호 → 문의 내용
const KEEP_DAYS = 365;                 // 문의 창의 안내 문구("1년 뒤 지워요")와 같아야 합니다
const DAY = 24 * 60 * 60 * 1000;

const storeReady = () => Boolean(URL_ && TOKEN);
const mailReady = () => Boolean(process.env.MAIL_USER && process.env.MAIL_PASSWORD);

// 명령 여러 개를 한 번에 보냅니다. 예: redis(['HLEN', KEY], ['PING'])
async function redis(...commands) {
  const res = await fetch(`${URL_.replace(/\/+$/, '')}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !Array.isArray(data)) throw new Error(`Redis 요청 실패 (${res.status})`);
  const bad = data.find(d => d.error);
  if (bad) throw new Error(`Redis 오류: ${bad.error}`);
  return data.map(d => d.result);
}

// 최신순 목록. 보관 기간이 지난 문의는 이때 지웁니다.
async function listInquiries() {
  const [values] = await redis(['HVALS', KEY]);
  const limit = Date.now() - KEEP_DAYS * DAY;
  const all = (values || []).map(v => JSON.parse(v));
  const old = all.filter(i => Date.parse(i.createdAt) < limit);
  if (old.length) await redis(['HDEL', KEY, ...old.map(i => i.id)]);
  return all.filter(i => !old.includes(i)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function getInquiry(id) {
  const [value] = await redis(['HGET', KEY, id]);
  return value ? JSON.parse(value) : null;
}

async function saveInquiry(inquiry) {
  await redis(['HSET', KEY, inquiry.id, JSON.stringify(inquiry)]);
}

async function setInquiryDone(id, done) {
  const inquiry = await getInquiry(id);
  if (!inquiry) return null;
  const next = { ...inquiry, done };
  await saveInquiry(next);
  return next;
}

async function removeInquiry(id) {
  await redis(['HDEL', KEY, id]);
}

// 정해진 시간 안에 몇 번째 요청인지 셉니다. 허용 횟수를 넘으면 false.
async function allow(name, max, seconds) {
  const key = `yrd:limit:${name}`;
  const [, count] = await redis(['SET', key, 0, 'EX', seconds, 'NX'], ['INCR', key]);
  return count <= max;
}

module.exports = {
  storeReady, mailReady, listInquiries, getInquiry, saveInquiry, setInquiryDone, removeInquiry, allow,
};
