// 로그인 상태 확인(GET) · 로그인(POST) · 로그아웃(DELETE)
const { configured, checkPassword, sessionCookie, clearCookie, isAuthed } = require('./_lib');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    return res.status(200).json({ authed: isAuthed(req), configured: configured() });
  }

  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', clearCookie());
    return res.status(200).json({ authed: false });
  }

  if (req.method === 'POST') {
    if (!configured()) {
      return res.status(500).json({ error: '관리자 설정이 아직 끝나지 않았어요. 담당자에게 알려 주세요.' });
    }
    if (!checkPassword(req.body && req.body.password)) {
      await wait(800); // 비밀번호를 연달아 찍어 보는 시도를 늦춥니다
      return res.status(401).json({ error: '비밀번호가 맞지 않아요.' });
    }
    res.setHeader('Set-Cookie', sessionCookie());
    return res.status(200).json({ authed: true });
  }

  res.status(405).json({ error: '지원하지 않는 요청이에요.' });
};
