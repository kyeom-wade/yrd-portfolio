// 서버 함수들이 함께 쓰는 도구 모음입니다.
// 파일 이름이 _ 로 시작해서 주소(/api/...)로는 열리지 않습니다.
//
// 필요한 환경변수 (Vercel 프로젝트 설정에서 입력)
//   ADMIN_PASSWORD  관리자 로그인 비밀번호
//   GITHUB_TOKEN    저장소에 쓸 수 있는 GitHub 토큰 (Contents: Read and write)
//   GITHUB_REPO     (선택) 기본값 kyeom-wade/yrd-portfolio
//   GITHUB_BRANCH   (선택) 기본값 main
//   SITE_URL        (선택) "사이트 보기" 버튼이 여는 주소

const crypto = require('crypto');

const REPO = process.env.GITHUB_REPO || 'kyeom-wade/yrd-portfolio';
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const SITE_URL = process.env.SITE_URL || '';

const COOKIE = 'yrd_admin';
const MAX_AGE = 60 * 60 * 24 * 7; // 로그인 유지 7일

// 어드민이 고칠 수 있는 파일은 이 다섯 개뿐입니다.
const FILES = ['projects', 'kv', 'home', 'about', 'contact'];

// ── 로그인 세션 ─────────────────────────────────
function configured() {
  return Boolean(process.env.ADMIN_PASSWORD && process.env.GITHUB_TOKEN);
}

// 비밀번호나 토큰을 바꾸면 기존 로그인은 자동으로 풀립니다.
function secret() {
  return crypto.createHash('sha256')
    .update(`${process.env.ADMIN_PASSWORD}|${process.env.GITHUB_TOKEN}`)
    .digest();
}

function sign(exp) {
  return crypto.createHmac('sha256', secret()).update(String(exp)).digest('hex');
}

function safeEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

// 붙여 넣을 때 딸려 온 앞뒤 공백이나 줄바꿈 때문에 로그인이 막히지 않도록 양쪽 다 다듬어 비교합니다.
function checkPassword(input) {
  return configured() && safeEqual(String(input || '').trim(), process.env.ADMIN_PASSWORD.trim());
}

function sessionCookie() {
  const exp = Date.now() + MAX_AGE * 1000;
  return `${COOKIE}=${exp}.${sign(exp)}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; Secure; SameSite=Strict`;
}

function clearCookie() {
  return `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;
}

function isAuthed(req) {
  if (!configured()) return false;
  const match = (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!match) return false;
  const [exp, sig] = match[1].split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return safeEqual(sig, sign(exp));
}

// 로그인과 요청 방식을 확인합니다. 통과하지 못하면 응답을 보내고 false 를 돌려줍니다.
function guard(req, res, method) {
  if (req.method !== method) {
    res.status(405).json({ error: '지원하지 않는 요청이에요.' });
    return false;
  }
  if (!configured()) {
    res.status(500).json({ error: '관리자 설정이 아직 끝나지 않았어요. 담당자에게 알려 주세요.' });
    return false;
  }
  if (!isAuthed(req)) {
    res.status(401).json({ error: '로그인이 필요해요.' });
    return false;
  }
  return true;
}

// ── GitHub ──────────────────────────────────────
class GitHubError extends Error {
  constructor(status, detail) {
    super(explain(status, detail));
    this.status = status;
    this.detail = detail;
  }
}

function explain(status, detail) {
  if (status === 401) return 'GitHub 연결 키가 만료됐거나 잘못됐어요. 담당자에게 알려 주세요.';
  if (status === 403 || status === 429) return 'GitHub 연결 키에 권한이 없거나 요청이 너무 많았어요. 잠시 뒤 다시 시도해 주세요.';
  if (status === 404) return '저장소에서 파일을 찾지 못했어요. 담당자에게 알려 주세요.';
  if (status >= 500) return 'GitHub가 잠시 응답하지 않아요. 조금 뒤 다시 시도해 주세요.';
  return `GitHub 요청에 실패했어요 (${status}${detail ? `: ${detail}` : ''})`;
}

async function gh(path, { method = 'GET', body } = {}) {
  const res = await fetch(`https://api.github.com/repos/${REPO}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'yrd-admin',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new GitHubError(res.status, data.message);
  return data;
}

// git 이 파일에 붙이는 고유값(sha)을 직접 계산합니다. 저장 후 다시 물어보지 않아도 됩니다.
function blobSha(text) {
  const buf = Buffer.from(text, 'utf8');
  return crypto.createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
}

// 오류를 화면에 보여 줄 문장으로 바꿔 응답합니다.
function fail(res, err) {
  if (err instanceof GitHubError) {
    res.status(err.status === 409 ? 409 : 502).json({ error: err.message });
  } else {
    console.error(err);
    res.status(500).json({ error: '서버에서 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.' });
  }
}

module.exports = {
  REPO, BRANCH, SITE_URL, FILES,
  configured, checkPassword, sessionCookie, clearCookie, isAuthed, guard,
  gh, GitHubError, blobSha, fail,
};
