// 방문 통계: Google Analytics 4 의 숫자를 읽어 관리자 화면에 넘겨 줍니다.
//
// 필요한 환경변수 (Vercel 프로젝트 설정에서 입력). 셋 중 하나라도 없으면 "연결 전"으로 답합니다.
//   GA_PROPERTY_ID   GA4 속성 ID (숫자만. 측정 ID "G-…"와 다른 값입니다)
//   GA_CLIENT_EMAIL  서비스 계정 이메일. GA 속성에 "뷰어"로 초대해 둬야 합니다
//   GA_PRIVATE_KEY   서비스 계정 키(JSON)의 private_key 값
const crypto = require('crypto');
const { guard } = require('./_lib');

const RANGES = [7, 28, 90];
const b64url = v => Buffer.from(v).toString('base64url');

// 서비스 계정 키로 서명해서 한 시간짜리 읽기 전용 토큰을 받습니다.
async function accessToken() {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({
    iss: process.env.GA_CLIENT_EMAIL,
    scope: 'https://www.googleapis.com/auth/analytics.readonly',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const key = process.env.GA_PRIVATE_KEY.replace(/\\n/g, '\n');
  const signature = crypto.createSign('RSA-SHA256').update(`${head}.${claim}`).sign(key, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${head}.${claim}.${signature}`,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('Google 로그인에 실패했어요. 서비스 계정 키를 확인해 주세요.');
  return data.access_token;
}

const rows = report => (report && report.rows) || [];
const dim = (row, i) => row.dimensionValues[i].value;
const met = (row, i) => Number(row.metricValues[i].value) || 0;

module.exports = async (req, res) => {
  if (!guard(req, res, 'GET')) return;
  res.setHeader('Cache-Control', 'no-store');

  const { GA_PROPERTY_ID, GA_CLIENT_EMAIL, GA_PRIVATE_KEY } = process.env;
  if (!GA_PROPERTY_ID || !GA_CLIENT_EMAIL || !GA_PRIVATE_KEY) {
    return res.status(200).json({ configured: false });
  }

  const asked = Number(new URL(req.url, 'http://x').searchParams.get('days'));
  const days = RANGES.includes(asked) ? asked : 28;
  const range = [{ startDate: `${days - 1}daysAgo`, endDate: 'today' }];

  try {
    const token = await accessToken();
    const api = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(GA_PROPERTY_ID)}:batchRunReports`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requests: [
          // 0. 날짜별 방문자와 페이지뷰
          {
            dateRanges: range,
            dimensions: [{ name: 'date' }],
            metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }],
            orderBys: [{ dimension: { dimensionName: 'date' } }],
            keepEmptyRows: true,
          },
          // 1. 기간 전체 합계
          { dateRanges: range, metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }] },
          // 2. 어제 하루 방문자(DAU)와 어제까지 28일 방문자(MAU)
          {
            dateRanges: [{ startDate: 'yesterday', endDate: 'yesterday' }],
            metrics: [{ name: 'active1DayUsers' }, { name: 'active28DayUsers' }],
          },
          // 3. 많이 본 페이지
          {
            dateRanges: range,
            dimensions: [{ name: 'pagePathPlusQueryString' }],
            metrics: [{ name: 'screenPageViews' }, { name: 'activeUsers' }],
            orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
            limit: 10,
          },
          // 4. 들어온 곳
          {
            dateRanges: range,
            dimensions: [{ name: 'sessionSource' }],
            metrics: [{ name: 'sessions' }],
            orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
            limit: 6,
          },
        ],
      }),
    });
    const data = await api.json().catch(() => ({}));
    if (!api.ok) throw new Error((data.error && data.error.message) || 'Google Analytics에서 숫자를 받지 못했어요.');

    const [daily, totals, active, pages, sources] = data.reports || [];
    const total = rows(totals)[0];
    const act = rows(active)[0];
    res.status(200).json({
      configured: true,
      days,
      dau: act ? met(act, 0) : 0,
      mau: act ? met(act, 1) : 0,
      users: total ? met(total, 0) : 0,
      views: total ? met(total, 1) : 0,
      daily: rows(daily).map(r => {
        const d = dim(r, 0); // "20261222"
        return { date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, users: met(r, 0), views: met(r, 1) };
      }),
      pages: rows(pages).map(r => ({ path: dim(r, 0), views: met(r, 0), users: met(r, 1) })),
      sources: rows(sources).map(r => ({ name: dim(r, 0), sessions: met(r, 0) })),
    });
  } catch (err) {
    // 연결 설정을 고칠 수 있게 이유를 그대로 알려 줍니다(로그인한 관리자만 봅니다).
    console.error(err);
    res.status(502).json({ error: err.message });
  }
};
